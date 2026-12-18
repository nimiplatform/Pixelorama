# Pixelorama (Nimi App Adaptation)

Local-first pixel art and sprite animation studio adapted from [Orama-Interactive/Pixelorama](https://github.com/Orama-Interactive/Pixelorama) (MIT License, upstream baseline commit `c2bf45c`) for Nimi `managed-web` and `web` carriers.

## Upstream Attribution & License

- **Upstream project**: [Pixelorama](https://github.com/Orama-Interactive/Pixelorama) by Orama Interactive and contributors
- **Baseline commit**: `c2bf45c` (`v1.2.5-rc1`)
- **License**: [MIT License](./LICENSE) (preserved verbatim from upstream)

Heavy Godot Engine `.gd`/`.tscn`/localization native files were pruned so this Nimi App builds cleanly as a lightweight Vite + React + TypeScript pixel art studio well under 64 MiB while preserving Pixelorama's iconic dark studio workspace, icon, palette aesthetics, and multi-layer cel animation workflow.

## Key Features

- **Pixel-Perfect HTML5 Canvas Engine**: `16×16`, `24×24`, `32×32`, and `64×64` canvases, `4x–24x` crisp pixelated zoom, grid overlay, checkerboard transparency, 50-step Undo/Redo history.
- **Complete Pixel Toolbox**: Pencil (`1–4px`), Eraser, Flood Fill (Bucket), Eyedropper, Bresenham Line, Rectangle (outline/filled), and Horizontal / Vertical Mirror Symmetry.
- **Multi-Layer & Multi-Frame Animation**: Layer stack (add, duplicate, delete, visibility, opacity, reorder), Frame cel timeline (add, duplicate, delete), Onion Skinning (prev/next ghost frames), and live looping preview (`2–24 FPS`).
- **Palettes & Exports**: Built-in *PICO-8*, *Endesga 32*, *Game Boy 4-Shade*, *Sweetie 16*, and *Pixelorama* palettes + custom swatches; Export Frame PNG, Export Horizontal Spritesheet PNG, and JSON project save/load persisted in `localStorage`.
- **On-Demand Nimi AI (`pixel_artist`)**: Text → 16×16 Pixel Sprite Generator and Cohesive 8–12 Color Shading Palette Generator via `@nimiplatform/app-shell` on demand (`<nimi-model-pill slot-id="pixel_artist">` mounted only inside the AI drawer).
- **Cross-App Integration (`integration.provide`)**: Read-only `io.github.nimiplatform.pixelorama.sprites.v1` provider with `sprites.list_projects` and `sprites.export_frame_grid`.

## Development

```bash
pnpm install
pnpm run dev:web       # Vite dev server on http://127.0.0.1:4476
pnpm run typecheck     # tsc --noEmit
pnpm run test:app      # Vitest unit tests
pnpm run build         # managed-web desktop-universal renderer build
pnpm run build:web     # web carrier build
pnpm exec nimi-app sync
pnpm exec nimi-app check --json
pnpm exec nimi-app pack --target desktop-universal --json
```
