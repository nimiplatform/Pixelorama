import { useCallback, useEffect, useRef, useState } from 'react';
import {
  compositeFrame,
  compositeFrameHexGrid,
  drawLineOnGrid,
  drawRectOnGrid,
  drawStrokeSegment,
  floodFill,
  getActiveCel,
  getBrushFootprint,
  getSymmetryPoints,
  isInBounds,
  MAX_ZOOM,
  MIN_ZOOM,
  pixelIndex,
  renderRgbaToCanvas,
  stampBrush,
} from '../pixelorama/canvas-engine';
import type {
  BrushSize,
  PixelTool,
  Point,
  SpriteProject,
  SymmetryState,
} from '../pixelorama/types';

export interface PixelCanvasProps {
  readonly project: SpriteProject;
  readonly tool: PixelTool;
  readonly primaryColor: string;
  readonly secondaryColor: string;
  readonly brushSize: BrushSize;
  readonly rectFilled: boolean;
  readonly zoom: number;
  readonly showGrid: boolean;
  readonly onionSkin: boolean;
  readonly symmetry: SymmetryState;
  readonly onCommitGrid: (nextGrid: string[]) => void;
  readonly onPickColor: (hex: string, target: 'primary' | 'secondary') => void;
  readonly onZoomChange: (nextZoom: number) => void;
}

