# The RAG service shares the project's Python 3.11 runtime packages
# (FastAPI, Uvicorn, NumPy) with the backend image. Only the additional
# packages are installed from the vendored wheels, so builds work offline.
FROM bore-backend:latest

WORKDIR /app

COPY wheels/ ./wheels/
USER root
RUN pip install --no-cache-dir --no-index --find-links=/app/wheels \
    PyMuPDF==1.24.14 requests==2.31.0

COPY api.py manual_assistant.py ollama_client.py pdf_server.py README.md requirements.txt ./
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PYTHONPATH=/app
EXPOSE 8000
CMD ["uvicorn", "api:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
