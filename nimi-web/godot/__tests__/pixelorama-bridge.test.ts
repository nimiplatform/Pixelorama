import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  extractHostedWebReleaseDir,
  relocateHostedWebGodotAssets,
  REQUIRED_PIXELORAMA_GODOT_ASSETS,
  rewriteGodotReleasePrefix,
} from '../../../scripts/hosted-web-assets';
import { resolveGodotAssetUrl, resolvePublicAssetUrl } from '../pixelorama-bridge';

interface BuildGodotWebModule {
  readonly GODOT_VERSION: string;
  readonly getGodotPlatformSpec: (
    platform?: string,
    arch?: string,
  ) => {
    readonly archiveName: string;
    readonly downloadUrl: string;
    readonly binaryCandidates: readonly string[];
    readonly executableBit: boolean;
  };
  readonly getGodotTemplatesUrl: () => string;
  readonly getLocalGodotPaths: (
    rootDir?: string,
    platform?: string,
  ) => {
    readonly godotDir: string;
    readonly localAppData: string;
    readonly templatesDir: string;
    readonly legacyTemplatesDir: string;
  };
  readonly ensureGodotToolchain: (options: Record<string, unknown>) => Promise<{
    readonly godotBin: string;
    readonly env: Record<string, string | undefined>;
    readonly templatesDir: string;
  }>;
}

