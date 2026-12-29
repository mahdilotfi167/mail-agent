import { readFileSync } from 'node:fs';

export const jsonPaths = [
  'package.json',
  'apps/desktop/package.json',
  'apps/desktop/ui/package.json',
  'apps/desktop/src-tauri/tauri.conf.json',
];
export const manifestPaths = ['Cargo.toml', 'apps/desktop/src-tauri/Cargo.toml'];
export const stableVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
export const cargoVersionLine = /^version\s*=\s*"([^"]+)"[ \t]*$/m;

export function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function currentVersion({ checkLocks = true } = {}) {
  const version = readJson(jsonPaths[0]).version;
  if (!stableVersion.test(version)) throw new Error('Expected stable SemVer in package.json');

  const sources = jsonPaths.map((path) => [path, readJson(path).version]);
  for (const path of manifestPaths) {
    sources.push([path, readFileSync(path, 'utf8').match(cargoVersionLine)?.[1]]);
  }
  if (checkLocks) {
    const lock = readJson('package-lock.json');
    sources.push(['package-lock.json', lock.version]);
    for (const path of ['', 'apps/desktop/ui']) {
      sources.push([`package-lock.json (${path || 'root'})`, lock.packages[path]?.version]);
    }
  }
  for (const [path, actual] of sources) {
    if (actual !== version) throw new Error(`${path}: expected ${version}, got ${actual}`);
  }
  return version;
}
