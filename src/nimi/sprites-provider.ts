import {
  getNimiShell,
  waitForNimiShell,
  type NimiAppScope,
  type NimiShellElement,
} from '@nimiplatform/app-shell';
import type {
  NimiAppIntegrationProvider,
  NimiIntegrationProviderOperation,
} from '@nimiplatform/sdk/app';
import {
  compositeFrameHexGrid,
  encodeGridToAsciiMap,
} from '../pixelorama/canvas-engine';
import { loadWorkspace } from '../pixelorama/storage';
import type { PixeloramaWorkspace } from '../pixelorama/types';
import { guardNimiIntegrationRuntime, type RequireRuntimeFn } from './runtime';

export const PIXELORAMA_INTEGRATION_ID = 'io.github.nimiplatform.pixelorama.sprites.v1';
export const PIXELORAMA_INTEGRATION_DISPLAY_NAME = 'Pixelorama · Sprites & Animations';
export const PIXELORAMA_OP_LIST_PROJECTS = 'sprites.list_projects';
export const PIXELORAMA_OP_EXPORT_FRAME_GRID = 'sprites.export_frame_grid';

export interface SpritesListProjectsInput {
  readonly query?: string;
  readonly limit?: number;
}

export interface SpriteProjectSummaryItem {
  readonly projectId: string;
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly frameCount: number;
  readonly layerCount: number;
  readonly fps: number;
  readonly updatedAt: string;
}

export interface SpritesListProjectsOutput {
  readonly asOf: string;
  readonly totalProjects: number;
  readonly activeProjectId: string;
  readonly projects: readonly SpriteProjectSummaryItem[];
}

export interface SpritesExportFrameGridInput {
  readonly projectId: string;
  readonly frameIndex?: number;
}

export interface SpritesExportFrameGridOutput {
  readonly asOf: string;
  readonly found: boolean;
  readonly projectId: string;
  readonly name: string | null;
  readonly frameIndex: number;
  readonly frameCount: number;
  readonly width: number;
  readonly height: number;
  readonly palette: Readonly<Record<string, string>>;
  readonly rows: readonly string[];
}

const LIST_PROJECTS_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    query: { type: 'string', maxLength: 120 },
    limit: { type: 'integer', minimum: 1, maximum: 50 },
  },
});

const LIST_PROJECTS_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    asOf: { type: 'string' },
    totalProjects: { type: 'integer' },
    activeProjectId: { type: 'string' },
    projects: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
          name: { type: 'string' },
          width: { type: 'integer' },
          height: { type: 'integer' },
          frameCount: { type: 'integer' },
          layerCount: { type: 'integer' },
          fps: { type: 'integer' },
          updatedAt: { type: 'string' },
        },
        required: [
          'projectId',
          'name',
          'width',
          'height',
          'frameCount',
          'layerCount',
          'fps',
          'updatedAt',
        ],
      },
    },
  },
  required: ['asOf', 'totalProjects', 'activeProjectId', 'projects'],
});

const EXPORT_FRAME_GRID_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    projectId: { type: 'string', minLength: 1, maxLength: 96 },
    frameIndex: { type: 'integer', minimum: 0, maximum: 256 },
  },
  required: ['projectId'],
});

const EXPORT_FRAME_GRID_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    asOf: { type: 'string' },
    found: { type: 'boolean' },
    projectId: { type: 'string' },
    name: { type: ['string', 'null'] },
    frameIndex: { type: 'integer' },
    frameCount: { type: 'integer' },
    width: { type: 'integer' },
    height: { type: 'integer' },
    palette: {
      type: 'object',
      additionalProperties: { type: 'string' },
    },
    rows: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: [
    'asOf',
    'found',
    'projectId',
    'name',
    'frameIndex',
    'frameCount',
    'width',
    'height',
    'palette',
    'rows',
  ],
});

