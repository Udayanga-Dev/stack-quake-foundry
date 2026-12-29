import { execSync } from 'node:child_process';
import { cp, mkdir, readdir, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const root = process.cwd();
const distDir = path.join(root, 'dist');
const releaseDir = path.join(root, 'release');
const zipPath = path.join(releaseDir, 'stack-quake-foundry-html5.zip');

execSync('npx tsc --noEmit && npm run build', { cwd: root, stdio: 'inherit' });

const indexStat = await stat(path.join(distDir, 'index.html'));
if (!indexStat.isFile()) throw new Error('dist/index.html missing after build');

await mkdir(releaseDir, { recursive: true });
await rm(zipPath, { force: true });

const stagingDir = path.join(os.tmpdir(), `sqf-pack-${Date.now()}`);
await rm(stagingDir, { recursive: true, force: true });
await mkdir(stagingDir, { recursive: true });

async function copyFiltered(src, dest) {
  const entries = await readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === '.DS_Store' || entry.name === 'qa-screenshots' || entry.name.endsWith('.map')) continue;
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await mkdir(to, { recursive: true });
      await copyFiltered(from, to);
    } else if (entry.isFile()) {
      await cp(from, to);
    }
  }
}

try {
  await copyFiltered(distDir, stagingDir);
  if (process.platform === 'win32') {
    const srcRoot = stagingDir.replace(/'/g, "''");
    const dstZip = zipPath.replace(/'/g, "''");
    const psScript = [
      'Add-Type -AssemblyName System.IO.Compression.FileSystem',
      'Add-Type -AssemblyName System.IO.Compression',
      `$src = (Resolve-Path '${srcRoot}').Path`,
      `$dst = '${dstZip}'`,
      'if (Test-Path $dst) { Remove-Item $dst -Force }',
      '$archive = [System.IO.Compression.ZipFile]::Open($dst, [System.IO.Compression.ZipArchiveMode]::Create)',
      'try {',
      '  Get-ChildItem -Path $src -Recurse -File | ForEach-Object {',
      "    $rel = $_.FullName.Substring($src.Length).TrimStart('\\', '/').Replace('\\', '/')",
      '    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $_.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null',
      '  }',
      '} finally { $archive.Dispose() }',
    ].join('; ');
    execSync(
      `powershell -NoProfile -NonInteractive -Command "${psScript}"`,
      { stdio: 'inherit' },
    );
  } else {
    execSync(`zip -r "${zipPath}" . -x '*.map' '*.DS_Store' 'qa-screenshots/*'`, { cwd: stagingDir, stdio: 'inherit' });
  }
} finally {
  await rm(stagingDir, { recursive: true, force: true });
}

const zipStat = await stat(zipPath);
console.log(`Packed ${path.relative(root, zipPath)} (${(zipStat.size / 1024).toFixed(1)} KB)`);
