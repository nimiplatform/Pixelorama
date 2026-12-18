import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NimiAppScope, NimiShellElement } from '@nimiplatform/app-shell';
import type { NimiAppIntegrationProvider } from '@nimiplatform/sdk/app';
import App from '../../App';
import { createDefaultWorkspace } from '../../pixelorama/storage';
import {
  materializeSpriteProject,
  parseGeneratedPaletteResponse,
  parseGeneratedSpriteResponse,
  SLOT_PIXEL_ARTIST,
  streamGenerateSprite,
} from '../pixel-artist';
import {
  getActiveNimiOperationCount,
  NIMI_CONNECTION_REQUIRED_REASON_CODE,
  registerActiveNimiOperation,
  setRequireRuntimeOverride,
  startPassiveNimiLifecycleObserver,
} from '../runtime';
import {
  dispatchPixeloramaOperation,
  PIXELORAMA_INTEGRATION_ID,
  PIXELORAMA_INTEGRATION_OPERATIONS,
  PIXELORAMA_OP_EXPORT_FRAME_GRID,
  PIXELORAMA_OP_LIST_PROJECTS,
  resolveIntegrationProviderOnDemand,
  servePixeloramaScope,
} from '../sprites-provider';

const VALID_POTION_JSON = JSON.stringify({
  name: 'Emerald Mana Potion',
  palette: {
    K: '#181425',
    C: '#ab5236',
    G: '#38b764',
    H: '#a7f070',
    W: '#fff',
  },
  rows: [
    '................',
    '......KKKK......',
    '......KCCK......',
    '.....KKKKKK.....',
    '......KWWK......',
    '.....KGGGGK.....',
    '....KGHGGGGK....',
    '...KGHGGGGGGK...',
    '...KGGGGGGGGK...',
    '...KGGGGGGGGK...',
    '....KGGGGGGK....',
    '.....KKKKKK.....',
    '................',
    '................',
    '................',
    '................',
  ],
});