export const PIXELORAMA_INTEGRATION_OPERATIONS: readonly NimiIntegrationProviderOperation[] =
  Object.freeze([
    {
      name: PIXELORAMA_OP_LIST_PROJECTS,
      displayName: 'List sprite projects',
      description:
        'List local Pixelorama sprite projects with dimensions, frame counts, layer counts, and animation FPS.',
      inputSchemaJson: LIST_PROJECTS_INPUT_SCHEMA,
      outputSchemaJson: LIST_PROJECTS_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
    {
      name: PIXELORAMA_OP_EXPORT_FRAME_GRID,
      displayName: 'Export sprite frame pixel grid',
      description:
        'Export a composited frame from a Pixelorama project as a compact palette hex map and ASCII pixel rows.',
      inputSchemaJson: EXPORT_FRAME_GRID_INPUT_SCHEMA,
      outputSchemaJson: EXPORT_FRAME_GRID_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
  ]);

export function selectSpritesListSnapshot(
  workspace: PixeloramaWorkspace,
  input: SpritesListProjectsInput = {},
  nowIso: string = new Date().toISOString(),
): SpritesListProjectsOutput {
  const query = input.query?.trim().toLowerCase() ?? '';
  const limit = Math.min(50, Math.max(1, Math.round(input.limit ?? 25)));

  const filtered = workspace.projects
    .filter((project) => {
      if (!query) return true;
      return `${project.name} ${project.id} ${project.width}x${project.height}`
        .toLowerCase()
        .includes(query);
    })
    .slice(0, limit);

  return {
    asOf: nowIso,
    totalProjects: filtered.length,
    activeProjectId: workspace.activeProjectId,
    projects: filtered.map((project) => ({
      projectId: project.id,
      name: project.name,
      width: project.width,
      height: project.height,
      frameCount: project.frames.length,
      layerCount: project.layers.length,
      fps: project.fps,
      updatedAt: project.updatedAt,
    })),
  };
}

export function selectSpriteFrameGridSnapshot(
  workspace: PixeloramaWorkspace,
  input: SpritesExportFrameGridInput,
  nowIso: string = new Date().toISOString(),
): SpritesExportFrameGridOutput {
  const project = workspace.projects.find(
    (p) => p.id === input.projectId || p.name.toLowerCase() === input.projectId.toLowerCase(),
  );
  if (!project) {
    return {
      asOf: nowIso,
      found: false,
      projectId: input.projectId,
      name: null,
      frameIndex: 0,
      frameCount: 0,
      width: 0,
      height: 0,
      palette: {},
      rows: [],
    };
  }

  const rawIdx = typeof input.frameIndex === 'number' && Number.isInteger(input.frameIndex)
    ? input.frameIndex
    : 0;
  const frameIndex = Math.max(0, Math.min(project.frames.length - 1, rawIdx));
  const flattened = compositeFrameHexGrid(project, frameIndex);
  const { palette, rows } = encodeGridToAsciiMap(flattened, project.width, project.height);

  return {
    asOf: nowIso,
    found: true,
    projectId: project.id,
    name: project.name,
    frameIndex,
    frameCount: project.frames.length,
    width: project.width,
    height: project.height,
    palette,
    rows,
  };
}

export function dispatchPixeloramaOperation(
  readWorkspace: () => PixeloramaWorkspace,
  operation: string,
  inputJson: string,
  nowIso: string = new Date().toISOString(),
): unknown {
  const parsed = inputJson ? (JSON.parse(inputJson) as unknown) : {};
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('PIXELORAMA_INVALID_INPUT');
  }
  const obj = parsed as Record<string, unknown>;

  if (operation === PIXELORAMA_OP_LIST_PROJECTS) {
    return selectSpritesListSnapshot(
      readWorkspace(),
      {
        query: typeof obj.query === 'string' ? obj.query : undefined,
        limit: typeof obj.limit === 'number' && Number.isFinite(obj.limit) ? obj.limit : undefined,
      },
      nowIso,
    );
  }

  if (operation === PIXELORAMA_OP_EXPORT_FRAME_GRID) {
    if (typeof obj.projectId !== 'string' || !obj.projectId.trim()) {
      throw new Error('PIXELORAMA_INVALID_INPUT');
    }
    return selectSpriteFrameGridSnapshot(
      readWorkspace(),
      {
        projectId: obj.projectId.trim(),
        frameIndex:
          typeof obj.frameIndex === 'number' && Number.isInteger(obj.frameIndex)
            ? obj.frameIndex
            : undefined,
      },
      nowIso,
    );
  }

  throw new Error('PIXELORAMA_UNSUPPORTED_OPERATION');
}

/**
 * Resolves the integration provider directly from `scope.client.integration`
 * without importing runtime code from `@nimiplatform/sdk`.
 */
export function resolveIntegrationProviderFromScope(
  scope: NimiAppScope,
): NimiAppIntegrationProvider | null {
  const candidate = (
    scope.client as { integration?: Partial<NimiAppIntegrationProvider> }
  ).integration;
  if (
    candidate &&
    typeof candidate.registerProvider === 'function' &&
    typeof candidate.unregisterProvider === 'function' &&
    typeof candidate.pollProvider === 'function' &&
    typeof candidate.completeProvider === 'function'
  ) {
    return candidate as NimiAppIntegrationProvider;
  }
  return null;
}

/**
 * On-demand integration runtime check omitting `action` in `requireNimiRuntime`.
 */
export async function resolveIntegrationProviderOnDemand(
  options: {
    readonly silent?: boolean;
    readonly requireRuntimeFn?: RequireRuntimeFn;
  } = {},
): Promise<NimiAppIntegrationProvider | null> {
  const result = options.requireRuntimeFn
    ? await options.requireRuntimeFn({
        feature: 'Pixelorama Sprites Provider',
        silent: options.silent ?? true,
      })
    : await guardNimiIntegrationRuntime({
        feature: 'Pixelorama Sprites Provider',
        silent: options.silent ?? true,
      });
  if (!result.ok) return null;
  return resolveIntegrationProviderFromScope(result.scope);
}

export async function servePixeloramaScope(
  provider: NimiAppIntegrationProvider,
  readWorkspace: () => PixeloramaWorkspace,
  signal: AbortSignal,
  options: { readonly nowIso?: () => string } = {},
): Promise<void> {
  const target = await provider.registerProvider({
    integrationId: PIXELORAMA_INTEGRATION_ID,
    displayName: PIXELORAMA_INTEGRATION_DISPLAY_NAME,
    skill:
      'List local Pixelorama sprite projects and export composited frame pixel grids as hex palette maps.',
    operations: [...PIXELORAMA_INTEGRATION_OPERATIONS],
  });

  try {
    while (!signal.aborted) {
      let batch;
      try {
        batch = await provider.pollProvider({ waitMs: 25000 });
      } catch {
        if (signal.aborted) break;
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }

      for (const call of batch.calls) {
        if (signal.aborted) return;
        let resultJson = '';
        let errorCode = '';
        try {
          if (call.targetRef !== target.targetRef) {
            throw new Error('PIXELORAMA_TARGET_MISMATCH');
          }
          const payload = dispatchPixeloramaOperation(
            readWorkspace,
            call.operation,
            call.inputJson,
            options.nowIso?.() ?? new Date().toISOString(),
          );
          resultJson = JSON.stringify(payload);
        } catch (cause) {
          resultJson = '';
          errorCode =
            cause instanceof Error && /^PIXELORAMA_[A-Z_]+$/.test(cause.message)
              ? cause.message
              : 'PIXELORAMA_OPERATION_FAILED';
        }
        if (!signal.aborted) {
          await provider
            .completeProvider({
              callId: call.callId,
              resultJson,
              errorCode,
            })
            .catch(() => undefined);
        }
      }
    }
  } finally {
    await provider
      .unregisterProvider({ targetRef: target.targetRef })
      .catch(() => undefined);
  }
}

/**
 * Passively attaches to `<nimi-shell>` and registers `io.github.nimiplatform.pixelorama.sprites.v1`
 * whenever a connected Runtime scope is active. Renders zero intrusive UI and never opens Nimi Center.
 */
export function attachSpritesProvider(
  options: {
    readonly shell?: NimiShellElement | null;
    readonly readWorkspace?: () => PixeloramaWorkspace;
  } = {},
): () => void {
  const readWorkspace = options.readWorkspace ?? loadWorkspace;
  let disposed = false;
  let activeController: AbortController | null = null;
  let activeScopeRef: NimiAppScope | null = null;
  let boundShell: NimiShellElement | null = null;

  const stopCurrent = (): void => {
    activeController?.abort();
    activeController = null;
    activeScopeRef = null;
  };

  const startForScope = (scope: NimiAppScope | null | undefined): void => {
    if (disposed) return;
    if (!scope || scope.signal.aborted) {
      stopCurrent();
      return;
    }
    if (activeScopeRef === scope) return;
    stopCurrent();

    const provider = resolveIntegrationProviderFromScope(scope);
    if (!provider) return;

    const controller = new AbortController();
    activeController = controller;
    activeScopeRef = scope;

    const onScopeAbort = () => controller.abort();
    scope.signal.addEventListener('abort', onScopeAbort, { once: true });

    void servePixeloramaScope(provider, readWorkspace, controller.signal)
      .catch(() => {
        // Provider unavailable or integration.provide not granted on this session.
      })
      .finally(() => {
        scope.signal.removeEventListener('abort', onScopeAbort);
        if (activeController === controller) {
          activeController = null;
          activeScopeRef = null;
        }
      });
  };

  const onScopeChange = (event: Event): void => {
    const detail = (event as CustomEvent<{ scope?: NimiAppScope | null }>).detail;
    startForScope(detail?.scope ?? null);
  };

  const onDisconnected = (): void => {
    stopCurrent();
  };

  const onRevoked = (): void => {
    stopCurrent();
  };

  const bind = (shell: NimiShellElement): void => {
    if (disposed || boundShell === shell) return;
    boundShell = shell;
    shell.addEventListener('nimi:scope-change', onScopeChange);
    shell.addEventListener('nimi:disconnected', onDisconnected);
    shell.addEventListener('nimi:revoked', onRevoked);
    startForScope(shell.scope);
  };

  const immediate = options.shell ?? getNimiShell();
  if (immediate) {
    bind(immediate);
  } else if (typeof document !== 'undefined') {
    void waitForNimiShell({ timeoutMs: 15_000 })
      .then((shell) => bind(shell))
      .catch(() => undefined);
  }

  return () => {
    disposed = true;
    stopCurrent();
    if (boundShell) {
      boundShell.removeEventListener('nimi:scope-change', onScopeChange);
      boundShell.removeEventListener('nimi:disconnected', onDisconnected);
      boundShell.removeEventListener('nimi:revoked', onRevoked);
      boundShell = null;
    }
  };
}
