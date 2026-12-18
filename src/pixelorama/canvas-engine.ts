import type {
  BrushSize,
  CanvasSize,
  HistoryStack,
  PixelFrame,
  PixelLayer,
  Point,
  SpriteProject,
  SymmetryState,
} from './types';

export const CANVAS_SIZES: readonly CanvasSize[] = Object.freeze([16, 24, 32, 64]);
export const MAX_UNDO_STEPS = 50;
export const MIN_ZOOM = 4;
export const MAX_ZOOM = 24;
export const MIN_FPS = 2;
export const MAX_FPS = 24;

let idCounter = 0;

export function createId(prefix: string): string {
  idCounter += 1;
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}_${Date.now().toString(36)}_${idCounter.toString(36)}_${rand}`;
}

export function normalizeHexColor(input: string): string | null {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed || trimmed === 'transparent' || trimmed === 'none') return '';
  const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
  if (/^#[0-9a-f]{6}$/.test(withHash)) {
    return withHash;
  }
  if (/^#[0-9a-f]{3}$/.test(withHash)) {
    const [, r, g, b] = withHash;
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  if (/^#[0-9a-f]{8}$/.test(withHash)) {
    const alpha = parseInt(withHash.slice(7, 9), 16);
    if (alpha === 0) return '';
    return withHash.slice(0, 7);
  }
  return null;
}

export function hexToRgba(hex: string): [number, number, number, number] {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return [0, 0, 0, 0];
  const r = parseInt(normalized.slice(1, 3), 16);
  const g = parseInt(normalized.slice(3, 5), 16);
  const b = parseInt(normalized.slice(5, 7), 16);
  return [r, g, b, 255];
}

export function rgbaToHex(r: number, g: number, b: number, a = 255): string {
  if (a <= 0) return '';
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const hex = (v: number) => clamp(v).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

export function createEmptyGrid(width: number, height: number): string[] {
  return new Array<string>(width * height).fill('');
}

export function cloneGrid(grid: readonly string[]): string[] {
  return [...grid];
}

export function isInBounds(x: number, y: number, width: number, height: number): boolean {
  return x >= 0 && y >= 0 && x < width && y < height;
}

export function pixelIndex(x: number, y: number, width: number): number {
  return y * width + x;
}

/**
 * Computes deduplicated symmetry points for a single canvas coordinate.
 */
export function getSymmetryPoints(
  x: number,
  y: number,
  width: number,
  height: number,
  symmetry: SymmetryState,
): Point[] {
  const candidates: Point[] = [{ x, y }];
  const mx = width - 1 - x;
  const my = height - 1 - y;

  if (symmetry.horizontal) {
    candidates.push({ x: mx, y });
  }
  if (symmetry.vertical) {
    candidates.push({ x, y: my });
  }
  if (symmetry.horizontal && symmetry.vertical) {
    candidates.push({ x: mx, y: my });
  }

  const seen = new Set<string>();
  const unique: Point[] = [];
  for (const pt of candidates) {
    if (!isInBounds(pt.x, pt.y, width, height)) continue;
    const key = `${pt.x},${pt.y}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(pt);
    }
  }
  return unique;
}

/**
 * Exact integer Bresenham line algorithm between (x0, y0) and (x1, y1), inclusive.
 */
export function bresenhamLine(x0: number, y0: number, x1: number, y1: number): Point[] {
  let cx = Math.round(x0);
  let cy = Math.round(y0);
  const tx = Math.round(x1);
  const ty = Math.round(y1);

  const points: Point[] = [];
  const dx = Math.abs(tx - cx);
  const dy = Math.abs(ty - cy);
  const sx = cx < tx ? 1 : -1;
  const sy = cy < ty ? 1 : -1;
  let err = dx - dy;

  while (true) {
    points.push({ x: cx, y: cy });
    if (cx === tx && cy === ty) break;
    const e2 = err * 2;
    if (e2 > -dy) {
      err -= dy;
      cx += sx;
    }
    if (e2 < dx) {
      err += dx;
      cy += sy;
    }
  }

  return points;
}