describe('Pixelorama Godot Web asset resolution & release layout', () => {
  it('resolves Godot runtime assets under _releases/<version>/godot/ in Hosted Web release mode and godot/ in managed-web/dev modes', () => {
    // Hosted Web release mode (even from a nested SPA route)
    expect(
      resolveGodotAssetUrl('pixelorama.meta.json', {
        baseHref: 'https://pixelorama.app.nimi.ai/editor/project-1',
        baseUrl: '/',
        releasePrefix: '_releases/1.2.5',
      }),
    ).toBe('https://pixelorama.app.nimi.ai/_releases/1.2.5/godot/pixelorama.meta.json');

    expect(
      resolveGodotAssetUrl('pixelorama.js', {
        baseHref: 'https://pixelorama.app.nimi.ai/',
        baseUrl: '/',
        releasePrefix: '_releases/1.2.5',
      }),
    ).toBe('https://pixelorama.app.nimi.ai/_releases/1.2.5/godot/pixelorama.js');

    const executableBase = resolveGodotAssetUrl('pixelorama', {
      baseHref: 'https://pixelorama.app.nimi.ai/',
      baseUrl: '/',
      releasePrefix: '_releases/1.2.5',
    });
    expect(executableBase).toBe('https://pixelorama.app.nimi.ai/_releases/1.2.5/godot/pixelorama');
    expect(`${executableBase}.wasm`).toBe(
      'https://pixelorama.app.nimi.ai/_releases/1.2.5/godot/pixelorama.wasm',
    );
    expect(`${executableBase}.pck`).toBe(
      'https://pixelorama.app.nimi.ai/_releases/1.2.5/godot/pixelorama.pck',
    );
    expect(`${executableBase}.audio.worklet.js`).toBe(
      'https://pixelorama.app.nimi.ai/_releases/1.2.5/godot/pixelorama.audio.worklet.js',
    );
    expect(`${executableBase}.audio.position.worklet.js`).toBe(
      'https://pixelorama.app.nimi.ai/_releases/1.2.5/godot/pixelorama.audio.position.worklet.js',
    );

    // Must never strip /_releases/... back to / even if baseUrl carries a release prefix.
    expect(
      resolveGodotAssetUrl('godot/pixelorama.js', {
        baseHref: 'https://pixelorama.app.nimi.ai/',
        baseUrl: '/_releases/1.2.5/',
        releasePrefix: '',
      }),
    ).toBe('https://pixelorama.app.nimi.ai/_releases/1.2.5/godot/pixelorama.js');

    // Managed-web (file:// payload/index.html with base './')
    expect(
      resolveGodotAssetUrl('pixelorama.js', {
        baseHref: 'file:///C:/Nimi/apps/pixelorama/payload/index.html',
        baseUrl: './',
        releasePrefix: '',
      }),
    ).toBe('file:///C:/Nimi/apps/pixelorama/payload/godot/pixelorama.js');

    // Local dev server (base '/')
    expect(
      resolveGodotAssetUrl('pixelorama.wasm', {
        baseHref: 'http://127.0.0.1:4476/',
        baseUrl: '/',
        releasePrefix: '',
      }),
    ).toBe('http://127.0.0.1:4476/godot/pixelorama.wasm');

    // Example .pxo projects resolve cleanly from public examples/
    expect(
      resolvePublicAssetUrl('examples/3d_layer_drawing.pxo', {
        baseHref: 'https://pixelorama.app.nimi.ai/',
        baseUrl: '/',
      }),
    ).toBe('https://pixelorama.app.nimi.ai/examples/3d_layer_drawing.pxo');
  });

  it('relocates all public/godot/* assets under _releases/<version>/godot/ and removes root godot/ and .gdignore', () => {
    expect(extractHostedWebReleaseDir('_releases/1.2.5/assets')).toBe('_releases/1.2.5');
    expect(extractHostedWebReleaseDir('assets')).toBeNull();

    expect(
      rewriteGodotReleasePrefix("const HOSTED_WEB_RELEASE_PREFIX = '';", '_releases/1.2.5'),
    ).toBe('const HOSTED_WEB_RELEASE_PREFIX = "_releases/1.2.5";');

    const tempOutDir = mkdtempSync(path.join(tmpdir(), 'pixelorama-release-layout-'));
    try {
      mkdirSync(path.join(tempOutDir, 'godot'), { recursive: true });
      mkdirSync(path.join(tempOutDir, 'examples'), { recursive: true });
      writeFileSync(path.join(tempOutDir, '.gdignore'), '');
      writeFileSync(path.join(tempOutDir, 'examples', '3d_layer_drawing.pxo'), 'pxo');
      for (const fileName of REQUIRED_PIXELORAMA_GODOT_ASSETS) {
        writeFileSync(path.join(tempOutDir, 'godot', fileName), `asset:${fileName}`);
      }
      writeFileSync(path.join(tempOutDir, 'godot', 'pixelorama.icon.png'), 'png');

      relocateHostedWebGodotAssets(tempOutDir, '_releases/1.2.5');
      // Idempotent second call (closeBundle after writeBundle)
      relocateHostedWebGodotAssets(tempOutDir, '_releases/1.2.5');

      expect(existsSync(path.join(tempOutDir, 'godot'))).toBe(false);
      expect(existsSync(path.join(tempOutDir, '.gdignore'))).toBe(false);
      expect(existsSync(path.join(tempOutDir, 'examples', '3d_layer_drawing.pxo'))).toBe(true);
      for (const fileName of REQUIRED_PIXELORAMA_GODOT_ASSETS) {
        expect(
          existsSync(path.join(tempOutDir, '_releases', '1.2.5', 'godot', fileName)),
        ).toBe(true);
      }
      expect(
        existsSync(path.join(tempOutDir, '_releases', '1.2.5', 'godot', 'pixelorama.icon.png')),
      ).toBe(true);
    } finally {
      rmSync(tempOutDir, { recursive: true, force: true });
    }
  });

  it('bootstraps official Godot 4.8-stable and Web export templates on clean Linux and Windows runners', async () => {
    const scriptUrl = pathToFileURL(
      path.resolve(process.cwd(), 'scripts', 'build-godot-web.mjs'),
    ).href;
    const mod = (await import(/* @vite-ignore */ scriptUrl)) as BuildGodotWebModule;

    expect(mod.GODOT_VERSION).toBe('4.8-stable');
    expect(mod.getGodotPlatformSpec('linux', 'x64').downloadUrl).toBe(
      'https://github.com/godotengine/godot-builds/releases/download/4.8-stable/Godot_v4.8-stable_linux.x86_64.zip',
    );
    expect(mod.getGodotPlatformSpec('win32', 'x64').downloadUrl).toBe(
      'https://github.com/godotengine/godot-builds/releases/download/4.8-stable/Godot_v4.8-stable_win64.exe.zip',
    );
    expect(mod.getGodotTemplatesUrl()).toBe(
      'https://github.com/godotengine/godot-builds/releases/download/4.8-stable/Godot_v4.8-stable_export_templates.tpz',
    );

    const linuxPaths = mod.getLocalGodotPaths('/repo', 'linux');
    expect(linuxPaths.templatesDir.replace(/\\/g, '/')).toBe(
      '/repo/.nimi/local/godot/appdata/godot/export_templates/4.8.stable',
    );

    const winPaths = mod.getLocalGodotPaths('C:/repo', 'win32');
    expect(winPaths.templatesDir.replace(/\\/g, '/')).toBe(
      'C:/repo/.nimi/local/godot/appdata/Godot/export_templates/4.8.stable',
    );

    // Simulate a clean ubuntu-latest CI runner with no Godot binary or templates.
    const virtualFiles = new Set<string>();
    const downloads: string[] = [];
    const chmod = vi.fn();

    const result = await mod.ensureGodotToolchain({
      rootDir: '/ci/pixelorama',
      env: {},
      platform: 'linux',
      arch: 'x64',
      exists: (target: string) => virtualFiles.has(target.replace(/\\/g, '/')),
      exec: () => {
        throw new Error('ENOENT');
      },
      mkdir: () => {},
      remove: () => {},
      chmod,
      download: async (url: string, destPath: string) => {
        downloads.push(url);
        return destPath;
      },
      extract: (_archive: string, destDir: string, opts: { webTemplatesOnly?: boolean }) => {
        const normalizedDest = destDir.replace(/\\/g, '/');
        if (opts.webTemplatesOnly) {
          virtualFiles.add(`${normalizedDest}/version.txt`);
          virtualFiles.add(`${normalizedDest}/web_nothreads_release.zip`);
        } else {
          virtualFiles.add(`${normalizedDest}/Godot_v4.8-stable_linux.x86_64`);
        }
      },
    });

    expect(downloads).toEqual([
      'https://github.com/godotengine/godot-builds/releases/download/4.8-stable/Godot_v4.8-stable_linux.x86_64.zip',
      'https://github.com/godotengine/godot-builds/releases/download/4.8-stable/Godot_v4.8-stable_export_templates.tpz',
    ]);
    expect(result.godotBin.replace(/\\/g, '/')).toBe(
      '/ci/pixelorama/.nimi/local/godot/Godot_v4.8-stable_linux.x86_64',
    );
    expect(result.env.XDG_DATA_HOME?.replace(/\\/g, '/')).toBe(
      '/ci/pixelorama/.nimi/local/godot/appdata',
    );
    expect(chmod).toHaveBeenCalledWith(result.godotBin, 0o755);
  });
});
