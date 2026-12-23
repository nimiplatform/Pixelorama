import { useRef, useState } from 'react';
import {
  Download,
  FolderOpen,
  Layers,
  Palette,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  fetchExamplePxoBytes,
  type PixeloramaEngineBridge,
  type PixeloramaProjectSummary,
} from '../godot/pixelorama-bridge';
import {
  generatePixelArtistProposal,
  PIXEL_ARTIST_SLOT_ID,
  type PixelArtistProposal,
} from '../nimi/pixel-artist';

export interface StudioAiHistoryEntry {
  readonly id: string;
  readonly prompt: string;
  readonly proposal: PixelArtistProposal;
  readonly applied?: boolean;
}

interface NimiStudioDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly bridge: PixeloramaEngineBridge | null;
  readonly summary: PixeloramaProjectSummary | null;
  readonly history: readonly StudioAiHistoryEntry[];
  readonly onHistoryChange: (
    updater: (prev: readonly StudioAiHistoryEntry[]) => readonly StudioAiHistoryEntry[],
  ) => void;
  readonly onSummaryUpdated: (next: PixeloramaProjectSummary) => void;
}

const EXAMPLE_PXO_FILES = [
  { file: 'animated_layer_effect.pxo', label: 'Animated Layer Effect' },
  { file: 'tilemap_with_autotiling.pxo', label: 'Tilemap Autotiling' },
  { file: '3d_layer_drawing.pxo', label: '3D Layer Drawing' },
] as const;

