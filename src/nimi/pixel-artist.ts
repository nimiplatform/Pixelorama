import type {
  NimiLocalAppTextMessage,
  NimiLocalAppTextTurnEvent,
} from '@nimiplatform/sdk/app';
import {
  createId,
  decodeAsciiMapToGrid,
  normalizeHexColor,
} from '../pixelorama/canvas-engine';
import type { PixelPalette, SpriteProject } from '../pixelorama/types';
import {
  guardNimiRuntime,
  isNimiConnectionRequiredResult,
  registerActiveNimiOperation,
  type RequireRuntimeFn,
} from './runtime';

export const SLOT_PIXEL_ARTIST = 'pixel_artist';

export const SAMPLE_SPRITE_PROMPT =
  'A glowing emerald mana potion bottle with a cork stopper';

export const SAMPLE_PALETTE_PROMPT =
  'Twilight dungeon moss with warm torchlight amber and bioluminescent cyan highlights';

export const QUICK_SPRITE_PROMPTS: readonly string[] = Object.freeze([
  SAMPLE_SPRITE_PROMPT,
  'A golden retro RPG treasure chest with dark iron bands',
  'A pixel-art ruby crystal sword with a golden crossguard',
  'A cute red-capped pixel mushroom power-up with white spots',
]);

export interface GeneratedSpriteSpec {
  readonly name: string;
  readonly width: 16;
  readonly height: 16;
  readonly palette: Readonly<Record<string, string>>;
  readonly rows: readonly string[];
  readonly grid: readonly string[];
  readonly paintedPixels: number;
}

export interface GeneratedPaletteSwatch {
  readonly hex: string;
  readonly name: string;
  readonly role: string;
}

export interface GeneratedPaletteSpec {
  readonly name: string;
  readonly description: string;
  readonly swatches: readonly GeneratedPaletteSwatch[];
}

export type ParseSpriteResult =
  | { readonly ok: true; readonly sprite: GeneratedSpriteSpec }
  | { readonly ok: false; readonly error: string };

export type ParsePaletteResult =
  | { readonly ok: true; readonly palette: GeneratedPaletteSpec }
  | { readonly ok: false; readonly error: string };

export type StreamSpriteOutcome =
  | { readonly status: 'completed'; readonly sprite: GeneratedSpriteSpec; readonly rawText: string }
  | { readonly status: 'connection-required' }
  | { readonly status: 'cancelled' }
  | { readonly status: 'failed'; readonly message: string };

export type StreamPaletteOutcome =
  | { readonly status: 'completed'; readonly palette: GeneratedPaletteSpec; readonly rawText: string }
  | { readonly status: 'connection-required' }
  | { readonly status: 'cancelled' }
  | { readonly status: 'failed'; readonly message: string };

function extractJsonPayload(rawText: string): unknown {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  try {
    return JSON.parse(candidate) as unknown;
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1)) as unknown;
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * Strictly parses and validates an AI-generated 16x16 JSON sprite color map.
 * Supports `{ name, palette: { "K": "#181425", ... }, rows: ["................", ...] }`
 * (and `grid` / `pixels` aliases for `rows`).
 */
