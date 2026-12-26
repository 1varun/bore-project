# Bore.Project frontend

React + Vite operations console built from the RigPulse Stitch design.

## Pages

- **Overview** (`src/components/OverviewPage.jsx`) — live KPI ribbon, parameter trend preview, recent setup changes, service health, live telemetry monitor, and today's live summary.
- **Parameters Trends** (`src/components/TrendsPage.jsx`) — authenticated strip charts over API history, 3 x 3 selectable parameters, and 12 live stat boxes.
- **Setup Change Log** (`src/components/SetupChangeLogPage.jsx`) — authenticated Tier 3 audit table with filters, search, and change inspector.
- **Live Hydraulics** (`src/components/HydraulicsPage.jsx`) — read-only digital-twin schematics for the PCT100, Catwalk, Top Drive, Rotary Table and AVPH. Live values come from the existing authenticated WebSocket; the simulation toggle remains available inside the view. The tag list displays each schematic tag together with its mapped live OPC tag name, and search matches both.
- **Well Session**, **System Health**, **Profile** — existing backend functionality restyled in the same design system.

The rig channel mapping lives in `src/lib/rigTags.js` and uses the real tag names from
`data/ignitiontags.xlsx`.

## Styling

The Stitch design system is compiled into `src/index.css` with Tailwind CSS 3.4.
The source is `src/index.tailwind.css`, and the Saira / Geist / Material Symbols fonts
are self-hosted under `src/assets/fonts` so the console works without internet access.

Because the rig host may not have npm registry access, the compiled CSS is checked in.
If you later add new main-dashboard Tailwind classes, regenerate `src/index.css`:

```sh
npx tailwindcss@3.4.17 -c tailwind.config.cjs -i src/index.tailwind.css -o src/index.css --minify
```

The hydraulics view has its own **scoped** utility stylesheet so its Tailwind classes (slate/cyan
palette, `rounded-md`, responsive sizes) cannot alter the main dashboard's compiled classes.
Its source is `src/hydraulics/hydraulics.tailwind.css`, config is `tailwind.hydraulics.config.cjs`,
and the checked-in output is `src/hydraulics/hydraulics.css`. Regenerate it after changing
hydraulics classes with:

```sh
npm run build:hydraulics-css
```

## Commands

```sh
npm run dev
npm test
npm run build
```