describe('AI Pixel Artist parser & streaming', () => {
  it('parses valid raw and fenced 16x16 sprite JSON and normalizes 3-digit hex colors', () => {
    const fenced = `Here is your sprite:\n\`\`\`json\n${VALID_POTION_JSON}\n\`\`\``;
    const res = parseGeneratedSpriteResponse(fenced);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.sprite.name).toBe('Emerald Mana Potion');
      expect(res.sprite.width).toBe(16);
      expect(res.sprite.height).toBe(16);
      expect(res.sprite.rows).toHaveLength(16);
      expect(res.sprite.palette.W).toBe('#ffffff');
      expect(res.sprite.paintedPixels).toBeGreaterThan(40);

      const project = materializeSpriteProject(res.sprite);
      expect(project.width).toBe(16);
      expect(project.frames).toHaveLength(1);
      expect(project.layers).toHaveLength(1);
    }
  });

  it('rejects malformed JSON, missing palette, and empty 16x16 pixel grids', () => {
    expect(parseGeneratedSpriteResponse('not json at all').ok).toBe(false);
    expect(parseGeneratedSpriteResponse(JSON.stringify({ rows: ['................'] })).ok).toBe(
      false,
    );
    const blank = parseGeneratedSpriteResponse(
      JSON.stringify({
        name: 'Empty',
        palette: { K: '#000000' },
        rows: new Array(16).fill('................'),
      }),
    );
    expect(blank.ok).toBe(false);
  });

  it('parses cohesive 8-12 color hue-shifted shading palettes and deduplicates swatches', () => {
    const raw = JSON.stringify({
      name: 'Twilight Moss',
      description: 'Cool violet shadows shifting into warm bioluminescent greens.',
      colors: [
        { hex: '#141026', name: 'Deep Void', role: 'shadow' },
        { hex: '#232042', name: 'Indigo Shade', role: 'shadow' },
        { hex: '#265c42', name: 'Moss Mid', role: 'midtone' },
        { hex: '#3e8948', name: 'Emerald Leaf', role: 'midtone' },
        { hex: '#63c74d', name: 'Fern Glow', role: 'highlight' },
        { hex: '#a7f070', name: 'Lime Spark', role: 'highlight' },
        { hex: '#a7f070', name: 'Duplicate', role: 'highlight' },
        { hex: '#2ce8f5', name: 'Cyan Accent', role: 'accent' },
        { hex: '#fff7a8', name: 'Torch Core', role: 'accent' },
      ],
    });
    const parsed = parseGeneratedPaletteResponse(raw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.palette.name).toBe('Twilight Moss');
      expect(parsed.palette.swatches).toHaveLength(8);
    }

    const tooFew = parseGeneratedPaletteResponse(
      JSON.stringify({ name: 'Tiny', colors: ['#000000', '#ffffff'] }),
    );
    expect(tooFew.ok).toBe(false);
  });

  it('streams AI sprite generation via pixel_artist slot and handles connection-required cleanly', async () => {
    const blocked = await streamGenerateSprite({
      prompt: 'Mana potion',
      requireRuntimeFn: async () => ({
        ok: false,
        reason: 'disconnected',
        reasonCode: NIMI_CONNECTION_REQUIRED_REASON_CODE,
        prompted: true,
      }),
    });
    expect(blocked.status).toBe('connection-required');

    const controller = new AbortController();
    const deltas: string[] = [];
    const mockScope = {
      signal: controller.signal,
      client: {
        ai: {
          text: {
            streamTurn: async ({ selection }: { selection: { slotId: string } }) => {
              expect(selection.slotId).toBe(SLOT_PIXEL_ARTIST);
              const chunks = [VALID_POTION_JSON.slice(0, 80), VALID_POTION_JSON.slice(80)];
              return {
                cancel: async () => undefined,
                async *[Symbol.asyncIterator]() {
                  for (const text of chunks) {
                    yield { type: 'delta', text };
                  }
                  yield { type: 'completed' };
                },
              };
            },
          },
        },
      },
    } as unknown as NimiAppScope;

    const completed = await streamGenerateSprite({
      prompt: 'Emerald mana potion',
      onDelta: (delta) => deltas.push(delta),
      requireRuntimeFn: async () => ({ ok: true, scope: mockScope }),
    });

    expect(completed.status).toBe('completed');
    expect(deltas).toHaveLength(2);
    if (completed.status === 'completed') {
      expect(completed.sprite.name).toBe('Emerald Mana Potion');
    }
  });
});