/**
 * Generates integer pixel coordinates for an outline or filled rectangle.
 */
export function rectanglePoints(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  filled: boolean,
): Point[] {
  const minX = Math.min(Math.round(x0), Math.round(x1));
  const maxX = Math.max(Math.round(x0), Math.round(x1));
  const minY = Math.min(Math.round(y0), Math.round(y1));
  const maxY = Math.max(Math.round(y0), Math.round(y1));

  const points: Point[] = [];
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      if (filled || x === minX || x === maxX || y === minY || y === maxY) {
        points.push({ x, y });
      }
    }
  }
  return points;
}

/**
 * Returns footprint coordinates for a 1–4px pixel brush centered near (cx, cy).
 */
export function getBrushFootprint(cx: number, cy: number, brushSize: BrushSize): Point[] {
  const size = Math.max(1, Math.min(4, Math.round(brushSize)));
  const offsetStart = -Math.floor((size - 1) / 2);
  const pts: Point[] = [];
  for (let dy = 0; dy < size; dy += 1) {
    for (let dx = 0; dx < size; dx += 1) {
      pts.push({ x: cx + offsetStart + dx, y: cy + offsetStart + dy });
    }
  }
  return pts;
}

/**
 * Stamps a square 1–4px brush at (cx, cy) with optional horizontal/vertical symmetry.
 */
export function stampBrush(
  grid: readonly string[],
  width: number,
  height: number,
  cx: number,
  cy: number,
  color: string,
  brushSize: BrushSize = 1,
  symmetry: SymmetryState = { horizontal: false, vertical: false },
): string[] {
  const next = cloneGrid(grid);
  const footprint = getBrushFootprint(cx, cy, brushSize);
  for (const pt of footprint) {
    if (!isInBounds(pt.x, pt.y, width, height)) continue;
    const mirrored = getSymmetryPoints(pt.x, pt.y, width, height, symmetry);
    for (const m of mirrored) {
      next[pixelIndex(m.x, m.y, width)] = color;
    }
  }
  return next;
}

/**
 * Draws a continuous interpolated stroke from (x0, y0) to (x1, y1).
 */
export function drawStrokeSegment(
  grid: readonly string[],
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  brushSize: BrushSize = 1,
  symmetry: SymmetryState = { horizontal: false, vertical: false },
): string[] {
  const next = cloneGrid(grid);
  const line = bresenhamLine(x0, y0, x1, y1);
  for (const step of line) {
    const footprint = getBrushFootprint(step.x, step.y, brushSize);
    for (const pt of footprint) {
      if (!isInBounds(pt.x, pt.y, width, height)) continue;
      const mirrored = getSymmetryPoints(pt.x, pt.y, width, height, symmetry);
      for (const m of mirrored) {
        next[pixelIndex(m.x, m.y, width)] = color;
      }
    }
  }
  return next;
}

export function drawLineOnGrid(
  grid: readonly string[],
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  brushSize: BrushSize = 1,
  symmetry: SymmetryState = { horizontal: false, vertical: false },
): string[] {
  return drawStrokeSegment(grid, width, height, x0, y0, x1, y1, color, brushSize, symmetry);
}

export function drawRectOnGrid(
  grid: readonly string[],
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  filled: boolean,
  symmetry: SymmetryState = { horizontal: false, vertical: false },
): string[] {
  const next = cloneGrid(grid);
  const pts = rectanglePoints(x0, y0, x1, y1, filled);
  for (const pt of pts) {
    if (!isInBounds(pt.x, pt.y, width, height)) continue;
    const mirrored = getSymmetryPoints(pt.x, pt.y, width, height, symmetry);
    for (const m of mirrored) {
      next[pixelIndex(m.x, m.y, width)] = color;
    }
  }
  return next;
}

/**
 * Iterative 4-connected flood fill (paint bucket).
 * Supports symmetry by running flood fill from each mirrored seed coordinate.
 */
