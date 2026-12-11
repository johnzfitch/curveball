// Drive Firefox Nightly over WebDriver BiDi, in a window with a throwaway profile:
//   node ffx.mjs <url> <outPrefix> <jsonSteps | @steps.json> [headless]
// Steps: {"js": "..."} (promises awaited, up to "timeout" ms, default 8000),
// {"click": [x, y]}, {"move": [x, y]}, {"wait": ms}, {"shot": "name"}.
// Set FIREFOX to the browser's path.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const [url, out, stepsJson, mode] = process.argv.slice(2);
const steps = JSON.parse(stepsJson.startsWith('@') ? readFileSync(stepsJson.slice(1), 'utf8') : stepsJson);
const port = 9334;
const prof = mkdtempSync(join(tmpdir(), 'cbffx-'));
writeFileSync(join(prof, 'user.js'), 'user_pref("browser.shell.checkDefaultBrowser", false);user_pref("datareporting.policy.dataSubmissionEnabled", false);user_pref("browser.aboutwelcome.enabled", false);user_pref("app.update.enabled", false);user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);');
const args = ['-no-remote', '-profile', prof, `--remote-debugging-port=${port}`, '--width=1400', '--height=1000', 'about:blank'];
if (mode === 'headless') args.unshift('-headless');
const ff = spawn(process.env.FIREFOX ?? 'C:/Program Files/Firefox Nightly/firefox.exe', args, { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
for (let i = 0; i < 60 && !ws; i++) { await sleep(500); try { const w = new WebSocket(`ws://127.0.0.1:${port}/session`); await new Promise((res, rej) => { w.onopen = res; w.onerror = rej; }); ws = w; } catch {} }
if (!ws) { console.log('no bidi'); ff.kill(); process.exit(1); }
let id = 0; const pending = new Map(); const logs = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) pending.get(d.id)?.(d); else if (d.method === 'log.entryAdded') logs.push(`${d.params.level}: ${d.params.text}`); };
const send = (method, params = {}) => new Promise((r) => { pending.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
await send('session.new', { capabilities: {} });
await send('session.subscribe', { events: ['log.entryAdded'] });
const tree = await send('browsingContext.getTree', {});
const context = tree.result?.contexts?.[0]?.context;
if (!context) { console.log('no page to drive:', JSON.stringify(tree.error ?? tree)); ws.close(); ff.kill(); process.exit(1); }
if (steps[0]?.preload) await send('script.addPreloadScript', { functionDeclaration: steps[0].preload });
await send('browsingContext.navigate', { context, url, wait: 'complete' });
for (const s of steps) {
  if (s.js) { const r = await Promise.race([send('script.evaluate', { expression: s.js, target: { context }, awaitPromise: true }), sleep(s.timeout ?? 8000).then(() => ({ timeout: true }))]); console.log('js>', JSON.stringify(r.timeout ? 'TIMEOUT' : (r.result?.result?.value ?? r.result?.exceptionDetails?.text ?? r.error))); }
  if (s.click) await send('input.performActions', { context, actions: [{ type: 'pointer', id: 'm', actions: [{ type: 'pointerMove', x: s.click[0], y: s.click[1] }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] }] });
  if (s.move) await send('input.performActions', { context, actions: [{ type: 'pointer', id: 'm', actions: [{ type: 'pointerMove', x: s.move[0], y: s.move[1] }] }] });
  if (s.wait) await sleep(s.wait);
  if (s.shot) { const r = await Promise.race([send('browsingContext.captureScreenshot', { context }), sleep(8000).then(() => null)]); if (r?.result?.data) { writeFileSync(`${out}-${s.shot}.png`, Buffer.from(r.result.data, 'base64')); console.log('shot', s.shot); } else console.log('shot failed', s.shot); }
}
console.log(logs.slice(0, 40).join('\n'));
ws.close(); ff.kill();
