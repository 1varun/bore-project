#!/usr/bin/env bash
set -eu

cd "$(dirname "$0")"

if [ "$#" -gt 0 ]; then
  echo "Usage: ./start.sh" >&2
  exit 2
fi

if [ ! -f .env ]; then
  echo "Missing .env. Copy .env.example to .env and set the database passwords first." >&2
  exit 1
fi

docker compose up -d --build
echo "Started. Open http://localhost:5173 (LAN: http://<host-IP>:5173)"
