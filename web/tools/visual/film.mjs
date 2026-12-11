// Film a bot rally, rendered one sim step at a time so the result plays at
// true speed however slow each frame was to draw:
//   node film.mjs <url> <out.mp4> ['{"level":10,"levels":"original","ticks":300,"sub":2,"w":1400,"h":1000,"effects":{"dust":1.2}}']
// `sub` frames are drawn per 30 Hz tick, so sub 2 is a 60 fps film. The page
// must be a development build (it uses the harness on window.__cb). The
// frames are kept as PNGs beside the film, for exact measurements. Needs
// ffmpeg on the PATH, or its path in FFMPEG.
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { openChrome } from './chrome.mjs';

const [url, out, optsJson] = process.argv.slice(2);
const opts = { sub: 2, ...JSON.parse(optsJson ?? '{}') };
const frames = out.replace(/\.\w+$/, '') + '-frames';
mkdirSync(frames, { recursive: true });
const page = await openChrome(url);
if (opts.effects) await page.evaluate(`__cb.effects(${JSON.stringify(opts.effects)})`);
const total = await page.evaluate(`__cb.seqStart(${JSON.stringify(opts)})`);
if (typeof total !== 'number') { console.log('could not start:', total); page.close(); process.exit(1); }
let n = 0;
for (;;) {
  const v = await page.evaluate('__cb.seqNext()');
  if (typeof v !== 'string' || !v.startsWith('data:')) { if (v) console.log('stopped:', v); break; }
  writeFileSync(`${frames}/${String(n++).padStart(5, '0')}.png`, Buffer.from(v.split(',')[1], 'base64'));
  if (n % 100 === 0) console.log(`${n} / ${total}`);
}
page.close();
console.log(n, 'frames in', frames);
const r = spawnSync(process.env.FFMPEG ?? 'ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(30 * opts.sub), '-i', `${frames}/%05d.png`, '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2', '-c:v', 'libx264', '-crf', '10', '-preset', 'slow', '-pix_fmt', 'yuv420p', out], { stdio: 'inherit' });
if (r.status === 0) console.log(`wrote ${out}`);
else { console.log('ffmpeg failed: no film written'); rmSync(out, { force: true }); process.exit(1); }