describe('Pixelorama Cross-App Integration Provider (io.github.nimiplatform.pixelorama.sprites.v1)', () => {
  it('declares read-only operations with retryPolicy none and supportsCancel false', () => {
    expect(PIXELORAMA_INTEGRATION_ID).toBe('io.github.nimiplatform.pixelorama.sprites.v1');
    expect(PIXELORAMA_INTEGRATION_OPERATIONS).toHaveLength(2);
    for (const op of PIXELORAMA_INTEGRATION_OPERATIONS) {
      expect(op.effect).toBe('read');
      expect(op.retryPolicy).toBe('none');
      expect(op.supportsCancel).toBe(false);
    }
  });

  it('dispatches sprites.list_projects and sprites.export_frame_grid accurately', () => {
    const workspace = createDefaultWorkspace();
    const listed = dispatchPixeloramaOperation(
      () => workspace,
      PIXELORAMA_OP_LIST_PROJECTS,
      JSON.stringify({ query: 'slime', limit: 10 }),
      '2026-01-01T00:00:00.000Z',
    ) as { totalProjects: number; projects: { projectId: string; frameCount: number }[] };

    expect(listed.totalProjects).toBe(1);
    expect(listed.projects[0].projectId).toBe('starter_bouncing_slime');
    expect(listed.projects[0].frameCount).toBe(4);

    const exported = dispatchPixeloramaOperation(
      () => workspace,
      PIXELORAMA_OP_EXPORT_FRAME_GRID,
      JSON.stringify({ projectId: 'starter_bouncing_slime', frameIndex: 2 }),
      '2026-01-01T00:00:00.000Z',
    ) as { found: boolean; width: number; height: number; rows: string[]; palette: Record<string, string> };

    expect(exported.found).toBe(true);
    expect(exported.width).toBe(16);
    expect(exported.height).toBe(16);
    expect(exported.rows).toHaveLength(16);
    expect(Object.keys(exported.palette).length).toBeGreaterThan(2);

    const missing = dispatchPixeloramaOperation(
      () => workspace,
      PIXELORAMA_OP_EXPORT_FRAME_GRID,
      JSON.stringify({ projectId: 'non_existent_sprite' }),
    ) as { found: boolean };
    expect(missing.found).toBe(false);
  });

  it('omits action in requireNimiRuntime for integration calls and serves poll/complete/unregister lifecycle', async () => {
    let capturedOptions: Record<string, unknown> | undefined;
    const abortController = new AbortController();
    const completedCalls: { callId: string; resultJson: string; errorCode: string }[] = [];
    const unregisteredRefs: string[] = [];
    let pollCount = 0;

    const mockProvider: NimiAppIntegrationProvider = {
      registerProvider: async () => ({
        targetRef: 'target-pixelorama-1',
        integrationId: PIXELORAMA_INTEGRATION_ID,
      }),
      pollProvider: async () => {
        pollCount += 1;
        if (pollCount === 1) {
          return {
            calls: [
              {
                callId: 'call-1',
                targetRef: 'target-pixelorama-1',
                operation: PIXELORAMA_OP_LIST_PROJECTS,
                inputJson: '{}',
              },
              {
                callId: 'call-2',
                targetRef: 'target-pixelorama-1',
                operation: 'sprites.unknown_op',
                inputJson: '{}',
              },
            ],
          };
        }
        abortController.abort();
        return { calls: [] };
      },
      completeProvider: async (req: {
        callId: string;
        resultJson?: string;
        errorCode?: string;
      }) => {
        completedCalls.push({
          callId: req.callId,
          resultJson: req.resultJson ?? '',
          errorCode: req.errorCode ?? '',
        });
      },
      unregisterProvider: async (req: { targetRef: string }) => {
        unregisteredRefs.push(req.targetRef);
      },
    } as unknown as NimiAppIntegrationProvider;

    const resolved = await resolveIntegrationProviderOnDemand({
      requireRuntimeFn: async (opts) => {
        capturedOptions = opts as Record<string, unknown>;
        return {
          ok: true,
          scope: {
            signal: abortController.signal,
            client: { integration: mockProvider },
          } as unknown as NimiAppScope,
        };
      },
    });

    expect(resolved).toBe(mockProvider);
    expect(capturedOptions).toBeDefined();
    expect('action' in (capturedOptions ?? {})).toBe(false);

    await servePixeloramaScope(
      mockProvider,
      () => createDefaultWorkspace(),
      abortController.signal,
    );

    expect(completedCalls).toHaveLength(2);
    expect(completedCalls[0].errorCode).toBe('');
    expect(JSON.parse(completedCalls[0].resultJson).totalProjects).toBe(3);
    expect(completedCalls[1].errorCode).toBe('PIXELORAMA_UNSUPPORTED_OPERATION');
    expect(unregisteredRefs).toEqual(['target-pixelorama-1']);
  });
});