export function PixelCanvas({
  project,
  tool,
  primaryColor,
  secondaryColor,
  brushSize,
  rectFilled,
  zoom,
  showGrid,
  onionSkin,
  symmetry,
  onCommitGrid,
  onPickColor,
  onZoomChange,
}: PixelCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hoverPoint, setHoverPoint] = useState<Point | null>(null);
  const [draftGrid, setDraftGrid] = useState<string[] | null>(null);

  const dragStateRef = useRef<{
    active: boolean;
    button: number;
    startPoint: Point;
    lastPoint: Point;
    baseGrid: string[];
    workingGrid: string[];
  } | null>(null);

  const canvasWidthPx = project.width * zoom;
  const canvasHeightPx = project.height * zoom;

  const clientToPixel = useCallback(
    (clientX: number, clientY: number): Point | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const x = Math.floor(((clientX - rect.left) / rect.width) * project.width);
      const y = Math.floor(((clientY - rect.top) / rect.height) * project.height);
      if (!isInBounds(x, y, project.width, project.height)) return null;
      return { x, y };
    },
    [project.width, project.height],
  );

  // Render canvas whenever project, draft preview, hover cursor, zoom, grid, onion skin, or symmetry changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = canvasWidthPx;
    canvas.height = canvasHeightPx;
    ctx.imageSmoothingEnabled = false;

    // 1. Checkerboard transparency background
    const checkSize = Math.max(4, Math.floor(zoom / 2));
    for (let y = 0; y < canvasHeightPx; y += checkSize) {
      for (let x = 0; x < canvasWidthPx; x += checkSize) {
        const isDark = ((x / checkSize) + (y / checkSize)) % 2 === 0;
        ctx.fillStyle = isDark ? '#272a34' : '#313542';
        ctx.fillRect(x, y, checkSize, checkSize);
      }
    }

    // 2. Onion skinning (previous frame rose tint, next frame cyan tint)
    if (onionSkin && project.frames.length > 1) {
      const prevIdx =
        (project.activeFrameIndex - 1 + project.frames.length) % project.frames.length;
      const nextIdx = (project.activeFrameIndex + 1) % project.frames.length;

      if (prevIdx !== project.activeFrameIndex) {
        const prevRgba = compositeFrame(project, prevIdx);
        renderRgbaToCanvas(ctx, prevRgba, project.width, project.height, zoom, {
          tint: [244, 63, 94, 0.3],
        });
      }
      if (nextIdx !== project.activeFrameIndex && nextIdx !== prevIdx) {
        const nextRgba = compositeFrame(project, nextIdx);
        renderRgbaToCanvas(ctx, nextRgba, project.width, project.height, zoom, {
          tint: [56, 189, 248, 0.3],
        });
      }
    }

    // 3. Active frame compositing (with live draft cel override during drag)
    const renderProject: SpriteProject = draftGrid
      ? {
          ...project,
          frames: project.frames.map((frame, idx) =>
            idx === project.activeFrameIndex
              ? {
                  ...frame,
                  cels: {
                    ...frame.cels,
                    [project.activeLayerId]: draftGrid,
                  },
                }
              : frame,
          ),
        }
      : project;

    const rgba = compositeFrame(renderProject, project.activeFrameIndex);
    renderRgbaToCanvas(ctx, rgba, project.width, project.height, zoom);

    // 4. Pixel grid overlay
    if (showGrid && zoom >= 6) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 1; x < project.width; x += 1) {
        const px = x * zoom + 0.5;
        ctx.moveTo(px, 0);
        ctx.lineTo(px, canvasHeightPx);
      }
      for (let y = 1; y < project.height; y += 1) {
        const py = y * zoom + 0.5;
        ctx.moveTo(0, py);
        ctx.lineTo(canvasWidthPx, py);
      }
      ctx.stroke();
    }

    // 5. Mirror symmetry guide axes
    if (symmetry.horizontal) {
      ctx.save();
      ctx.strokeStyle = 'rgba(129, 140, 248, 0.8)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      const midX = (project.width * zoom) / 2;
      ctx.moveTo(midX, 0);
      ctx.lineTo(midX, canvasHeightPx);
      ctx.stroke();
      ctx.restore();
    }
    if (symmetry.vertical) {
      ctx.save();
      ctx.strokeStyle = 'rgba(244, 114, 182, 0.8)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      const midY = (project.height * zoom) / 2;
      ctx.moveTo(0, midY);
      ctx.lineTo(canvasWidthPx, midY);
      ctx.stroke();
      ctx.restore();
    }

    // 6. Crisp hover brush preview + mirrored ghosts
    if (hoverPoint && !dragStateRef.current?.active) {
      const footprint =
        tool === 'pencil' || tool === 'eraser' || tool === 'line'
          ? getBrushFootprint(hoverPoint.x, hoverPoint.y, brushSize)
          : [hoverPoint];

      ctx.save();
      for (const fp of footprint) {
        if (!isInBounds(fp.x, fp.y, project.width, project.height)) continue;
        const mirrored = getSymmetryPoints(
          fp.x,
          fp.y,
          project.width,
          project.height,
          symmetry,
        );
        for (let i = 0; i < mirrored.length; i += 1) {
          const pt = mirrored[i];
          const isPrimaryCursor = i === 0;
          ctx.strokeStyle = isPrimaryCursor
            ? 'rgba(255, 255, 255, 0.92)'
            : 'rgba(152, 172, 232, 0.72)';
          ctx.lineWidth = 1;
          ctx.strokeRect(pt.x * zoom + 0.5, pt.y * zoom + 0.5, zoom - 1, zoom - 1);
          if (tool === 'pencil' && primaryColor) {
            ctx.fillStyle = `${primaryColor}55`;
            ctx.fillRect(pt.x * zoom, pt.y * zoom, zoom, zoom);
          }
        }
      }
      ctx.restore();
    }
  }, [
    project,
    draftGrid,
    hoverPoint,
    zoom,
    canvasWidthPx,
    canvasHeightPx,
    showGrid,
    onionSkin,
    symmetry,
    tool,
    brushSize,
    primaryColor,
  ]);

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    const pt = clientToPixel(event.clientX, event.clientY);
    if (!pt) return;

    const isRightButton = event.button === 2;
    const paintColor =
      tool === 'eraser' ? '' : isRightButton ? secondaryColor : primaryColor;

    if (tool === 'eyedropper') {
      const composited = compositeFrameHexGrid(project, project.activeFrameIndex);
      const picked = composited[pixelIndex(pt.x, pt.y, project.width)] || '';
      if (picked) {
        onPickColor(picked, isRightButton ? 'secondary' : 'primary');
      }
      return;
    }

    const activeCel = [...getActiveCel(project)];

    if (tool === 'fill') {
      const filled = floodFill(
        activeCel,
        project.width,
        project.height,
        pt.x,
        pt.y,
        paintColor,
        symmetry,
      );
      onCommitGrid(filled);
      return;
    }

    event.currentTarget.setPointerCapture(event.pointerId);

    let initialWorking: string[];
    if (tool === 'pencil' || tool === 'eraser') {
      initialWorking = stampBrush(
        activeCel,
        project.width,
        project.height,
        pt.x,
        pt.y,
        paintColor,
        brushSize,
        symmetry,
      );
    } else if (tool === 'line') {
      initialWorking = drawLineOnGrid(
        activeCel,
        project.width,
        project.height,
        pt.x,
        pt.y,
        pt.x,
        pt.y,
        paintColor,
        brushSize,
        symmetry,
      );
    } else {
      initialWorking = drawRectOnGrid(
        activeCel,
        project.width,
        project.height,
        pt.x,
        pt.y,
        pt.x,
        pt.y,
        paintColor,
        rectFilled,
        symmetry,
      );
    }

    dragStateRef.current = {
      active: true,
      button: event.button,
      startPoint: pt,
      lastPoint: pt,
      baseGrid: activeCel,
      workingGrid: initialWorking,
    };
    setDraftGrid(initialWorking);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = clientToPixel(event.clientX, event.clientY);
    setHoverPoint(pt);

    const drag = dragStateRef.current;
    if (!drag?.active || !pt) return;

    const isRightButton = drag.button === 2;
    const paintColor =
      tool === 'eraser' ? '' : isRightButton ? secondaryColor : primaryColor;

    let nextWorking: string[];
    if (tool === 'pencil' || tool === 'eraser') {
      nextWorking = drawStrokeSegment(
        drag.workingGrid,
        project.width,
        project.height,
        drag.lastPoint.x,
        drag.lastPoint.y,
        pt.x,
        pt.y,
        paintColor,
        brushSize,
        symmetry,
      );
    } else if (tool === 'line') {
      nextWorking = drawLineOnGrid(
        drag.baseGrid,
        project.width,
        project.height,
        drag.startPoint.x,
        drag.startPoint.y,
        pt.x,
        pt.y,
        paintColor,
        brushSize,
        symmetry,
      );
    } else {
      nextWorking = drawRectOnGrid(
        drag.baseGrid,
        project.width,
        project.height,
        drag.startPoint.x,
        drag.startPoint.y,
        pt.x,
        pt.y,
        paintColor,
        rectFilled,
        symmetry,
      );
    }

    drag.lastPoint = pt;
    drag.workingGrid = nextWorking;
    setDraftGrid(nextWorking);
  };

  const finishStroke = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    if (!drag?.active) return;

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    const committed = drag.workingGrid;
    dragStateRef.current = null;
    setDraftGrid(null);
    onCommitGrid(committed);
  };

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (event.deltaY === 0) return;
    event.preventDefault();
    const step = event.deltaY < 0 ? 2 : -2;
    const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom + step));
    if (next !== zoom) {
      onZoomChange(next);
    }
  };

  const activeLayer = project.layers.find((l) => l.id === project.activeLayerId);

  return (
    <div className="flex flex-1 flex-col min-w-0 min-h-0 bg-[#181a21]">
      {/* Scrollable centered canvas well */}
      <div
        onWheel={handleWheel}
        className="relative flex flex-1 items-center justify-center overflow-auto p-6 select-none"
      >
        <div
          className="relative inline-flex items-center justify-center rounded-sm border border-[#495066] shadow-[0_14px_40px_rgba(0,0,0,0.55)]"
          style={{ width: `${canvasWidthPx}px`, height: `${canvasHeightPx}px` }}
        >
          <canvas
            ref={canvasRef}
            data-testid="pixel-canvas"
            width={canvasWidthPx}
            height={canvasHeightPx}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishStroke}
            onPointerCancel={finishStroke}
            onPointerLeave={() => setHoverPoint(null)}
            onContextMenu={(e) => e.preventDefault()}
            className="pixelated block cursor-crosshair touch-none"
            style={{ width: `${canvasWidthPx}px`, height: `${canvasHeightPx}px` }}
          />
        </div>
      </div>

      {/* Bottom coordinate & tool telemetry bar */}
      <div className="flex h-7 shrink-0 items-center justify-between border-t border-[#2f3342] bg-[#20232c] px-3 text-[11px] font-mono text-[#9ba3b8]">
        <div className="flex items-center gap-3">
          <span>
            {hoverPoint ? `X:${hoverPoint.x} Y:${hoverPoint.y}` : 'X:-- Y:--'}
          </span>
          <span className="text-[#4a5064]">|</span>
          <span>
            {project.width}×{project.height} px
          </span>
          <span className="text-[#4a5064]">|</span>
          <span>Zoom {zoom}x</span>
          {(symmetry.horizontal || symmetry.vertical) && (
            <>
              <span className="text-[#4a5064]">|</span>
              <span className="text-[#98ace8]">
                Mirror: {[symmetry.horizontal && 'H', symmetry.vertical && 'V'].filter(Boolean).join('+')}
              </span>
            </>
          )}
        </div>
        <div className="flex items-center gap-3">
          <span className="truncate max-w-[180px]">
            Layer: <strong className="font-semibold text-[#dfe4f2]">{activeLayer?.name ?? '—'}</strong>
          </span>
          <span className="text-[#4a5064]">|</span>
          <span>
            Frame {project.activeFrameIndex + 1}/{project.frames.length}
          </span>
        </div>
      </div>
    </div>
  );
}
