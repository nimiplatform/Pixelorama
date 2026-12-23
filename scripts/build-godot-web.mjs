import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const force = process.argv.includes('--force');

const godotOutDir = path.join(repoRoot, 'public', 'godot');
const examplesOutDir = path.join(repoRoot, 'public', 'examples');
const jsOut = path.join(godotOutDir, 'pixelorama.js');
const pckOut = path.join(godotOutDir, 'pixelorama.pck');
const wasmOut = path.join(godotOutDir, 'pixelorama.wasm');
const metaOut = path.join(godotOutDir, 'pixelorama.meta.json');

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

function ensureGdIgnoreFiles() {
  for (const dir of NON_GODOT_DIRS) {
    const abs = path.join(repoRoot, dir);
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

function needsGodotExport() {
  if (force) return true;
  if (!existsSync(jsOut) || !existsSync(pckOut) || !existsSync(wasmOut) || !existsSync(metaOut)) {
    return true;
  }
  const oldestOutput = Math.min(
    statSync(jsOut).mtimeMs,
    statSync(pckOut).mtimeMs,
    statSync(wasmOut).mtimeMs,
    statSync(metaOut).mtimeMs,
  );
  const newestSource = Math.max(
    newestMtimeMs(path.join(repoRoot, 'project.godot')),
    newestMtimeMs(path.join(repoRoot, 'export_presets.cfg')),
    newestMtimeMs(path.join(repoRoot, 'src')),
    newestMtimeMs(path.join(repoRoot, 'addons')),
  );
  return newestSource > oldestOutput;
}

function resolveGodotBinary() {
  if (process.env.GODOT_BIN && existsSync(process.env.GODOT_BIN)) {
    return process.env.GODOT_BIN;
  }
  const localCandidates = [
    path.join(repoRoot, '.nimi', 'local', 'godot', 'Godot_v4.8-stable_win64_console.exe'),
    path.join(repoRoot, '.nimi', 'local', 'godot', 'Godot_v4.8-stable_win64.exe'),
    path.join(repoRoot, '.nimi', 'local', 'godot', 'godot'),
  ];
  for (const candidate of localCandidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return process.platform === 'win32' ? 'godot.exe' : 'godot';
}

function buildGodotEnv() {
  const env = { ...process.env };
  const localAppData = path.join(repoRoot, '.nimi', 'local', 'godot', 'appdata');
  if (existsSync(path.join(localAppData, 'Godot', 'export_templates', '4.8.stable'))) {
    if (process.platform === 'win32') {
      env.APPDATA = localAppData;
      env.LOCALAPPDATA = localAppData;
    } else {
      env.XDG_DATA_HOME = localAppData;
    }
  }
  return env;
}

function syncExamples() {
  const srcDir = path.join(repoRoot, 'Misc', 'example_pxo_files');
  if (!existsSync(srcDir)) return;
  mkdirSync(examplesOutDir, { recursive: true });
  for (const entry of readdirSync(srcDir)) {
    if (entry.endsWith('.pxo')) {
      cpSync(path.join(srcDir, entry), path.join(examplesOutDir, entry));
    }
  }
}

ensureGdIgnoreFiles();

if (needsGodotExport()) {
  const godotBin = resolveGodotBinary();
  const env = buildGodotEnv();

  rmSync(godotOutDir, { recursive: true, force: true });
  mkdirSync(godotOutDir, { recursive: true });
  writeFileSync(path.join(repoRoot, 'public', '.gdignore'), '', 'utf8');

  console.log(`[build-godot-web] Importing Godot 4.8 resources using ${godotBin}...`);
  try {
    execFileSync(godotBin, ['--headless', '--path', repoRoot, '--import'], {
      cwd: repoRoot,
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
    ['--headless', '--path', repoRoot, '--export-release', 'Web', exportHtmlPath],
    {
      cwd: repoRoot,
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
    godotVersion: '4.8-stable',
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

syncExamples();
console.log('[build-godot-web] Synced upstream .pxo examples into public/examples/.');
