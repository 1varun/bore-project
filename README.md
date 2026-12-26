# Drilling Rig Dashboard

The drilling rig dashboard is a Docker Compose application for high-frequency OPC UA rig telemetry, well-session management, equipment monitoring, GTO PDF ingestion, and long-range historical trends and analytics.

## Architecture

- **OPC UA Ingestor (`bore-ingestor`)** — `backend/src/ingestor.py`. Dedicated Python process that owns the OPC UA connection, tiered polling (`opc_poller.py`), durable SQLite WAL overflow spool + batch writer (`writer.py`), and explicit collector availability tracking (`availability.py`).
- **API & WebSocket Server (`bore-backend`)** — `backend/src/api.py`. FastAPI server on port `3000` serving REST endpoints, adaptive M4/LOCF trend & analytics queries (`trends.py`), GTO PDF parsing/storage (`gto_parser.py`), and live WebSockets (`live.py`) fed by PostgreSQL `LISTEN/NOTIFY` (`ipc.py`).
- **TimescaleDB (`bore-timescaledb`)** — PostgreSQL 16 + TimescaleDB storing `tag_data` (1-day chunks, per-tag columnstore compression after 1 day), `tag_current`, quality-aware continuous aggregates (`telemetry_1m`, `telemetry_1h`, `telemetry_1d`), `ingestion_availability`, `setup_current`, `setup_change_log`, `wells`, `ingestion_sessions`, `gto`, and auth tables.
- **Migration & Backup (`bore-db_backup`)** — applies SQL migrations in `backend/db/migrations/` on startup, then runs daily `pg_dump` backups to `./backups`.
- **Frontend (`bore-frontend`)** — React + Vite static build served by nginx on port `5173`, proxying `/api` and `/ws` to `bore-backend`.
- **pgAdmin (optional)** — database UI enabled only with the `tools` Compose profile.

### Repository Layout

```text
backend/
├── Dockerfile              # Shared Python 3.11 image for bore-ingestor and bore-backend
├── requirements.txt
├── db/
│   ├── backup.sh
│   ├── backup-entrypoint.sh
│   └── migrations/         # Versioned SQL migrations (001 .. 013) + migrate.sh
├── src/
│   ├── api.py              # FastAPI REST + WebSocket server (uvicorn src.api:app)
│   ├── ingestor.py         # Standalone OPC UA ingestor (python -m src.ingestor)
│   ├── opc_poller.py       # TieredPoller & IngestionManager
│   ├── writer.py           # Batched TimescaleDB writer + SQLite WAL spool + Tier 3 upsert
│   ├── availability.py     # ingestion_availability intervals & crash-gap recovery
│   ├── trends.py           # Adaptive M4 trends, gated LOCF, time-weighted & state stats
│   ├── gto_parser.py       # GTO PDF validation, storage, and field extraction
│   ├── sensor_locator.py   # GLB optimiser for the 3D Sensor Finder equipment models
│   ├── ipc.py              # Chunked PostgreSQL LISTEN/NOTIFY live & control bridge
│   ├── live.py             # Bounded per-client WebSocket hub with equipment filtering
│   ├── tag_sync.py         # Shared DB pool retry & Excel workbook validation/upsert
│   ├── jsonutil.py         # Sanitization (NUL strip, non-finite floats, compact storage)
│   └── config.py           # Environment-driven Settings
└── tests/                  # Unit tests (writer, opc_poller, trends, gto/ipc, availability)
data/
├── ignitiontags.xlsx       # Master rig OPC tag workbook
└── sensor_models/          # Optimised uploaded GLB equipment models (runtime data)
apps/
├── 3d_sensor_finder/       # Reference Mud Pump viewer; the dashboard now has its own 3D Sensor Finder under Engineering
├── frontend/               # React + Vite dashboard UI
├── live_hydraulics/        # Hydraulic schemas, reference PDFs, and original prototype
└── rag_assist/             # Equipment manual RAG prototype
```

---

## Fetching & Understanding Trends and Analytics

Because the rig exposes ~3,700+ active OPC tags across three tiers, raw telemetry is stored using **change/deadband compression + proof-of-life heartbeats**, while collector outages are recorded separately in `ingestion_availability`. Always use the type-aware endpoints below for charts and calculations instead of running raw `AVG(value)` over `tag_data`.

