FROM python:3.11-slim@sha256:07d4824036af339fa1b6ef769cc99d9c10a141769538b52b3b597c84f7a7b535

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

COPY requirements.txt .
RUN printf 'openssl_conf = openssl_init\n[openssl_init]\nssl_conf = ssl_sect\n[ssl_sect]\nsystem_default = system_default_sect\n[system_default_sect]\nGroups = X25519:P-256:P-384\n' >/tmp/openssl.cnf \
    && OPENSSL_CONF=/tmp/openssl.cnf pip install --no-cache-dir -r requirements.txt \
    && rm -f /tmp/openssl.cnf \
    && useradd --create-home --uid 10001 appuser \
    && mkdir -p /var/lib/bore/spool /var/lib/bore/gto /var/lib/bore/sensor-models \
    && chown -R appuser:appuser /var/lib/bore

COPY --chown=appuser:appuser src/ ./src/
COPY --chown=appuser:appuser bin/ffmpeg /usr/local/bin/ffmpeg
COPY --chown=appuser:appuser bin/FFMPEG-LICENSE.txt /usr/share/doc/ffmpeg-LICENSE.txt
RUN chmod 755 /usr/local/bin/ffmpeg

USER appuser
EXPOSE 3000

CMD ["sh", "-c", "exec uvicorn src.api:app --host 0.0.0.0 --port ${PORT:-3000}"]
