import {
  AlertTriangle,
  Check,
  Layers,
  Palette,
  Sparkles,
  Square,
  Wand2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  materializePixelPalette,
  materializeSpriteProject,
  QUICK_SPRITE_PROMPTS,
  SAMPLE_PALETTE_PROMPT,
  SAMPLE_SPRITE_PROMPT,
  SLOT_PIXEL_ARTIST,
  streamGeneratePalette,
  streamGenerateSprite,
  type GeneratedPaletteSpec,
  type GeneratedSpriteSpec,
} from '../nimi/pixel-artist';
import { hexToRgba } from '../pixelorama/canvas-engine';
import type { PixelPalette, SpriteProject } from '../pixelorama/types';

export type AiPixelTab = 'sprite' | 'palette';

export interface AiPixelDrawerProps {
  readonly open: boolean;
  readonly currentCanvasSize: number;
  readonly onClose: () => void;
  readonly onLoadSpriteAsProject: (project: SpriteProject) => void;
  readonly onInsertSpriteAsLayer: (sprite: GeneratedSpriteSpec) => void;
  readonly onAddPalette: (palette: PixelPalette) => void;
}

function GeneratedSpritePreview({ sprite }: { readonly sprite: GeneratedSpriteSpec }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const scale = 10;
    canvas.width = 16 * scale;
    canvas.height = 16 * scale;
    ctx.imageSmoothingEnabled = false;

    for (let y = 0; y < 16; y += 1) {
      for (let x = 0; x < 16; x += 1) {
        ctx.fillStyle = (x + y) % 2 === 0 ? '#272a34' : '#313542';
        ctx.fillRect(x * scale, y * scale, scale, scale);
        const hex = sprite.grid[y * 16 + x];
        if (hex) {
          const [r, g, b, a] = hexToRgba(hex);
          if (a > 0) {
            ctx.fillStyle = `rgb(${r},${g},${b})`;
            ctx.fillRect(x * scale, y * scale, scale, scale);
          }
        }
      }
    }
  }, [sprite]);

  return (
    <canvas
      ref={canvasRef}
      width={160}
      height={160}
      className="pixelated h-40 w-40 rounded border border-[#454b5e] shadow-inner"
    />
  );
}