export function parseGeneratedSpriteResponse(
  rawText: string,
  fallbackName = 'AI Generated Sprite',
): ParseSpriteResult {
  const parsed = extractJsonPayload(rawText);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      error: 'Model output did not contain a valid JSON sprite object.',
    };
  }

  const obj = parsed as Record<string, unknown>;
  const rawPalette =
    obj.palette && typeof obj.palette === 'object' && !Array.isArray(obj.palette)
      ? (obj.palette as Record<string, unknown>)
      : null;

  if (!rawPalette) {
    return {
      ok: false,
      error: 'Sprite JSON is missing a valid `palette` color map.',
    };
  }

  const palette: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawPalette)) {
    if (!key || key.length !== 1 || key === '.' || key === ' ') continue;
    if (typeof value !== 'string') continue;
    const hex = normalizeHexColor(value);
    if (hex) {
      palette[key] = hex;
    }
  }

  if (Object.keys(palette).length === 0) {
    return {
      ok: false,
      error: 'Sprite JSON `palette` contained no valid hex colors.',
    };
  }

  const rawRows = Array.isArray(obj.rows)
    ? obj.rows
    : Array.isArray(obj.grid)
      ? obj.grid
      : Array.isArray(obj.pixels)
        ? obj.pixels
        : null;

  if (!rawRows || rawRows.length === 0) {
    return {
      ok: false,
      error: 'Sprite JSON is missing the 16-row ASCII pixel array (`rows`).',
    };
  }

  const normalizedRows: string[] = [];
  for (let y = 0; y < 16; y += 1) {
    const rawRow = rawRows[y];
    let str = '';
    if (typeof rawRow === 'string') {
      // Remove optional whitespace separators if the model spaced characters out
      const compact = rawRow.includes(' ') && rawRow.replace(/\s+/g, '').length === 16
        ? rawRow.replace(/\s+/g, '')
        : rawRow;
      str = compact;
    } else if (Array.isArray(rawRow)) {
      str = rawRow.map((cell) => (typeof cell === 'string' && cell ? cell[0] : '.')).join('');
    }
    const cleanRow = str
      .slice(0, 16)
      .padEnd(16, '.')
      .split('')
      .map((ch) => (ch === '.' || ch === ' ' || !palette[ch] ? '.' : ch))
      .join('');
    normalizedRows.push(cleanRow);
  }

  const grid = decodeAsciiMapToGrid(palette, normalizedRows, 16, 16);
  const paintedPixels = grid.filter(Boolean).length;
  if (paintedPixels < 4) {
    return {
      ok: false,
      error: 'Generated 16×16 pixel grid had fewer than 4 painted pixels.',
    };
  }

  const name =
    typeof obj.name === 'string' && obj.name.trim()
      ? obj.name.trim().slice(0, 48)
      : fallbackName.trim().slice(0, 48) || 'AI Generated Sprite';

  return {
    ok: true,
    sprite: {
      name,
      width: 16,
      height: 16,
      palette,
      rows: normalizedRows,
      grid,
      paintedPixels,
    },
  };
}

export function materializeSpriteProject(
  sprite: GeneratedSpriteSpec,
  nowIso: string = new Date().toISOString(),
): SpriteProject {
  const layerId = createId('lyr');
  const frameId = createId('frm');
  return {
    id: createId('prj'),
    name: sprite.name,
    width: 16,
    height: 16,
    fps: 6,
    layers: [{ id: layerId, name: 'AI Sprite', visible: true, opacity: 100 }],
    frames: [{ id: frameId, cels: { [layerId]: [...sprite.grid] } }],
    activeLayerId: layerId,
    activeFrameIndex: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Parses and validates an AI-generated 8–12 color hue-shifted pixel art palette.
 */
export function parseGeneratedPaletteResponse(
  rawText: string,
  fallbackName = 'AI Shading Palette',
): ParsePaletteResult {
  const parsed = extractJsonPayload(rawText);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      error: 'Model output did not contain a valid JSON palette object.',
    };
  }

  const obj = parsed as Record<string, unknown>;
  const rawList = Array.isArray(obj.colors)
    ? obj.colors
    : Array.isArray(obj.swatches)
      ? obj.swatches
      : null;

  if (!rawList || rawList.length === 0) {
    return {
      ok: false,
      error: 'Palette JSON is missing a `colors` array.',
    };
  }

  const seen = new Set<string>();
  const swatches: GeneratedPaletteSwatch[] = [];

  for (let i = 0; i < rawList.length && swatches.length < 12; i += 1) {
    const item = rawList[i];
    if (typeof item === 'string') {
      const hex = normalizeHexColor(item);
      if (hex && !seen.has(hex)) {
        seen.add(hex);
        swatches.push({ hex, name: `Swatch ${swatches.length + 1}`, role: 'tone' });
      }
      continue;
    }
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const rec = item as Record<string, unknown>;
      const rawHex = typeof rec.hex === 'string' ? rec.hex : typeof rec.color === 'string' ? rec.color : '';
      const hex = normalizeHexColor(rawHex);
      if (!hex || seen.has(hex)) continue;
      seen.add(hex);
      swatches.push({
        hex,
        name:
          typeof rec.name === 'string' && rec.name.trim()
            ? rec.name.trim().slice(0, 32)
            : `Tone ${swatches.length + 1}`,
        role:
          typeof rec.role === 'string' && rec.role.trim()
            ? rec.role.trim().slice(0, 24)
            : 'midtone',
      });
    }
  }

  if (swatches.length < 4) {
    return {
      ok: false,
      error: 'Palette JSON must contain at least 4 valid hex colors (8–12 recommended).',
    };
  }

  return {
    ok: true,
    palette: {
      name:
        typeof obj.name === 'string' && obj.name.trim()
          ? obj.name.trim().slice(0, 40)
          : fallbackName,
      description:
        typeof obj.description === 'string' && obj.description.trim()
          ? obj.description.trim().slice(0, 160)
          : 'Hue-shifted pixel-art shading ramp generated via Nimi AI.',
      swatches,
    },
  };
}

