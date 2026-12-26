# Mud Pump Sensor Locator

## Run it
Needs internet-free local web server (browsers block file:// loading of models).

    cd mud-pump-sensor-viewer
    python3 -m http.server 8000      # or: npx serve

Open http://localhost:8000

## Folder
- index.html      the app (single file)
- sensors.json    sensor list (edit this, or use Edit mode in the app)
- model/mud_pump.glb   your 3D model
- vendor/         three.js (bundled, works offline)

## sensors.json format
{ "sensors": [ {
    "id": "S-101", "name": "Discharge Pressure Transmitter", "tag": "PT-101",
    "type": "pressure",            // pressure | temperature | vibration | flow | level | speed | position | other
    "unit": "bar", "status": "normal",   // normal | warning | alarm
    "part": "01919550.PRT",        // optional: part highlighted in orange (nearest instance to position)
    "position": [3.99, 0.55, 0.98],// x,y,z in model coordinates
    "description": "..." } ] }

## Placing real sensors
The 8 sensors in sensors.json are DEMO placements on arbitrary parts.
1. Click "Edit / place sensors".
2. Click any point on the model: part number and coordinates are shown.
3. Select a sensor in the list, then "Move ... here"  (or "New sensor here").
4. "Export JSON" and replace sensors.json with the downloaded file.
Edits are also kept in the browser (localStorage) until you press Reset.

## How locating works
- Every sensor is a real 3D pin (stem + ball) standing on the equipment surface. It is depth-tested, so
  walls and parts in front of it hide it, exactly like a physical object. It cannot be clicked while hidden.
- Selecting a sensor highlights its mounting part in orange and flies the camera to a viewpoint with a
  clear line of sight ("Best view"). If you rotate so the pin is behind the body, a red notice appears.
- "See-through mode" fades the body so you can see sensors that are enclosed inside.
- The "_PESO" parts in the CAD export are solid weight envelopes that cover real detail. They are hidden
  by default and ignored for visibility tests (checkbox in the top-right panel brings them back).
