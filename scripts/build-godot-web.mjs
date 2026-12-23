import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const GODOT_VERSION = '4.8-stable';
export const GODOT_TEMPLATE_VERSION = '4.8.stable';
export const GODOT_RELEASES_BASE_URL =
  `https://github.com/godotengine/godot-builds/releases/download/${GODOT_VERSION}`;
export const GODOT_TEMPLATES_ARCHIVE = `Godot_v${GODOT_VERSION}_export_templates.tpz`;
export const REQUIRED_WEB_TEMPLATE_FILES = ['version.txt', 'web_nothreads_release.zip'];

const NON_GODOT_DIRS = [
  'nimi-web',
  'scripts',
  'public',
  'dist',
  'dist-web',
  'node_modules',
  '.nimi',
  '.vite',
  '.github',
  '.agents',
  'coverage',
];

export function getGodotPlatformSpec(
  platform = process.platform,
  arch = process.arch,
) {
  if (platform === 'linux') {
    if (arch === 'arm64') {
      const binaryName = `Godot_v${GODOT_VERSION}_linux.arm64`;
      return {
        archiveName: `${binaryName}.zip`,
        downloadUrl: `${GODOT_RELEASES_BASE_URL}/${binaryName}.zip`,
        binaryCandidates: [binaryName, 'godot'],
        executableBit: true,
      };
    }
    const binaryName = `Godot_v${GODOT_VERSION}_linux.x86_64`;
    return {
      archiveName: `${binaryName}.zip`,
      downloadUrl: `${GODOT_RELEASES_BASE_URL}/${binaryName}.zip`,
      binaryCandidates: [binaryName, 'godot'],
      executableBit: true,
    };
  }

  if (platform === 'win32') {
    if (arch === 'arm64') {
      const archiveName = `Godot_v${GODOT_VERSION}_windows_arm64.exe.zip`;
      return {
        archiveName,
        downloadUrl: `${GODOT_RELEASES_BASE_URL}/${archiveName}`,
        binaryCandidates: [
          `Godot_v${GODOT_VERSION}_windows_arm64_console.exe`,
          `Godot_v${GODOT_VERSION}_windows_arm64.exe`,
          'godot.exe',
        ],
        executableBit: false,
      };
    }
    const archiveName = `Godot_v${GODOT_VERSION}_win64.exe.zip`;
    return {
      archiveName,
      downloadUrl: `${GODOT_RELEASES_BASE_URL}/${archiveName}`,
      binaryCandidates: [
        `Godot_v${GODOT_VERSION}_win64_console.exe`,
        `Godot_v${GODOT_VERSION}_win64.exe`,
        'godot.exe',
      ],
      executableBit: false,
    };
  }

  if (platform === 'darwin') {
    const archiveName = `Godot_v${GODOT_VERSION}_macos.universal.zip`;
    return {
      archiveName,
      downloadUrl: `${GODOT_RELEASES_BASE_URL}/${archiveName}`,
      binaryCandidates: [
        path.join('Godot.app', 'Contents', 'MacOS', 'Godot'),
        'godot',
      ],
      executableBit: true,
    };
  }

  throw new Error(`Unsupported platform for automatic Godot ${GODOT_VERSION} bootstrap: ${platform}/${arch}`);
}

export function getGodotTemplatesUrl() {
  return `${GODOT_RELEASES_BASE_URL}/${GODOT_TEMPLATES_ARCHIVE}`;
}

export function getLocalGodotPaths(rootDir = repoRoot, platform = process.platform) {
  const godotDir = path.join(rootDir, '.nimi', 'local', 'godot');
  const localAppData = path.join(godotDir, 'appdata');
  const legacyTemplatesDir = path.join(godotDir, 'templates', GODOT_TEMPLATE_VERSION);

  let templatesDir;
  if (platform === 'win32') {
    templatesDir = path.join(localAppData, 'Godot', 'export_templates', GODOT_TEMPLATE_VERSION);
  } else if (platform === 'darwin') {
    templatesDir = path.join(
      localAppData,
      'Library',
      'Application Support',
      'Godot',
      'export_templates',
      GODOT_TEMPLATE_VERSION,
    );
  } else {
    // On Linux, Godot 4 uses lowercase `$XDG_DATA_HOME/godot/export_templates/<ver>`.
    templatesDir = path.join(localAppData, 'godot', 'export_templates', GODOT_TEMPLATE_VERSION);
  }

  return {
    godotDir,
    localAppData,
    templatesDir,
    legacyTemplatesDir,
  };
}

export function hasRequiredWebTemplates(templatesDir, exists = existsSync) {
  return REQUIRED_WEB_TEMPLATE_FILES.every((file) => exists(path.join(templatesDir, file)));
}

