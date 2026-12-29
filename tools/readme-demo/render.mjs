import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { capture } from './capture.mjs';
import { composition } from './composition.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
process.chdir(resolve(here, '../..'));
const work = resolve(here, '.work');
const output = resolve('docs/media');
const run = (bin, ...args) => execFileSync(bin, args, { stdio: 'inherit' });
if (!process.argv.includes('--reuse')) {
  await rm(work, {recursive:true,force:true});
  await capture(work);
}
await mkdir(output, {recursive:true});
for (const scene of ['briefing','approval']) {
  const dir = resolve(work, scene);
  const marks = JSON.parse(await readFile(resolve(dir, 'marks.json'), 'utf8'));
  await writeFile(resolve(dir, 'index.html'), composition(scene, marks));
  await copyFile(resolve(here, 'node_modules/gsap/dist/gsap.min.js'), resolve(dir, 'gsap.min.js'));
  const frames = resolve(work, scene + '-frames');
  await rm(frames, {recursive:true,force:true});
  run(process.execPath, resolve(here,'node_modules/hyperframes/bin/hyperframes.mjs'),
    'render',dir,'--fps','12','--format','png-sequence','--workers','1','-o',frames);
  run('ffmpeg','-v','error','-y','-framerate','12','-pattern_type','glob','-i',frames+'/*.png',
    '-filter_complex','split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle',
    '-loop','0',resolve(work,scene+'.gif'));
}
for (const scene of ['briefing','approval']) {
  await copyFile(resolve(work,scene+'.gif'),resolve(output,scene+'.gif'));
}
await copyFile(resolve(work,'calendar-fa.png'),resolve(output,'calendar-fa.png'));