### 1. How Data Is Stored (Unchanged vs. Unreachable)

| Tag Tier / Frequency | Deadband Rule | Proof-of-Life Heartbeat | What Empty Intervals Mean |
|---|---|---|---|
| **Tier 1 (`high`, 1s)** | `numeric`: >0.5% (`TIER1_DEADBAND_PCT`) unless an `absolute_deadband` overrides it<br>`boolean`/`discrete`/`text`: any change | Every **5 min** (`TIER1_HEARTBEAT_MINUTES=5`) | Steady/unchanged while `ingestion_availability = 'connected'` |
| **Tier 2 (`low`, 10s)** | `numeric`: >1.0% (`DEADBAND_PCT`) unless an `absolute_deadband` overrides it<br>`boolean`/`discrete`/`text`: any change | Every **15 min** (`HEARTBEAT_MINUTES=15`) | Steady/unchanged while `ingestion_availability = 'connected'` |
| **Tier 3 (`minimum`, 3600s)** | Global setup values in `setup_current` & `setup_change_log` (not in `tag_data`) | Optional (`TIER3_HEARTBEAT_MINUTES=0`) | Unchanged unless logged in `setup_change_log` |

- **Storage optimization:** Lossless numeric values store `value DOUBLE PRECISION` with `value_json = NULL` (readers reconstruct JSON via `COALESCE(value_json, to_jsonb(value))`). `tag_data` uses 1-day chunks compressed per `tag_name` (`compress_orderby = 'time DESC'`) after 1 day.
- **Per-tag absolute deadband:** add an optional `absolute_deadband` column to the `Tags` sheet in `data/ignitiontags.xlsx`. The value is a finite, non-negative number in the tag's engineering unit; when present it replaces the tier percentage rule for that tag. Blank/absent keeps the normal percentage deadband. Current absolute deadbands: `DRI_Tracking_ActualBitDepth` and `DRI_Tracking_TotalBitDepth` = `0.1` m; `DRI_Weight_WeightOnHookSmooth` = `0.5` Ton; `DRI_Weight_WeightOnBitSmooth` = `0.1` Ton; `DRI_SPP_ActPressure` = `0.5` Bar; `DWW_HookPos_ActTopDriveTipPos` = `1.0` mm.
- **Tier 3 setup ingestion:** setup tags stay on the light **hourly poll** (no OPC UA subscriptions). Changed setup batches are written first to the durable `setup_spool.db` FIFO on the spool volume, then a background writer drains them to `setup_current`/`setup_change_log`; a database outage does not block the poller and queued batches replay with their original timestamps. OPC disconnects and bad-quality reads no longer write the synthetic string `"Unreachable"` as a setup value: the last known value is retained, `ingestion_availability` carries outage state, and `/api/setup/current` returns the current `availability_state`. Legacy `Unreachable` rows from before this change remain filterable for compatibility.
- **Bad OPC tag quality (`quality_code & 0x80000000 != 0`):** Tier 1/2 rows store `value = NULL` + the exact `quality_code` so faulty sensor values (`-9999`, stale `0`) never pollute rollups. Bad-quality heartbeats continue at the 5m/15m cadence so rollups record `bad_count > 0`.
- **Collector/OPC outages (`ingestion_availability`):** Explicitly tracks `'connected'`, `'opc_disconnected'`, and `'ingestor_offline'` intervals with a 30s lease (`AVAILABILITY_LEASE_SECONDS`). If power is lost or the container crashes, the next startup closes the prior interval at `last_seen_at` and marks the downtime as `'ingestor_offline'`.
- **Quality-aware rollups (`telemetry_1m`, `telemetry_1h`, `telemetry_1d`):** Compute `avg_value`, `min_value`, `max_value`, `first_value`, `last_value`, and `last_value_json` **only over Good-quality rows**, while tracking `good_count`, `bad_count`, and `last_quality_code`.

### 2. Fetching Trend Charts: `GET /api/history/trends`

Use **`/api/history/trends`** for all dashboard trend charts (short or multi-month ranges).

