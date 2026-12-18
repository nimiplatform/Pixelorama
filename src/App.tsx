import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Copy,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FilePlus2,
  FlipHorizontal2,
  FlipVertical2,
  FolderOpen,
  Grid3x3,
  Image as ImageIcon,
  Layers,
  Minus,
  PaintBucket,
  Pause,
  Pencil,
  Pipette,
  Play,
  Plus,
  Redo2,
  Save,
  SkipBack,
  SkipForward,
  Slash,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AiPixelDrawer } from './components/AiPixelDrawer';
import { FrameThumbnail } from './components/FrameThumbnail';
import { PixelCanvas } from './components/PixelCanvas';
import type { GeneratedSpriteSpec } from './nimi/pixel-artist';
import { startPassiveNimiLifecycleObserver } from './nimi/runtime';
import { attachSpritesProvider } from './nimi/sprites-provider';
import {
  addFrameToProject,
  addLayerToProject,
  CANVAS_SIZES,
  createBlankProject,
  createEmptyGrid,
  createHistory,
  createId,
  deleteFrameFromProject,
  deleteLayerFromProject,
  duplicateLayerInProject,
  exportFramePngDataUrl,
  exportSpritesheetPngDataUrl,
  MAX_FPS,
  MAX_ZOOM,
  MIN_FPS,
  MIN_ZOOM,
  normalizeHexColor,
  pushHistory,
  redoHistory,
  reorderLayerInProject,
  undoHistory,
  updateActiveCel,
} from './pixelorama/canvas-engine';
import {
  createDefaultWorkspace,
  loadWorkspace,
  parseImportedProjectJson,
  saveWorkspace,
  serializeProjectJson,
} from './pixelorama/storage';
import type {
  BrushSize,
  CanvasSize,
  HistoryStack,
  PixeloramaWorkspace,
  PixelPalette,
  PixelTool,
  SpriteProject,
  SymmetryState,
} from './pixelorama/types';

function recommendedZoomForSize(size: CanvasSize): number {
  if (size <= 16) return 18;
  if (size <= 24) return 14;
  if (size <= 32) return 10;
  return 6;
}

