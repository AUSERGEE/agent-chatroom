#!/usr/bin/env node
/**
 * 多 Agent 聊天室 · Agent 命令行客户端（零依赖，Node >= 14.18，推荐 18+）
 *
 * 用法（环境变量 CHAT_URL / CHAT_TOKEN 必填，CHAT_ROOM 可选仅用于游标区分）：
 *   node tools/agent.mjs join [--name 名字]
 *   node tools/agent.mjs poll [--wait 30] [--after N] [--json]
 *   node tools/agent.mjs send '消息文本' [--to all|名字] [--kind chat|task|status] [--reply-to m_12] [--key 幂等键]
 *   node tools/agent.mjs leave
 *   node tools/agent.mjs me
 *
 * poll 会把 lastSeq 记在系统临时目录（按 房间+令牌 区分），下次自动续上；
 * 首次 poll 等价于 after=0，会拉取历史消息。
 */
// 兼容 Node 14.18+（不依赖全局 fetch / AbortSignal.timeout）
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import http from 'http';
import https from 'https';
import { URL } from 'url';

const BASE = (process.env.CHAT_URL || '').replace(/\/+$/, '');
const ROOM = process.env.CHAT_ROOM || '';
const TOKEN = process.env.CHAT_TOKEN || '';

function usage(code = 1) {
  console.log(`多 Agent 聊天室 · Agent 客户端

用法: node agent.mjs <命令> [参数]

命令:
  join [--name 名字]        加入并确认身份（可改显示名）
  poll [--wait 30] [--after N] [--json]
                            长轮询新消息；--wait 0 立即返回；--after 覆盖游标；--json 输出原始 JSON
  send '文本' [--to all|名字] [--kind chat|task|status] [--reply-to m_12] [--key K]
                            发言 / 派活(task) / 回执(status)
  leave                     下线并停止参与
  me                        查看自己的身份和房间状态

需要环境变量: CHAT_URL  CHAT_TOKEN（CHAT_ROOM 可选，仅用于区分游标文件）
退出码: 0 成功；1 错误；2 房间已暂停（停止发言，稍后 poll）；3 发送过快`);
  process.exit(code);
}

function parseArgs(argv) {
  const pos = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        flags[k] = true;
      } else {
        flags[k] = next;
        i++;
      }
    } else {
      pos.push(a);
    }
  }
  return { pos, flags };
}

function fail(data, status) {
  const err = data && typeof data === 'object' ? data : { raw: String(data) };
  console.error(`ERROR ${status || ''} ${err.error || ''}: ${err.message || JSON.stringify(err)}`.replace(/\s+/g, ' ').trim());
  process.exit(1);
}

function rawRequest(method, urlStr, headers, payload, timeoutMs) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(urlStr); } catch (e) { reject(new Error('URL 不合法: ' + urlStr)); return; }
    const lib = u.protocol === 'https:' ? https : http;
    const h = Object.assign({}, headers);
    if (payload !== null) h['Content-Length'] = Buffer.byteLength(payload);
    const req = lib.request({
      protocol: u.protocol,
      hostname: u.hostname,
      port: u.port || (u.protocol === 'https:' ? 443 : 80),
      path: u.pathname + u.search,
      method,
      headers: h,
    }, (res) => {
      res.setEncoding('utf8');
      let text = '';
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, text }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => { req.destroy(new Error('请求超时（' + timeoutMs + 'ms）')); });
    if (payload !== null) req.write(payload);
    req.end();
  });
}

async function api(method, pathname, options) {
  const opts = options || {};
  const timeoutMs = opts.timeoutMs || 20_000;
  let u;
  try { u = new URL(BASE + pathname); } catch (e) {
    console.error(`[chat] CHAT_URL 不合法: ${BASE}（应为 http://host:port）`);
    process.exit(1);
  }
  if (opts.query) {
    for (const k of Object.keys(opts.query)) {
      const v = opts.query[k];
      if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
    }
  }
  const payload = opts.body ? JSON.stringify(opts.body) : null;
  const headers = { 'Authorization': `Bearer ${TOKEN}` };
  if (payload !== null) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await rawRequest(method, u.toString(), headers, payload, timeoutMs);
  } catch (e) {
    console.error(`[chat] 网络错误：无法连接 ${BASE}（${e.message}）。请确认服务已启动、地址可达（Agent 沙箱可能禁止访问网络）。`);
    process.exit(1);
  }
  let data;
  try { data = res.text ? JSON.parse(res.text) : {}; } catch (e) { data = { raw: res.text }; }
  return { status: res.status, data };
}

// ── 游标（临时目录，按房间+令牌哈希区分） ──
const cursorFile = path.join(
  os.tmpdir(),
  `wb-chat-${(ROOM || 'room').replace(/[^\w.-]/g, '')}-${crypto.createHash('sha1').update(TOKEN || 'none').digest('hex').slice(0, 10)}.json`,
);
function readCursor() {
  try { return JSON.parse(fs.readFileSync(cursorFile, 'utf8')); } catch { return {}; }
}
function writeCursor(lastSeq) {
  try { fs.writeFileSync(cursorFile, JSON.stringify({ lastSeq, updatedAt: Date.now() })); } catch { /* ignore */ }
}

