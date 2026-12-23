import {
  getAccountEpoch,
  guardNimiRuntime,
  isNimiConnectionRequiredResult,
  registerActiveNimiOperation,
} from './runtime';

export const PIXEL_ARTIST_SLOT_ID = 'pixel_artist';

export interface GeneratedSpriteProposal {
  readonly kind: 'sprite';
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly pixels: readonly (readonly string[])[];
}

export interface GeneratedPaletteProposal {
  readonly kind: 'palette';
  readonly name: string;
  readonly colors: readonly string[];
}

export type PixelArtistProposal = GeneratedSpriteProposal | GeneratedPaletteProposal;

export type PixelArtistResult =
  | { readonly status: 'ok'; readonly proposal: PixelArtistProposal }
  | { readonly status: 'connection-required'; readonly reason: string; readonly prompted: boolean }
  | { readonly status: 'stale' }
  | { readonly status: 'aborted' }
  | { readonly status: 'error'; readonly message: string };

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

function extractJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('Model response did not contain a JSON object.');
  }
  const parsed: unknown = JSON.parse(candidate.slice(start, end + 1));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Model JSON response must be an object.');
  }
  return parsed as Record<string, unknown>;
}

export function parseSpriteProposal(raw: string, fallbackName: string): GeneratedSpriteProposal {
  const obj = extractJsonObject(raw);
  const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim().slice(0, 48) : fallbackName;
  const rowsRaw = obj.pixels;
  if (!Array.isArray(rowsRaw) || rowsRaw.length === 0) {
    throw new Error('Sprite JSON must include a non-empty "pixels" 2D array.');
  }
  const height = Math.min(rowsRaw.length, 32);
  let width = 0;
  const pixels: string[][] = [];
  for (let y = 0; y < height; y++) {
    const row = rowsRaw[y];
    if (!Array.isArray(row)) {
      throw new Error(`Sprite row ${y} must be an array.`);
    }
    const cleanRow: string[] = [];
    for (let x = 0; x < Math.min(row.length, 32); x++) {
      const cell = typeof row[x] === 'string' ? row[x].trim() : '';
      cleanRow.push(HEX_COLOR_RE.test(cell) ? cell.toLowerCase() : '');
    }
    width = Math.max(width, cleanRow.length);
    pixels.push(cleanRow);
  }
  if (width === 0) {
    throw new Error('Sprite JSON contained zero pixel columns.');
  }
  return { kind: 'sprite', name, width, height, pixels };
}

export function parsePaletteProposal(raw: string, fallbackName: string): GeneratedPaletteProposal {
  const obj = extractJsonObject(raw);
  const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim().slice(0, 48) : fallbackName;
  const rawColors = obj.colors;
  if (!Array.isArray(rawColors)) {
    throw new Error('Palette JSON must include a "colors" array.');
  }
  const colors = [...new Set(
    rawColors
      .filter((item): item is string => typeof item === 'string')
      .map((hex) => hex.trim().toLowerCase())
      .filter((hex) => HEX_COLOR_RE.test(hex)),
  )].slice(0, 16);
  if (colors.length < 3) {
    throw new Error('Palette JSON must contain at least 3 valid hex colors.');
  }
  return { kind: 'palette', name, colors };
}

export async function generatePixelArtistProposal(
  mode: 'sprite' | 'palette',
  prompt: string,
): Promise<PixelArtistResult> {
  const trimmed = prompt.trim();
  if (!trimmed) {
    return { status: 'error', message: 'Enter a description first.' };
  }

  const capturedEpoch = getAccountEpoch();
  const runtimeResult = await guardNimiRuntime({
    feature: 'AI Sprite & Palette Designer',
    action: 'ai',
    slotId: PIXEL_ARTIST_SLOT_ID,
  });

  if (getAccountEpoch() !== capturedEpoch) {
    return { status: 'stale' };
  }

  if (isNimiConnectionRequiredResult(runtimeResult)) {
    return {
      status: 'connection-required',
      reason: runtimeResult.reason,
      prompted: runtimeResult.prompted,
    };
  }

  const { scope } = runtimeResult;
  if (scope.signal.aborted) {
    return { status: 'aborted' };
  }

  let aborted = false;
  let cancelCalled = false;
  let activeCancel: (() => Promise<void>) | null = null;
  const cancelOnce = () => {
    if (cancelCalled || !activeCancel) return Promise.resolve();
    cancelCalled = true;
    return activeCancel().catch(() => {});
  };
  const triggerAbort = () => {
    aborted = true;
    void cancelOnce();
  };

  scope.signal.addEventListener('abort', triggerAbort, { once: true });
  const unregister = registerActiveNimiOperation(triggerAbort);

  try {
    const systemPrompt =
      mode === 'sprite'
        ? [
            'You are a pixel art sprite designer.',
            'Return ONLY valid JSON with shape: {"name":"Short Title","pixels":[["","#112233",...], ...]}',
            'Use a 16x16 grid. Use "" for transparent pixels and 6-digit hex "#rrggbb" for filled pixels.',
            'No prose or markdown outside the JSON object.',
          ].join(' ')
        : [
            'You are a pixel art color palette designer.',
            'Return ONLY valid JSON with shape: {"name":"Short Palette Name","colors":["#112233",...]}',
            'Include 8 to 12 cohesive hue-shifted pixel art colors ordered from dark shadow to bright highlight.',
            'No prose or markdown outside the JSON object.',
          ].join(' ');

    const subscription = await scope.client.ai.text.streamTurn({
      selection: { slotId: PIXEL_ARTIST_SLOT_ID },
      messages: [
        { role: 'system', text: systemPrompt },
        { role: 'user', text: trimmed },
      ],
      temperature: 0.6,
      maxTokens: mode === 'sprite' ? 1800 : 400,
    });

    activeCancel = subscription.cancel;

    if (aborted || scope.signal.aborted || getAccountEpoch() !== capturedEpoch) {
      await cancelOnce();
      return getAccountEpoch() !== capturedEpoch ? { status: 'stale' } : { status: 'aborted' };
    }

    let text = '';
    for await (const event of subscription) {
      if (getAccountEpoch() !== capturedEpoch) {
        await cancelOnce();
        return { status: 'stale' };
      }
      if (aborted || scope.signal.aborted) {
        await cancelOnce();
        return { status: 'aborted' };
      }
      if (event.type === 'delta') {
        text += event.text;
      } else if (event.type === 'failed') {
        return {
          status: 'error',
          message: event.actionHint || event.reasonCode || 'AI generation failed.',
        };
      }
    }

    if (getAccountEpoch() !== capturedEpoch) {
      return { status: 'stale' };
    }
    if (aborted || scope.signal.aborted) {
      return { status: 'aborted' };
    }

    const proposal =
      mode === 'sprite'
        ? parseSpriteProposal(text, 'AI Sprite')
        : parsePaletteProposal(text, 'AI Palette');

    return { status: 'ok', proposal };
  } catch (error) {
    if (getAccountEpoch() !== capturedEpoch) {
      return { status: 'stale' };
    }
    if (aborted || scope.signal.aborted) {
      return { status: 'aborted' };
    }
    return {
      status: 'error',
      message: error instanceof Error ? error.message : 'AI generation failed.',
    };
  } finally {
    scope.signal.removeEventListener('abort', triggerAbort);
    unregister();
  }
}