export function materializePixelPalette(spec: GeneratedPaletteSpec): PixelPalette {
  return {
    id: createId('pal'),
    name: spec.name,
    builtIn: false,
    colors: spec.swatches.map((s) => s.hex),
  };
}

export function buildSpriteGeneratorMessages(
  prompt: string,
): readonly NimiLocalAppTextMessage[] {
  return [
    {
      role: 'system',
      text:
        'You are Pixelorama AI Sprite Designer. Design crisp, readable 16x16 retro pixel art with clean silhouettes, dark outlines, midtones, shadows, and specular highlights.\n' +
        'Output ONLY a single valid JSON object (no commentary outside JSON) with this exact schema:\n' +
        '{\n' +
        '  "name": "Short Sprite Name",\n' +
        '  "palette": {\n' +
        '    "K": "#181425",\n' +
        '    "G": "#38b764",\n' +
        '    "H": "#a7f070",\n' +
        '    "W": "#ffffff"\n' +
        '  },\n' +
        '  "rows": [\n' +
        '    "................",\n' +
        '    "...(exactly 16 strings, each exactly 16 characters long)..."\n' +
        '  ]\n' +
        '}\n' +
        'Rules:\n' +
        '- Use `.` for transparent pixels.\n' +
        '- Every non-`.` character in `rows` MUST be a single-character key present in `palette` mapped to a 6-digit hex color (`#rrggbb`).\n' +
        '- Provide exactly 16 strings in `rows`, each strictly 16 characters wide.\n' +
        '- Center the sprite cleanly with crisp outlines and 4–10 harmonious colors.',
    },
    {
      role: 'user',
      text: `Create a 16x16 pixel art sprite of: ${prompt.trim()}`,
    },
  ];
}

export function buildPaletteGeneratorMessages(
  prompt: string,
): readonly NimiLocalAppTextMessage[] {
  return [
    {
      role: 'system',
      text:
        'You are Pixelorama AI Palette & Shading Ramp Designer. Create harmonious pixel-art color palettes using authentic hue-shifting (cooler/violet-shifted shadows, warmer/yellow-shifted highlights).\n' +
        'Output ONLY a single valid JSON object (no commentary outside JSON) with this exact schema:\n' +
        '{\n' +
        '  "name": "Palette Name",\n' +
        '  "description": "1-sentence harmony note",\n' +
        '  "colors": [\n' +
        '    { "hex": "#161326", "name": "Deep Ink", "role": "shadow" },\n' +
        '    ... (8 to 12 distinct colors ordered from dark shadow ramps to bright highlights and accents)\n' +
        '  ]\n' +
        '}\n' +
        'Use 8 to 12 valid 6-digit `#rrggbb` hex colors with clear contrast steps suitable for 16x16–64x64 pixel art.',
    },
    {
      role: 'user',
      text: `Design a cohesive 8–12 color pixel-art shading palette for: ${prompt.trim()}`,
    },
  ];
}

async function streamPixelArtistTurn(options: {
  readonly feature: string;
  readonly messages: readonly NimiLocalAppTextMessage[];
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}): Promise<
  | { readonly status: 'completed'; readonly text: string }
  | { readonly status: 'connection-required' }
  | { readonly status: 'cancelled' }
  | { readonly status: 'failed'; readonly message: string }
