# Pixelorama

Create pixel art sprites, multi-layer game assets, and looping frame-by-frame animations in a dark local-first studio—ready to paint immediately with zero sign-in wall.

## What you can do today

- **Draw pixel-perfect art on a multi-layer canvas**: Paint on `16×16`, `24×24`, `32×32`, or `64×64` canvases with `4x–24x` crisp pixelated zoom, toggleable pixel grid, checkerboard transparency, and 50-step Undo/Redo history.
- **Use classic pixel-art tools & symmetry**: Switch between **Pencil** (`1–4px` brush), **Eraser**, **Flood Fill (Bucket)**, **Eyedropper**, **Line (Bresenham)**, and **Rectangle** (outline or filled), with live **Horizontal** and **Vertical Mirror Symmetry** toggles.
- **Animate across layers and frames**: Manage multiple layers (add, duplicate, delete, reorder, toggle visibility, adjust opacity) alongside a cel frame timeline (add, duplicate, delete frames), **Onion Skinning** previous/next frame ghost overlays, and a live looping **Animation Preview** at `2–24 FPS`.
- **Start with three animated projects & curated palettes**: Explore or customize *4-Frame Bouncing Slime*, *Torch Flame Loop*, and *Retro Hero Walk Cycle*, and paint with *PICO-8*, *Endesga 32*, *Game Boy 4-Shade*, *Sweetie 16*, *Pixelorama*, or your own custom swatches.
- **Export PNG, spritesheets & JSON backups**: Export the current frame as a crisp PNG, stitch every animation frame into a horizontal spritesheet PNG, or save and reload full multi-layer project files as JSON.
- **Use Nimi AI on demand**:
  - **Text to 16×16 Pixel Sprite Generator**: Describe a retro game item, prop, or character (for example, *"A glowing emerald mana potion bottle with a cork stopper"*) to generate a structured 16×16 JSON color map and load it straight onto the canvas in one click.
  - **Cohesive Palette & Shading Ramp Generator**: Generate an 8–12 color hue-shifted highlight, midtone, and shadow palette and add it directly to your palette dock.
- **Share sprites with other Nimi Apps**: When connected to Nimi PC, Pixelorama passively exposes read-only project lists and composited frame grids (`io.github.nimiplatform.pixelorama.sprites.v1` with `sprites.list_projects` and `sprites.export_frame_grid`) to authorized partner apps.

## Setup and sign-in

- No account, cloud backend, or Nimi PC connection is required to draw, manage layers and animation frames, preview loops, pick palettes, export PNGs and spritesheets, or save and load JSON projects.
- Connecting to Nimi PC is requested only on demand when you run **AI Sprite & Palette Designer** (`pixel_artist` text generation slot). Model selection is managed in Nimi Center, and cross-app provider permissions are managed in Nimi Home Integrations.

## Data and storage

- All sprite projects, animation frames, layers, and custom palettes are stored locally in your browser's `localStorage` so your artwork remains on your device and works offline.
- No remote server, cloud storage, or analytics service is contacted.
- When you use the AI Sprite & Palette Designer, only the prompt you submit is sent to your selected Nimi Runtime model.

## Limits and help

- Canvas sizes are optimized for pixel art sprites (`16×16`, `24×24`, `32×32`, and `64×64`), and AI sprite generation outputs `16×16` indexed pixel maps that you can refine or scale onto larger canvases.
- Export JSON project files to transfer work across browsers or back up your sprite library.
- Adapted from the MIT-licensed [Pixelorama](https://github.com/Orama-Interactive/Pixelorama) project by Orama Interactive and contributors. Report Nimi adaptation issues at [nimiplatform/Pixelorama](https://github.com/nimiplatform/Pixelorama/issues).