describe('Pixelorama Studio UI & Transient Disconnect Retention', () => {
  beforeEach(() => {
    window.localStorage.clear();
    setRequireRuntimeOverride(null);
    // Clean any previously mounted synthetic <nimi-shell>
    document.querySelectorAll('nimi-shell').forEach((el) => el.remove());
  });

  it('renders deterministic testids, keeps model-pill exclusively inside AI drawer, and retains edits on transient disconnect', () => {
    const shell = document.createElement('nimi-shell') as unknown as NimiShellElement;
    document.body.appendChild(shell);

    const cancelSpy = vi.fn();
    registerActiveNimiOperation(cancelSpy);
    expect(getActiveNimiOperationCount()).toBe(1);

    const onTransient = vi.fn();
    const stopObserver = startPassiveNimiLifecycleObserver({
      onTransientDisconnect: onTransient,
    });

    render(<App />);

    // Required studio testids present on initial cold visit (guest-preview, zero login wall)
    expect(screen.getByTestId('pixel-canvas')).toBeInTheDocument();
    expect(screen.getByTestId('pixel-frame-count')).toHaveTextContent('4 frames');
    expect(screen.getByTestId('pixel-layer-count')).toHaveTextContent('2');
    expect(screen.getByTestId('pixel-tool-pencil')).toBeInTheDocument();
    expect(screen.getByTestId('pixel-tool-fill')).toBeInTheDocument();
    expect(screen.getByTestId('pixel-play-btn')).toBeInTheDocument();

    // Model pill MUST NOT be mounted outside the AI drawer
    expect(document.querySelector('nimi-model-pill')).toBeNull();

    // Edit project name so we can verify transient disconnect retains unsaved/local workspace
    const nameInput = screen.getByTestId('pixel-project-name') as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: 'Hero Slime Boss' } });
    expect(nameInput.value).toBe('Hero Slime Boss');

    // Simulate transient disconnect: nimi:scope-change({ scope: null, retained: true })
    shell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: { scope: null, retained: true, reason: 'transient-disconnect' },
      }),
    );

    // Active AI stream operations are cancelled, but local canvas/project/frames/layers stay 100% intact!
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(onTransient).toHaveBeenCalledTimes(1);
    expect((screen.getByTestId('pixel-project-name') as HTMLInputElement).value).toBe(
      'Hero Slime Boss',
    );
    expect(screen.getByTestId('pixel-frame-count')).toHaveTextContent('4 frames');
    expect(screen.getByTestId('pixel-layer-count')).toHaveTextContent('2');

    // Open on-demand AI Designer drawer -> mounts nimi-model-pill with slot-id="pixel_artist"
    fireEvent.click(screen.getByTestId('pixel-open-ai-btn'));
    expect(screen.getByTestId('pixel-ai-drawer')).toBeInTheDocument();
    const pill = document.querySelector('nimi-model-pill');
    expect(pill).not.toBeNull();
    expect(pill?.getAttribute('slot-id')).toBe(SLOT_PIXEL_ARTIST);

    // Sample button populates prompt input; empty submit shows pixel-ai-error
    fireEvent.click(screen.getByTestId('pixel-ai-generate-btn'));
    expect(screen.getByTestId('pixel-ai-error')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('pixel-ai-sample-btn'));
    expect((screen.getByTestId('pixel-ai-input') as HTMLTextAreaElement).value).toContain(
      'mana potion',
    );

    stopObserver();
  });

  it('end-to-end AI sprite designer streams a 16x16 sprite and applies it onto the live canvas in one click', async () => {
    const controller = new AbortController();
    setRequireRuntimeOverride(async () => ({
      ok: true,
      scope: {
        signal: controller.signal,
        client: {
          ai: {
            text: {
              streamTurn: async () => ({
                cancel: async () => undefined,
                async *[Symbol.asyncIterator]() {
                  yield { type: 'delta', text: VALID_POTION_JSON };
                  yield { type: 'completed' };
                },
              }),
            },
          },
        },
      } as unknown as NimiAppScope,
    }));

    render(<App />);
    fireEvent.click(screen.getByTestId('pixel-open-ai-btn'));
    fireEvent.click(screen.getByTestId('pixel-ai-sample-btn'));
    fireEvent.click(screen.getByTestId('pixel-ai-generate-btn'));

    const applyBtn = await screen.findByTestId('pixel-ai-apply-btn');
    fireEvent.click(applyBtn);

    expect((screen.getByTestId('pixel-project-name') as HTMLInputElement).value).toBe(
      'Emerald Mana Potion',
    );
    expect(screen.getByTestId('pixel-frame-count')).toHaveTextContent('1 frame');
    expect(screen.getByTestId('pixel-layer-count')).toHaveTextContent('1');
  });

  it('toggles animation playback, adds frames, and switches pixel tools interactively', () => {
    render(<App />);
    const playBtn = screen.getByTestId('pixel-play-btn');
    expect(playBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(playBtn);
    expect(playBtn).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByTestId('pixel-tool-fill'));
    expect(screen.getByTestId('pixel-tool-fill')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('pixel-tool-pencil')).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: /add frame/i }));
    expect(screen.getByTestId('pixel-frame-count')).toHaveTextContent('5 frames');
  });
});