export function buildGodotEnv({
  rootDir = repoRoot,
  env = process.env,
  platform = process.platform,
  exists = existsSync,
} = {}) {
  const nextEnv = { ...env };
  const { localAppData, templatesDir } = getLocalGodotPaths(rootDir, platform);
  if (hasRequiredWebTemplates(templatesDir, exists)) {
    if (platform === 'win32') {
      nextEnv.APPDATA = localAppData;
      nextEnv.LOCALAPPDATA = localAppData;
    } else if (platform === 'darwin') {
      nextEnv.HOME = localAppData;
    } else {
      nextEnv.XDG_DATA_HOME = localAppData;
      nextEnv.XDG_CONFIG_HOME = path.join(localAppData, 'config');
      nextEnv.XDG_CACHE_HOME = path.join(localAppData, 'cache');
    }
  }
  return nextEnv;
}

export function resolveExistingGodotBinary({
  rootDir = repoRoot,
  env = process.env,
  platform = process.platform,
  arch = process.arch,
  exists = existsSync,
  exec = execFileSync,
} = {}) {
  if (env.GODOT_BIN && exists(env.GODOT_BIN)) {
    return env.GODOT_BIN;
  }

  const { godotDir } = getLocalGodotPaths(rootDir, platform);
  const spec = getGodotPlatformSpec(platform, arch);
  for (const relCandidate of spec.binaryCandidates) {
    const absCandidate = path.join(godotDir, relCandidate);
    if (exists(absCandidate)) {
      return absCandidate;
    }
  }

  const pathCmd = platform === 'win32' ? 'godot.exe' : 'godot';
  try {
    const versionOut = exec(pathCmd, ['--version'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (typeof versionOut === 'string' && versionOut.trim().startsWith('4.8.')) {
      return pathCmd;
    }
  } catch {
    // No matching Godot 4.8 binary on PATH.
  }

  return null;
}

export async function downloadFile(url, destPath, { attempts = 3, fetchImpl = fetch } = {}) {
  mkdirSync(path.dirname(destPath), { recursive: true });
  const partPath = `${destPath}.part`;
  let lastError;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      rmSync(partPath, { force: true });
      const response = await fetchImpl(url, { redirect: 'follow' });
      if (!response.ok || !response.body) {
        throw new Error(`HTTP ${response.status} while downloading ${url}`);
      }
      await pipeline(Readable.fromWeb(response.body), createWriteStream(partPath));
      rmSync(destPath, { force: true });
      renameSync(partPath, destPath);
      return destPath;
    } catch (error) {
      lastError = error;
      rmSync(partPath, { force: true });
      if (attempt < attempts) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
      }
    }
  }

  throw lastError ?? new Error(`Failed to download ${url}`);
}

export function extractZipArchive(
  archivePath,
  destDir,
  {
    platform = process.platform,
    webTemplatesOnly = false,
    exec = execFileSync,
  } = {},
) {
  mkdirSync(destDir, { recursive: true });

  if (platform !== 'win32') {
    const args = webTemplatesOnly
      ? ['-o', '-j', archivePath, 'templates/version.txt', 'templates/web_*', '-d', destDir]
      : ['-o', archivePath, '-d', destDir];
    exec('unzip', args, { stdio: 'inherit' });
    return;
  }

  const psScript = webTemplatesOnly
    ? [
        'Add-Type -AssemblyName System.IO.Compression.FileSystem',
        '$zip = [System.IO.Compression.ZipFile]::OpenRead($env:NIMI_ZIP_SRC)',
        'try {',
        '  foreach ($entry in $zip.Entries) {',
        '    $name = $entry.FullName -replace "\\\\", "/"',
        '    if ($name -eq "templates/version.txt" -or $name -like "templates/web_*") {',
        '      $target = Join-Path $env:NIMI_ZIP_DEST ([System.IO.Path]::GetFileName($name))',
        '      [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $target, $true)',
        '    }',
        '  }',
        '} finally { $zip.Dispose() }',
      ].join('; ')
    : [
        'Add-Type -AssemblyName System.IO.Compression.FileSystem',
        '[System.IO.Compression.ZipFile]::ExtractToDirectory($env:NIMI_ZIP_SRC, $env:NIMI_ZIP_DEST, $true)',
      ].join('; ');

  exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
    env: {
      ...process.env,
      NIMI_ZIP_SRC: archivePath,
      NIMI_ZIP_DEST: destDir,
    },
    stdio: 'inherit',
  });
}

