import { execFileSync } from 'node:child_process';

const [title, target = 'HEAD', mode] = process.argv.slice(2);
if (!title || (mode !== undefined && mode !== '--preview')) {
  throw new Error('Usage: node tools/release-notes.mjs TITLE [COMMIT] [--preview]');
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const commit = git('rev-parse', '--verify', `${target}^{commit}`);
const base = git('tag', '--merged', commit, '--sort=-version:refname')
  .split('\n')
  .find((tag) => /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(tag) &&
    (mode === '--preview' || git('rev-parse', `${tag}^{commit}`) !== commit));
const sections = {
  'Breaking changes': [],
  Features: [],
  Fixes: [],
  Performance: [],
  Documentation: [],
  Maintenance: [],
};
const sectionByType = { feat: 'Features', fix: 'Fixes', perf: 'Performance', docs: 'Documentation' };
const log = git('log', '--no-merges', '--format=%h%x00%s%x00%b%x00', base ? `${base}..${commit}` : commit);
const fields = log.split('\0');
for (let index = 0; index + 2 < fields.length; index += 3) {
  const [hash, subject, body] = fields.slice(index, index + 3);
  const match = /^(feat|fix|perf|docs|refactor|revert|build|ci|chore|test|style)(?:\(([^)]+)\))?(!)?: (.+)$/.exec(subject);
  if (!match) continue;
  const [, type, scope, breaking, description] = match;
  const breakingFooter = /^BREAKING[ -]CHANGE: (.+)$/m.exec(body)?.[1];
  const section = breaking || breakingFooter ? 'Breaking changes' : sectionByType[type] ?? 'Maintenance';
  const detail = breakingFooter && breakingFooter !== description ? ` — ${breakingFooter}` : '';
  sections[section].push(`- ${scope ? `${scope}: ` : ''}${description}${detail} (${hash.trim()})`);
}

console.log(`## ${title}\n`);
console.log(`Commit: \`${commit}\`${base ? ` · Changes since ${base}` : ''}\n`);
if (process.env.GITHUB_RUN_ID) {
  console.log(`[Build run](${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID})\n`);
}
console.log('### Changelog\n');
if (Object.values(sections).every((entries) => entries.length === 0)) {
  console.log('No new Conventional Commits in this build.\n');
}
for (const [section, entries] of Object.entries(sections)) {
  if (entries.length) console.log(`#### ${section}\n\n${entries.join('\n')}\n`);
}
console.log(`### Install

- **Linux x86_64:** \`sudo apt install ./<file>.deb\` on a compatible Debian or Ubuntu system, or run \`chmod +x <file>.AppImage\` and open the AppImage.
- **Windows x64:** run the setup EXE. For an unsigned build, SmartScreen may show **More info → Run anyway**.
- **macOS:** choose the DMG for Apple Silicon or Intel and drag Mail Agent to Applications. If the build is not notarized, macOS may require **System Settings → Privacy & Security → Open Anyway**.

Verify downloads using the attached SHA-256 manifest. Only run an unsigned app if you trust the source.`);
