import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import App from '../App';
import type { PixeloramaEngineBridge, PixeloramaProjectSummary } from '../godot/pixelorama-bridge';

function makeSummary(overrides: Partial<PixeloramaProjectSummary> = {}): PixeloramaProjectSummary {
  return {
    name: 'untitled',
    width: 64,
    height: 64,
    fps: 6,
    currentFrame: 0,
    currentLayer: 0,
    layerCount: 2,
    frameCount: 3,
    layers: [
      { index: 0, name: 'Background', type: 0, visible: true, opacity: 1 },
      { index: 1, name: 'Hero', type: 0, visible: true, opacity: 1 },
    ],
    frameDurations: [1, 1, 1],
    pxoVersion: 8,
    hasChanged: false,
    ...overrides,
  };
}

describe('Pixelorama Nimi Host App', () => {
  it('mounts the Godot canvas immediately without sign-in walls and inspects live .pxo state in the drawer', async () => {
    const fakeBridge: PixeloramaEngineBridge = {
      godotVersion: '4.8-stable',
      getProjectSummary: vi.fn(() => makeSummary({ name: 'knight_walk', width: 32, height: 32 })),
      openPxoBytes: vi.fn(() => makeSummary({ name: 'imported_sprite', width: 48, height: 48 })),
      exportPxoBytes: vi.fn(() => ({
        fileName: 'knight_walk.pxo',
        byteLength: 1024,
        bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04]),
      })),
      addPixelLayer: vi.fn(() => makeSummary()),
      addTimelineFrame: vi.fn(() => makeSummary()),
      setProjectFps: vi.fn(() => makeSummary()),
      setPixelRgba: vi.fn(),
      getPixelRgba: vi.fn(() => [255, 0, 0, 255] as const),
      importSpriteLayer: vi.fn(() => makeSummary()),
      importPalette: vi.fn(() => ({ name: 'AI Palette', colorCount: 4 })),
    };

    render(<App bootEngine={async () => fakeBridge} />);

    expect(screen.getByLabelText('Pixelorama Godot 4.8 Pixel Art Studio')).toBeInTheDocument();
    await waitFor(() => {
      expect(fakeBridge.getProjectSummary).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByRole('button', { name: /AI Studio & \.pxo/i }));
    expect(screen.getByText(/knight_walk \(\.pxo v8\)/i)).toBeInTheDocument();
    expect(screen.getByText('32×32')).toBeInTheDocument();
  });
});