export async function ensureGodotToolchain({
  rootDir = repoRoot,
  env = process.env,
  platform = process.platform,
  arch = process.arch,
  exists = existsSync,
  exec = execFileSync,
  download = downloadFile,
  extract = extractZipArchive,
  chmod = chmodSync,
  copyDir = cpSync,
  remove = rmSync,
  mkdir = mkdirSync,
} = {}) {
  const { godotDir, templatesDir, legacyTemplatesDir } = getLocalGodotPaths(rootDir, platform);
  const spec = getGodotPlatformSpec(platform, arch);

  let godotBin = resolveExistingGodotBinary({ rootDir, env, platform, arch, exists, exec });
  if (!godotBin) {
    mkdir(godotDir, { recursive: true });
    const archivePath = path.join(godotDir, spec.archiveName);
    console.log(
      `[build-godot-web] Downloading Godot ${GODOT_VERSION} (${spec.archiveName}) from GitHub Releases...`,
    );
    await download(spec.downloadUrl, archivePath);
    try {
      console.log(`[build-godot-web] Extracting ${spec.archiveName} into ${godotDir}...`);
      extract(archivePath, godotDir, { platform, webTemplatesOnly: false, exec });
    } finally {
      remove(archivePath, { force: true });
    }

    godotBin = resolveExistingGodotBinary({ rootDir, env, platform, arch, exists, exec });
    if (!godotBin) {
      throw new Error(
        `Godot ${GODOT_VERSION} binary was not found after extracting ${spec.archiveName} into ${godotDir}.`,
      );
    }
    if (spec.executableBit && exists(godotBin)) {
      chmod(godotBin, 0o755);
    }
  } else if (spec.executableBit && path.isAbsolute(godotBin) && exists(godotBin)) {
    chmod(godotBin, 0o755);
  }

  if (!hasRequiredWebTemplates(templatesDir, exists)) {
    mkdir(templatesDir, { recursive: true });
    if (hasRequiredWebTemplates(legacyTemplatesDir, exists)) {
      console.log(
        `[build-godot-web] Installing cached Godot ${GODOT_TEMPLATE_VERSION} Web templates into ${templatesDir}...`,
      );
      copyDir(legacyTemplatesDir, templatesDir, { recursive: true });
    } else {
      const tpzPath = path.join(godotDir, GODOT_TEMPLATES_ARCHIVE);
      console.log(
        `[build-godot-web] Downloading Godot ${GODOT_VERSION} export templates (${GODOT_TEMPLATES_ARCHIVE})...`,
      );
      await download(getGodotTemplatesUrl(), tpzPath);
      try {
        console.log(
          `[build-godot-web] Extracting Web export templates into ${templatesDir}...`,
        );
        extract(tpzPath, templatesDir, { platform, webTemplatesOnly: true, exec });
      } finally {
        remove(tpzPath, { force: true });
      }
    }

    if (!hasRequiredWebTemplates(templatesDir, exists)) {
      throw new Error(
        `Required Godot ${GODOT_TEMPLATE_VERSION} Web export templates missing in ${templatesDir}.`,
      );
    }
  }

  return {
    godotBin,
    env: buildGodotEnv({ rootDir, env, platform, exists }),
    templatesDir,
  };
}

function ensureGdIgnoreFiles(rootDir = repoRoot) {
  for (const dir of NON_GODOT_DIRS) {
    const abs = path.join(rootDir, dir);
    if (existsSync(abs)) {
      const marker = path.join(abs, '.gdignore');
      if (!existsSync(marker)) {
        writeFileSync(marker, '', 'utf8');
      }
    }
  }
}

function newestMtimeMs(targetPath) {
  let newest = 0;
  if (!existsSync(targetPath)) return newest;
  const stat = statSync(targetPath);
  if (stat.isFile()) return stat.mtimeMs;
  const stack = [targetPath];
  while (stack.length > 0) {
    const current = stack.pop();
    const curStat = statSync(current);
    if (curStat.isFile()) {
      if (curStat.mtimeMs > newest) newest = curStat.mtimeMs;
    } else if (curStat.isDirectory()) {
      for (const entry of readdirSync(current, { withFileTypes: true })) {
        if (entry.name === '.godot' || entry.name === 'node_modules') continue;
        stack.push(path.join(current, entry.name));
      }
    }
  }
  return newest;
}

