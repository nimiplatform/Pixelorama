export type CanvasSize = 16 | 24 | 32 | 64;

export type PixelTool = 'pencil' | 'eraser' | 'fill' | 'eyedropper' | 'line' | 'rect';

export type BrushSize = 1 | 2 | 3 | 4;

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface SymmetryState {
  readonly horizontal: boolean;
  readonly vertical: boolean;
}

export interface PixelLayer {
  readonly id: string;
  readonly name: string;
  readonly visible: boolean;
  /** Layer opacity percentage (0 to 100). */
  readonly opacity: number;
}

export interface PixelFrame {
  readonly id: string;
  /** Map from layerId -> flat pixel array (length = width * height, "" for transparent or "#rrggbb"). */
  readonly cels: Readonly<Record<string, readonly string[]>>;
}

export interface SpriteProject {
  readonly id: string;
  readonly name: string;
  readonly width: CanvasSize;
  readonly height: CanvasSize;
  /** Playback frame rate (2 to 24 FPS). */
  readonly fps: number;
  /** Ordered bottom-to-top for compositing (index 0 is bottom layer). */
  readonly layers: readonly PixelLayer[];
  readonly frames: readonly PixelFrame[];
  readonly activeLayerId: string;
  readonly activeFrameIndex: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface PixelPalette {
  readonly id: string;
  readonly name: string;
  readonly builtIn?: boolean;
  readonly colors: readonly string[];
}

export interface PixeloramaWorkspace {
  readonly version: 1;
  readonly projects: readonly SpriteProject[];
  readonly activeProjectId: string;
  readonly palettes: readonly PixelPalette[];
  readonly activePaletteId: string;
}

export interface HistoryStack<T> {
  readonly past: readonly T[];
  readonly present: T;
  readonly future: readonly T[];
}
