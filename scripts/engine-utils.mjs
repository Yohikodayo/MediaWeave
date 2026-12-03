import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

export function run(file, args) { return execFileSync(file, args, { encoding: 'utf8', timeout: 15000, maxBuffer: 4 * 1024 * 1024 }); }
export async function sha256(path) { return createHash('sha256').update(await readFile(path)).digest('hex'); }
export function checkBinary(path) {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') throw new Error('Engine preparation and packaging require an Apple Silicon Mac.');
  const architecture = run('/usr/bin/lipo', ['-archs', path]).trim();
  if (architecture !== 'arm64') throw new Error(`${path}: expected a standalone arm64 executable, got ${architecture}`);
  const dependencies = run('/usr/bin/otool', ['-L', path]).split('\n').slice(1).map(line => line.trim().split(' ')[0]).filter(Boolean);
  if (dependencies.some(dep => !dep.startsWith('/usr/lib/') && !dep.startsWith('/System/Library/'))) throw new Error(`${path}: non-system dynamic dependencies are not supported: ${dependencies.join(', ')}`);
  const loadCommands = run('/usr/bin/otool', ['-l', path]);
  const minVersion = /cmd LC_BUILD_VERSION[\s\S]*?\bminos\s+([\d.]+)/.exec(loadCommands)?.[1] ?? /cmd LC_VERSION_MIN_MACOSX[\s\S]*?\bversion\s+([\d.]+)/.exec(loadCommands)?.[1];
  if (!minVersion || Number(minVersion.split('.')[0]) > 12 || (minVersion.startsWith('12.') && Number(minVersion.split('.')[1]) > 0)) throw new Error(`${path}: requires macOS ${minVersion ?? 'unknown'}; target is 12.0`);
  return { architecture, minimumMacOS: minVersion, dependencies };
}
