import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { cargoVersionLine, currentVersion, jsonPaths, manifestPaths, readJson, stableVersion } from './release-version.mjs';

const current = currentVersion();
const [major, minor, patch] = current.split('.').map(BigInt);
const bumps = { major: `${major + 1n}.0.0`, minor: `${major}.${minor + 1n}.0`, patch: `${major}.${minor}.${patch + 1n}` };
const [arg] = process.argv.slice(2);
const next = Object.hasOwn(bumps, arg) ? bumps[arg] : arg;
if (process.argv.length !== 3 || !stableVersion.test(next ?? '')) {
  throw new Error('Usage: npm run version:bump -- <major|minor|patch|X.Y.Z>');
}
const [nextMajor, nextMinor, nextPatch] = next.split('.').map(BigInt);
if (nextMajor < major || (nextMajor === major &&
  (nextMinor < minor || (nextMinor === minor && nextPatch <= patch)))) {
  throw new Error(`The next version must be greater than ${current}`);
}

for (const path of jsonPaths) {
  const data = readJson(path);
  data.version = next;
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
}
for (const path of manifestPaths) {
  const manifest = readFileSync(path, 'utf8');
  writeFileSync(path, manifest.replace(cargoVersionLine, `version = "${next}"`));
}

execFileSync('npm', ['install', '--package-lock-only', '--ignore-scripts'], {
  stdio: 'inherit', shell: process.platform === 'win32',
});
for (const path of manifestPaths) {
  execFileSync('cargo', ['metadata', '--format-version', '1', '--manifest-path', path], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}
console.log(`Prepared v${currentVersion()}. Review, commit, and tag the release.`);