function needsGodotExport(rootDir, force) {
  const godotOutDir = path.join(rootDir, 'public', 'godot');
  const requiredOutputs = [
    path.join(godotOutDir, 'pixelorama.js'),
    path.join(godotOutDir, 'pixelorama.pck'),
    path.join(godotOutDir, 'pixelorama.wasm'),
    path.join(godotOutDir, 'pixelorama.meta.json'),
    path.join(godotOutDir, 'pixelorama.audio.worklet.js'),
    path.join(godotOutDir, 'pixelorama.audio.position.worklet.js'),
  ];
  if (force) return true;
  if (requiredOutputs.some((file) => !existsSync(file))) {
    return true;
  }
  const oldestOutput = Math.min(...requiredOutputs.map((file) => statSync(file).mtimeMs));
  const newestSource = Math.max(
    newestMtimeMs(path.join(rootDir, 'project.godot')),
    newestMtimeMs(path.join(rootDir, 'export_presets.cfg')),
    newestMtimeMs(path.join(rootDir, 'src')),
    newestMtimeMs(path.join(rootDir, 'addons')),
  );
  return newestSource > oldestOutput;
}

function syncExamples(rootDir = repoRoot) {
  const iconSrc = path.join(rootDir, 'assets', 'icon.png');
  if (existsSync(iconSrc)) {
    mkdirSync(path.join(rootDir, 'public'), { recursive: true });
    cpSync(iconSrc, path.join(rootDir, 'public', 'favicon.png'));
  }

  const srcDir = path.join(rootDir, 'Misc', 'example_pxo_files');
  const examplesOutDir = path.join(rootDir, 'public', 'examples');
  if (!existsSync(srcDir)) return;
  mkdirSync(examplesOutDir, { recursive: true });
  for (const entry of readdirSync(srcDir)) {
    if (entry.endsWith('.pxo')) {
      cpSync(path.join(srcDir, entry), path.join(examplesOutDir, entry));
    }
  }
}

export async function buildGodotWeb({ rootDir = repoRoot, force = false } = {}) {
  const godotOutDir = path.join(rootDir, 'public', 'godot');
  const jsOut = path.join(godotOutDir, 'pixelorama.js');
  const pckOut = path.join(godotOutDir, 'pixelorama.pck');
  const wasmOut = path.join(godotOutDir, 'pixelorama.wasm');
  const metaOut = path.join(godotOutDir, 'pixelorama.meta.json');

  ensureGdIgnoreFiles(rootDir);

  if (needsGodotExport(rootDir, force)) {
    const { godotBin, env } = await ensureGodotToolchain({ rootDir });

    rmSync(godotOutDir, { recursive: true, force: true });
    mkdirSync(godotOutDir, { recursive: true });
    writeFileSync(path.join(rootDir, 'public', '.gdignore'), '', 'utf8');

    console.log(`[build-godot-web] Importing Godot ${GODOT_VERSION} resources using ${godotBin}...`);
    try {
      execFileSync(godotBin, ['--headless', '--path', rootDir, '--import'], {
        cwd: rootDir,
        env,
        stdio: 'inherit',
      });
    } catch {
      // Upstream dev-web.yml runs --import with continue-on-error: true for shader pre-pass warnings.
    }

    console.log('[build-godot-web] Exporting single-threaded Web WASM bundle...');
    const exportHtmlPath = path.join(godotOutDir, 'pixelorama.html');
    execFileSync(
      godotBin,
      ['--headless', '--path', rootDir, '--export-release', 'Web', exportHtmlPath],
      {
        cwd: rootDir,
        env,
        stdio: 'inherit',
      },
    );

    for (const required of [jsOut, pckOut, wasmOut]) {
      if (!existsSync(required)) {
        throw new Error(`Expected Godot Web export artifact missing: ${required}`);
      }
    }

    // Remove unused Godot standalone PWA wrapper files so the Nimi host owns HTML/SW cleanly.
    for (const unused of [
      'pixelorama.html',
      'pixelorama.service.worker.js',
      'pixelorama.manifest.json',
      'pixelorama.offline.html',
    ]) {
      rmSync(path.join(godotOutDir, unused), { force: true });
    }

    const meta = {
      executable: 'pixelorama',
      threadsEnabled: false,
      godotVersion: GODOT_VERSION,
      fileSizes: {
        'pixelorama.pck': statSync(pckOut).size,
        'pixelorama.wasm': statSync(wasmOut).size,
      },
    };
    writeFileSync(metaOut, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
    console.log(
      `[build-godot-web] Exported pixelorama.pck (${meta.fileSizes['pixelorama.pck']} B) and pixelorama.wasm (${meta.fileSizes['pixelorama.wasm']} B).`,
    );
  } else {
    console.log('[build-godot-web] Using up-to-date public/godot/pixelorama.{js,pck,wasm}');
  }

  syncExamples(rootDir);
  console.log('[build-godot-web] Synced upstream .pxo examples into public/examples/.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const force = process.argv.includes('--force') || process.env.BUILD_GODOT === '1';
  await buildGodotWeb({ force });
}
