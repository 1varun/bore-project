import contextlib
import tempfile
import unittest
from pathlib import Path

import pymupdf

from benchmark_retrieval import BenchmarkCase, run_benchmark
from manual_assistant import index_directory, open_database


class BenchmarkRetrievalTests(unittest.TestCase):
    def test_run_benchmark_reports_hits_and_mrr(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            pdf_a = root / "MudPump.pdf"
            pdf_b = root / "Compressor.pdf"
            for path, text in (
                (pdf_a, "Replace mud pump piston liner every 500 hours."),
                (pdf_b, "Check air compressor relief valve weekly."),
            ):
                doc = pymupdf.open()
                doc.new_page().insert_text((72, 72), text)
                doc.save(str(path))
                doc.close()

            with contextlib.closing(open_database(root / "index.sqlite3")) as conn:
                index_directory(conn, root)
                cases = [
                    BenchmarkCase(
                        query="mud pump piston liner",
                        expected_manual_substring="MudPump.pdf",
                        expected_terms=("piston liner",),
                    ),
                    BenchmarkCase(
                        query="nonexistent xyz widget",
                        expected_manual_substring="Compressor.pdf",
                    ),
                ]
                report = run_benchmark(conn, cases, limit=3)
                self.assertEqual(report.total_cases, 2)
                self.assertEqual(report.hits, 1)
                self.assertAlmostEqual(report.hit_rate, 0.5)
                self.assertAlmostEqual(report.mrr, 0.5)


if __name__ == "__main__":
    unittest.main()
