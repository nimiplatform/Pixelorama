import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import {
  NimiStudioDrawer,
  type StudioAiHistoryEntry,
} from './components/NimiStudioDrawer';
import {
  bootPixeloramaGodot,
  type PixeloramaEngineBridge,
  type PixeloramaProjectSummary,
} from './godot/pixelorama-bridge';
import { startPassiveNimiLifecycleObserver } from './nimi/runtime';

interface AppProps {
  readonly bootEngine?: (
    onProgress?: (current: number, total: number) => void,
  ) => Promise<PixeloramaEngineBridge>;
}

function defaultBootPixelorama(
  onProgress?: (current: number, total: number) => void,
): Promise<PixeloramaEngineBridge> {
  return bootPixeloramaGodot('canvas', onProgress);
}

export default function App({ bootEngine = defaultBootPixelorama }: AppProps) {
  const [bridge, setBridge] = useState<PixeloramaEngineBridge | null>(null);
  const [summary, setSummary] = useState<PixeloramaProjectSummary | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [history, setHistory] = useState<readonly StudioAiHistoryEntry[]>([]);

  useEffect(() => {
    const stopObserver = startPassiveNimiLifecycleObserver({
      onSessionReset: () => {
        // Clear account-bound AI proposal history only; never disturb the active Pixelorama canvas or .pxo project.
        setHistory([]);
      },
    });
    return () => {
      stopObserver();
    };
  }, []);

  useEffect(() => {
    let active = true;
    void bootEngine((current, total) => {
      if (active) setProgress({ current, total });
    })
      .then((engine) => {
        if (!active) return;
        setBridge(engine);
        try {
          setSummary(engine.getProjectSummary());
        } catch {
          // Summary refreshes on demand once active project settles.
        }
      })
      .catch((error) => {
        if (!active) return;
        setBootError(error instanceof Error ? error.message : String(error));
      });
    return () => {
      active = false;
    };
  }, [bootEngine]);

  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.current / progress.total) * 100))
      : null;

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#25252a]">
      <canvas
        id="canvas"
        aria-label="Pixelorama Godot 4.8 Pixel Art Studio"
        className="block h-full w-full touch-none select-none"
      />

      {!bridge && !bootError ? (
        <div
          id="loading"
          role="status"
          className="pointer-events-none fixed inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-[#25252a]/90 text-sm text-slate-300"
        >
          <span>Loading Pixelorama (Godot 4.8 WebAssembly)…</span>
          {pct !== null ? (
            <span className="font-mono text-xs text-slate-400">{pct}%</span>
          ) : null}
        </div>
      ) : null}

      {bootError ? (
        <div
          role="alert"
          className="fixed inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-[#25252a] p-6 text-center text-slate-200"
        >
          <h1 className="text-base font-semibold">Could not start Pixelorama WebAssembly engine</h1>
          <p className="max-w-md text-xs text-slate-400">
            Pixelorama requires WebAssembly and WebGL2 support.
          </p>
          <code className="max-w-lg break-words rounded bg-slate-900 px-3 py-2 text-[11px] text-rose-300">
            {bootError}
          </code>
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => {
          if (bridge) {
            try {
              setSummary(bridge.getProjectSummary());
            } catch {
              // Keep last known summary.
            }
          }
          setDrawerOpen((prev) => !prev);
        }}
        className="fixed right-3 bottom-3 z-30 inline-flex items-center gap-1.5 rounded-full border border-slate-700/90 bg-slate-950/90 px-3.5 py-2 text-xs font-medium text-slate-100 shadow-lg backdrop-blur hover:border-sky-400/70 hover:bg-slate-900"
      >
        <Sparkles className="h-3.5 w-3.5 text-sky-400" />
        AI Studio &amp; .pxo
      </button>

      <NimiStudioDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        bridge={bridge}
        summary={summary}
        history={history}
        onHistoryChange={setHistory}
        onSummaryUpdated={setSummary}
      />
    </main>
  );
}
