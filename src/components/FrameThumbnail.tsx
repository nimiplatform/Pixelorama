import { useEffect, useRef } from 'react';
import { compositeFrame, renderRgbaToCanvas } from '../pixelorama/canvas-engine';
import type { SpriteProject } from '../pixelorama/types';

export interface FrameThumbnailProps {
  readonly project: SpriteProject;
  readonly frameIndex: number;
  readonly sizePx?: number;
  readonly className?: string;
}

export function FrameThumbnail({
  project,
  frameIndex,
  sizePx = 48,
  className = '',
}: FrameThumbnailProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = project.width;
    canvas.height = project.height;
    ctx.clearRect(0, 0, project.width, project.height);
    ctx.imageSmoothingEnabled = false;

    const rgba = compositeFrame(project, frameIndex);
    renderRgbaToCanvas(ctx, rgba, project.width, project.height, 1);
  }, [project, frameIndex]);

  return (
    <canvas
      ref={canvasRef}
      width={project.width}
      height={project.height}
      style={{ width: `${sizePx}px`, height: `${sizePx}px` }}
      className={`pixelated block ${className}`}
    />
  );
}
