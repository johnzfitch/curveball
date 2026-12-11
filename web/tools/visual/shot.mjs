// Drive headless Chrome through a list of steps:
//   node shot.mjs <url> <outPrefix> <jsonSteps | @steps.json>
// Steps: {"js": "..."} evaluates in the page (promises are awaited) and prints
// the value; {"save": "name", "js": "..."} writes a PNG data URL the script
// returns to <outPrefix>-name.png; {"cdp": [method, params]}; {"wait": ms};
// {"shot": "name"} writes a screenshot.
import { readFileSync, writeFileSync } from 'node:fs';
import { openChrome, sleep } from './chrome.mjs';

const [url, out, stepsJson] = process.argv.slice(2);
const steps = JSON.parse(stepsJson.startsWith('@') ? readFileSync(stepsJson.slice(1), 'utf8') : stepsJson);
const page = await openChrome(url);
for (const s of steps) {
  if (s.js) {
    const v = await page.evaluate(s.js);
    if (s.save && typeof v === 'string' && v.startsWith('data:')) { writeFileSync(`${out}-${s.save}.png`, Buffer.from(v.split(',')[1], 'base64')); console.log('saved', s.save); }
    else console.log('js>', JSON.stringify(v));
  }
  if (s.cdp) { const r = await page.send(s.cdp[0], s.cdp[1]); if (r.error) console.log('cdp err', JSON.stringify(r.error)); }
  if (s.wait) await sleep(s.wait);
  if (s.shot) { const r = await page.send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${out}-${s.shot}.png`, Buffer.from(r.result.data, 'base64')); console.log('shot', s.shot); }
}
console.log(page.logs.slice(0, 12).join('\n'));
page.close();
