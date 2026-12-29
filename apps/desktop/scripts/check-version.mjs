import { currentVersion } from '../../../tools/release-version.mjs';

const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--tag')) {
  throw new Error('Usage: node apps/desktop/scripts/check-version.mjs [--tag vX.Y.Z]');
}

const version = currentVersion();
if (args.length && args[1] !== `v${version}`) {
  throw new Error(`Tag ${args[1]} does not match v${version}`);
}
console.log(version);
