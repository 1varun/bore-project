import tempfile
import unittest
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

import pymupdf

from manual_assistant import SearchResult
from pdf_server import LocalPdfServer, link_pdf_citations


class LocalPdfServerTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.pdf_path = Path(self.temp_dir.name) / "Pump Manual.pdf"
        document = pymupdf.open()
        document.new_page().insert_text((72, 72), "Page one")
        document.new_page().insert_text((72, 72), "Page two")
        document.save(str(self.pdf_path))
        document.close()

        self.server = LocalPdfServer()
        self.server.set_documents([str(self.pdf_path)])
        self.server.start()
        self.source = SearchResult(
            manual_name=self.pdf_path.name,
            doc_path=str(self.pdf_path.resolve()),
            page=2,
            content="Page two",
            score=1.0,
        )

    def tearDown(self):
        self.server.stop()
        self.temp_dir.cleanup()

    def test_pdf_url_serves_only_indexed_file_and_supports_page_ranges(self):
        url = self.server.url_for(self.source.doc_path, self.source.page)
        self.assertIsNotNone(url)
        parsed_url = urlsplit(url)
        self.assertEqual(parsed_url.fragment, "page=2")

        endpoint = f"{parsed_url.scheme}://{parsed_url.netloc}{parsed_url.path}"
        with urlopen(endpoint) as response:
            self.assertEqual(response.status, 200)
            self.assertEqual(response.headers["Content-Type"], "application/pdf")
            self.assertEqual(response.read(), self.pdf_path.read_bytes())

        request = Request(endpoint)
        request.add_header("Range", "bytes=0-4")
        with urlopen(request) as response:
            self.assertEqual(response.status, 206)
            self.assertEqual(response.headers["Content-Type"], "application/pdf")
            self.assertEqual(response.read(), b"%PDF-")

        self.assertIsNone(
            self.server.url_for(str(Path(self.temp_dir.name) / "other.pdf"), 1)
        )

    def test_unretrieved_or_ambiguous_citations_are_not_linked(self):
        answer = "See [Pump Manual.pdf, p. 2] and [Other Manual.pdf, p. 1]."
        linked = link_pdf_citations(answer, [self.source], self.server)
        expected_link = self.server.url_for(self.source.doc_path, 2)
        self.assertIn(f"[Pump Manual.pdf, p. 2]({expected_link})", linked)
        self.assertIn("[Other Manual.pdf, p. 1].", linked)

        duplicate = SearchResult(
            manual_name=self.source.manual_name,
            doc_path=str(Path(self.temp_dir.name) / "another" / self.pdf_path.name),
            page=self.source.page,
            content=self.source.content,
            score=self.source.score,
        )
        ambiguous = link_pdf_citations(answer, [self.source, duplicate], self.server)
        self.assertIn("[Pump Manual.pdf, p. 2]", ambiguous)
        self.assertNotIn(f"[Pump Manual.pdf, p. 2](", ambiguous)

    def test_disambiguates_duplicate_manual_names_by_relative_path_and_page_word(self):
        sub_a = Path(self.temp_dir.name) / "System A" / "Pump Manual.pdf"
        sub_b = Path(self.temp_dir.name) / "System B" / "Pump Manual.pdf"
        for sub_path, label in ((sub_a, "System A"), (sub_b, "System B")):
            sub_path.parent.mkdir(parents=True, exist_ok=True)
            doc = pymupdf.open()
            doc.new_page().insert_text((72, 72), label)
            doc.save(str(sub_path))
            doc.close()

        self.server.set_documents([str(sub_a), str(sub_b)])
        src_a = SearchResult(
            manual_name="Pump Manual.pdf",
            doc_path=str(sub_a.resolve()),
            page=1,
            content="System A",
            score=1.0,
            relative_path="System A/Pump Manual.pdf",
        )
        src_b = SearchResult(
            manual_name="Pump Manual.pdf",
            doc_path=str(sub_b.resolve()),
            page=1,
            content="System B",
            score=0.9,
            relative_path="System B/Pump Manual.pdf",
        )
        answer = "See [System A/Pump Manual.pdf, page 1] vs [Pump Manual.pdf, p. 1]."
        linked = link_pdf_citations(answer, [src_a, src_b], self.server)
        expected_url_a = self.server.url_for(src_a.doc_path, 1)
        self.assertIn(f"[System A/Pump Manual.pdf, page 1]({expected_url_a})", linked)
        self.assertIn("[Pump Manual.pdf, p. 1].", linked)

    def test_head_suffix_range_416_and_404(self):
        url = self.server.url_for(self.source.doc_path, 1)
        parsed = urlsplit(url)
        endpoint = f"{parsed.scheme}://{parsed.netloc}{parsed.path}"

        head_req = Request(endpoint, method="HEAD")
        with urlopen(head_req) as response:
            self.assertEqual(response.status, 200)
            self.assertEqual(response.read(), b"")

        suffix_req = Request(endpoint)
        suffix_req.add_header("Range", "bytes=-4")
        with urlopen(suffix_req) as response:
            self.assertEqual(response.status, 206)
            self.assertEqual(response.read(), self.pdf_path.read_bytes()[-4:])

        oob_req = Request(endpoint)
        oob_req.add_header("Range", "bytes=9999999-10000000")
        with self.assertRaises(HTTPError) as ctx:
            urlopen(oob_req)
        self.assertEqual(ctx.exception.code, 416)

        with self.assertRaises(HTTPError) as ctx_404:
            urlopen(f"{self.server.base_url}/pdf/{'0' * 64}")
        self.assertEqual(ctx_404.exception.code, 404)


if __name__ == "__main__":
    unittest.main()
