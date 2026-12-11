// Drive headless Chrome over the DevTools protocol:
//   node shot.mjs <url> <outPrefix> <jsonSteps | @steps.json>
// Steps: {"js": "..."} evaluates in the page (promises are awaited) and prints
// the value, {"save": "name", "js": "..."} writes a data URL the script returns
// to <outPrefix>-name.png, {"cdp": [method, params]}, {"wait": ms},
// {"shot": "name"} writes a screenshot. Set CHROME to the browser's path, and
// CHROME_FLAGS for extra flags.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const [url, out, stepsJson] = process.argv.slice(2);
const steps = JSON.parse(stepsJson.startsWith('@') ? readFileSync(stepsJson.slice(1), 'utf8') : stepsJson);
const port = 9333;
const prof = mkdtempSync(join(tmpdir(), 'cbshot-'));
const chrome = spawn(process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', [...(process.env.CHROME_FLAGS?.split(' ') ?? []), '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--enable-unsafe-webgpu', '--window-size=1400,1000', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 40 && !target; i++) { await sleep(250); try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch {} }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map(); const logs = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) pending.get(d.id)?.(d); else if (d.method === 'Runtime.consoleAPICalled') logs.push(d.params.type + ': ' + d.params.args.map((a) => a.value ?? a.description).join(' ')); else if (d.method === 'Runtime.exceptionThrown') logs.push('EXC ' + d.params.exceptionDetails.text + ' ' + (d.params.exceptionDetails.exception?.description ?? '')); else if (d.method === 'Log.entryAdded') logs.push('LOG ' + d.params.entry.text); };
const send = (method, params = {}) => new Promise((r) => { pending.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
await send('Page.navigate', { url }); await sleep(1500);
for (const s of steps) {
  if (s.js) {
    const r = await send('Runtime.evaluate', { expression: s.js, returnByValue: true, awaitPromise: true });
    const v = r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description ?? r.result?.exceptionDetails?.text;
    if (s.save && typeof v === 'string' && v.startsWith('data:')) { writeFileSync(`${out}-${s.save}.png`, Buffer.from(v.split(',')[1], 'base64')); console.log('saved', s.save); }
    else console.log('js>', JSON.stringify(v));
  }
  if (s.cdp) { const r = await send(s.cdp[0], s.cdp[1]); if (r.error) console.log('cdp err', JSON.stringify(r.error)); }
  if (s.wait) await sleep(s.wait);
  if (s.shot) { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${out}-${s.shot}.png`, Buffer.from(r.result.data, 'base64')); console.log('shot', s.shot); }
}
console.log(logs.slice(0, 12).join('\n'));
ws.close(); chrome.kill();