export function floodFill(
  grid: readonly string[],
  width: number,
  height: number,
  startX: number,
  startY: number,
  fillColor: string,
  symmetry: SymmetryState = { horizontal: false, vertical: false },
): string[] {
  if (!isInBounds(startX, startY, width, height)) return cloneGrid(grid);
  const next = cloneGrid(grid);
  const seeds = getSymmetryPoints(startX, startY, width, height, symmetry);

  for (const seed of seeds) {
    const startIdx = pixelIndex(seed.x, seed.y, width);
    const targetColor = next[startIdx] ?? '';
    if (targetColor === fillColor) continue;

    const stack: number[] = [seed.x, seed.y];
    while (stack.length > 0) {
      const cy = stack.pop()!;
      const cx = stack.pop()!;
      if (!isInBounds(cx, cy, width, height)) continue;
      const idx = pixelIndex(cx, cy, width);
      if ((next[idx] ?? '') !== targetColor) continue;

      next[idx] = fillColor;
      if (cx + 1 < width) stack.push(cx + 1, cy);
      if (cx - 1 >= 0) stack.push(cx - 1, cy);
      if (cy + 1 < height) stack.push(cx, cy + 1);
      if (cy - 1 >= 0) stack.push(cx, cy - 1);
    }
  }

  return next;
}

/**
 * Alpha-composites all visible layers for a frame bottom-to-top into a flat RGBA buffer.
 */
export function compositeFrame(project: SpriteProject, frameIndex: number): Uint8ClampedArray {
  const { width, height, layers, frames } = project;
  const out = new Uint8ClampedArray(width * height * 4);
  const frame = frames[frameIndex];
  if (!frame) return out;

  for (const layer of layers) {
    if (!layer.visible || layer.opacity <= 0) continue;
    const cel = frame.cels[layer.id];
    if (!cel) continue;

    const layerAlpha = Math.max(0, Math.min(1, layer.opacity / 100));
    const totalPixels = width * height;

    for (let i = 0; i < totalPixels; i += 1) {
      const colorHex = cel[i];
      if (!colorHex) continue;

      const [sr, sg, sb, saRaw] = hexToRgba(colorHex);
      const sa = (saRaw / 255) * layerAlpha;
      if (sa <= 0) continue;

      const offset = i * 4;
      const da = out[offset + 3] / 255;
      const outA = sa + da * (1 - sa);

      if (outA <= 0) continue;

      const dr = out[offset];
      const dg = out[offset + 1];
      const db = out[offset + 2];

      out[offset] = Math.round((sr * sa + dr * da * (1 - sa)) / outA);
      out[offset + 1] = Math.round((sg * sa + dg * da * (1 - sa)) / outA);
      out[offset + 2] = Math.round((sb * sa + db * da * (1 - sa)) / outA);
      out[offset + 3] = Math.round(outA * 255);
    }
  }

  return out;
}

/**
 * Returns flattened "#rrggbb" / "" pixel array for a composited frame.
 */
export function compositeFrameHexGrid(project: SpriteProject, frameIndex: number): string[] {
  const rgba = compositeFrame(project, frameIndex);
  const total = project.width * project.height;
  const grid = new Array<string>(total);
  for (let i = 0; i < total; i += 1) {
    const o = i * 4;
    grid[i] = rgba[o + 3] > 0 ? rgbaToHex(rgba[o], rgba[o + 1], rgba[o + 2], rgba[o + 3]) : '';
  }
  return grid;
}

const ASCII_KEY_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()-+=[]{}<>?';

/**
 * Encodes a flat pixel grid into a compact ASCII color-map (`palette` + `rows`).
 */
