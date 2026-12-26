import unittest
from unittest.mock import MagicMock

import requests

from manual_assistant import SearchResult
from ollama_client import OllamaClient, OllamaError


class OllamaClientTests(unittest.TestCase):
    def test_localhost_url_uses_ipv4_loopback(self):
        client = OllamaClient(
            "http://localhost:11434", "llama3.2", "nomic-embed-text"
        )

        self.assertEqual(client.base_url, "http://127.0.0.1:11434")
        client.close()

    def test_non_localhost_url_is_preserved(self):
        client = OllamaClient(
            "http://ollama-server:11434", "llama3.2", "nomic-embed-text"
        )

        self.assertEqual(client.base_url, "http://ollama-server:11434")
        client.close()

    def test_nomic_embed_adds_task_prefixes(self):
        client = OllamaClient(
            "http://127.0.0.1:11434", "llama3.2", "nomic-embed-text"
        )
        mock_response = MagicMock()
        mock_response.json.return_value = {"embeddings": [[0.1, 0.2]]}
        client._session.post = MagicMock(return_value=mock_response)

        client.embed(["Pump priming procedure"])
        doc_payload = client._session.post.call_args.kwargs["json"]
        self.assertEqual(
            doc_payload["input"], ["search_document: Pump priming procedure"]
        )

        client.embed(["How to prime pump?"], is_query=True)
        query_payload = client._session.post.call_args.kwargs["json"]
        self.assertEqual(
            query_payload["input"], ["search_query: How to prime pump?"]
        )
        client.close()

    def test_answer_sets_num_ctx_and_uses_relative_path_labels(self):
        client = OllamaClient(
            "http://127.0.0.1:11434", "llama3.2", "bge-m3", num_ctx=16384
        )
        mock_response = MagicMock()
        mock_response.json.return_value = {
            "message": {"content": "Use ISO VG 46 [4. Mud System/Pump.pdf, p. 2]."}
        }
        client._session.post = MagicMock(return_value=mock_response)

        source = SearchResult(
            manual_name="Pump.pdf",
            doc_path="C:/manuals/4. Mud System/Pump.pdf",
            page=2,
            content="Use ISO VG 46 oil.",
            score=0.5,
            relative_path="4. Mud System/Pump.pdf",
        )
        answer = client.answer("What oil?", [source])
        self.assertIn("[4. Mud System/Pump.pdf, p. 2]", answer)
        payload = client._session.post.call_args.kwargs["json"]
        self.assertEqual(payload["options"]["num_ctx"], 16384)
        self.assertIn("[4. Mud System/Pump.pdf, p. 2]", payload["messages"][1]["content"])

        client._session.post.side_effect = requests.ConnectionError("refused")
        with self.assertRaises(OllamaError):
            client.answer("What oil?", [source])
        client.close()

    def test_long_source_excerpt_is_capped_for_generation(self):
        client = OllamaClient("http://127.0.0.1:11434", "llama3.2", "nomic-embed-text")
        source = SearchResult(
            manual_name="Pump.pdf", doc_path="C:/manuals/Pump.pdf", page=1,
            content="A" * 5000, score=0.5, relative_path="Pump.pdf",
        )
        payload = client._build_chat_payload("What?", [source], stream=True)
        content = payload["messages"][1]["content"]
        self.assertIn("A" * 900, content)
        self.assertNotIn("A" * 901, content)
        self.assertTrue(content.endswith("…"))
        self.assertLess(len(content), 1200)
        client.close()

    def test_stream_answer_yields_tokens(self):
        client = OllamaClient("http://127.0.0.1:11434", "llama3.2", "nomic-embed-text")
        mock_response = MagicMock()
        mock_response.__enter__.return_value = mock_response
        mock_response.iter_lines.return_value = [
            '{"message": {"content": "Use "}, "done": false}',
            '{"message": {"content": "ISO VG 46."}, "done": true}',
        ]
        client._session.post = MagicMock(return_value=mock_response)

        source = SearchResult(
            manual_name="Pump.pdf",
            doc_path="C:/manuals/Pump.pdf",
            page=1,
            content="Use ISO VG 46.",
            score=0.5,
        )
        tokens = list(client.stream_answer("What oil?", [source]))
        self.assertEqual("".join(tokens), "Use ISO VG 46.")
        client.close()


if __name__ == "__main__":
    unittest.main()