export function AiPixelDrawer({
  open,
  currentCanvasSize,
  onClose,
  onLoadSpriteAsProject,
  onInsertSpriteAsLayer,
  onAddPalette,
}: AiPixelDrawerProps) {
  const [tab, setTab] = useState<AiPixelTab>('sprite');

  // Tab 1: Text -> 16x16 Pixel Sprite
  const [spritePrompt, setSpritePrompt] = useState('');
  const [spriteBusy, setSpriteBusy] = useState(false);
  const [spriteRawStream, setSpriteRawStream] = useState('');
  const [generatedSprite, setGeneratedSprite] = useState<GeneratedSpriteSpec | null>(null);
  const [appliedNotice, setAppliedNotice] = useState('');

  // Tab 2: Cohesive Palette & Shading Ramp
  const [palettePrompt, setPalettePrompt] = useState('');
  const [paletteBusy, setPaletteBusy] = useState(false);
  const [paletteRawStream, setPaletteRawStream] = useState('');
  const [generatedPalette, setGeneratedPalette] = useState<GeneratedPaletteSpec | null>(null);
  const [paletteAddedNotice, setPaletteAddedNotice] = useState('');

  const [errorMessage, setErrorMessage] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  const anyBusy = spriteBusy || paletteBusy;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (document.activeElement?.tagName.toUpperCase() === 'NIMI-SHELL') return;
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  if (!open) return null;

  const stopActive = () => {
    abortRef.current?.abort();
    abortRef.current = null;
  };

  const handleGenerateSprite = async () => {
    if (!spritePrompt.trim()) {
      setErrorMessage('Please describe the 16×16 sprite you want to generate.');
      return;
    }
    stopActive();
    const controller = new AbortController();
    abortRef.current = controller;
    setSpriteBusy(true);
    setErrorMessage('');
    setAppliedNotice('');
    setSpriteRawStream('');
    setGeneratedSprite(null);

    const outcome = await streamGenerateSprite({
      prompt: spritePrompt,
      signal: controller.signal,
      onDelta: (_delta, accumulated) => setSpriteRawStream(accumulated),
    });

    if (abortRef.current === controller) abortRef.current = null;
    setSpriteBusy(false);

    if (outcome.status === 'connection-required' || outcome.status === 'cancelled') {
      return;
    }
    if (outcome.status === 'failed') {
      setErrorMessage(outcome.message);
      return;
    }
    setGeneratedSprite(outcome.sprite);
  };

  const handleGeneratePalette = async () => {
    if (!palettePrompt.trim()) {
      setErrorMessage('Please describe the mood, biome, or lighting for your palette.');
      return;
    }
    stopActive();
    const controller = new AbortController();
    abortRef.current = controller;
    setPaletteBusy(true);
    setErrorMessage('');
    setPaletteAddedNotice('');
    setPaletteRawStream('');
    setGeneratedPalette(null);

    const outcome = await streamGeneratePalette({
      prompt: palettePrompt,
      signal: controller.signal,
      onDelta: (_delta, accumulated) => setPaletteRawStream(accumulated),
    });

    if (abortRef.current === controller) abortRef.current = null;
    setPaletteBusy(false);

    if (outcome.status === 'connection-required' || outcome.status === 'cancelled') {
      return;
    }
    if (outcome.status === 'failed') {
      setErrorMessage(outcome.message);
      return;
    }
    setGeneratedPalette(outcome.palette);
  };

  const handleApplySpriteAsProject = () => {
    if (!generatedSprite) return;
    const project = materializeSpriteProject(generatedSprite);
    onLoadSpriteAsProject(project);
    setAppliedNotice(`Loaded "${project.name}" onto live 16×16 canvas.`);
  };

  const handleInsertLayer = () => {
    if (!generatedSprite) return;
    onInsertSpriteAsLayer(generatedSprite);
    setAppliedNotice(`Inserted "${generatedSprite.name}" as a new layer.`);
  };

  const handleApplyPalette = () => {
    if (!generatedPalette) return;
    const palette = materializePixelPalette(generatedPalette);
    onAddPalette(palette);
    setPaletteAddedNotice(`Added "${palette.name}" (${palette.colors.length} swatches) to palettes.`);
  };

  return (
    <div
      data-testid="pixel-ai-drawer"
      role="dialog"
      aria-label="AI Sprite & Palette Designer"
      className="fixed inset-y-0 right-0 z-40 flex w-full max-w-[440px] flex-col border-l border-[#3e4457] bg-[#21242e] text-[#e6e9f2] shadow-[0_0_48px_rgba(0,0,0,0.65)]"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#34394a] bg-[#272b37] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[#7c8dbf]/20 text-[#a5b7f0]">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-white">
              AI Sprite &amp; Palette Designer
            </h2>
            <p className="text-[11px] text-[#98a0b5]">
              On-demand 16×16 pixel sprite &amp; hue-shifted palette generator
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close AI Designer"
          className="rounded p-1.5 text-[#9ba3b8] hover:bg-[#353a4a] hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Model selector pill — mounted ONLY inside this on-demand AI drawer */}
      <div className="flex items-center justify-between border-b border-[#2f3342] bg-[#1d2029] px-4 py-2">
        <span className="text-[11px] font-medium uppercase tracking-wider text-[#8c94aa]">
          Model Slot
        </span>
        <nimi-model-pill slot-id={SLOT_PIXEL_ARTIST}></nimi-model-pill>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-2 border-b border-[#34394a] bg-[#242834] p-1 gap-1">
        <button
          type="button"
          onClick={() => {
            setTab('sprite');
            setErrorMessage('');
          }}
          className={`flex items-center justify-center gap-1.5 rounded py-1.5 text-xs font-medium transition-colors ${
            tab === 'sprite'
              ? 'bg-[#363c50] text-white shadow-sm'
              : 'text-[#98a0b5] hover:text-white'
          }`}
        >
          <Wand2 className="h-3.5 w-3.5" />
          16×16 Pixel Sprite
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('palette');
            setErrorMessage('');
          }}
          className={`flex items-center justify-center gap-1.5 rounded py-1.5 text-xs font-medium transition-colors ${
            tab === 'palette'
              ? 'bg-[#363c50] text-white shadow-sm'
              : 'text-[#98a0b5] hover:text-white'
          }`}
        >
          <Palette className="h-3.5 w-3.5" />
          Shading Palette
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {errorMessage && (
          <div
            data-testid="pixel-ai-error"
            role="alert"
            className="flex items-start gap-2 rounded-md border border-rose-500/40 bg-rose-950/50 p-3 text-xs text-rose-200"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{errorMessage}</span>
          </div>
        )}

        {tab === 'sprite' ? (
          <>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="pixel-ai-sprite-prompt"
                  className="text-xs font-medium text-[#cfd5e6]"
                >
                  Describe a 16×16 retro sprite
                </label>
                <button
                  type="button"
                  data-testid="pixel-ai-sample-btn"
                  onClick={() => {
                    setSpritePrompt(SAMPLE_SPRITE_PROMPT);
                    setErrorMessage('');
                  }}
                  className="rounded border border-[#444b61] bg-[#2a2e3c] px-2 py-0.5 text-[11px] font-medium text-[#b8c6f2] hover:bg-[#353b4d]"
                >
                  Load Sample
                </button>
              </div>
              <textarea
                id="pixel-ai-sprite-prompt"
                data-testid="pixel-ai-input"
                rows={3}
                value={spritePrompt}
                onChange={(e) => setSpritePrompt(e.target.value)}
                placeholder="e.g., A glowing emerald mana potion bottle with a cork stopper"
                className="w-full rounded-md border border-[#3d4357] bg-[#181a22] p-2.5 text-xs text-[#e6e9f2] placeholder-[#6c7389] focus:border-[#7c8dbf] focus:outline-none"
              />
              <div className="flex flex-wrap gap-1.5">
                {QUICK_SPRITE_PROMPTS.slice(1).map((idea) => (
                  <button
                    key={idea}
                    type="button"
                    onClick={() => setSpritePrompt(idea)}
                    className="rounded bg-[#2a2e3b] px-2 py-1 text-[10px] text-[#a7b0c7] hover:bg-[#353b4d] hover:text-white"
                  >
                    {idea.replace(/^A /, '').slice(0, 32)}…
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="pixel-ai-generate-btn"
                disabled={anyBusy}
                onClick={() => void handleGenerateSprite()}
                className="flex flex-1 items-center justify-center gap-2 rounded-md bg-[#6b7ec2] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#7d90d6] disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {spriteBusy ? 'Generating 16×16 Sprite…' : 'Generate 16×16 Sprite'}
              </button>
              {spriteBusy && (
                <button
                  type="button"
                  onClick={stopActive}
                  className="flex items-center gap-1 rounded-md border border-rose-500/50 bg-rose-950/60 px-3 py-2 text-xs font-medium text-rose-200 hover:bg-rose-900/70"
                >
                  <Square className="h-3 w-3 fill-current" />
                  Stop
                </button>
              )}
            </div>

            {spriteBusy && spriteRawStream && (
              <div className="rounded-md border border-[#353a4d] bg-[#171920] p-2.5">
                <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-[#8c94aa]">
                  Streaming pixel map…
                </div>
                <pre className="max-h-36 overflow-auto whitespace-pre-wrap break-all font-mono text-[10px] text-[#a9b3cb]">
                  {spriteRawStream}
                </pre>
              </div>
            )}

            {generatedSprite && (
              <div className="space-y-3 rounded-lg border border-[#3f465c] bg-[#1a1d26] p-3.5">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-semibold text-white">
                      {generatedSprite.name}
                    </div>
                    <div className="text-[11px] text-[#949cb2]">
                      16×16 px · {Object.keys(generatedSprite.palette).length} colors ·{' '}
                      {generatedSprite.paintedPixels} painted pixels
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <GeneratedSpritePreview sprite={generatedSprite} />
                  <div className="flex-1 space-y-1.5">
                    <div className="text-[10px] font-medium uppercase tracking-wider text-[#8c94aa]">
                      Extracted Palette
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(generatedSprite.palette).map(([key, hex]) => (
                        <div
                          key={key}
                          className="flex items-center gap-1 rounded border border-[#3a4054] bg-[#242834] px-1.5 py-0.5 text-[10px] font-mono text-[#cfd5e6]"
                          title={`${key}: ${hex}`}
                        >
                          <span
                            className="h-2.5 w-2.5 rounded-[2px] border border-white/20"
                            style={{ backgroundColor: hex }}
                          />
                          <span>{key}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex flex-col gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="pixel-ai-apply-btn"
                    onClick={handleApplySpriteAsProject}
                    className="flex w-full items-center justify-center gap-2 rounded-md bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Load onto Canvas (New 16×16 Project)
                  </button>
                  <button
                    type="button"
                    onClick={handleInsertLayer}
                    className="flex w-full items-center justify-center gap-2 rounded-md border border-[#454c64] bg-[#272b38] px-3 py-1.5 text-xs font-medium text-[#d8def0] hover:bg-[#32384a]"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    Insert as Layer on Current {currentCanvasSize}×{currentCanvasSize} Canvas
                  </button>
                </div>

                {appliedNotice && (
                  <div className="rounded border border-emerald-500/30 bg-emerald-950/40 px-2.5 py-1.5 text-[11px] text-emerald-200">
                    {appliedNotice}
                  </div>
                )}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="pixel-ai-palette-prompt"
                  className="text-xs font-medium text-[#cfd5e6]"
                >
                  Describe palette theme &amp; lighting
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setPalettePrompt(SAMPLE_PALETTE_PROMPT);
                    setErrorMessage('');
                  }}
                  className="rounded border border-[#444b61] bg-[#2a2e3c] px-2 py-0.5 text-[11px] font-medium text-[#b8c6f2] hover:bg-[#353b4d]"
                >
                  Load Sample
                </button>
              </div>
              <textarea
                id="pixel-ai-palette-prompt"
                rows={3}
                value={palettePrompt}
                onChange={(e) => setPalettePrompt(e.target.value)}
                placeholder="e.g., Cozy sunset coastal town with warm coral shadows and seafoam accents"
                className="w-full rounded-md border border-[#3d4357] bg-[#181a22] p-2.5 text-xs text-[#e6e9f2] placeholder-[#6c7389] focus:border-[#7c8dbf] focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={anyBusy}
                onClick={() => void handleGeneratePalette()}
                className="flex flex-1 items-center justify-center gap-2 rounded-md bg-[#6b7ec2] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#7d90d6] disabled:opacity-50"
              >
                <Palette className="h-3.5 w-3.5" />
                {paletteBusy ? 'Designing Shading Ramp…' : 'Generate 8–12 Color Palette'}
              </button>
              {paletteBusy && (
                <button
                  type="button"
                  onClick={stopActive}
                  className="flex items-center gap-1 rounded-md border border-rose-500/50 bg-rose-950/60 px-3 py-2 text-xs font-medium text-rose-200 hover:bg-rose-900/70"
                >
                  <Square className="h-3 w-3 fill-current" />
                  Stop
                </button>
              )}
            </div>

            {paletteBusy && paletteRawStream && (
              <div className="rounded-md border border-[#353a4d] bg-[#171920] p-2.5">
                <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-all font-mono text-[10px] text-[#a9b3cb]">
                  {paletteRawStream}
                </pre>
              </div>
            )}

            {generatedPalette && (
              <div className="space-y-3 rounded-lg border border-[#3f465c] bg-[#1a1d26] p-3.5">
                <div>
                  <div className="text-xs font-semibold text-white">
                    {generatedPalette.name}
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#949cb2]">
                    {generatedPalette.description}
                  </p>
                </div>

                {/* Ramp strip */}
                <div className="flex h-8 w-full overflow-hidden rounded border border-[#454b5e]">
                  {generatedPalette.swatches.map((swatch) => (
                    <div
                      key={swatch.hex}
                      className="flex-1"
                      style={{ backgroundColor: swatch.hex }}
                      title={`${swatch.name} (${swatch.hex})`}
                    />
                  ))}
                </div>

                {/* Detailed swatches */}
                <div className="grid grid-cols-2 gap-1.5">
                  {generatedPalette.swatches.map((swatch) => (
                    <div
                      key={swatch.hex}
                      className="flex items-center gap-2 rounded border border-[#33384a] bg-[#232733] px-2 py-1"
                    >
                      <span
                        className="h-4 w-4 shrink-0 rounded-sm border border-white/20"
                        style={{ backgroundColor: swatch.hex }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[11px] font-medium text-[#e6e9f2]">
                          {swatch.name}
                        </div>
                        <div className="font-mono text-[10px] text-[#8f97ad]">
                          {swatch.hex} · {swatch.role}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleApplyPalette}
                  className="flex w-full items-center justify-center gap-2 rounded-md bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  <Check className="h-3.5 w-3.5" />
                  Add Palette to Studio
                </button>

                {paletteAddedNotice && (
                  <div className="rounded border border-emerald-500/30 bg-emerald-950/40 px-2.5 py-1.5 text-[11px] text-emerald-200">
                    {paletteAddedNotice}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Footer note */}
      <div className="border-t border-[#2f3342] bg-[#1b1e27] px-4 py-2 text-[10px] text-[#7f879d]">
        AI-generated sprites and shading ramps are editable pixel maps. Refine pixels freely on the live canvas after applying.
      </div>
    </div>
  );
}
