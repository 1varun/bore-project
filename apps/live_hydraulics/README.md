> **Integrated in the main dashboard:** the production UI now lives in
> `apps/frontend/src/hydraulics/` and is available under **Operations → Live Hydraulics**.
> It uses the existing authenticated OPC WebSocket and maps schematic inputs through
> `apps/frontend/src/hydraulics/tagBindings.js`. This folder remains the source for the
> reference drawings and standalone prototype.

# Live Hydraulics Digital Twin

Interactive digital hydraulic diagrams for drilling equipment, based on the reference drawings in `hydarulic_diagrams/`.

## Diagram status

| Equipment | Status |
| --- | --- |
| Iron Roughneck PCT100 | Complete and confirmed correct |
| Power Catwalk APC200 | Complete and confirmed correct |
| Top Drive ETD550 | Complete (Hydraulic Services 50011477) |
| Rotary Table | Complete (Hydraulic Diagram 50011453) |
| AVPH | Complete (Hydraulic Plant 50011436 & Winch Disk Brake 50011480) |

All five equipment diagrams are now built against their reference drawings in `hydarulic_diagrams/`.

## AVPH simulation notes

- The winch brake simulation requires both Y65 and Y66 for an automatic release command, confirms release with SP65 and SP66, and inhibits release when SP70 or SP71 trips. This relationship is inferred from the drawing and must be verified against the vendor/PLC behavior before operational use.
- The AVPH plant exchanger fan starts at 70°C and stops at 60°C; the high-temperature indication starts at 80°C.

## Next steps

1. Validate live OPC UA tag bindings against the target PLC/OPC server when connected.

## Run locally

From the project root, run:

```powershell
python run_frontend.py
```

Then open `http://127.0.0.1:8080`.