export function encodeGridToAsciiMap(
  grid: readonly string[],
  width: number,
  height: number,
): { palette: Record<string, string>; rows: string[] } {
  const colorToKey = new Map<string, string>();
  const palette: Record<string, string> = {};
  let nextKeyIdx = 0;

  const rows: string[] = [];
  for (let y = 0; y < height; y += 1) {
    let row = '';
    for (let x = 0; x < width; x += 1) {
      const hex = normalizeHexColor(grid[y * width + x] ?? '') ?? '';
      if (!hex) {
        row += '.';
        continue;
      }
      let key = colorToKey.get(hex);
      if (!key) {
        key =
          nextKeyIdx < ASCII_KEY_CHARS.length
            ? ASCII_KEY_CHARS[nextKeyIdx]
            : ASCII_KEY_CHARS[ASCII_KEY_CHARS.length - 1];
        nextKeyIdx += 1;
        colorToKey.set(hex, key);
        palette[key] = hex;
      }
      row += key;
    }
    rows.push(row);
  }

  return { palette, rows };
}

/**
 * Decodes an ASCII sprite map (`palette` + `rows`) into a flat pixel array of size `width * height`.
 */
export function decodeAsciiMapToGrid(
  palette: Readonly<Record<string, string>>,
  rows: readonly string[],
  width: number,
  height: number,
): string[] {
  const grid = createEmptyGrid(width, height);
  const normalizedPalette: Record<string, string> = {};
  for (const [key, rawColor] of Object.entries(palette)) {
    if (!key) continue;
    const hex = normalizeHexColor(rawColor);
    if (hex) {
      normalizedPalette[key] = hex;
    }
  }

  for (let y = 0; y < Math.min(height, rows.length); y += 1) {
    const row = rows[y] ?? '';
    for (let x = 0; x < Math.min(width, row.length); x += 1) {
      const token = row[x];
      if (!token || token === '.' || token === ' ') continue;
      const color = normalizedPalette[token];
      if (color) {
        grid[y * width + x] = color;
      }
    }
  }

  return grid;
}

export function cloneProject(project: SpriteProject): SpriteProject {
  return {
    ...project,
    layers: project.layers.map((layer) => ({ ...layer })),
    frames: project.frames.map((frame) => {
      const clonedCels: Record<string, string[]> = {};
      for (const [layerId, cel] of Object.entries(frame.cels)) {
        clonedCels[layerId] = [...cel];
      }
      return {
        id: frame.id,
        cels: clonedCels,
      };
    }),
  };
}

