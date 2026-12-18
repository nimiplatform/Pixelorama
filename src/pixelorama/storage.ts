import { CANVAS_SIZES, createEmptyGrid, MAX_FPS, MIN_FPS, normalizeHexColor } from './canvas-engine';
import { BUILT_IN_PALETTES, cloneBuiltInPalettes } from './palettes';
import { createStarterProjects } from './starter-projects';
import type {
  CanvasSize,
  PixelFrame,
  PixelLayer,
  PixeloramaWorkspace,
  PixelPalette,
  SpriteProject,
} from './types';

export const PIXELORAMA_STORAGE_KEY = 'pixelorama.nimi.workspace.v1';

export function createDefaultWorkspace(): PixeloramaWorkspace {
  const projects = createStarterProjects();
  const palettes = cloneBuiltInPalettes();
  return {
    version: 1,
    projects,
    activeProjectId: projects[0].id,
    palettes,
    activePaletteId: palettes[0].id,
  };
}

function isCanvasSize(val: unknown): val is CanvasSize {
  return typeof val === 'number' && (CANVAS_SIZES as readonly number[]).includes(val);
}

export function validateSpriteProject(raw: unknown): SpriteProject | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : null;
  const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : null;
  if (!id || !name || !isCanvasSize(obj.width) || !isCanvasSize(obj.height)) {
    return null;
  }

  const width = obj.width;
  const height = obj.height;
  const totalPixels = width * height;

  if (!Array.isArray(obj.layers) || obj.layers.length === 0) return null;
  const layers: PixelLayer[] = [];
  for (const rawLayer of obj.layers) {
    if (!rawLayer || typeof rawLayer !== 'object') continue;
    const l = rawLayer as Record<string, unknown>;
    if (typeof l.id !== 'string' || !l.id.trim()) continue;
    layers.push({
      id: l.id.trim(),
      name: typeof l.name === 'string' && l.name.trim() ? l.name.trim() : 'Layer',
      visible: typeof l.visible === 'boolean' ? l.visible : true,
      opacity:
        typeof l.opacity === 'number' && Number.isFinite(l.opacity)
          ? Math.max(0, Math.min(100, Math.round(l.opacity)))
          : 100,
    });
  }
  if (layers.length === 0) return null;

  if (!Array.isArray(obj.frames) || obj.frames.length === 0) return null;
  const frames: PixelFrame[] = [];
  for (const rawFrame of obj.frames) {
    if (!rawFrame || typeof rawFrame !== 'object') continue;
    const f = rawFrame as Record<string, unknown>;
    if (typeof f.id !== 'string' || !f.id.trim()) continue;
    const rawCels =
      f.cels && typeof f.cels === 'object' && !Array.isArray(f.cels)
        ? (f.cels as Record<string, unknown>)
        : {};
    const cels: Record<string, string[]> = {};
    for (const layer of layers) {
      const candidate = rawCels[layer.id];
      if (Array.isArray(candidate) && candidate.length === totalPixels) {
        cels[layer.id] = candidate.map((px) =>
          typeof px === 'string' ? (normalizeHexColor(px) ?? '') : '',
        );
      } else {
        cels[layer.id] = createEmptyGrid(width, height);
      }
    }
    frames.push({ id: f.id.trim(), cels });
  }
  if (frames.length === 0) return null;

  const activeLayerId =
    typeof obj.activeLayerId === 'string' && layers.some((l) => l.id === obj.activeLayerId)
      ? obj.activeLayerId
      : layers[layers.length - 1].id;

  const activeFrameIndex =
    typeof obj.activeFrameIndex === 'number' &&
    Number.isInteger(obj.activeFrameIndex) &&
    obj.activeFrameIndex >= 0 &&
    obj.activeFrameIndex < frames.length
      ? obj.activeFrameIndex
      : 0;

  const fps =
    typeof obj.fps === 'number' && Number.isFinite(obj.fps)
      ? Math.max(MIN_FPS, Math.min(MAX_FPS, Math.round(obj.fps)))
      : 6;

  const now = new Date().toISOString();
  return {
    id,
    name,
    width,
    height,
    fps,
    layers,
    frames,
    activeLayerId,
    activeFrameIndex,
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : now,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : now,
  };
}

function validatePalette(raw: unknown): PixelPalette | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id.trim()) return null;
  if (typeof obj.name !== 'string' || !obj.name.trim()) return null;
  if (!Array.isArray(obj.colors)) return null;
  const colors = obj.colors
    .map((c) => (typeof c === 'string' ? normalizeHexColor(c) : null))
    .filter((c): c is string => Boolean(c));
  if (colors.length === 0) return null;
  return {
    id: obj.id.trim(),
    name: obj.name.trim(),
    builtIn: Boolean(obj.builtIn),
    colors,
  };
}

export function loadWorkspace(): PixeloramaWorkspace {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createDefaultWorkspace();
  }
  try {
    const raw = window.localStorage.getItem(PIXELORAMA_STORAGE_KEY);
    if (!raw) return createDefaultWorkspace();
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return createDefaultWorkspace();

    const projects = Array.isArray(parsed.projects)
      ? parsed.projects
          .map((p) => validateSpriteProject(p))
          .filter((p): p is SpriteProject => p !== null)
      : [];

    if (projects.length === 0) return createDefaultWorkspace();

    const savedPalettes = Array.isArray(parsed.palettes)
      ? parsed.palettes
          .map((p) => validatePalette(p))
          .filter((p): p is PixelPalette => p !== null)
      : [];

    // Ensure all built-in palettes are always present.
    const paletteMap = new Map<string, PixelPalette>();
    for (const bp of BUILT_IN_PALETTES) {
      paletteMap.set(bp.id, { ...bp, colors: [...bp.colors] });
    }
    for (const sp of savedPalettes) {
      paletteMap.set(sp.id, sp);
    }
    const palettes = [...paletteMap.values()];

    const activeProjectId =
      typeof parsed.activeProjectId === 'string' &&
      projects.some((p) => p.id === parsed.activeProjectId)
        ? parsed.activeProjectId
        : projects[0].id;

    const activePaletteId =
      typeof parsed.activePaletteId === 'string' &&
      palettes.some((p) => p.id === parsed.activePaletteId)
        ? parsed.activePaletteId
        : palettes[0].id;

    return {
      version: 1,
      projects,
      activeProjectId,
      palettes,
      activePaletteId,
    };
  } catch {
    return createDefaultWorkspace();
  }
}

export function saveWorkspace(workspace: PixeloramaWorkspace): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(PIXELORAMA_STORAGE_KEY, JSON.stringify(workspace));
  } catch {
    // Ignore storage quota errors gracefully.
  }
}

export function serializeProjectJson(project: SpriteProject): string {
  return JSON.stringify(
    {
      format: 'pixelorama-nimi-project',
      version: 1,
      project,
    },
    null,
    2,
  );
}

export function parseImportedProjectJson(jsonText: string): SpriteProject | null {
  try {
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    if ('project' in parsed) {
      return validateSpriteProject(parsed.project);
    }
    return validateSpriteProject(parsed);
  } catch {
    return null;
  }
}
