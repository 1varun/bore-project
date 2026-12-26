import contextlib
import sqlite3
import tempfile
import unittest
from pathlib import Path

import numpy as np
import pymupdf

from manual_assistant import (
    EmbeddingSearchCache,
    chunk_text,
    get_index_health,
    index_directory,
    list_index_filters,
    open_database,
    sanitize_page_text,
    search_chunks,
)


class ManualAssistantTests(unittest.TestCase):
    def test_chunk_text_keeps_all_content_with_overlap(self):
        text = "alpha beta gamma delta epsilon zeta eta theta"
        chunks = chunk_text(text, max_chars=18, overlap=5)

        self.assertGreater(len(chunks), 1)
        for word in text.split():
            self.assertTrue(any(word in chunk for chunk in chunks), word)
        self.assertTrue(any(
            left[-5:] in right for left, right in zip(chunks, chunks[1:])
        ))

    def test_index_and_search_keep_manual_and_page_citations(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            pdf_path = root / "Hydraulic Pump.pdf"
            document = pymupdf.open()
            document.new_page().insert_text(
                (72, 72), "Replace the hydraulic filter every 500 operating hours."
            )
            document.new_page().insert_text(
                (72, 72), "Use ISO VG 46 oil for this pump assembly."
            )
            document.save(str(pdf_path))
            document.close()

            connection = open_database(root / "index.sqlite3")
            report = index_directory(connection, root)
            results = search_chunks(connection, "hydraulic filter replacement")

            self.assertEqual(report.indexed, 1)
            self.assertTrue(results)
            self.assertEqual(results[0].manual_name, "Hydraulic Pump.pdf")
            self.assertEqual(results[0].doc_path, str(pdf_path.resolve()))
            self.assertEqual(results[0].page, 1)
            self.assertIn("500 operating hours", results[0].content)
            connection.close()

    def test_semantic_search_keeps_document_path(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            pdf_path = root / "Pump Manual.pdf"
            document = pymupdf.open()
            document.new_page().insert_text((72, 72), "Pump service instructions.")
            document.save(str(pdf_path))
            document.close()

            connection = open_database(root / "index.sqlite3")
            index_directory(
                connection,
                root,
                embed_texts=lambda texts: [[1.0, 0.0] for _ in texts],
            )
            results = search_chunks(
                connection, "unrelated query", query_embedding=[1.0, 0.0]
            )

            self.assertTrue(results)
            self.assertEqual(results[0].doc_path, str(pdf_path.resolve()))
            connection.close()

    def test_embedding_cache_refreshes_after_rebuild(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            pdf_path = root / "Two Pages.pdf"
            document = pymupdf.open()
            document.new_page().insert_text((72, 72), "First page.")
            document.new_page().insert_text((72, 72), "Second page.")
            document.save(str(pdf_path))
            document.close()

            database_path = root / "index.sqlite3"
            connection = open_database(database_path)

            def forward_embeddings(texts):
                return [
                    [10.0, 0.0] if "First" in text else [0.0, 0.1]
                    for text in texts
                ]

            def reversed_embeddings(texts):
                return [
                    [0.0, 0.1] if "First" in text else [10.0, 0.0]
                    for text in texts
                ]

            index_directory(connection, root, embed_texts=forward_embeddings)
            cache = EmbeddingSearchCache(str(database_path))
            first_results = search_chunks(
                connection,
                "absent",
                query_embedding=[1.0, 0.0],
                limit=1,
                embedding_cache=cache,
            )
            self.assertEqual(first_results[0].page, 1)

            index_directory(
                connection,
                root,
                embed_texts=reversed_embeddings,
                force=True,
            )
            cache.invalidate()
            refreshed_results = search_chunks(
                connection,
                "absent",
                query_embedding=[1.0, 0.0],
                limit=1,
                embedding_cache=cache,
            )
            self.assertEqual(refreshed_results[0].page, 2)
            connection.close()

    def test_sanitize_page_text_handles_mixed_and_garbled_pages(self):
        mixed = "Step 1\n\x03\x14\x15\x18\x07\x01\nPush the release slide down."
        cleaned, is_garbled = sanitize_page_text(mixed)
        self.assertFalse(is_garbled)
        self.assertIn("Push the release slide down.", cleaned)
        self.assertNotIn("\x03", cleaned)

        garbled = "\x00\x01\x02\x03\x04\x05\x06\x07\x08\x0b\x0c\x0e\x0f\x10"
        cleaned_bad, is_bad = sanitize_page_text(garbled)
        self.assertEqual(cleaned_bad, "")
        self.assertTrue(is_bad)

    def test_legacy_schema_migrates_preserving_embeddings(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            db_path = Path(temp_dir) / "legacy.sqlite3"
            legacy_conn = sqlite3.connect(str(db_path))
            legacy_conn.executescript(
                """
                CREATE TABLE documents (
                    doc_path TEXT PRIMARY KEY,
                    manual_name TEXT NOT NULL,
                    file_size INTEGER NOT NULL,
                    modified_ns INTEGER NOT NULL
                );
                CREATE TABLE chunks (
                    id INTEGER PRIMARY KEY,
                    doc_path TEXT NOT NULL REFERENCES documents(doc_path) ON DELETE CASCADE,
                    manual_name TEXT NOT NULL,
                    page INTEGER NOT NULL,
                    content TEXT NOT NULL,
                    embedding BLOB
                );
                CREATE VIRTUAL TABLE chunks_fts USING fts5(
                    chunk_id UNINDEXED,
                    content,
                    manual_name
                );
                """
            )
            vec = np.asarray([1.0, 0.0], dtype=np.float32).tobytes()
            legacy_conn.execute(
                "INSERT INTO documents VALUES (?, ?, ?, ?)",
                ("C:/manuals/pump.pdf", "pump.pdf", 100, 1),
            )
            legacy_conn.execute(
                "INSERT INTO chunks(id, doc_path, manual_name, page, content, embedding) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (1, "C:/manuals/pump.pdf", "pump.pdf", 3, "Hydraulic relief valve pressure", vec),
            )
            legacy_conn.execute(
                "INSERT INTO chunks_fts(chunk_id, content, manual_name) VALUES (?, ?, ?)",
                ("1", "Hydraulic relief valve pressure", "pump.pdf"),
            )
            legacy_conn.commit()
            legacy_conn.close()

            with contextlib.closing(open_database(db_path)) as migrated:
                results = search_chunks(
                    migrated, "relief valve", query_embedding=[1.0, 0.0]
                )
                self.assertEqual(len(results), 1)
                self.assertEqual(results[0].manual_name, "pump.pdf")
                self.assertEqual(results[0].page, 3)

                migrated.execute("DELETE FROM documents WHERE doc_path = ?", ("C:/manuals/pump.pdf",))
                migrated.commit()
                self.assertEqual(search_chunks(migrated, "relief valve"), [])

    def test_per_document_commits_and_category_part_number_search(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            mud_dir = root / "4. Mud System"
            mud_dir.mkdir()
            pdf1 = mud_dir / "A_First.pdf"
            pdf2 = mud_dir / "B_Second.pdf"
            for pdf_path, body in (
                (pdf1, "Breaker part 5SL4206-7RC trip curve instructions."),
                (pdf2, "Second manual body text."),
            ):
                doc = pymupdf.open()
                doc.new_page().insert_text((72, 72), body)
                doc.save(str(pdf_path))
                doc.close()

            with contextlib.closing(open_database(root / "index.sqlite3")) as conn:
                calls = 0

                def fail_on_second(texts):
                    nonlocal calls
                    calls += 1
                    if calls == 2:
                        raise RuntimeError("Simulated embed failure")
                    return [[1.0, 0.0] for _ in texts]

                with self.assertRaises(RuntimeError):
                    index_directory(conn, root, embed_texts=fail_on_second)

                # First document should remain committed despite failure on second.
                self.assertEqual(
                    conn.execute("SELECT COUNT(*) FROM documents").fetchone()[0], 1
                )
                results = search_chunks(
                    conn,
                    "what is the 5SL4206-7RC",
                    query_embedding=[0.0, 1.0],
                    min_similarity=0.2,
                )
                self.assertEqual(len(results), 1)
                self.assertEqual(results[0].relative_path, "4. Mud System/A_First.pdf")
                self.assertEqual(results[0].category, "4. Mud System")

                # Orthogonal query embedding with no keyword match is filtered out.
                empty = search_chunks(
                    conn,
                    "nonexistentterm",
                    query_embedding=[0.0, 1.0],
                    min_similarity=0.2,
                )
                self.assertEqual(empty, [])

    def test_index_health_and_category_doc_filters(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            (root / "Mud System").mkdir()
            (root / "Power System").mkdir()
            mud_pdf = root / "Mud System" / "MudPump.pdf"
            power_pdf = root / "Power System" / "Generator.pdf"
            empty_pdf = root / "Power System" / "Drawing.pdf"

            for path, text in (
                (mud_pdf, "Service interval every 500 hours for mud pump."),
                (power_pdf, "Service interval every 250 hours for generator."),
                (empty_pdf, "   "),
            ):
                doc = pymupdf.open()
                page = doc.new_page()
                if text.strip():
                    page.insert_text((72, 72), text)
                doc.save(str(path))
                doc.close()

            with contextlib.closing(open_database(root / "index.sqlite3")) as conn:
                progress_events = []
                index_directory(
                    conn,
                    root,
                    embed_texts=lambda texts: [[1.0, 0.0] for _ in texts],
                    progress_callback=lambda c, t, n: progress_events.append((c, t, n)),
                )
                self.assertEqual(len(progress_events), 3)

                health = get_index_health(conn)
                self.assertEqual(health.total_documents, 3)
                self.assertEqual(health.searchable_documents, 2)
                self.assertEqual(len(health.zero_chunk_documents), 1)
                self.assertEqual(health.zero_chunk_documents[0].manual_name, "Drawing.pdf")
                self.assertEqual(health.empty_pages, 1)

                categories, manuals = list_index_filters(conn)
                self.assertEqual(categories, ["Mud System", "Power System"])
                self.assertEqual(len(manuals), 3)

                mud_only = search_chunks(
                    conn,
                    "service interval",
                    query_embedding=[1.0, 0.0],
                    categories=["Mud System"],
                )
                self.assertEqual(len(mud_only), 1)
                self.assertEqual(mud_only[0].manual_name, "MudPump.pdf")

                power_only = search_chunks(
                    conn,
                    "service interval",
                    query_embedding=[1.0, 0.0],
                    doc_paths=[str(power_pdf.resolve())],
                )
                self.assertEqual(len(power_only), 1)
                self.assertEqual(power_only[0].manual_name, "Generator.pdf")

    def test_table_extraction_prefix_boost_diversity_and_neighbor_expansion(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            pdf_path = root / "BreakerSpecs.pdf"
            doc = pymupdf.open()
            page1 = doc.new_page()
            page1.draw_rect(pymupdf.Rect(50, 50, 260, 90))
            page1.draw_line((155, 50), (155, 90))
            page1.draw_line((50, 70), (260, 70))
            page1.insert_text((55, 65), "Model")
            page1.insert_text((160, 65), "Rating")
            page1.insert_text((55, 85), "5SL42067RC")
            page1.insert_text((160, 85), "6A")

            page2 = doc.new_page()
            page2.insert_text((72, 72), "5SL42067RC backup installation instructions.")
            doc.save(str(pdf_path))
            doc.close()

            embedded_inputs = []

            def capture_embed(texts):
                embedded_inputs.extend(texts)
                return [[1.0, 0.0] for _ in texts]

            with contextlib.closing(open_database(root / "index.sqlite3")) as conn:
                index_directory(conn, root, embed_texts=capture_embed)
                self.assertTrue(
                    any("BreakerSpecs.pdf | p. 1" in item for item in embedded_inputs)
                )
                # Prefix code query (5SL4206 -> 5SL42067RC) and table markdown preserved.
                results = search_chunks(conn, "5SL4206", limit=2, max_per_page=1)
                self.assertEqual(len(results), 2)
                self.assertEqual({r.page for r in results}, {1, 2})
                page1_hit = next(r for r in results if r.page == 1)
                self.assertIn("|Model|Rating|", page1_hit.content)

                # Adjacent-chunk expansion merges contiguous same-page chunks.
                conn.execute(
                    "INSERT INTO chunks(id, doc_path, manual_name, category, page, content) "
                    "VALUES (?, ?, ?, ?, ?, ?)",
                    (
                        100,
                        str(pdf_path.resolve()),
                        "BreakerSpecs.pdf",
                        "",
                        3,
                        "First half of procedure alpha beta.",
                    ),
                )
                conn.execute(
                    "INSERT INTO chunks(id, doc_path, manual_name, category, page, content) "
                    "VALUES (?, ?, ?, ?, ?, ?)",
                    (
                        101,
                        str(pdf_path.resolve()),
                        "BreakerSpecs.pdf",
                        "",
                        3,
                        "Second half of procedure gamma delta.",
                    ),
                )
                conn.commit()
                expanded = search_chunks(
                    conn,
                    "alpha beta",
                    limit=1,
                    expand_neighbors=True,
                )
                self.assertEqual(len(expanded), 1)
                self.assertIn("First half of procedure alpha beta.", expanded[0].content)
                self.assertIn("Second half of procedure gamma delta.", expanded[0].content)


if __name__ == "__main__":
    unittest.main()