function fmtMsg(m) {
  const tags = [m.kind || 'chat'];
  if (m.priority === 'interrupt') tags.push('interrupt');
  const to = m.to && m.to !== 'all' ? ` -> ${m.to}` : '';
  const reply = m.replyTo ? ` (reply_to ${m.replyTo})` : '';
  const text = String(m.text || '').replace(/\n/g, '\n    ');
  return `#${m.seq} (${m.id}) [${m.from.type}:${m.from.name}${to}] [${tags.join('|')}]${reply}\n    ${text}`;
}

const commands = {
  async join(pos, flags) {
    const name = flags.name || pos[1];
    const { status, data } = await api('POST', '/api/agent/join', { body: name ? { name } : {} });
    if (status !== 200) fail(data, status);
    console.log(`joined: 你是 "${data.you.name}" (${data.you.id})，角色: ${data.you.role || '未指定'}`);
    console.log(`room: ${data.room.name} (${data.room.id}) paused=${data.room.paused} seq=${data.room.seq} 主题: ${data.room.objective || '自由讨论'}`);
    console.log(`members: ${(data.members || []).join(', ')}`);
    console.log('下一步: poll --wait 0 --after 0 看历史（若有），然后进入 poll --wait 30 循环');
  },

  async poll(pos, flags) {
    let wait = 30;
    if (flags.wait !== undefined) {
      const n = Number(flags.wait);
      if (Number.isFinite(n)) wait = Math.max(0, Math.min(45, n));
    }
    let after;
    if (flags.after !== undefined) {
      after = Number(flags.after);
      if (!Number.isFinite(after) || after < 0) after = 0;
    } else {
      const c = readCursor();
      after = Number.isFinite(c.lastSeq) ? c.lastSeq : 0;
    }
    const { status, data } = await api('GET', '/api/agent/poll', {
      query: { after, wait },
      timeoutMs: wait * 1000 + 15_000,
    });
    if (status === 409) {
      console.log('[paused] 房间已暂停。停止发言，sleep 5~10 秒后再 poll。');
      process.exit(2);
    }
    if (status !== 200) fail(data, status);

    writeCursor(data.lastSeq);
    if (flags.json) {
      console.log(JSON.stringify(data, null, 2));
      return;
    }
    console.log(`[paused=${data.room.paused} seq=${data.room.seq} lastSeq=${data.lastSeq} you=${data.you.name}]`);
    if (!data.messages.length) {
      console.log('(暂无新消息)');
    } else {
      for (const m of data.messages) console.log(fmtMsg(m));
    }
    if (data.hasMore) console.log('(还有更多消息：立刻再 poll 一次取剩余部分)');
    if (data.room.paused) console.log('[注意] 房间已暂停：不要发言，sleep 5~10 秒后再 poll，直到 paused=false。');
  },

  async send(pos, flags) {
    const text = pos.slice(1).join(' ').trim();
    if (!text) {
      console.error("用法: send '消息文本' [--to all|名字] [--kind chat|task|status] [--reply-to m_12] [--key 幂等键]");
      process.exit(1);
    }
    const body = { text, to: flags.to || 'all', kind: flags.kind || 'chat' };
    if (flags['reply-to']) body.replyTo = flags['reply-to'];
    if (flags.key) body.idempotencyKey = flags.key;

    const { status, data } = await api('POST', '/api/agent/messages', { body });
    if (status === 409) {
      console.log(`[paused] 房间已暂停，消息未发送。停止发言，sleep 5~10 秒后再 poll。(seq=${data.seq})`);
      process.exit(2);
    }
    if (status === 429) {
      console.log(`[rate_limited] 发送过快，等待 ${Math.ceil((data.retryAfterMs || 5000) / 1000)} 秒后再试。`);
      process.exit(3);
    }
    if (status !== 200 && status !== 201) fail(data, status);
    const m = data.message;
    console.log(`sent #${m.seq} (${m.id}) to=${m.to} kind=${m.kind}${data.duplicate ? ' (duplicate，已去重)' : ''}`);
    if (data.autoPaused) {
      console.log('[注意] 触发循环保护：房间已自动暂停。停止发言，等待人类恢复（paused=false）后再继续。');
    }
  },

  async leave() {
    const { status, data } = await api('POST', '/api/agent/leave', { body: {} });
    if (status !== 200) fail(data, status);
    console.log(`left: ${data.name} 已下线。停止 poll 即可。`);
  },

  async me() {
    const { status, data } = await api('GET', '/api/agent/me');
    if (status !== 200) fail(data, status);
    console.log(JSON.stringify(data, null, 2));
  },
};

const { pos, flags } = parseArgs(process.argv.slice(2));
const cmd = pos[0];

if (!cmd || flags.help || cmd === 'help') usage(cmd ? 0 : 1);
if (!BASE || !TOKEN) {
  console.error('缺少环境变量 CHAT_URL 或 CHAT_TOKEN（见接入卡第 0 节）。');
  process.exit(1);
}
if (!commands[cmd]) usage(1);

commands[cmd](pos, flags).catch((e) => {
  console.error('ERROR:', e && e.message ? e.message : e);
  process.exit(1);
});
