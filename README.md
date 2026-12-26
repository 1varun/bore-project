# Bore Project — Drilling Rig SCADA & Telemetry Dashboard

A modern, full-stack Docker Compose platform for high-frequency OPC UA drilling rig telemetry, real-time monitoring, well-session management, 3D equipment sensor visualization, GTO PDF ingestion, and long-range historical analytics.

## Overview

Bore replaces legacy third-party SCADA monitoring with a purpose-built web application backed by TimescaleDB, FastAPI, and React:

- **Real-Time Telemetry & Live Dashboards** — Sub-second WebSocket updates (`bore-backend`) driven by PostgreSQL `LISTEN/NOTIFY`, with equipment-level filtering and live gauges/charts.
- **High-Frequency OPC UA Ingestion** — Dedicated `bore-ingestor` service with tiered polling, deadband + heartbeat compression, SQLite WAL overflow spooling, and explicit collector availability tracking.
- **Adaptive Historical Trends & Analytics** — Type-aware M4 downsampling, availability-gated LOCF, time-weighted averages, and state-duration calculations over `1m`, `1h`, and `1d` continuous aggregates.
- **Engineering & Operations Modules** — Well-session tracking, GTO PDF parsing, 3D Sensor Finder (`GLB` equipment models), sequence troubleshooting photos, hydraulics, energy dashboard, and RAG manual assistant.
- **Automated Backups & Migrations** — `bore-db_backup` applies versioned SQL migrations on startup and runs daily `pg_dump` backups.

## Architecture

| Service | Container | Port | Description |
|---|---|---|---|
| **Frontend** | `bore-frontend` | `5173` | React + Vite UI served via nginx (proxies `/api` and `/ws` to backend) |
| **Backend API** | `bore-backend` | `3000` | FastAPI REST + WebSocket server, trend queries, GTO parser, 3D model optimizer |
| **OPC UA Ingestor** | `bore-ingestor` | — | Tiered OPC UA poller, SQLite WAL spool, and batched TimescaleDB writer |
| **TimescaleDB** | `bore-timescaledb` | `5432` | PostgreSQL 16 + TimescaleDB with 1-day compressed chunks & continuous aggregates |
| **DB Backup** | `bore-db_backup` | — | Runs SQL migrations on startup and scheduled `pg_dump` backups |
| **pgAdmin** *(optional)* | `bore-pgadmin` | `5050` | Enabled with `--profile tools` |

## Quick Start

1. **Configure environment variables:**
   ```bash
   cp .env.example .env
   # Edit .env with your POSTGRES_USER, POSTGRES_PASSWORD, OPC_URL, etc.
   ```

2. **Start the stack:**
   ```bash
   docker compose up -d --build
   ```
   Or use the helper script:
   ```bash
   ./start.sh
   ```

3. **Access the dashboard:**
   - **Web UI:** `http://localhost:5173`
   - **API Docs:** `http://localhost:3000/docs`
   - **pgAdmin (optional):** `docker compose --profile tools up -d` → `http://localhost:5050`

## Repository Layout

```text
bore-project/
├── apps/
│   ├── frontend/           # React + Vite dashboard UI
│   ├── 3d_sensor_finder/   # Reference 3D Mud Pump sensor viewer
│   ├── live_hydraulics/    # Hydraulic schemas & reference prototypes
│   └── rag_assist/         # Equipment manual RAG assistant
├── backend/
│   ├── db/                 # Migrations (001..013) and backup scripts
│   ├── src/                # FastAPI server, OPC UA ingestor, writer, trends, IPC
│   └── tests/              # Unit tests (writer, opc_poller, trends, availability)
├── data/
│   ├── ignitiontags.xlsx   # Master rig OPC tag workbook
│   ├── gto/                # GTO PDF storage
│   ├── sequence_photos/    # Equipment sequence troubleshooting photos
│   └── sensor_models/      # Runtime 3D GLB models (ignored in Git)
├── docker-compose.yml
└── start.sh
```

> **Note:** Runtime/local directories (`apps/rag_assist/manuals/`, `data/sensor_models/`, `backups/`) and large binaries (`backend/bin/ffmpeg`, `mud_pump.glb`) are excluded via `.gitignore`.