> {
  const guardFn = options.requireRuntimeFn ?? guardNimiRuntime;
  const runtime = await guardFn({
    feature: options.feature,
    action: 'ai',
    slotId: SLOT_PIXEL_ARTIST,
    signal: options.signal,
  });

  if (isNimiConnectionRequiredResult(runtime) || !runtime.ok) {
    return { status: 'connection-required' };
  }

  const { scope } = runtime;
  if (options.signal?.aborted || scope.signal.aborted) {
    return { status: 'cancelled' };
  }

  let fullText = '';
  let aborted = false;

  const stream = await scope.client.ai.text.streamTurn({
    selection: { slotId: SLOT_PIXEL_ARTIST },
    messages: options.messages,
  });

  const cancelStream = () => {
    aborted = true;
    void Promise.resolve(stream.cancel()).catch(() => undefined);
  };

  const unregister = registerActiveNimiOperation(cancelStream);
  options.signal?.addEventListener('abort', cancelStream, { once: true });
  scope.signal.addEventListener('abort', cancelStream, { once: true });

  try {
    for await (const event of stream as AsyncIterable<NimiLocalAppTextTurnEvent>) {
      if (aborted || options.signal?.aborted || scope.signal.aborted) {
        return { status: 'cancelled' };
      }
      if (event.type === 'delta' && event.text) {
        fullText += event.text;
        options.onDelta?.(event.text, fullText);
      } else if (event.type === 'failed') {
        const hint = event.actionHint ? ` (${event.actionHint})` : '';
        return {
          status: 'failed',
          message: `${event.reasonCode || 'AI sprite generation failed'}${hint}`,
        };
      } else if (event.type === 'completed') {
        return { status: 'completed', text: fullText };
      }
    }
    return aborted ? { status: 'cancelled' } : { status: 'completed', text: fullText };
  } catch (error) {
    if (aborted || options.signal?.aborted || scope.signal.aborted) {
      return { status: 'cancelled' };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : String(error),
    };
  } finally {
    unregister();
    options.signal?.removeEventListener('abort', cancelStream);
    scope.signal.removeEventListener('abort', cancelStream);
  }
}

export async function streamGenerateSprite(options: {
  readonly prompt: string;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}): Promise<StreamSpriteOutcome> {
  if (!options.prompt.trim()) {
    return {
      status: 'failed',
      message: 'Please describe the 16×16 sprite you want to generate.',
    };
  }

  const messages = buildSpriteGeneratorMessages(options.prompt);
  const result = await streamPixelArtistTurn({
    feature: 'Generate 16×16 Pixel Sprite',
    messages,
    signal: options.signal,
    onDelta: options.onDelta,
    requireRuntimeFn: options.requireRuntimeFn,
  });

  if (result.status !== 'completed') {
    return result;
  }

  const parsed = parseGeneratedSpriteResponse(result.text, options.prompt.slice(0, 36));
  if (!parsed.ok) {
    return { status: 'failed', message: parsed.error };
  }

  return { status: 'completed', sprite: parsed.sprite, rawText: result.text };
}

export async function streamGeneratePalette(options: {
  readonly prompt: string;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}): Promise<StreamPaletteOutcome> {
  if (!options.prompt.trim()) {
    return {
      status: 'failed',
      message: 'Please describe the palette theme, mood, or environment first.',
    };
  }

  const messages = buildPaletteGeneratorMessages(options.prompt);
  const result = await streamPixelArtistTurn({
    feature: 'Generate Cohesive Pixel Palette',
    messages,
    signal: options.signal,
    onDelta: options.onDelta,
    requireRuntimeFn: options.requireRuntimeFn,
  });

  if (result.status !== 'completed') {
    return result;
  }

  const parsed = parseGeneratedPaletteResponse(result.text, options.prompt.slice(0, 32));
  if (!parsed.ok) {
    return { status: 'failed', message: parsed.error };
  }

  return { status: 'completed', palette: parsed.palette, rawText: result.text };
}
