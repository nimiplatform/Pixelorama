export interface PixeloramaLayerInfo {
  readonly index: number;
  readonly name: string;
  readonly type: number;
  readonly visible: boolean;
  readonly opacity: number;
}

export interface PixeloramaProjectSummary {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly currentFrame: number;
  readonly currentLayer: number;
  readonly layerCount: number;
  readonly frameCount: number;
  readonly layers: readonly PixeloramaLayerInfo[];
  readonly frameDurations: readonly number[];
  readonly pxoVersion: number;
  readonly hasChanged: boolean;
}

export interface PixeloramaPxoExport {
  readonly fileName: string;
  readonly byteLength: number;
  readonly bytes: Uint8Array;
}

export interface PixeloramaEngineBridge {
  readonly godotVersion: string;
  getProjectSummary(): PixeloramaProjectSummary;
  openPxoBytes(fileName: string, bytes: Uint8Array): PixeloramaProjectSummary;
  exportPxoBytes(): PixeloramaPxoExport;
  addPixelLayer(name: string): PixeloramaProjectSummary;
  addTimelineFrame(): PixeloramaProjectSummary;
  setProjectFps(fps: number): PixeloramaProjectSummary;
  setPixelRgba(
    frame: number,
    layer: number,
    x: number,
    y: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void;
  getPixelRgba(frame: number, layer: number, x: number, y: number): readonly [number, number, number, number];
  importSpriteLayer(
    layerName: string,
    width: number,
    height: number,
    pixels: readonly (readonly string[])[],
  ): PixeloramaProjectSummary;
  importPalette(name: string, colors: readonly string[]): { readonly name: string; readonly colorCount: number };
}

interface RawGodotNimiBridge {
  ready?: boolean;
  _invoke: (name: string, argJson?: string) => string | null;
}

interface GodotEngineInstance {
  startGame(options: {
    canvas: HTMLCanvasElement;
    onProgress?: (current: number, total: number) => void;
  }): Promise<void>;
}

interface GodotEngineConstructor {
  new (config: Record<string, unknown>): GodotEngineInstance;
  getMissingFeatures(options: { threads: boolean }): string[];
}

declare global {
  interface Window {
    Engine?: GodotEngineConstructor;
    __PIXELORAMA_NIMI_BRIDGE__?: RawGodotNimiBridge;
    __NIMI_PIXELORAMA__?: PixeloramaEngineBridge;
  }
}

interface GodotExportMeta {
  readonly executable: string;
  readonly threadsEnabled: boolean;
  readonly godotVersion: string;
  readonly fileSizes: Record<string, number>;
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

const HOSTED_WEB_RELEASE_PREFIX = '';

export interface PixeloramaAssetUrlOptions {
  readonly baseHref?: string;
  readonly baseUrl?: string;
  readonly releasePrefix?: string;
}

export function resolvePublicAssetUrl(
  relativePath: string,
  options: Pick<PixeloramaAssetUrlOptions, 'baseHref' | 'baseUrl'> = {},
): string {
  const baseHref = options.baseHref ?? window.location.href;
  const rawBase = options.baseUrl ?? import.meta.env.BASE_URL ?? './';
  const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  const cleanPath = relativePath.replace(/^\/+|^\.\//gu, '');
  return new URL(`${normalizedBase}${cleanPath}`, baseHref).href;
}

export function resolveGodotAssetUrl(
  relativePath: string,
  options: PixeloramaAssetUrlOptions = {},
): string {
  const baseHref = options.baseHref ?? window.location.href;
  const releasePrefix = (options.releasePrefix ?? HOSTED_WEB_RELEASE_PREFIX)
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/gu, '');
  const cleanPath = relativePath.replace(/^\/+|^\.\//gu, '');
  const godotRelPath = cleanPath.startsWith('godot/') ? cleanPath : `godot/${cleanPath}`;

  if (releasePrefix.length > 0) {
    return new URL(`/${releasePrefix}/${godotRelPath}`, baseHref).href;
  }

  const rawBase = options.baseUrl ?? import.meta.env.BASE_URL ?? './';
  const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  return new URL(`${normalizedBase}${godotRelPath}`, baseHref).href;
}

function loadScriptOnce(src: string): Promise<void> {
  if (typeof window.Engine === 'function') {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Failed to load Godot Web runtime script: ${src}`));
    document.head.appendChild(script);
  });
}

function waitForGodotNimiBridge(timeoutMs = 30000): Promise<RawGodotNimiBridge> {
  if (window.__PIXELORAMA_NIMI_BRIDGE__?.ready) {
    return Promise.resolve(window.__PIXELORAMA_NIMI_BRIDGE__);
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (bridge: RawGodotNimiBridge) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('pixelorama:nimi-bridge-ready', onReady);
      window.clearInterval(pollTimer);
      window.clearTimeout(timeoutTimer);
      resolve(bridge);
    };
    const onReady = () => {
      if (window.__PIXELORAMA_NIMI_BRIDGE__?.ready) {
        finish(window.__PIXELORAMA_NIMI_BRIDGE__);
      }
    };
    const pollTimer = window.setInterval(() => {
      if (window.__PIXELORAMA_NIMI_BRIDGE__?.ready) {
        finish(window.__PIXELORAMA_NIMI_BRIDGE__);
      }
    }, 100);
    const timeoutTimer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      window.removeEventListener('pixelorama:nimi-bridge-ready', onReady);
      window.clearInterval(pollTimer);
      reject(new Error('Timed out waiting for Pixelorama Godot NimiBridge initialization.'));
    }, timeoutMs);
    window.addEventListener('pixelorama:nimi-bridge-ready', onReady);
  });
}

function invokeJson<T>(raw: RawGodotNimiBridge, method: string, payload?: unknown): T {
  const resultJson = raw._invoke(method, payload === undefined ? '' : JSON.stringify(payload));
  if (resultJson == null) {
    throw new Error(`Pixelorama bridge call "${method}" returned no payload.`);
  }
  return JSON.parse(resultJson) as T;
}

let bootPromise: Promise<PixeloramaEngineBridge> | null = null;

export function resetPixeloramaBootStateForTests(): void {
  bootPromise = null;
}

export function bootPixeloramaGodot(
  canvasId: string,
  onProgress?: (current: number, total: number) => void,
): Promise<PixeloramaEngineBridge> {
  if (bootPromise) {
    return bootPromise;
  }

  bootPromise = (async () => {
    const canvas = document.getElementById(canvasId);
    if (!(canvas instanceof HTMLCanvasElement)) {
      throw new Error(`Canvas element #${canvasId} was not found.`);
    }

    const metaUrl = resolveGodotAssetUrl('pixelorama.meta.json');
    const metaResponse = await fetch(metaUrl);
    if (!metaResponse.ok) {
      throw new Error(`Could not load Pixelorama Godot manifest (${metaResponse.status}).`);
    }
    const meta = (await metaResponse.json()) as GodotExportMeta;

    await loadScriptOnce(resolveGodotAssetUrl(`${meta.executable}.js`));
    if (typeof window.Engine !== 'function') {
      throw new Error('Godot Web Engine constructor did not initialize.');
    }

    const missing = window.Engine.getMissingFeatures({ threads: Boolean(meta.threadsEnabled) });
    if (missing.length > 0) {
      throw new Error(`Browser missing required Godot Web features: ${missing.join(', ')}`);
    }

    const executableBase = resolveGodotAssetUrl(meta.executable);
    const mainPack = `${executableBase}.pck`;
    const fileSizes: Record<string, number> = {};
    for (const [fileName, byteSize] of Object.entries(meta.fileSizes)) {
      fileSizes[resolveGodotAssetUrl(fileName)] = byteSize;
    }

    const engine = new window.Engine({
      args: [],
      canvasResizePolicy: 2,
      executable: executableBase,
      mainPack,
      experimentalVK: true,
      fileSizes,
      focusCanvas: true,
      gdextensionLibs: [],
      ensureCrossOriginIsolationHeaders: false,
    });

    await engine.startGame({
      canvas,
      onProgress,
    });

    const rawBridge = await waitForGodotNimiBridge();

    const bridge: PixeloramaEngineBridge = {
      godotVersion: meta.godotVersion,
      getProjectSummary() {
        return invokeJson<PixeloramaProjectSummary>(rawBridge, 'getProjectSummary');
      },
      openPxoBytes(fileName, bytes) {
        return invokeJson<PixeloramaProjectSummary>(rawBridge, 'openPxoBase64', {
          fileName,
          base64: bytesToBase64(bytes),
        });
      },
      exportPxoBytes() {
        const exported = invokeJson<{ fileName: string; byteLength: number; base64: string }>(
          rawBridge,
          'exportPxoBase64',
        );
        const bytes = base64ToBytes(exported.base64);
        return {
          fileName: exported.fileName,
          byteLength: bytes.byteLength,
          bytes,
        };
      },
      addPixelLayer(name) {
        return invokeJson<PixeloramaProjectSummary>(rawBridge, 'addPixelLayer', { name });
      },
      addTimelineFrame() {
        return invokeJson<PixeloramaProjectSummary>(rawBridge, 'addTimelineFrame');
      },
      setProjectFps(fps) {
        return invokeJson<PixeloramaProjectSummary>(rawBridge, 'setProjectFps', { fps });
      },
      setPixelRgba(frame, layer, x, y, r, g, b, a) {
        invokeJson(rawBridge, 'setPixelRgba', { frame, layer, x, y, r, g, b, a });
      },
      getPixelRgba(frame, layer, x, y) {
        return invokeJson<readonly [number, number, number, number]>(rawBridge, 'getPixelRgba', {
          frame,
          layer,
          x,
          y,
        });
      },
      importSpriteLayer(layerName, width, height, pixels) {
        return invokeJson<PixeloramaProjectSummary>(rawBridge, 'importSpriteLayer', {
          layerName,
          width,
          height,
          pixels,
        });
      },
      importPalette(name, colors) {
        return invokeJson<{ name: string; colorCount: number }>(rawBridge, 'importPalette', {
          name,
          colors,
        });
      },
    };

    window.__NIMI_PIXELORAMA__ = bridge;
    return bridge;
  })().catch((error) => {
    bootPromise = null;
    throw error;
  });

  return bootPromise;
}

export async function fetchExamplePxoBytes(fileName: string): Promise<Uint8Array> {
  const response = await fetch(resolvePublicAssetUrl(`examples/${fileName}`));
  if (!response.ok) {
    throw new Error(`Could not load example project ${fileName} (${response.status}).`);
  }
  return new Uint8Array(await response.arrayBuffer());
}