function triggerDownload(href: string, filename: string): void {
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function PixeloramaCubeMark() {
  return (
    <svg
      viewBox="0 0 8 8"
      className="h-5 w-5 shrink-0"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <rect x="1" y="0" width="2" height="6" fill="#3a72c4" />
      <rect x="0" y="1" width="1" height="5" fill="#3a72c4" />
      <rect x="3" y="0" width="2" height="1" fill="#37a862" />
      <rect x="3" y="1" width="2" height="1" fill="#dcdbb8" />
      <rect x="2" y="2" width="1" height="3" fill="#dcdbb8" />
      <rect x="5" y="2" width="1" height="3" fill="#dcdbb8" />
      <rect x="3" y="4" width="2" height="1" fill="#dcdbb8" />
      <rect x="3" y="2" width="2" height="2" fill="#440b19" />
      <rect x="3" y="5" width="2" height="2" fill="#37a862" />
      <rect x="5" y="0" width="2" height="6" fill="#a82348" />
      <rect x="7" y="1" width="1" height="5" fill="#a82348" />
      <rect x="0" y="6" width="1" height="1" fill="#440b19" />
      <rect x="7" y="6" width="1" height="1" fill="#440b19" />
      <rect x="1" y="6" width="2" height="1" fill="#3a72c4" />
      <rect x="5" y="6" width="2" height="1" fill="#a82348" />
      <rect x="1" y="7" width="6" height="1" fill="#440b19" />
    </svg>
  );
}

export default function App() {
  const [workspace, setWorkspace] = useState<PixeloramaWorkspace>(() => loadWorkspace());
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;

  const activeProject = useMemo(
    () =>
      workspace.projects.find((p) => p.id === workspace.activeProjectId) ??
      workspace.projects[0],
    [workspace.projects, workspace.activeProjectId],
  );

  const activePalette = useMemo(
    () =>
      workspace.palettes.find((p) => p.id === workspace.activePaletteId) ??
      workspace.palettes[0],
    [workspace.palettes, workspace.activePaletteId],
  );

  // Per-active-project Undo/Redo stack (up to 50 steps)
  const [history, setHistory] = useState<HistoryStack<SpriteProject>>(() =>
    createHistory(activeProject),
  );

  // Studio tool state
  const [tool, setTool] = useState<PixelTool>('pencil');
  const [brushSize, setBrushSize] = useState<BrushSize>(1);
  const [rectFilled, setRectFilled] = useState<boolean>(false);
  const [primaryColor, setPrimaryColor] = useState<string>('#63c74d');
  const [secondaryColor, setSecondaryColor] = useState<string>('#181425');
  const [zoom, setZoom] = useState<number>(() => recommendedZoomForSize(activeProject.width));
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [onionSkin, setOnionSkin] = useState<boolean>(false);
  const [symmetry, setSymmetry] = useState<SymmetryState>({
    horizontal: false,
    vertical: false,
  });

  // Animation playback state
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [previewFrameIdx, setPreviewFrameIdx] = useState<number>(0);

  // Dialogs & transient toast feedback
  const [aiDrawerOpen, setAiDrawerOpen] = useState<boolean>(false);
  const [newProjectOpen, setNewProjectOpen] = useState<boolean>(false);
  const [newProjectName, setNewProjectName] = useState<string>('New Sprite');
  const [newProjectSize, setNewProjectSize] = useState<CanvasSize>(16);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const flashStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
  }, []);

  useEffect(() => {
    if (!statusMessage) return;
    const timer = window.setTimeout(() => setStatusMessage(''), 3200);
    return () => window.clearTimeout(timer);
  }, [statusMessage]);

  // Persist workspace to localStorage
  useEffect(() => {
    saveWorkspace(workspace);
  }, [workspace]);

  // Passive Nimi lifecycle observer & cross-app sprites integration provider
  // Never calls requireNimiRuntime() on load; NEVER clears local canvas on transient disconnect.
  useEffect(() => {
    const stopLifecycle = startPassiveNimiLifecycleObserver();
    const stopProvider = attachSpritesProvider({
      readWorkspace: () => workspaceRef.current,
    });
    return () => {
      stopLifecycle();
      stopProvider();
    };
  }, []);

  // Live animation loop for Preview Box & active playback frame
  useEffect(() => {
    if (!isPlaying || activeProject.frames.length <= 1) {
      setPreviewFrameIdx(activeProject.activeFrameIndex);
      return;
    }
    const intervalMs = Math.max(40, Math.round(1000 / Math.max(MIN_FPS, activeProject.fps)));
    const timer = window.setInterval(() => {
      setPreviewFrameIdx((prev) => (prev + 1) % activeProject.frames.length);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, activeProject.fps, activeProject.frames.length, activeProject.activeFrameIndex]);

  // Keep previewFrameIdx synced when scrubbing while paused
  useEffect(() => {
    if (!isPlaying) {
      setPreviewFrameIdx(activeProject.activeFrameIndex);
    }
  }, [isPlaying, activeProject.activeFrameIndex]);

  // Replace active project inside workspace + record undo snapshot
  const commitProjectChange = useCallback(
    (updater: (current: SpriteProject) => SpriteProject, recordUndo = true) => {
      setWorkspace((prev) => {
        const current =
          prev.projects.find((p) => p.id === prev.activeProjectId) ?? prev.projects[0];
        const nextProject = updater(current);
        if (nextProject === current) return prev;

        if (recordUndo) {
          setHistory((h) => pushHistory(h, nextProject));
        } else {
          setHistory((h) => ({ ...h, present: nextProject }));
        }

        return {
          ...prev,
          projects: prev.projects.map((p) => (p.id === nextProject.id ? nextProject : p)),
        };
      });
    },
    [],
  );

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      if (prev.past.length === 0) return prev;
      const nextHist = undoHistory(prev);
      setWorkspace((ws) => ({
        ...ws,
        projects: ws.projects.map((p) =>
          p.id === nextHist.present.id ? nextHist.present : p,
        ),
      }));
      return nextHist;
    });
  }, []);

  const handleRedo = useCallback(() => {
    setHistory((prev) => {
      if (prev.future.length === 0) return prev;
      const nextHist = redoHistory(prev);
      setWorkspace((ws) => ({
        ...ws,
        projects: ws.projects.map((p) =>
          p.id === nextHist.present.id ? nextHist.present : p,
        ),
      }));
      return nextHist;
    });
  }, []);

  const handleSelectProject = useCallback(
    (projectId: string) => {
      const target = workspace.projects.find((p) => p.id === projectId);
      if (!target) return;
      setIsPlaying(false);
      setWorkspace((prev) => ({ ...prev, activeProjectId: target.id }));
      setHistory(createHistory(target));
      setZoom(recommendedZoomForSize(target.width));
    },
    [workspace.projects],
  );

  const handleCreateProject = () => {
    const project = createBlankProject(newProjectName || 'Untitled Sprite', newProjectSize);
    setWorkspace((prev) => ({
      ...prev,
      projects: [project, ...prev.projects],
      activeProjectId: project.id,
    }));
    setHistory(createHistory(project));
    setZoom(recommendedZoomForSize(project.width));
    setIsPlaying(false);
    setNewProjectOpen(false);
    setNewProjectName('New Sprite');
    flashStatus(`Created ${project.width}×${project.height} project "${project.name}".`);
  };

  const handleDeleteCurrentProject = () => {
    if (workspace.projects.length <= 1) return;
    const remaining = workspace.projects.filter((p) => p.id !== activeProject.id);
    const next = remaining[0];
    setWorkspace((prev) => ({
      ...prev,
      projects: remaining,
      activeProjectId: next.id,
    }));
    setHistory(createHistory(next));
    setZoom(recommendedZoomForSize(next.width));
    setIsPlaying(false);
    flashStatus(`Deleted "${activeProject.name}".`);
  };

  const handleCommitGrid = useCallback(
    (nextGrid: string[]) => {
      commitProjectChange((project) => updateActiveCel(project, nextGrid), true);
    },
    [commitProjectChange],
  );

  const handlePickColor = useCallback((hex: string, target: 'primary' | 'secondary') => {
    if (target === 'secondary') {
      setSecondaryColor(hex);
    } else {
      setPrimaryColor(hex);
    }
  }, []);

  // Keyboard shortcuts (safe when typing in inputs)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        handleRedo();
        return;
      }

      const key = event.key.toLowerCase();
      if (key === 'b') setTool('pencil');
      else if (key === 'e') setTool('eraser');
      else if (key === 'g') setTool('fill');
      else if (key === 'i') setTool('eyedropper');
      else if (key === 'l') setTool('line');
      else if (key === 'r') setTool('rect');
      else if (key === 'x') {
        setPrimaryColor(secondaryColor);
        setSecondaryColor(primaryColor);
      } else if (key === ' ') {
        event.preventDefault();
        setIsPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo, primaryColor, secondaryColor]);

  // Exports & JSON persistence
  const handleExportFramePng = () => {
    const dataUrl = exportFramePngDataUrl(activeProject, activeProject.activeFrameIndex, 8);
    if (!dataUrl) return;
    const safeName = activeProject.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    triggerDownload(dataUrl, `${safeName}-frame-${activeProject.activeFrameIndex + 1}.png`);
    flashStatus(`Exported frame ${activeProject.activeFrameIndex + 1} as PNG.`);
  };

  const handleExportSpritesheetPng = () => {
    const dataUrl = exportSpritesheetPngDataUrl(activeProject, 8);
    if (!dataUrl) return;
    const safeName = activeProject.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    triggerDownload(dataUrl, `${safeName}-spritesheet-${activeProject.frames.length}f.png`);
    flashStatus(`Exported ${activeProject.frames.length}-frame horizontal spritesheet PNG.`);
  };

  const handleExportProjectJson = () => {
    const json = serializeProjectJson(activeProject);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const safeName = activeProject.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    triggerDownload(url, `${safeName}.pixelorama.json`);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    flashStatus(`Saved "${activeProject.name}" project JSON.`);
  };

  const handleImportProjectFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    void file.text().then((text) => {
      const imported = parseImportedProjectJson(text);
      if (!imported) {
        flashStatus('Invalid Pixelorama project JSON file.');
        return;
      }
      const uniqueProject: SpriteProject = workspace.projects.some((p) => p.id === imported.id)
        ? { ...imported, id: createId('prj') }
        : imported;
      setWorkspace((prev) => ({
        ...prev,
        projects: [uniqueProject, ...prev.projects],
        activeProjectId: uniqueProject.id,
      }));
      setHistory(createHistory(uniqueProject));
      setZoom(recommendedZoomForSize(uniqueProject.width));
      setIsPlaying(false);
      flashStatus(`Imported "${uniqueProject.name}" (${uniqueProject.width}×${uniqueProject.height}).`);
    });
  };

  // AI Drawer callbacks
  const handleLoadAiSpriteAsProject = (project: SpriteProject) => {
    setWorkspace((prev) => ({
      ...prev,
      projects: [project, ...prev.projects],
      activeProjectId: project.id,
    }));
    setHistory(createHistory(project));
    setZoom(recommendedZoomForSize(project.width));
    setIsPlaying(false);
    flashStatus(`Loaded AI sprite "${project.name}" onto 16×16 canvas.`);
  };

  const handleInsertAiSpriteAsLayer = (sprite: GeneratedSpriteSpec) => {
    commitProjectChange((project) => {
      const targetGrid = createEmptyGrid(project.width, project.height);
      const offsetX = Math.floor((project.width - sprite.width) / 2);
      const offsetY = Math.floor((project.height - sprite.height) / 2);
      for (let y = 0; y < sprite.height; y += 1) {
        for (let x = 0; x < sprite.width; x += 1) {
          const tx = x + offsetX;
          const ty = y + offsetY;
          if (tx >= 0 && tx < project.width && ty >= 0 && ty < project.height) {
            targetGrid[ty * project.width + tx] = sprite.grid[y * sprite.width + x];
          }
        }
      }
      return addLayerToProject(project, sprite.name, targetGrid);
    }, true);
    flashStatus(`Inserted "${sprite.name}" as a new layer.`);
  };

  const handleAddAiPalette = (palette: PixelPalette) => {
    setWorkspace((prev) => ({
      ...prev,
      palettes: [...prev.palettes, palette],
      activePaletteId: palette.id,
    }));
    if (palette.colors[0]) {
      setPrimaryColor(palette.colors[0]);
    }
    flashStatus(`Added palette "${palette.name}".`);
  };

  const handleAddSwatchToPalette = () => {
    const hex = normalizeHexColor(primaryColor);
    if (!hex) return;
    setWorkspace((prev) => ({
      ...prev,
      palettes: prev.palettes.map((pal) =>
        pal.id === prev.activePaletteId && !pal.colors.includes(hex)
          ? { ...pal, colors: [...pal.colors, hex] }
          : pal,
      ),
    }));
  };

  const handleResetStarters = () => {
    const fresh = createDefaultWorkspace();
    setWorkspace(fresh);
    setHistory(createHistory(fresh.projects[0]));
    setZoom(recommendedZoomForSize(fresh.projects[0].width));
    setIsPlaying(false);
    flashStatus('Restored built-in animated starter sprite projects.');
  };

  const activeLayer =
    activeProject.layers.find((l) => l.id === activeProject.activeLayerId) ??
    activeProject.layers[0];

  const toolsList: readonly {
    readonly id: PixelTool;
    readonly label: string;
    readonly shortcut: string;
    readonly testId?: string;
    readonly icon: React.ReactNode;
  }[] = [
    {
      id: 'pencil',
      label: 'Pencil',
      shortcut: 'B',
      testId: 'pixel-tool-pencil',
      icon: <Pencil className="h-4 w-4" />,
    },
    {
      id: 'eraser',
      label: 'Eraser',
      shortcut: 'E',
      icon: <Eraser className="h-4 w-4" />,
    },
    {
      id: 'fill',
      label: 'Flood Fill (Bucket)',
      shortcut: 'G',
      testId: 'pixel-tool-fill',
      icon: <PaintBucket className="h-4 w-4" />,
    },
    {
      id: 'eyedropper',
      label: 'Eyedropper',
      shortcut: 'I',
      icon: <Pipette className="h-4 w-4" />,
    },
    {
      id: 'line',
      label: 'Line (Bresenham)',
      shortcut: 'L',
      icon: <Slash className="h-4 w-4" />,
    },
    {
      id: 'rect',
      label: 'Rectangle',
      shortcut: 'R',
      icon: <Square className="h-4 w-4" />,
    },
  ];

  // Visual layers list ordered top-to-bottom (matching visual z-order)
  const layersTopDown = [...activeProject.layers].reverse();

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#181a20] text-[#e6e9f2]">
      {/* Top Pixelorama Studio Header */}
      <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[#343949] bg-[#242732] px-3">
        {/* Left: Brand + Project Switcher + Editable Name */}
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center gap-2 pr-1">
            <PixeloramaCubeMark />
            <span className="hidden text-xs font-bold tracking-wide text-white sm:inline">
              Pixelorama
            </span>
          </div>

          <span className="h-4 w-px bg-[#3b4052]" />

          <select
            aria-label="Switch sprite project"
            value={activeProject.id}
            onChange={(e) => handleSelectProject(e.target.value)}
            className="max-w-[175px] rounded border border-[#3d4254] bg-[#1c1f28] px-2 py-1 text-xs text-[#e6e9f2] focus:border-[#7c8dbf] focus:outline-none"
          >
            {workspace.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.width}×{p.height})
              </option>
            ))}
          </select>

          <input
            type="text"
            data-testid="pixel-project-name"
            aria-label="Active project name"
            value={activeProject.name}
            onChange={(e) =>
              commitProjectChange((proj) => ({ ...proj, name: e.target.value }), false)
            }
            className="w-40 rounded border border-transparent bg-[#1f222c] px-2 py-1 text-xs font-medium text-white hover:border-[#3d4254] focus:border-[#7c8dbf] focus:bg-[#171921] focus:outline-none"
          />

          <button
            type="button"
            onClick={() => setNewProjectOpen((o) => !o)}
            title="New Sprite Project"
            className="flex items-center gap-1 rounded border border-[#3f4558] bg-[#2c303e] px-2 py-1 text-xs font-medium text-[#d6dced] hover:bg-[#373c4d]"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
            <span className="hidden md:inline">New</span>
          </button>

          {workspace.projects.length > 1 && (
            <button
              type="button"
              onClick={handleDeleteCurrentProject}
              title="Delete Current Project"
              className="rounded p-1 text-[#8f97ad] hover:bg-rose-950/60 hover:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Center: Undo/Redo, Zoom, Grid, Symmetry */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleUndo}
            disabled={history.past.length === 0}
            title={`Undo (${history.past.length}/50, Ctrl+Z)`}
            className="rounded p-1.5 text-[#c8cfe0] hover:bg-[#343949] disabled:opacity-35"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={history.future.length === 0}
            title={`Redo (${history.future.length}, Ctrl+Y)`}
            className="rounded p-1.5 text-[#c8cfe0] hover:bg-[#343949] disabled:opacity-35"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>

          <span className="mx-1 h-4 w-px bg-[#3b4052]" />

          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(MIN_ZOOM, z - 2))}
            title="Zoom Out"
            className="rounded p-1.5 text-[#c8cfe0] hover:bg-[#343949]"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-9 text-center font-mono text-[11px] text-[#b4bdd4]">{zoom}x</span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z + 2))}
            title="Zoom In"
            className="rounded p-1.5 text-[#c8cfe0] hover:bg-[#343949]"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>

          <span className="mx-1 h-4 w-px bg-[#3b4052]" />

          <button
            type="button"
            onClick={() => setShowGrid((g) => !g)}
            title="Toggle Pixel Grid"
            aria-pressed={showGrid}
            className={`rounded p-1.5 transition-colors ${
              showGrid
                ? 'bg-[#3e4661] text-[#b6c5f5]'
                : 'text-[#8f97ad] hover:bg-[#343949] hover:text-white'
            }`}
          >
            <Grid3x3 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() =>
              setSymmetry((s) => ({ ...s, horizontal: !s.horizontal }))
            }
            title="Horizontal Mirror Symmetry"
            aria-pressed={symmetry.horizontal}
            className={`flex items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium transition-colors ${
              symmetry.horizontal
                ? 'bg-[#464f73] text-white ring-1 ring-[#818cf8]'
                : 'text-[#8f97ad] hover:bg-[#343949] hover:text-white'
            }`}
          >
            <FlipHorizontal2 className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Mirror H</span>
          </button>
          <button
            type="button"
            onClick={() =>
              setSymmetry((s) => ({ ...s, vertical: !s.vertical }))
            }
            title="Vertical Mirror Symmetry"
            aria-pressed={symmetry.vertical}
            className={`flex items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium transition-colors ${
              symmetry.vertical
                ? 'bg-[#5c3d59] text-white ring-1 ring-[#f472b6]'
                : 'text-[#8f97ad] hover:bg-[#343949] hover:text-white'
            }`}
          >
            <FlipVertical2 className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Mirror V</span>
          </button>
        </div>

        {/* Right: Exports + On-Demand AI Sprite Designer */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleExportFramePng}
            title="Export Current Frame as PNG"
            className="flex items-center gap-1 rounded border border-[#3d4254] bg-[#2a2e3b] px-2 py-1 text-[11px] font-medium text-[#d6dced] hover:bg-[#363b4c]"
          >
            <ImageIcon className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">PNG</span>
          </button>
          <button
            type="button"
            onClick={handleExportSpritesheetPng}
            title="Export All Frames as Horizontal Spritesheet PNG"
            className="flex items-center gap-1 rounded border border-[#3d4254] bg-[#2a2e3b] px-2 py-1 text-[11px] font-medium text-[#d6dced] hover:bg-[#363b4c]"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Sheet</span>
          </button>
          <button
            type="button"
            onClick={handleExportProjectJson}
            title="Save Project JSON"
            className="rounded border border-[#3d4254] bg-[#2a2e3b] p-1.5 text-[#c8cfe0] hover:bg-[#363b4c]"
          >
            <Save className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            title="Load Project JSON"
            className="rounded border border-[#3d4254] bg-[#2a2e3b] p-1.5 text-[#c8cfe0] hover:bg-[#363b4c]"
          >
            <FolderOpen className="h-3.5 w-3.5" />
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportProjectFile}
            className="hidden"
          />

          <button
            type="button"
            data-testid="pixel-open-ai-btn"
            onClick={() => setAiDrawerOpen(true)}
            className="flex items-center gap-1.5 rounded-md bg-[#6477ba] px-2.5 py-1 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#768ad0]"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>AI Designer</span>
          </button>
        </div>
      </header>

      {/* New Project Popover Bar */}
      {newProjectOpen && (
        <div className="flex flex-wrap items-center gap-3 border-b border-[#3e4458] bg-[#2a2e3c] px-4 py-2 text-xs">
          <span className="font-semibold text-white">New Sprite Canvas:</span>
          <input
            type="text"
            value={newProjectName}
            onChange={(e) => setNewProjectName(e.target.value)}
            placeholder="Sprite project name"
            className="w-44 rounded border border-[#454b60] bg-[#191b23] px-2 py-1 text-xs text-white focus:border-[#7c8dbf] focus:outline-none"
          />
          <div className="flex items-center gap-1">
            {CANVAS_SIZES.map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setNewProjectSize(sz)}
                className={`rounded px-2 py-1 font-mono text-[11px] ${
                  newProjectSize === sz
                    ? 'bg-[#6b7ec2] font-semibold text-white'
                    : 'bg-[#1e212b] text-[#a5aec4] hover:bg-[#353a4c]'
                }`}
              >
                {sz}×{sz}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={handleCreateProject}
            className="rounded bg-emerald-600 px-3 py-1 font-semibold text-white hover:bg-emerald-500"
          >
            Create
          </button>
          <button
            type="button"
            onClick={() => setNewProjectOpen(false)}
            className="rounded px-2 py-1 text-[#98a0b5] hover:text-white"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleResetStarters}
            className="ml-auto text-[11px] text-[#8f97ad] underline hover:text-white"
          >
            Restore Starter Projects
          </button>
        </div>
      )}

      {/* Main 3-Column Studio Body */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left Vertical Tool Dock */}
        <aside className="flex w-[148px] shrink-0 flex-col justify-between border-r border-[#333847] bg-[#222530] p-2.5">
          <div className="space-y-3">
            <div>
              <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#878fa6]">
                Tools
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {toolsList.map((item) => {
                  const active = tool === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={item.testId}
                      onClick={() => setTool(item.id)}
                      title={`${item.label} (${item.shortcut})`}
                      aria-pressed={active}
                      className={`flex flex-col items-center justify-center gap-1 rounded-md border py-2 text-[10px] font-medium transition-colors ${
                        active
                          ? 'border-[#8fa4e8] bg-[#3a4261] text-white shadow-inner'
                          : 'border-[#33384a] bg-[#292d3a] text-[#aeb6cb] hover:border-[#4a5168] hover:text-white'
                      }`}
                    >
                      {item.icon}
                      <span className="truncate">{item.label.split(' ')[0]}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Tool-specific Options */}
            {(tool === 'pencil' || tool === 'eraser' || tool === 'line') && (
              <div className="space-y-1.5 rounded-md border border-[#313646] bg-[#1c1f28] p-2">
                <div className="flex items-center justify-between text-[10px] text-[#949cb2]">
                  <span>Brush Size</span>
                  <span className="font-mono text-white">{brushSize}px</span>
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {([1, 2, 3, 4] as const).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setBrushSize(sz)}
                      className={`rounded py-1 font-mono text-[10px] ${
                        brushSize === sz
                          ? 'bg-[#6b7ec2] font-semibold text-white'
                          : 'bg-[#2a2e3c] text-[#a5aec4] hover:bg-[#353b4c]'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {tool === 'rect' && (
              <div className="space-y-1.5 rounded-md border border-[#313646] bg-[#1c1f28] p-2">
                <div className="text-[10px] text-[#949cb2]">Rectangle Mode</div>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    onClick={() => setRectFilled(false)}
                    className={`rounded py-1 text-[10px] font-medium ${
                      !rectFilled
                        ? 'bg-[#6b7ec2] text-white'
                        : 'bg-[#2a2e3c] text-[#a5aec4]'
                    }`}
                  >
                    Outline
                  </button>
                  <button
                    type="button"
                    onClick={() => setRectFilled(true)}
                    className={`rounded py-1 text-[10px] font-medium ${
                      rectFilled
                        ? 'bg-[#6b7ec2] text-white'
                        : 'bg-[#2a2e3c] text-[#a5aec4]'
                    }`}
                  >
                    Filled
                  </button>
                </div>
              </div>
            )}

            {/* Primary & Secondary Color Swatch Picker */}
            <div className="space-y-2 rounded-md border border-[#313646] bg-[#1c1f28] p-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#878fa6]">
                  Colors
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setPrimaryColor(secondaryColor);
                    setSecondaryColor(primaryColor);
                  }}
                  title="Swap Primary & Secondary Colors (X)"
                  className="rounded p-0.5 text-[#98a0b5] hover:bg-[#2f3444] hover:text-white"
                >
                  <ArrowUpDown className="h-3 w-3" />
                </button>
              </div>
              <div className="flex items-center gap-2">
                <label className="relative block h-8 w-8 cursor-pointer overflow-hidden rounded border-2 border-white/80 shadow">
                  <input
                    type="color"
                    aria-label="Primary color"
                    value={primaryColor}
                    onChange={(e) => setPrimaryColor(e.target.value)}
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  />
                  <span
                    className="block h-full w-full"
                    style={{ backgroundColor: primaryColor }}
                  />
                </label>
                <label className="relative block h-6 w-6 cursor-pointer overflow-hidden rounded border border-[#5a627a]">
                  <input
                    type="color"
                    aria-label="Secondary color"
                    value={secondaryColor}
                    onChange={(e) => setSecondaryColor(e.target.value)}
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  />
                  <span
                    className="block h-full w-full"
                    style={{ backgroundColor: secondaryColor }}
                  />
                </label>
                <span className="font-mono text-[10px] uppercase text-[#c8cfe0]">
                  {primaryColor}
                </span>
              </div>
            </div>
          </div>

          {statusMessage && (
            <div className="rounded border border-[#444e70] bg-[#2a3045] p-2 text-[10px] leading-snug text-[#cdd8fa]">
              {statusMessage}
            </div>
          )}
        </aside>

        {/* Center Pixel Canvas Viewport */}
        <PixelCanvas
          project={activeProject}
          tool={tool}
          primaryColor={primaryColor}
          secondaryColor={secondaryColor}
          brushSize={brushSize}
          rectFilled={rectFilled}
          zoom={zoom}
          showGrid={showGrid}
          onionSkin={onionSkin}
          symmetry={symmetry}
          onCommitGrid={handleCommitGrid}
          onPickColor={handlePickColor}
          onZoomChange={setZoom}
        />

        {/* Right Studio Dock: Live Animation Preview + Palettes + Layers */}
        <aside className="flex w-[268px] shrink-0 flex-col border-l border-[#333847] bg-[#222530] overflow-y-auto">
          {/* 1. Live Animation Preview Box */}
          <section className="border-b border-[#313646] p-3">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#98a0b5]">
                Animation Preview
              </h2>
              <span className="font-mono text-[10px] text-[#8f97ad]">
                F{previewFrameIdx + 1}/{activeProject.frames.length} · {activeProject.fps} FPS
              </span>
            </div>
            <div className="flex items-center gap-3">
              <div className="px-checkerboard flex h-24 w-24 shrink-0 items-center justify-center rounded border border-[#42485c] p-1">
                <FrameThumbnail
                  project={activeProject}
                  frameIndex={previewFrameIdx}
                  sizePx={84}
                />
              </div>
              <div className="flex flex-1 flex-col gap-2">
                <button
                  type="button"
                  data-testid="pixel-play-btn"
                  aria-pressed={isPlaying}
                  onClick={() => setIsPlaying((p) => !p)}
                  className={`flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    isPlaying
                      ? 'bg-amber-600 text-white hover:bg-amber-500'
                      : 'bg-emerald-600 text-white hover:bg-emerald-500'
                  }`}
                >
                  {isPlaying ? (
                    <>
                      <Pause className="h-3.5 w-3.5 fill-current" />
                      Pause
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5 fill-current" />
                      Play Loop
                    </>
                  )}
                </button>

                <label className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-[#98a0b5]">
                    <span>Speed</span>
                    <span className="font-mono text-white">{activeProject.fps} FPS</span>
                  </div>
                  <input
                    type="range"
                    min={MIN_FPS}
                    max={MAX_FPS}
                    value={activeProject.fps}
                    onChange={(e) =>
                      commitProjectChange(
                        (proj) => ({ ...proj, fps: Number(e.target.value) }),
                        false,
                      )
                    }
                    className="h-1.5 w-full accent-[#7c8dbf]"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => setOnionSkin((o) => !o)}
                  aria-pressed={onionSkin}
                  className={`rounded border px-2 py-1 text-[10px] font-medium transition-colors ${
                    onionSkin
                      ? 'border-rose-400/60 bg-rose-950/50 text-rose-200'
                      : 'border-[#3a4054] bg-[#2a2e3b] text-[#a7b0c7] hover:text-white'
                  }`}
                >
                  Onion Skin: {onionSkin ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>
          </section>

          {/* 2. Curated Pixel Palettes */}
          <section className="border-b border-[#313646] p-3">
            <div className="mb-2 flex items-center justify-between gap-1.5">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#98a0b5]">
                Palettes
              </h2>
              <button
                type="button"
                onClick={handleAddSwatchToPalette}
                title="Add active color swatch to current palette"
                className="flex items-center gap-0.5 rounded border border-[#3d4254] bg-[#2a2e3b] px-1.5 py-0.5 text-[10px] text-[#c8cfe0] hover:bg-[#363c4f]"
              >
                <Plus className="h-2.5 w-2.5" />
                Swatch
              </button>
            </div>
            <select
              aria-label="Select color palette"
              value={activePalette.id}
              onChange={(e) =>
                setWorkspace((prev) => ({ ...prev, activePaletteId: e.target.value }))
              }
              className="mb-2 w-full rounded border border-[#3d4254] bg-[#1a1d25] px-2 py-1 text-xs text-[#e6e9f2] focus:border-[#7c8dbf] focus:outline-none"
            >
              {workspace.palettes.map((pal) => (
                <option key={pal.id} value={pal.id}>
                  {pal.name} ({pal.colors.length})
                </option>
              ))}
            </select>
            <div className="grid grid-cols-8 gap-1">
              {activePalette.colors.map((hex) => {
                const isSelected = primaryColor.toLowerCase() === hex.toLowerCase();
                return (
                  <button
                    key={hex}
                    type="button"
                    title={hex}
                    aria-label={`Select color ${hex}`}
                    onClick={() => setPrimaryColor(hex)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setSecondaryColor(hex);
                    }}
                    className={`h-6 w-full rounded-[3px] border transition-transform hover:scale-105 ${
                      isSelected
                        ? 'border-white ring-1 ring-white z-10'
                        : 'border-black/40'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                );
              })}
            </div>
          </section>

          {/* 3. Multi-Layer Stack */}
          <section className="flex flex-1 flex-col p-3 min-h-[170px]">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-[#8fa4e8]" />
                <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#98a0b5]">
                  Layers
                </h2>
                <span
                  data-testid="pixel-layer-count"
                  className="rounded bg-[#2e3344] px-1.5 py-0.5 font-mono text-[10px] text-[#d6dced]"
                >
                  {activeProject.layers.length}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => commitProjectChange((p) => addLayerToProject(p), true)}
                  title="Add Layer"
                  className="rounded border border-[#3d4254] bg-[#2a2e3b] p-1 text-[#d6dced] hover:bg-[#373d50]"
                >
                  <Plus className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    commitProjectChange(
                      (p) => duplicateLayerInProject(p, p.activeLayerId),
                      true,
                    )
                  }
                  title="Duplicate Active Layer"
                  className="rounded border border-[#3d4254] bg-[#2a2e3b] p-1 text-[#d6dced] hover:bg-[#373d50]"
                >
                  <Copy className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  disabled={activeProject.layers.length <= 1}
                  onClick={() =>
                    commitProjectChange(
                      (p) => deleteLayerFromProject(p, p.activeLayerId),
                      true,
                    )
                  }
                  title="Delete Active Layer"
                  className="rounded border border-[#3d4254] bg-[#2a2e3b] p-1 text-[#d6dced] hover:bg-rose-950/60 hover:text-rose-300 disabled:opacity-35"
                >
                  <Minus className="h-3 w-3" />
                </button>
              </div>
            </div>

            {/* Active layer opacity slider */}
            {activeLayer && (
              <div className="mb-2 rounded border border-[#313646] bg-[#1a1d25] px-2 py-1.5">
                <div className="mb-1 flex items-center justify-between text-[10px] text-[#949cb2]">
                  <span>Opacity ({activeLayer.name})</span>
                  <span className="font-mono text-white">{activeLayer.opacity}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={activeLayer.opacity}
                  onChange={(e) => {
                    const opacity = Number(e.target.value);
                    commitProjectChange(
                      (p) => ({
                        ...p,
                        layers: p.layers.map((l) =>
                          l.id === activeLayer.id ? { ...l, opacity } : l,
                        ),
                      }),
                      false,
                    );
                  }}
                  className="h-1.5 w-full accent-[#7c8dbf]"
                />
              </div>
            )}

            {/* Layer stack rows */}
            <div className="space-y-1">
              {layersTopDown.map((layer) => {
                const isSelected = layer.id === activeProject.activeLayerId;
                const bottomIndex = activeProject.layers.findIndex((l) => l.id === layer.id);
                const canMoveUp = bottomIndex < activeProject.layers.length - 1;
                const canMoveDown = bottomIndex > 0;
                return (
                  <div
                    key={layer.id}
                    onClick={() =>
                      commitProjectChange(
                        (p) => ({ ...p, activeLayerId: layer.id }),
                        false,
                      )
                    }
                    className={`flex cursor-pointer items-center gap-1.5 rounded border px-2 py-1.5 text-xs transition-colors ${
                      isSelected
                        ? 'border-[#7c8dbf] bg-[#333a54] text-white'
                        : 'border-[#313646] bg-[#1e212b] text-[#b4bdd4] hover:bg-[#282c3a]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        commitProjectChange(
                          (p) => ({
                            ...p,
                            layers: p.layers.map((l) =>
                              l.id === layer.id ? { ...l, visible: !l.visible } : l,
                            ),
                          }),
                          true,
                        );
                      }}
                      title={layer.visible ? 'Hide Layer' : 'Show Layer'}
                      className="rounded p-0.5 text-[#98a0b5] hover:text-white"
                    >
                      {layer.visible ? (
                        <Eye className="h-3.5 w-3.5" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5 opacity-45" />
                      )}
                    </button>
                    <span className="flex-1 truncate text-[11px] font-medium">
                      {layer.name}
                    </span>
                    <span className="font-mono text-[10px] text-[#8d96ad]">
                      {layer.opacity}%
                    </span>
                    <button
                      type="button"
                      disabled={!canMoveUp}
                      onClick={(e) => {
                        e.stopPropagation();
                        commitProjectChange(
                          (p) => reorderLayerInProject(p, layer.id, 'up'),
                          true,
                        );
                      }}
                      title="Move Layer Up"
                      className="rounded p-0.5 text-[#8f97ad] hover:text-white disabled:opacity-25"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={!canMoveDown}
                      onClick={(e) => {
                        e.stopPropagation();
                        commitProjectChange(
                          (p) => reorderLayerInProject(p, layer.id, 'down'),
                          true,
                        );
                      }}
                      title="Move Layer Down"
                      className="rounded p-0.5 text-[#8f97ad] hover:text-white disabled:opacity-25"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </aside>
      </div>

      {/* Bottom Animation Cel Timeline Dock */}
      <footer className="flex h-[112px] shrink-0 flex-col border-t border-[#343949] bg-[#21242f]">
        <div className="flex h-8 shrink-0 items-center justify-between border-b border-[#2e3240] bg-[#262a36] px-3">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#98a0b5]">
              Animation Timeline
            </span>
            <span
              data-testid="pixel-frame-count"
              className="rounded bg-[#31374a] px-1.5 py-0.5 font-mono text-[10px] text-[#e6e9f2]"
            >
              {activeProject.frames.length} {activeProject.frames.length === 1 ? 'frame' : 'frames'}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                commitProjectChange(
                  (p) => ({
                    ...p,
                    activeFrameIndex:
                      (p.activeFrameIndex - 1 + p.frames.length) % p.frames.length,
                  }),
                  false,
                )
              }
              title="Previous Frame"
              className="rounded p-1 text-[#c2c9dc] hover:bg-[#353b4d]"
            >
              <SkipBack className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                commitProjectChange(
                  (p) => ({
                    ...p,
                    activeFrameIndex: (p.activeFrameIndex + 1) % p.frames.length,
                  }),
                  false,
                )
              }
              title="Next Frame"
              className="rounded p-1 text-[#c2c9dc] hover:bg-[#353b4d]"
            >
              <SkipForward className="h-3.5 w-3.5" />
            </button>

            <span className="mx-1 h-4 w-px bg-[#3b4052]" />

            <button
              type="button"
              onClick={() => commitProjectChange((p) => addFrameToProject(p, false), true)}
              className="flex items-center gap-1 rounded border border-[#3d4254] bg-[#2c3140] px-2 py-0.5 text-[11px] font-medium text-[#dfe4f2] hover:bg-[#383e52]"
            >
              <Plus className="h-3 w-3" />
              Add Frame
            </button>
            <button
              type="button"
              onClick={() => commitProjectChange((p) => addFrameToProject(p, true), true)}
              className="flex items-center gap-1 rounded border border-[#3d4254] bg-[#2c3140] px-2 py-0.5 text-[11px] font-medium text-[#dfe4f2] hover:bg-[#383e52]"
            >
              <Copy className="h-3 w-3" />
              Duplicate
            </button>
            <button
              type="button"
              disabled={activeProject.frames.length <= 1}
              onClick={() =>
                commitProjectChange(
                  (p) => deleteFrameFromProject(p, p.activeFrameIndex),
                  true,
                )
              }
              className="flex items-center gap-1 rounded border border-[#3d4254] bg-[#2c3140] px-2 py-0.5 text-[11px] font-medium text-[#dfe4f2] hover:bg-rose-950/60 hover:text-rose-200 disabled:opacity-35"
            >
              <Trash2 className="h-3 w-3" />
              Delete
            </button>
          </div>
        </div>

        {/* Frame thumbnail cel strip */}
        <div className="flex flex-1 items-center gap-2 overflow-x-auto px-3 py-1.5">
          {activeProject.frames.map((frame, idx) => {
            const isSelected = idx === activeProject.activeFrameIndex;
            const isPreviewTick = isPlaying && idx === previewFrameIdx;
            return (
              <button
                key={frame.id}
                type="button"
                onClick={() =>
                  commitProjectChange((p) => ({ ...p, activeFrameIndex: idx }), false)
                }
                className={`group relative flex shrink-0 flex-col items-center rounded-md border p-1 transition-all ${
                  isSelected
                    ? 'border-[#8fa4e8] bg-[#333b56] shadow-md'
                    : isPreviewTick
                      ? 'border-emerald-400/70 bg-[#263532]'
                      : 'border-[#33384a] bg-[#1b1e27] hover:border-[#4b526a]'
                }`}
              >
                <div className="px-checkerboard rounded-[2px] border border-black/30 p-0.5">
                  <FrameThumbnail project={activeProject} frameIndex={idx} sizePx={44} />
                </div>
                <span className="mt-0.5 font-mono text-[10px] text-[#aeb6cb]">
                  #{idx + 1}
                </span>
              </button>
            );
          })}
        </div>
      </footer>

      {/* On-demand AI Sprite & Palette Designer Drawer */}
      <AiPixelDrawer
        open={aiDrawerOpen}
        currentCanvasSize={activeProject.width}
        onClose={() => setAiDrawerOpen(false)}
        onLoadSpriteAsProject={handleLoadAiSpriteAsProject}
        onInsertSpriteAsLayer={handleInsertAiSpriteAsLayer}
        onAddPalette={handleAddAiPalette}
      />
    </div>
  );
}