export function createBlankProject(
  name: string,
  size: CanvasSize,
  nowIso: string = new Date().toISOString(),
): SpriteProject {
  const layerId = createId('lyr');
  const frameId = createId('frm');
  return {
    id: createId('prj'),
    name: name.trim() || 'Untitled Sprite',
    width: size,
    height: size,
    fps: 6,
    layers: [{ id: layerId, name: 'Layer 1', visible: true, opacity: 100 }],
    frames: [{ id: frameId, cels: { [layerId]: createEmptyGrid(size, size) } }],
    activeLayerId: layerId,
    activeFrameIndex: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function getActiveCel(project: SpriteProject): readonly string[] {
  const frame = project.frames[project.activeFrameIndex];
  const cel = frame?.cels[project.activeLayerId];
  return cel ?? createEmptyGrid(project.width, project.height);
}

export function updateActiveCel(
  project: SpriteProject,
  nextGrid: readonly string[],
  nowIso: string = new Date().toISOString(),
): SpriteProject {
  const frameIdx = project.activeFrameIndex;
  const layerId = project.activeLayerId;
  return {
    ...project,
    updatedAt: nowIso,
    frames: project.frames.map((frame, idx) =>
      idx === frameIdx
        ? {
            ...frame,
            cels: {
              ...frame.cels,
              [layerId]: [...nextGrid],
            },
          }
        : frame,
    ),
  };
}

export function addLayerToProject(
  project: SpriteProject,
  name?: string,
  initialCelGrid?: readonly string[],
  nowIso: string = new Date().toISOString(),
): SpriteProject {
  const newLayerId = createId('lyr');
  const layerName = name?.trim() || `Layer ${project.layers.length + 1}`;
  const newLayer: PixelLayer = {
    id: newLayerId,
    name: layerName,
    visible: true,
    opacity: 100,
  };
  return {
    ...project,
    updatedAt: nowIso,
    layers: [...project.layers, newLayer],
    activeLayerId: newLayerId,
    frames: project.frames.map((frame, idx) => ({
      ...frame,
      cels: {
        ...frame.cels,
        [newLayerId]:
          initialCelGrid && idx === project.activeFrameIndex
            ? [...initialCelGrid]
            : createEmptyGrid(project.width, project.height),
      },
    })),
  };
}

export function duplicateLayerInProject(
  project: SpriteProject,
  layerId: string,
  nowIso: string = new Date().toISOString(),
): SpriteProject {
  const idx = project.layers.findIndex((l) => l.id === layerId);
  if (idx === -1) return project;
  const source = project.layers[idx];
  const copyId = createId('lyr');
  const copyLayer: PixelLayer = {
    ...source,
    id: copyId,
    name: `${source.name} Copy`,
  };
  const nextLayers = [...project.layers];
  nextLayers.splice(idx + 1, 0, copyLayer);

  return {
    ...project,
    updatedAt: nowIso,
    layers: nextLayers,
    activeLayerId: copyId,
    frames: project.frames.map((frame) => ({
      ...frame,
      cels: {
        ...frame.cels,
        [copyId]: [...(frame.cels[layerId] ?? createEmptyGrid(project.width, project.height))],
      },
    })),
  };
}

export function deleteLayerFromProject(
  project: SpriteProject,
  layerId: string,
  nowIso: string = new Date().toISOString(),
): SpriteProject {
  if (project.layers.length <= 1) return project;
  const idx = project.layers.findIndex((l) => l.id === layerId);
  if (idx === -1) return project;

  const nextLayers = project.layers.filter((l) => l.id !== layerId);
  const nextActiveLayerId =
    project.activeLayerId === layerId
      ? nextLayers[Math.max(0, idx - 1)].id
      : project.activeLayerId;

  return {
    ...project,
    updatedAt: nowIso,
    layers: nextLayers,
    activeLayerId: nextActiveLayerId,
    frames: project.frames.map((frame) => {
      const nextCels = { ...frame.cels };
      delete nextCels[layerId];
      return { ...frame, cels: nextCels };
    }),
  };
}

export function reorderLayerInProject(
  project: SpriteProject,
  layerId: string,
  direction: 'up' | 'down',
  nowIso: string = new Date().toISOString(),
): SpriteProject {
  const idx = project.layers.findIndex((l) => l.id === layerId);
  if (idx === -1) return project;
  // Note: layers array is bottom-to-top; moving 'up' increases index.
  const targetIdx = direction === 'up' ? idx + 1 : idx - 1;
  if (targetIdx < 0 || targetIdx >= project.layers.length) return project;

  const nextLayers = [...project.layers];
  const [moved] = nextLayers.splice(idx, 1);
  nextLayers.splice(targetIdx, 0, moved);
  return {
    ...project,
    updatedAt: nowIso,
    layers: nextLayers,
  };
}

export function addFrameToProject(
  project: SpriteProject,
  duplicateCurrent = false,
  nowIso: string = new Date().toISOString(),
): SpriteProject {
  const currentFrame = project.frames[project.activeFrameIndex];
  const cels: Record<string, string[]> = {};
  for (const layer of project.layers) {
    cels[layer.id] =
      duplicateCurrent && currentFrame?.cels[layer.id]
        ? [...currentFrame.cels[layer.id]]
        : createEmptyGrid(project.width, project.height);
  }
  const newFrame: PixelFrame = { id: createId('frm'), cels };
  const insertAt = project.activeFrameIndex + 1;
  const nextFrames = [...project.frames];
  nextFrames.splice(insertAt, 0, newFrame);

  return {
    ...project,
    updatedAt: nowIso,
    frames: nextFrames,
    activeFrameIndex: insertAt,
  };
}

export function deleteFrameFromProject(
  project: SpriteProject,
  frameIndex: number,
  nowIso: string = new Date().toISOString(),
): SpriteProject {
  if (project.frames.length <= 1) return project;
  if (frameIndex < 0 || frameIndex >= project.frames.length) return project;

  const nextFrames = project.frames.filter((_, idx) => idx !== frameIndex);
  const nextActive = Math.min(project.activeFrameIndex, nextFrames.length - 1);
  return {
    ...project,
    updatedAt: nowIso,
    frames: nextFrames,
    activeFrameIndex: nextActive,
  };
}

/**
 * Undo/Redo stack capped strictly at MAX_UNDO_STEPS (50).
 */
export function createHistory<T>(initial: T): HistoryStack<T> {
  return { past: [], present: initial, future: [] };
}

export function pushHistory<T>(
  history: HistoryStack<T>,
  nextPresent: T,
  maxSteps: number = MAX_UNDO_STEPS,
): HistoryStack<T> {
  const nextPast = [...history.past, history.present];
  const trimmedPast =
    nextPast.length > maxSteps ? nextPast.slice(nextPast.length - maxSteps) : nextPast;
  return {
    past: trimmedPast,
    present: nextPresent,
    future: [],
  };
}

export function undoHistory<T>(history: HistoryStack<T>): HistoryStack<T> {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future].slice(0, MAX_UNDO_STEPS),
  };
}

