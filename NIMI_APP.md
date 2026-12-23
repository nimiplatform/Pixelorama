# Pixelorama

Create pixel art sprites, multi-layer game assets, tilemaps, and frame-by-frame animations in the full upstream Godot 4.8 Pixelorama studio running locally via single-threaded WebAssembly—ready to paint immediately with zero sign-in wall.

## What you can do today

- **Edit with the complete upstream Pixelorama studio**: Paint on arbitrary canvas sizes with layers, layer groups, tilemap layers, 3D layers, onion skinning, symmetry guides, custom brushes, pixel-perfect mode, shading, gradients, image effects, and full undo/redo history.
- **Open, edit, and round-trip lossless `.pxo` projects**: Open authentic Pixelorama `.pxo` project archives (including bundled upstream example projects such as *Animated Layer Effect* and *Tilemap with Autotiling*), modify layers, timeline frames, and pixels, and export lossless `.pxo` files compatible with upstream desktop Pixelorama.
- **Animate with a full cel timeline**: Add, reorder, duplicate, and time frames across multi-layer cels with animation tags and live looping preview.
- **Work with palettes & standard formats**: Use built-in and custom palettes (`.gpl`, `.pal`, `.json`) and import or export PNG, GIF, APNG, Aseprite, Krita, and spritesheets directly in Pixelorama.
- **Use Nimi AI on demand**: Open the **AI Studio & .pxo** drawer to generate 16×16 pixel sprites or cohesive hue-shifted palettes through the optional `pixel_artist` slot and import them directly into the active Pixelorama project as real layers and project palettes.

## Setup and sign-in

- No account, cloud server, or Nimi PC connection is required to draw, animate, manage palettes, or open and export `.pxo` files.
- Connecting to Nimi PC is requested only on demand when you run the optional **AI Sprite & Palette Designer** (`pixel_artist` text generation slot). Model selection is managed in Nimi Center.

## Data and storage

- Pixelorama runs entirely on your device in WebAssembly. Local editor settings and autosave backups live in browser storage, and you save/export portable `.pxo` and image files directly to your device.
- No analytics, telemetry, or remote backend server is contacted.
- When you invoke the optional AI Sprite & Palette Designer, only your prompt is sent to your selected Nimi Runtime model.

## Limits and help

- Running inside the browser WebAssembly sandbox uses Godot 4.8 single-threaded Web export (`variant/thread_support=false`) for maximum compatibility across Nimi Desktop and Hosted Web without SharedArrayBuffer requirements.
- Export `.pxo` files to back up or transfer projects to upstream desktop Pixelorama.
- Adapted from the MIT-licensed [Pixelorama](https://github.com/Orama-Interactive/Pixelorama) project by Orama Interactive and contributors. Report Nimi adaptation issues at [nimiplatform/Pixelorama](https://github.com/nimiplatform/Pixelorama/issues).
