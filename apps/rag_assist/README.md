# Rig AI Assistant

The Rig AI Assistant is an internal FastAPI service used by the Bore dashboard. It searches indexed PDF equipment manuals, returns page-cited source passages, and streams answers from local Ollama models.

## Structure

- `api.py` — internal FastAPI service used by the dashboard
- `manual_assistant.py` — SQLite/FTS5 + vector retrieval and indexing
- `ollama_client.py` — local embedding and answer client
- `data/manuals.sqlite3` — searchable manual index (read/write for admin updates)
- `manuals/` — source PDFs (mounted read-only)
- `tests/` — unit tests for indexing, retrieval, Ollama client and PDF utilities

The Streamlit prototype UI has been removed. Users access the assistant from the **Rig AI Assistant** page in the dashboard. Administrators maintain the index from **Rig AI Assistant Admin**.

## Deployment

The root `docker-compose.yml` defines:

- `rag-assistant` — this API, only on the internal network
- `ollama` — local model runtime, only on the internal network

The SQLite index and manuals are mounted as volumes; they are never copied into the Docker image.

## Models

The index was built with `nomic-embed-text`. The configured answer model is `llama3.2`.

After server internet access is available:

```sh
docker compose up -d ollama
docker compose exec ollama ollama pull nomic-embed-text
docker compose exec ollama ollama pull llama3.2
```

Then open **Rig AI Assistant Admin** and use **Index / update** after model setup. The admin page also reports index health and zero-text-chunk manuals.

## Notes

- Manual index documents store relative paths and are matched to the current manuals mount at service startup.
- 64 PDFs contain no extractable text chunks and are not searchable until OCR is added.
- Citations use stable document IDs and short-lived backend tickets; source PDFs are streamed with byte-range support.
- Answers are grounded in manual excerpts. Verify against the cited page before maintenance or safety-critical work.
