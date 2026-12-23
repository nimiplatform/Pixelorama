# Release Notes — Pixelorama 1.2.5

- Delivered upstream `Orama-Interactive/Pixelorama` (MIT) compiled with Godot 4.8 single-threaded WebAssembly (`variant/thread_support=false`) for Nimi Managed Web and Hosted Web carriers, supporting lossless `.pxo` project round-trip, multi-layer canvas, cel timeline animation, tilemaps, custom brushes, palettes, and PNG/GIF/APNG/spritesheet export.
- Adopted Nimi App Shell 0.28.0, SDK 0.27.1, and App Tools 0.18.1 with canonical session snapshot lifecycle (`snapshot.revoked` / `snapshot.view`) and an optional on-demand AI Sprite & Palette Designer (`pixel_artist`) that imports generated 16×16 sprites and palettes directly into active `.pxo` projects.
- Versioned Godot Web WASM/JS assets cleanly under `_releases/<version>/` for Hosted Web release compliance and automated Godot 4.8 CI bootstrapping.