export function redoHistory<T>(history: HistoryStack<T>): HistoryStack<T> {
  if (history.future.length === 0) return history;
  const [next, ...rest] = history.future;
  return {
    past: [...history.past, history.present].slice(-MAX_UNDO_STEPS),
    present: next,
    future: rest,
  };
}

/**
 * Renders an RGBA pixel buffer cleanly onto an HTMLCanvasElement at integer scale.
 */
export function renderRgbaToCanvas(
  ctx: CanvasRenderingContext2D,
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  scale: number,
  options: { readonly offsetX?: number; readonly offsetY?: number; readonly tint?: [number, number, number, number] } = {},
): void {
  const ox = options.offsetX ?? 0;
  const oy = options.offsetY ?? 0;
  const tint = options.tint;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const a = rgba[idx + 3];
      if (a === 0) continue;

      if (tint) {
        const [tr, tg, tb, ta] = tint;
        const alpha = ((a / 255) * ta).toFixed(3);
        ctx.fillStyle = `rgba(${tr},${tg},${tb},${alpha})`;
      } else {
        const alpha = (a / 255).toFixed(3);
        ctx.fillStyle = `rgba(${rgba[idx]},${rgba[idx + 1]},${rgba[idx + 2]},${alpha})`;
      }
      ctx.fillRect(ox + x * scale, oy + y * scale, scale, scale);
    }
  }
}

export function exportFramePngDataUrl(
  project: SpriteProject,
  frameIndex: number,
  scale = 8,
): string {
  const canvas = document.createElement('canvas');
  canvas.width = project.width * scale;
  canvas.height = project.height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.imageSmoothingEnabled = false;
  const rgba = compositeFrame(project, frameIndex);
  renderRgbaToCanvas(ctx, rgba, project.width, project.height, scale);
  return canvas.toDataURL('image/png');
}

export function exportSpritesheetPngDataUrl(project: SpriteProject, scale = 8): string {
  const frameCount = Math.max(1, project.frames.length);
  const canvas = document.createElement('canvas');
  canvas.width = project.width * scale * frameCount;
  canvas.height = project.height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.imageSmoothingEnabled = false;

  for (let i = 0; i < project.frames.length; i += 1) {
    const rgba = compositeFrame(project, i);
    renderRgbaToCanvas(ctx, rgba, project.width, project.height, scale, {
      offsetX: i * project.width * scale,
      offsetY: 0,
    });
  }
  return canvas.toDataURL('image/png');
}