- **Query params:**
  - `start_time`, `end_time` (ISO-8601 UTC; optional if `well_id` or `session_id` is passed)
  - `tags` (comma-separated tag names) **or** `equipment` / `tag_type` (e.g., `equipment=ETD` or `equipment=VPH`)
  - `well_id` / `session_id` (filters to the well's time windows)
  - `max_points` (default `1200`, range `50–5000` target points per tag)
  - `mode`: `auto` (default, uses M4 for numeric), `m4`, `avg`, `minmax`, or `raw`
  - `fill_gaps`: `true` (default) carries Good values forward via gated LOCF and emits gap markers during outages; `false` returns only observed buckets/transitions.
- **Automatic resolution selection:**
  - `<= 1 hour`: raw `tag_data` (or raw M4 buckets if span > `max_points`)
  - `<= 3 days`: `telemetry_1m`
  - `<= 90 days`: `telemetry_1h`
  - `> 90 days`: `telemetry_1d`
- **Pre-window anchor + gated LOCF (`status` field):**
  1. Looks up the latest sample **before `start_time`** (`time < start_time`) so steady tags start at `start_time` with their true value instead of looking blank.
  2. Each point includes a `status` field:
     - `"good"` — actual observation(s) in that bucket/timestamp.
     - `"held"` — no new change needed; carried forward from the last Good value while OPC was connected.
     - `"bad_quality"` — `value` is `null`; the tag had Bad OPC quality.
     - `"unreachable"` — `value` is `null`; OPC UA was disconnected or the ingestor was offline (`availability_state`: `"opc_disconnected"` or `"ingestor_offline"`).
  3. **Frontend plotting rule:**
     - Plot `numeric` (`Float4`) tags as line charts and **break the line whenever `value === null`** (`status` is `"unreachable"` or `"bad_quality"`). In M4 mode, each bucket emits up to 4 deduplicated points (`first`, `min`, `max`, `last`) so pressure/torque spikes are never smoothed away.
     - Plot `boolean` and `discrete` (`Int2`/`Int4` state codes) and `text` tags as **step lines (`step-after`)**, breaking the line when `value === null`. Never interpolate or average state codes.

### 3. Running Calculations & KPIs: `GET /api/history/stats`

Never compute plain `AVG(value)` over deadband-compressed rows—bursts of activity have many rows while steady periods have few, which skews unweighted averages. Instead, call **`GET /api/history/stats`**:

- **Query params:** `start_time`, `end_time`, `tags` (or `equipment`), optional `well_id` / `session_id`.
- **What it returns per tag (using pre-window anchor + availability-gated LOCF):**
  - **All tags:** `total_seconds`, `good_seconds`, `bad_quality_seconds`, `unreachable_seconds`, `unknown_seconds`, `coverage_pct`, `sample_count`.
  - **`numeric` tags:** `time_weighted_avg` ($\sum v_i \Delta t_i / \sum \Delta t_{\text{good}}$), `min`, `max`, `first`, `last`.
  - **`boolean`, `discrete`, and `text` tags:** `state_durations` (sorted array of `{value, seconds, hours, pct_of_good, pct_of_total}`), `transition_count`, and `last_value`. Use this directly for pump run-hours, top-drive operating mode durations, and alarm time-in-state.

### 4. Raw Export & Availability Timeline

- **`GET /api/history`** — raw `tag_data` rows with `well_id`/`session_id` filtering and **keyset cursor pagination** (`cursor_time` + `cursor_tag` returned in `next_cursor`, avoiding slow deep `OFFSET` scans during CSV exports).
- **`GET /api/history/aggregated`** — legacy type-aware continuous-aggregate endpoint (`1m`/`1h`/`1d`) retained for API compatibility; the dashboard now uses `/api/history/trends` and `/api/history/stats` exclusively. It supports `well_id`/`session_id` filtering and `has_more`.
- **`GET /api/ingestion/availability`** — returns raw `ingestion_availability` intervals and `{total_seconds, connected_seconds, offline_seconds, uptime_pct}` for any `[start_time, end_time]`.

---

## Project Server Health

**System → Project Server Health** merges the old Project Server Status and System Health pages. It shows host/server metrics from the authenticated `GET /api/server/status` endpoint alongside the `/api/health` service checks, polling metrics, and ingestion status. The redundant Server details, Host resources, and old System Health links are removed.

It reports:
- CPU usage sample, core count, load average
- Memory used/available/cache/buffers
- Root filesystem usage and inode usage
- Network interfaces and RX/TX traffic/rates
- Server uptime, boot time, kernel, architecture, CPU model, runtime and addresses
- PostgreSQL/TimescaleDB version, size, uptime, connection counts, long-running queries, and largest tables
- API process PID, memory, threads and uptime
- API, database, OPC ingestion, DB writer, WebSocket and overall health status

The page auto-refreshes server metrics every 15 seconds and has a manual Refresh button. It keeps the server summary cards, Service health, Database and API process panels, plus the merged Polling metrics and Ingestion status data.


## Camera Feed

The **Monitoring → Camera Feed** page shows an auto-refreshing wall of the eight internal rig cameras. Camera credentials are read only by the backend from `CAMERA_USERNAME` / `CAMERA_PASSWORD` in `.env`; they are never sent to the browser.

- `GET /api/cameras` — authenticated camera metadata (name, IP, id).
- `GET /api/cameras/{camera_id}/snapshot` — authenticated, server-side Digest/Basic-authenticated JPEG snapshot proxy with a short cache.
- The UI polls snapshots every 2 seconds via authenticated blob requests and shows per-camera Live / Offline status.


## Trends parameter mapping and presets

The Parameters Trends selector is driven by PostgreSQL rather than a hard-coded frontend list.

- `trend_parameters` — one editable row per Tier 1 / Tier 2 parameter:
  - `parameter_key` is the stable frontend key used by saved presets (`spp`, `wob`, etc.).
  - `tag_name` is the actual OPC tag.
  - `display_name`, `description`, `equipment`, `unit`, `tier`, `is_critical`, `sort_order`, `is_active` control the picker and critical-parameter group.
  - `default_track` / `default_slot` (1–3) seed the initial nine trend slots.
- `trend_presets` — saved trend layouts:
  - `preset_key`, `label`, `tracks` (JSON array of 3 arrays of `parameter_key`s), `sort_order`, `is_active`.
  - Seeded presets: `drilling`, `tripping`, `casing`, `engines`, `custom`.
- `GET /api/trends/parameters` — authenticated read-only catalogue for the Trends UI.
- `PUT /api/trends/presets/{preset_key}` — admin/operator; saves a 3×3 layout of `parameter_key`s back to a preset. The Trends page exposes this as **Save preset** after selecting and editing a preset.

The mapping was seeded from active `opc_tags` plus the current critical-parameter definitions. Rows omitted at seed time because no active matching tag existed: `deltaSpp`, `pump3`. Edit the two tables directly to change mappings or presets later, then refresh the Trends page.


## Well Time-Window Association & GTO PDFs

OPC ingestion runs continuously regardless of whether a well session is active. Wells are associated via non-overlapping time windows on `ingestion_sessions`—no bulk updates are ever run on compressed `tag_data` chunks:

- `POST /api/wells/start` — starts a running session (supports `existing_well_id` to add a new session to an existing well, and optional `started_at` to include data already collected before clicking Start).
- `POST /api/wells/end` — ends the active session (optional `ended_at`).
- `POST /api/wells/associate` — retroactively links a historical `[started_at, ended_at]` range to a new or existing well.
- `PATCH /api/sessions/{session_id}` / `DELETE /api/sessions/{session_id}` — adjusts or deletes session time windows.
- `POST /api/wells/{well_id}/gto/upload` — uploads a GTO PDF (50 MB max), extracts text and structured GTO fields (`well_name`, `well_id`, `wellbore_name`, `operator`, `field`, `location`, `spud_date`, `planned_td_md`, `planned_td_tvd`, `water_depth`, `kb_elevation`, `mud_type`, `mud_weight`, `casing_summary`), and stores the PDF as `data/gto/<well-name>.pdf` (name collisions get `_1`, `_2`, …) and stores parsed values in the database. Only the extracted `location` is applied to the well; all parsed fields remain available in GTO metadata. The Well Session page accepts an optional GTO PDF when starting a well and also offers an upload control for the active well; only PDF files are accepted.
- `POST /api/gto/{gto_id}/apply-to-well` / `GET /api/gto/{gto_id}/pdf` — applies the stored GTO location/metadata to a well or downloads the original PDF.

## Live Hydraulics Digital Twin

The original `apps/live_hydraulics` prototype is integrated into the main frontend as **Operations → Live Hydraulics**:

- The UI is now bundled from `apps/frontend/src/hydraulics/` and uses the existing authenticated WebSocket (`useLiveData`) rather than opening its own socket.
- Live mode is read-only. The simulation toggle remains in the view for training/demo use; valve toggles and scenarios are disabled when live values are selected.
- Schematic inputs are mapped to real OPC tags in `apps/frontend/src/hydraulics/tagBindings.js`. The current manifest maps **160 of 161** inputs; 1 (`CATWALK.PS.SF156AZ`) is explicitly unmapped because the user marked it unknown because the current OPC tags are missing or type-incompatible. The inspector list now shows the live OPC tag name for every entry, and the search box matches those names too.
- Confirmed metadata/polarity corrections are applied for `SP400` (Filter-OK switch, inverted for the schematic's CLOGGED state), `Y433A/B` (mud bucket open/close), `Y151A/B` (skate backward/forward), `SL1T` (low oil level switch) and `SP11TB` (link rotation locked). The equipment-wise audit is in [`apps/live_hydraulics/hydraulics_tag_audit.csv`](apps/live_hydraulics/hydraulics_tag_audit.csv); 9 flagged items remain to be confirmed against the PLC.
- The hydraulics view uses its own scoped compiled Tailwind stylesheet (`hydraulics.css`), so it cannot change the main dashboard styles. Regenerate it with `npm run build:hydraulics-css` after changing hydraulics classes.
- The original `apps/live_hydraulics` folder remains as the source for drawings/PDFs and the standalone prototype; the integrated copy is the production UI.

## 3D Sensor Finder

**Engineering → 3D Sensor Finder** (first item in Engineering) shows uploaded equipment models in 3D and helps users locate installed sensors quickly.

### Admin workflow (role `admin`)

Editing in the 3D Sensor Finder and the Rig AI Assistant Admin page is restricted to the administrator account `varun`. Other administrators can view the Sensor Finder in read-only mode but cannot upload/delete models, place/edit/delete sensors, or open the Rig AI Assistant Admin page.

1. Choose **Add equipment model**, select a self-contained `.glb` file (up to 160 MB) and give the equipment a name. The backend validates/prepares it for web viewing and stores it under `data/sensor_models/`. The preparer preserves triangle geometry **and CAD line/edge primitives**, normals and texture-free material factors so the original equipment detail and colours stay visible; only non-display metadata is removed. A pre-compressed `.glb.gz` sidecar is stored for fast downloads. Multiple equipment models appear as tabs.
2. Select the equipment, choose **Place new sensor**, and click the point on the 3D surface where the sensor is installed. Enter the sensor name, unique tag/ID and optional location notes, then **Save sensor location**.
3. Each sensor has a trash icon in the list; delete it directly from the dashboard after confirming. Use **Delete model** in the viewer header to permanently remove an equipment model together with its GLB file and every sensor marked on it. Mutations are admin-only in both the UI and API.
4. The catalogue and sensor positions are persisted in PostgreSQL (`equipment_models` and `sensor_locations`), so every signed-in user sees the same data.
5. **Queued tags:** migration `028_sensor_locator_queue_3ddiag_tags.sql` queues all `opc_tags` with `type=ToHMI_3dDiag` as unplaced sensors. Mapping: AVPH→VPH, PCT→PCT, Catwalk→CWK, Mud Pump→MP1, Top Drive→ETD, Drawworks→DWW. Existing equipment was backfilled and new uploads are queued automatically by a database trigger. Unplaced rows show an **UNPLACED** badge and a dedicated **Place** button; clicking Place arms placement, then click the 3D surface, check the prefilled name/tag/notes and save. Non-admin users only see sensors after they are placed.

### User workflow (operator / viewer)

- Choose the equipment tab, then use the searchable **Sensors** list (name, tag/ID or notes). The list has its own scrollbar and stays inside the height of the 3D viewing panel when there are more sensors than fit. Use **Hide sensors / Show sensors** in the viewer title bar to collapse the list for a wider 3D view or reopen it. Click a sensor to move the camera to a clear view of its installed location; the selected sensor is highlighted in cyan and a text label with its tag and name is attached to the pin. The label hides when its pin is outside the view or occluded by equipment. Clicking the selected sensor again clears the selection. A tiny footer below the viewer notes that right-click + drag pans, scrolling zooms, and left-click + drag rotates.
- Sensor markers are real depth-tested 3D stem-and-ball pins on the equipment surface. Equipment walls in front hide them, and a hidden pin cannot be clicked.
- The viewer HUD includes **See-through mode** with an opacity slider, **Show all sensor pins** (on by default), **Show Body Envelope** (on by default), **Best view**, and **Reset view**.
- The loading overlay shows a progress bar and percentage while the model downloads, then a preparing step while the GLB is parsed.
- `_PESO` weight-envelope parts (**Body Envelope**) are shown by default when their CAD names are present, and can be hidden from the HUD.
- A subtle horizontal criss-cross grid at the equipment base marks the ground plane and helps orientation.

GLB requirements: uncompressed glTF 2.0 geometry (Draco/meshopt, GPU instancing, sparse accessors and external buffers are rejected with an explanatory error). Export from CAD/Blender as a self-contained `.glb`.

API: `GET /api/sensor-locator/catalog` (signed in); `POST /api/sensor-locator/models` and `PATCH/DELETE /api/sensor-locator/models/{id}` (admin); `GET /api/sensor-locator/models/{id}/file` (signed in); `POST /api/sensor-locator/models/{id}/sensors` and `PATCH/DELETE /api/sensor-locator/sensors/{id}` (admin). Optimised files live under `SENSOR_MODELS_DIR` (compose: `/var/lib/bore/sensor-models`; default: `/tmp/bore-sensor-models`).

## Equipment Status, Setup Tracking & Well Windows

- `GET /api/equipment/status` — per-equipment health summary (`VPH`, `ETD`, `PCT`, `CWK`, `DWW`, `MP1`–`MP3`, etc.) with active/reporting/good/bad/unreachable/stale tag counts and `status` (`ok`, `degraded`, `stale`, `unknown`).
- `GET /api/equipment/{equipment}/tags` — returns all active tags and latest values (from `tag_current` + `setup_current`) for one equipment group.
- `GET /api/public/settings` — public dashboard settings (currently `dashboard_title`).
- `PUT /api/admin/settings/dashboard-title` — **admin-only**; updates the dashboard title shown in the header, sidebar footer, and browser tab. The Profile & Access page includes the admin editor.

- `GET /api/setup/latest-changes` — latest actual setup-value changes.
- `GET /api/setup/equipment` — equipment names from `opc_tags` with setup-tag counts.
- `GET /api/setup/equipment/{equipment}/tags` — setup tags for an equipment unit with their last three recorded values.
- `GET /api/setup/current` — current global Tier 3 setup parameters (filterable by `equipment`, `tag_type`, `search`, `only_unreachable`) plus the live `availability_state`. Use `?summary=true` for a lightweight availability/latest-observation response; the Setup Data Tracker page displays this status. New data no longer writes synthetic `Unreachable` values.
- `GET /api/setup-history` — setup change audit log with `opc_tags` metadata, well-window filtering, and `exclude_unreachable=true`.
- `GET /api/tags` & `GET /api/tags/configured` — fast tag discovery backed by `tag_current` (never scans `tag_data`).
- **Scoped WebSockets:** `/ws?token=...&equipment=VPH,ETD` and `/ws/public?equipment=VPH` filter initial snapshots (`tag_current` + `setup_current`) and live broadcasts to only the requested equipment tags.

---

## Quick Start & Operations

```sh
cp -n .env.example .env
# Edit .env and set unique database passwords + OPC_URL
./start.sh
```

- Dashboard UI: `http://localhost:5173` (or `http://<host-LAN-IP>:5173`)
- API & Health: `http://localhost:3000/api/health`
- **Applying new SQL migrations:** `docker compose restart db_backup` (a plain `docker compose up -d` does not rerun `db_backup` if it is already running).
- **Running backend unit tests:**
  ```sh
  docker run --rm -v "$PWD/backend:/app" bore-backend python -m unittest discover -s tests -v
  ```

### Storage retention and compression

- **Raw `tag_data`:** compressed after chunks close (1-day policy from migration 011), retained for **180 days**.
- **`telemetry_1m`:** columnstore-compressed after 7 days, retained for **2 years**.
- **`telemetry_1h`:** columnstore-compressed after 30 days, retained for **5 years**.
- **`telemetry_1d`:** columnstore-compressed after 90 days, retained for **10 years**.

Raw retention is deliberately longer than the 90-day `telemetry_1d` refresh lookback so refresh/sweep jobs still have raw source data. The rollup sweep is bounded to the oldest retained raw chunk: TimescaleDB would otherwise delete older materialized rollup rows after raw retention drops their source chunks. All compression and retention jobs are TimescaleDB background jobs; no extra disk is required. To change a window, replace the relevant policy (for example `SELECT remove_retention_policy('telemetry_1m'); SELECT add_retention_policy('telemetry_1m', INTERVAL '1 year');`) before old data reaches the threshold.

### Backup & Restore

PostgreSQL dumps are written at startup and every 24h to `./backups` (retained for `BACKUP_RETENTION_DAYS`, default `14`):

```sh
docker compose exec timescaledb createdb -U postgres boredb_restore
docker compose exec timescaledb psql -v ON_ERROR_STOP=1 -U postgres -d boredb_restore -c "CREATE EXTENSION IF NOT EXISTS timescaledb;"
docker compose exec timescaledb psql -v ON_ERROR_STOP=1 -U postgres -d boredb_restore -c "SELECT timescaledb_pre_restore();"
docker compose exec -T timescaledb pg_restore --exit-on-error --no-owner --no-acl -U postgres -d boredb_restore < backups/boredb-YYYYMMDDTHHMMSSZ.dump
docker compose exec timescaledb psql -v ON_ERROR_STOP=1 -U postgres -d boredb_restore -c "SELECT timescaledb_post_restore();"
```

---

## Configuration Reference

| Variable | Purpose | Default |
|---|---|---|
| `OPC_URL` | OPC UA server endpoint | — (required) |
| `TIER1_INTERVAL`, `TIER2_INTERVAL`, `TIER3_INTERVAL` | Poll intervals in seconds | `1`, `10`, `3600` |
| `TIER1_HEARTBEAT_MINUTES`, `HEARTBEAT_MINUTES` | Tier 1 / Tier 2 proof-of-life heartbeat (min) | `5`, `15` |
| `TIER1_DEADBAND_PCT`, `DEADBAND_PCT`, `TIER3_DEADBAND_PCT` | Numeric change thresholds | `0.005`, `0.01`, `0` |
| `TIER3_HEARTBEAT_MINUTES` | Optional Tier 3 heartbeat (min) | `0` |
| `AVAILABILITY_LEASE_SECONDS` | Ingestor availability lease & status period (s) | `30` |
| `POLL_METRICS_INTERVAL` | Poll metrics reporting period (s) | `60` |
| `SESSION_RECONCILE_INTERVAL` | Tag/OPC wait period when no tags exist (s) | `10` |
| `DB_RETRY_DELAY`, `OPC_RETRY_DELAY` | Retry backoff (s) | `5`, `10` |
| `WRITER_QUEUE_SIZE`, `WRITER_BATCH_ROWS` | In-memory queue limit / DB batch row size | `2000`, `5000` |
| `SPOOL_DIR`, `SPOOL_MAX_MB` | Durable SQLite WAL overflow spool path & max MB | `/var/lib/bore/spool`, `1024` |
| `GTO_DIR` | Stored GTO PDF directory | `/var/lib/bore/gto` |
| `WEBSOCKET_QUEUE_SIZE` | Per-client WebSocket queue limit | `200` |
| `SHUTDOWN_TIMEOUT_SECONDS` | Graceful drain timeout (s) | `60` |
| `EMBEDDED_INGESTION` | Run OPC ingestion inside API process (dev only) | `false` |
| `CORS_ALLOW_ORIGINS` | Comma-separated allowed origins (empty = same-origin) | — |