export function NimiStudioDrawer({
  open,
  onClose,
  bridge,
  summary,
  history,
  onHistoryChange,
  onSummaryUpdated,
}: NimiStudioDrawerProps) {
  const [mode, setMode] = useState<'sprite' | 'palette'>('sprite');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const handleRefresh = () => {
    if (!bridge) return;
    try {
      onSummaryUpdated(bridge.getProjectSummary());
      setNotice(null);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    }
  };

  const handleImportPxo = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !bridge) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const next = bridge.openPxoBytes(file.name, bytes);
      onSummaryUpdated(next);
      setNotice(
        `Opened ${file.name} (${next.width}×${next.height}, ${next.layerCount} layers, ${next.frameCount} frames).`,
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    }
  };

  const handleLoadExample = async (fileName: string) => {
    if (!bridge) return;
    try {
      const bytes = await fetchExamplePxoBytes(fileName);
      const next = bridge.openPxoBytes(fileName, bytes);
      onSummaryUpdated(next);
      setNotice(
        `Loaded upstream ${fileName} (${next.width}×${next.height}, ${next.layerCount} layers, ${next.frameCount} frames).`,
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    }
  };

  const handleExportPxo = () => {
    if (!bridge) return;
    try {
      const exported = bridge.exportPxoBytes();
      const copy = new Uint8Array(exported.bytes.byteLength);
      copy.set(exported.bytes);
      const blob = new Blob([copy], { type: 'application/x-pixelorama' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = exported.fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setNotice(`Exported ${exported.fileName} (${exported.byteLength.toLocaleString()} bytes).`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    }
  };

  const handleGenerate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!bridge || busy) return;
    const trimmed = prompt.trim();
    if (!trimmed) return;

    setBusy(true);
    setNotice(null);
    try {
      const result = await generatePixelArtistProposal(mode, trimmed);
      if (result.status === 'ok') {
        const entry: StudioAiHistoryEntry = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          prompt: trimmed,
          proposal: result.proposal,
        };
        onHistoryChange((prev) => [entry, ...prev].slice(0, 12));
        setPrompt('');
      } else if (result.status === 'connection-required') {
        if (!result.prompted) {
          setNotice('Connect Nimi in Nimi Center to run the AI Sprite & Palette Designer.');
        }
      } else if (result.status === 'error') {
        setNotice(result.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleApplyProposal = (entryId: string) => {
    if (!bridge) return;
    const entry = history.find((item) => item.id === entryId);
    if (!entry) return;
    try {
      if (entry.proposal.kind === 'sprite') {
        const next = bridge.importSpriteLayer(
          entry.proposal.name,
          entry.proposal.width,
          entry.proposal.height,
          entry.proposal.pixels,
        );
        onSummaryUpdated(next);
        setNotice(`Imported sprite "${entry.proposal.name}" as a real Pixelorama layer.`);
      } else {
        const imported = bridge.importPalette(entry.proposal.name, entry.proposal.colors);
        setNotice(`Imported palette "${imported.name}" (${imported.colorCount} colors) into Pixelorama.`);
      }
      onHistoryChange((prev) =>
        prev.map((item) => (item.id === entryId ? { ...item, applied: true } : item)),
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <aside
      aria-label="Pixelorama Project and AI Studio Drawer"
      className="fixed top-3 right-3 bottom-16 z-30 flex w-[360px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-xl border border-slate-700/80 bg-slate-950/95 text-slate-100 shadow-2xl backdrop-blur"
    >
      <header className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-sky-400" />
          <h2 className="text-sm font-semibold tracking-tight">AI Studio &amp; .pxo</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close drawer"
          className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
        <section className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-medium text-slate-200">
              {summary ? `${summary.name} (.pxo v${summary.pxoVersion})` : 'Waiting for Pixelorama…'}
            </span>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={!bridge}
              aria-label="Refresh project summary"
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-40"
            >
              <RefreshCw className="h-3 w-3" />
              Refresh
            </button>
          </div>
          {summary ? (
            <dl className="grid grid-cols-2 gap-2 text-[11px] text-slate-300">
              <div className="rounded bg-slate-950/70 px-2 py-1">
                <dt className="text-slate-500">Canvas</dt>
                <dd className="font-mono text-sm text-slate-100">
                  {summary.width}×{summary.height}
                </dd>
              </div>
              <div className="rounded bg-slate-950/70 px-2 py-1">
                <dt className="text-slate-500">Layers</dt>
                <dd className="font-mono text-sm text-slate-100">{summary.layerCount}</dd>
              </div>
              <div className="rounded bg-slate-950/70 px-2 py-1">
                <dt className="text-slate-500">Frames</dt>
                <dd className="font-mono text-sm text-slate-100">{summary.frameCount}</dd>
              </div>
              <div className="rounded bg-slate-950/70 px-2 py-1">
                <dt className="text-slate-500">FPS</dt>
                <dd className="font-mono text-sm text-slate-100">{summary.fps}</dd>
              </div>
            </dl>
          ) : null}

          <div className="mt-3 flex gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pxo"
              onChange={handleImportPxo}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={!bridge}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 font-medium text-slate-100 hover:bg-slate-700 disabled:opacity-40"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              Open .pxo
            </button>
            <button
              type="button"
              onClick={handleExportPxo}
              disabled={!bridge}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 font-medium text-slate-100 hover:bg-slate-700 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Export .pxo
            </button>
          </div>

          <div className="mt-2 space-y-1">
            <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500">
              Upstream .pxo Examples
            </div>
            <div className="flex flex-wrap gap-1.5">
              {EXAMPLE_PXO_FILES.map((ex) => (
                <button
                  key={ex.file}
                  type="button"
                  disabled={!bridge}
                  onClick={() => void handleLoadExample(ex.file)}
                  className="rounded border border-slate-700/80 bg-slate-950/80 px-2 py-1 text-[10px] text-slate-300 hover:border-sky-500/70 hover:text-white disabled:opacity-40"
                >
                  {ex.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="space-y-2 rounded-lg border border-slate-800 bg-slate-900/70 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-slate-200">AI Sprite &amp; Palette Designer</span>
            <nimi-model-pill slot-id={PIXEL_ARTIST_SLOT_ID}></nimi-model-pill>
          </div>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setMode('sprite')}
              className={`inline-flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium ${
                mode === 'sprite'
                  ? 'bg-sky-600 text-white'
                  : 'border border-slate-700 bg-slate-950 text-slate-300'
              }`}
            >
              <Layers className="h-3 w-3" />
              16×16 Sprite
            </button>
            <button
              type="button"
              onClick={() => setMode('palette')}
              className={`inline-flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium ${
                mode === 'palette'
                  ? 'bg-sky-600 text-white'
                  : 'border border-slate-700 bg-slate-950 text-slate-300'
              }`}
            >
              <Palette className="h-3 w-3" />
              Color Palette
            </button>
          </div>
          <form onSubmit={handleGenerate} className="space-y-2">
            <textarea
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              rows={3}
              placeholder={
                mode === 'sprite'
                  ? 'e.g. Emerald RPG mana potion bottle with cork stopper'
                  : 'e.g. Sunset cyberpunk rooftop shading ramp'
              }
              className="w-full resize-none rounded-md border border-slate-700 bg-slate-950 p-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!bridge || busy || prompt.trim().length === 0}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-sky-500 px-3 py-1.5 font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-40"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {busy
                ? 'Generating…'
                : mode === 'sprite'
                  ? 'Generate 16×16 Sprite'
                  : 'Generate Palette'}
            </button>
          </form>
        </section>

        {notice ? (
          <div
            role="status"
            className="rounded-md border border-sky-500/40 bg-sky-950/40 px-3 py-2 text-[11px] text-sky-200"
          >
            {notice}
          </div>
        ) : null}

        {history.length > 0 ? (
          <section className="space-y-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              AI Proposals
            </h3>
            {history.map((entry) => (
              <div
                key={entry.id}
                className="space-y-2 rounded-lg border border-slate-800 bg-slate-900/60 p-3"
              >
                <div className="text-[11px] text-slate-400">&ldquo;{entry.prompt}&rdquo;</div>
                <div className="font-medium text-slate-100">{entry.proposal.name}</div>
                {entry.proposal.kind === 'palette' ? (
                  <div className="flex flex-wrap gap-1">
                    {entry.proposal.colors.map((hex) => (
                      <span
                        key={hex}
                        title={hex}
                        style={{ backgroundColor: hex }}
                        className="h-5 w-5 rounded border border-white/20"
                      />
                    ))}
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-300">
                    {entry.proposal.width}×{entry.proposal.height} sprite layer ready to import
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => handleApplyProposal(entry.id)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-500"
                >
                  {entry.applied
                    ? 'Import Again'
                    : entry.proposal.kind === 'sprite'
                      ? 'Add as Pixelorama Layer'
                      : 'Add as Project Palette'}
                </button>
              </div>
            ))}
          </section>
        ) : null}
      </div>
    </aside>
  );
}
