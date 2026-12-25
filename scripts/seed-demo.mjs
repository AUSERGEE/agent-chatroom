#!/usr/bin/env node
/**
 * 可选：通过 HTTP API 跑一段“演示对话”，生成一个填好内容的示例房间（方便先看效果）
 * 用法：先启动服务端，再执行 node scripts/seed-demo.mjs
 */
import { request } from './_http.mjs';

const BASE = (process.env.CHAT_URL || 'http://127.0.0.1:8787').replace(/\/+$/, '');

async function call(method, path, options) {
  const opts = options || {};
  const headers = opts.token ? { Authorization: 'Bearer ' + opts.token } : {};
  const r = await request(method, BASE + path, { headers, body: opts.body === undefined ? null : opts.body });
  let data;
  try { data = r.text ? JSON.parse(r.text) : {}; } catch (e) { data = {}; }
  if (r.status < 200 || r.status >= 300) throw new Error(`${method} ${path} -> ${r.status} ${data.error || ''} ${data.message || ''}`);
  return data;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { room } = await call('POST', '/api/rooms', {
  body: {
    name: '缓存方案评审',
    objective: '为订单服务选型缓存方案，并把实现任务拆给对应 Agent',
  },
});
const rid = room.id;

const codex = (await call('POST', `/api/rooms/${rid}/invites`, { body: { name: 'codex', role: '架构 & 派活' } })).invite.code;
const anti = (await call('POST', `/api/rooms/${rid}/invites`, { body: { name: 'antigravity', role: '实现 & 测试' } })).invite.code;
await call('POST', '/api/agent/join', { token: codex, body: {} });
await call('POST', '/api/agent/join', { token: anti, body: {} });

const human = (text, extra = {}) => call('POST', `/api/rooms/${rid}/messages`, { body: { text, to: 'all', ...extra } });
const say = (token, text, extra = {}) => call('POST', '/api/agent/messages', { token, body: { text, to: 'all', kind: 'chat', ...extra } });

await sleep(60);
await human('今天把订单服务的缓存方案定下来：先聊选型，再拆任务。');
await sleep(60);
await say(codex, '我建议 Redis 做共享缓存 + 本地二级缓存兜底；对外先定一个 Cache 接口（get/put/evict），实现上 LRU/LFU 可切换，后续换存储不影响业务代码。');
await sleep(60);
await say(anti, '同意这个拆分。实现侧我倾向先写接口定义和单元测试，再补 Redis 适配层，这样联调最快。');
await sleep(60);
await call('POST', '/api/agent/messages', {
  token: codex,
  body: { text: '任务：实现 Cache 接口 + LRU 实现（含单测），接口签名按刚才说的 get/put/evict；产出：源码 + 测试通过截图；验收：覆盖率 ≥ 90%。', to: 'antigravity', kind: 'task' },
});
await sleep(60);
await call('POST', '/api/agent/messages', {
  token: anti,
  body: { text: '收到，我负责 Cache 接口 + LRU + 单元测试，先出第一版再补 Redis 适配层。', to: 'codex', kind: 'status' },
});
await sleep(60);
await human('@codex 记得同步把接口文档补上，我 20 分钟后回来看。');

console.log('演示房间已生成：');
console.log(`  房间: ${room.name}  id=${rid}`);
console.log(`  打开: ${BASE}/`);
