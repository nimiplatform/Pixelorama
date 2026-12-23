import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

const RELEASE_PREFIX_DECLARATION = "const HOSTED_WEB_RELEASE_PREFIX = '';";

export const REQUIRED_PIXELORAMA_GODOT_ASSETS = [
  'pixelorama.js',
  'pixelorama.wasm',
  'pixelorama.pck',
  'pixelorama.meta.json',
  'pixelorama.audio.worklet.js',
  'pixelorama.audio.position.worklet.js',
] as const;

export function extractHostedWebReleaseDir(assetsDir: string | undefined): string | null {
  if (typeof assetsDir !== 'string') return null;
  const normalized = assetsDir.replace(/\\/g, '/').replace(/^\/+|\/+$/gu, '');
  const match = /^(_releases\/[^/]+)(?:\/|$)/u.exec(normalized);
  return match ? match[1] : null;
}

export function rewriteGodotReleasePrefix(code: string, releaseDir: string | null): string {
  if (!releaseDir) return code;
  if (!code.includes(RELEASE_PREFIX_DECLARATION)) {
    throw new Error(
      'Expected HOSTED_WEB_RELEASE_PREFIX constant in nimi-web/godot/pixelorama-bridge.ts',
    );
  }
  return code.replace(
    RELEASE_PREFIX_DECLARATION,
    `const HOSTED_WEB_RELEASE_PREFIX = ${JSON.stringify(releaseDir)};`,
  );
}

export function relocateHostedWebGodotAssets(outDir: string, releaseDir: string | null): void {
  const resolvedOutDir = path.resolve(outDir);
  // Drop Godot's source-tree marker if copied from public/.gdignore.
  rmSync(path.join(resolvedOutDir, '.gdignore'), { force: true });

  if (!releaseDir) return;
  if (!/^_releases\/[^/\\]+$/u.test(releaseDir)) {
    throw new Error(`Invalid hosted Web release directory: ${releaseDir}`);
  }
  const targetReleaseRoot = path.resolve(resolvedOutDir, releaseDir);
  if (!targetReleaseRoot.startsWith(resolvedOutDir + path.sep)) {
    throw new Error(`Refusing to emit Godot release assets outside output dir: ${targetReleaseRoot}`);
  }

  const sourceGodotDir = path.resolve(resolvedOutDir, 'godot');
  const targetGodotDir = path.resolve(targetReleaseRoot, 'godot');
  if (existsSync(sourceGodotDir)) {
    mkdirSync(path.dirname(targetGodotDir), { recursive: true });
    rmSync(targetGodotDir, { recursive: true, force: true });
    cpSync(sourceGodotDir, targetGodotDir, { recursive: true });
    rmSync(sourceGodotDir, { recursive: true, force: true });
  }

  if (existsSync(sourceGodotDir)) {
    throw new Error(
      `Unversioned godot/ directory still exists outside ${releaseDir}: ${sourceGodotDir}`,
    );
  }

  for (const fileName of REQUIRED_PIXELORAMA_GODOT_ASSETS) {
    const expectedPath = path.resolve(targetGodotDir, fileName);
    if (!existsSync(expectedPath)) {
      throw new Error(`Missing required Godot hosted Web asset in ${releaseDir}/godot: ${expectedPath}`);
    }
  }
}

export function nimiPixeloramaHostedWebAssetsPlugin(repoRoot: string): Plugin {
  const bridgePath = path
    .resolve(repoRoot, 'nimi-web', 'godot', 'pixelorama-bridge.ts')
    .replace(/\\/g, '/');
  let resolvedOutDir = '';
  let hostedWebReleaseDir: string | null = null;

  return {
    name: 'nimi-pixelorama-hosted-web-assets',
    enforce: 'pre',
    configResolved(config) {
      resolvedOutDir = path.resolve(config.root, config.build.outDir);
      hostedWebReleaseDir = extractHostedWebReleaseDir(config.build.assetsDir);
    },
    transform(code, id) {
      if (!hostedWebReleaseDir) return null;
      const normalized = id.split('?', 1)[0].replace(/\\/g, '/');
      if (normalized === bridgePath) {
        return { code: rewriteGodotReleasePrefix(code, hostedWebReleaseDir), map: null };
      }
      return null;
    },
    writeBundle: {
      order: 'pre',
      sequential: true,
      handler(writeOptions) {
        const targetOutDir = writeOptions.dir ?? resolvedOutDir;
        if (!targetOutDir) return;
        relocateHostedWebGodotAssets(targetOutDir, hostedWebReleaseDir);
      },
    },
    closeBundle() {
      if (!resolvedOutDir) return;
      relocateHostedWebGodotAssets(resolvedOutDir, hostedWebReleaseDir);
    },
  };
}
