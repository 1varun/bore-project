# Sequence photo library

Optional detail/interlock photos can be added here later; no rebuild or restart is required.

```
sequence_photos/
  ETD/
    SeqBrakeOpCl/
      details/              # optional sequence-detail images (images directly in the sequence folder also work)
      steps/
        1005.jpg            # step-detail photo; filename starts with the step number
        1010.png
      interlocks/
        1005.jpg            # interlock photo for that particular step
```

- **`steps/`** images appear in the sequence's **All step photos** gallery.
- **`interlocks/<step>.jpg`** images appear from the **Interlock** button beside the
  Actual step or Err step value.
- **Sequence details** images appear at the top of the All step photos gallery.
- Filenames must start with the step number (`1005.jpg`, `step-1005.png`, etc.).
- Supported formats: JPG, JPEG, PNG, WEBP, GIF.

Folder names must match the equipment code and sequence key in the tag names.

| Equipment | Sequence folders |
|---|---|
| ADR | `General_SEQ` |
| DWW | `SeqBrakeOpCl`, `SeqOnOff` |
| ETD | `SeqBackTorque`, `SeqBrakeOpCl`, `SeqOnOff` |
| MP1 | `SeqOnOff` |
| MP2 | `SeqOnOff` |
| MP3 | `SeqOnOff` |
| VPH | `SeqAUTO` |

The Sequence Troubleshooting page scans this folder and shows the matching photos
automatically. Tags named `Step_New` are intentionally not shown.
