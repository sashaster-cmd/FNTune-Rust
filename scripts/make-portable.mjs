import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const releaseDir = path.join(root, 'release');
const unpacked = path.join(releaseDir, 'win-unpacked');
const zipName = `FNTune-Rust-${pkg.version}-win-x64-portable.zip`;
const zipPath = path.join(releaseDir, zipName);

if (!fs.existsSync(path.join(unpacked, 'FNTune Rust.exe'))) {
  console.error('Нет release/win-unpacked/FNTune Rust.exe — сначала собери приложение.');
  process.exit(1);
}
if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);

try {
  execFileSync('zip', ['-r', '-q', zipPath, '.'], { cwd: unpacked, stdio: 'inherit', timeout: 240000 });
} catch (error) {
  console.error('Не удалось собрать zip (нужна утилита zip):', error.message);
  process.exit(1);
}

const size = (fs.statSync(zipPath).size / 1024 / 1024).toFixed(1);
console.log(`FNTune Rust: готово — release/${zipName} (${size} МБ)`);
