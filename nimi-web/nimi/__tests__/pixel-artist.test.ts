import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NimiAppSessionSnapshot } from '@nimiplatform/app-shell';
import {
  generatePixelArtistProposal,
  parsePaletteProposal,
  parseSpriteProposal,
} from '../pixel-artist';
import {
  applySessionSnapshotTransition,
  resetLifecycleStateForTests,
  setRequireRuntimeOverride,
  type NimiRequireRuntimeResult,
} from '../runtime';

describe('Pixelorama AI Sprite & Palette Designer', () => {
  beforeEach(() => {
    resetLifecycleStateForTests();
  });

  it('parses valid sprite and palette JSON responses cleanly', () => {
    const sprite = parseSpriteProposal(
      '```json\n{"name":"Emerald Potion","pixels":[["","#10b981"],["#065f46",""]]}\n```',
      'Fallback',
    );
    expect(sprite.kind).toBe('sprite');
    expect(sprite.name).toBe('Emerald Potion');
    expect(sprite.width).toBe(2);
    expect(sprite.height).toBe(2);
    expect(sprite.pixels[0][1]).toBe('#10b981');

    const palette = parsePaletteProposal(
      '{"name":"Sunset Ramp","colors":["#1f1024","#5a284f","#d95763","#fbf236"]}',
      'Fallback',
    );
    expect(palette.kind).toBe('palette');
    expect(palette.colors).toEqual(['#1f1024', '#5a284f', '#d95763', '#fbf236']);
  });

  it('discards stale AI responses and cancels stream when account revokes mid-flight', async () => {
    const cancelSpy = vi.fn(async () => {});
    let releaseChunk!: () => void;
    const waitChunk = new Promise<void>((resolve) => {
      releaseChunk = resolve;
    });
    let markStreamStarted!: () => void;
    const streamStarted = new Promise<void>((resolve) => {
      markStreamStarted = resolve;
    });

    const ac = new AbortController();
    setRequireRuntimeOverride(async () => ({
      ok: true,
      scope: {
        viewKey: 'view-a',
        signal: ac.signal,
        features: { modelSettings: true, localAgents: false, agentManagement: false },
        client: {
          ai: {
            text: {
              streamTurn: vi.fn(async () => ({
                cancel: cancelSpy,
                async *[Symbol.asyncIterator]() {
                  markStreamStarted();
                  await waitChunk;
                  yield { type: 'delta', text: '{"name":"Leaked","colors":["#111111","#222222","#333333"]}' };
                },
              })),
            },
          },
        },
      },
    }) as unknown as NimiRequireRuntimeResult);

    const requestPromise = generatePixelArtistProposal('palette', 'Retro twilight');
    await streamStarted;

    applySessionSnapshotTransition({
      revoked: true,
      view: null,
      identity: { status: 'signed-out' },
    } as unknown as NimiAppSessionSnapshot);

    releaseChunk();

    const outcome = await requestPromise;
    expect(outcome).toEqual({ status: 'stale' });
    expect(cancelSpy).toHaveBeenCalledTimes(1);
  });
});
