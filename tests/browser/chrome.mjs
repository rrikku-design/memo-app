// Chromeを画面なしで起動し、DevToolsプロトコルで操作する。
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);

export const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function launch() {
  const profile = await mkdtemp(join(tmpdir(), 'memo-ui-'));
  const chrome = spawn(CANDIDATES.find(existsSync), ['--headless=new', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
  let port;
  for (let i = 0; i < 100 && !port; i += 1) {
    await sleep(100);
    port = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').then(t => t.split('\n')[0], () => null);
  }
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

  let nextId = 0;
  const waiting = new Map();
  const listeners = new Map();
  const errors = [];
  ws.onmessage = ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      errors.push(d.exception?.description ?? d.text);
    }
    listeners.get(msg.method)?.(msg.params);
    const w = waiting.get(msg.id);
    if (!w) return;
    waiting.delete(msg.id);
    if (msg.error) w.reject(new Error(msg.error.message)); else w.resolve(msg.result);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    nextId += 1;
    waiting.set(nextId, { resolve, reject });
    ws.send(JSON.stringify({ id: nextId, method, params }));
    const id = nextId;
    setTimeout(() => {
      if (waiting.delete(id)) reject(new Error(`応答なし: ${method} ${params.expression ?? ''}`));
    }, 5000).unref();
  });
  await send('Page.enable');
  await send('Runtime.enable');

  const page = {
    send,
    on: (method, fn) => listeners.set(method, fn),
    errors,
    async run(expression) {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    },
    async until(expression) {
      for (let i = 0; i < 60; i += 1) {
        if (await page.run(expression).catch(() => false)) return;
        await sleep(50);
      }
      throw new Error(`待っても成り立たない: ${expression}\n画面: ${await page.run('document.body.innerText')}`);
    },
    async click(selector) {
      const s = JSON.stringify(selector);
      await page.until(`!!document.querySelector(${s})`);
      await page.run(`document.querySelector(${s}).click()`);
    },
    async type(selector, text) {
      const s = JSON.stringify(selector);
      await page.until(`!!document.querySelector(${s})`);
      await page.run(`document.querySelector(${s}).focus()`);
      await send('Input.insertText', { text });
    },
    async enter() {
      const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' };
      await send('Input.dispatchKeyEvent', { type: 'keyDown', ...key });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
    },
    size: (width, height) => send('Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile: width < 600 }),
    async shot(path) {
      const { data } = await send('Page.captureScreenshot');
      await writeFile(path, Buffer.from(data, 'base64'));
    },
    async close() {
      const exited = new Promise(r => chrome.once('exit', r));
      await send('Browser.close').catch(() => {});
      await exited;
      await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    },
  };
  return page;
}
