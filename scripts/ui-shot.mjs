#!/usr/bin/env node
/**
 * 开发辅助：用本机 Chrome/Edge 无头模式给聊天室页面截图（走 DevTools 协议，零依赖）
 * 用法: node scripts/ui-shot.mjs [url] [out.png] [width] [height]
 * 说明: 页面里有 SSE 长连接，普通 --screenshot 会一直等；这里主动截屏后退出。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const url = process.argv[2] || 'http://127.0.0.1:8787/';
const out = path.resolve(process.argv[3] || 'ui-shot.png');
const width = Number(process.argv[4] || 1360);
const height = Number(process.argv[5] || 860);
const PORT = 9333 + Math.floor(Math.random() * 200);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-chat-shot-'));

const candidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);
const bin = candidates.find((p) => fs.existsSync(p));
if (!bin) {
  console.error('找不到 Chrome/Edge，可用 CHROME_PATH 指定');
  process.exit(1);
}

const chrome = spawn(bin, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, `--window-size=${width},${height}`, 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getWsUrl() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page');
      if (page && page.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch { /* 还没起来 */ }
    await sleep(200);
  }
  throw new Error('DevTools 端口未就绪');
}

let exitCode = 0;
try {
  const wsUrl = await getWsUrl();
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

  let nextId = 1;
  const pending = new Map();
  const events = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      events.push('exception: ' + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      events.push('console.error: ' + msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url });
  await sleep(2600);

  // 可选：截图前在页面里执行一段 JS（如点击某个房间/按钮）
  const action = process.argv[6];
  if (action) {
    await send('Runtime.evaluate', { expression: action, awaitPromise: true });
    await sleep(1300);
  }

  const info = await send('Runtime.evaluate', {
    returnByValue: true,
    expression: `JSON.stringify({ title: document.title, rooms: document.querySelectorAll('.room-item').length, msgs: document.querySelectorAll('.msgs .msg, .msgs .sys').length, chips: document.querySelectorAll('#memberChips .chip').length, modalHidden: document.getElementById('modalMask').classList.contains('hidden') })`,
  });
  console.log('page:', info.result.value);
  if (events.length) {
    console.log('js events:');
    for (const e of events) console.log('  ' + e);
  }

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
  console.log('screenshot saved:', out);
  ws.close();
} catch (e) {
  console.error('ui-shot 失败:', e.message);
  exitCode = 1;
} finally {
  try { chrome.kill(); } catch { /* ignore */ }
  await sleep(300);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
  process.exit(exitCode);
}
