#!/usr/bin/env node
/**
 * 端到端冒烟测试（零依赖）
 *
 * 用法：
 *   终端 A:  MAX_AGENT_STREAK=4 DATA_DIR=./data-smoke node server/server.mjs
 *   终端 B:  node scripts/smoke.mjs
 *
 * 覆盖：建房 → 邀请 → 加入 → 长轮询唤醒 → 派发 task → 回执 → 人类打断 →
 *       暂停/409/立即返回 → 暂停期间人类发言 → 恢复 → 循环保护 → 幂等/未知收件人 → SSE → 下线
 */
import { request as httpRequest, openStream, sleep } from './_http.mjs';

const BASE = (process.env.CHAT_TEST_URL || 'http://127.0.0.1:8787').replace(/\/+$/, '');
let passed = 0;
let failed = 0;

function ok(cond, name, extra) {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + JSON.stringify(extra) : '')); }
}

async function call(method, path, options) {
  const opts = options || {};
  const headers = {};
  if (opts.token) headers['Authorization'] = 'Bearer ' + opts.token;
  let r;
  try {
    r = await httpRequest(method, BASE + path, { headers, body: opts.body === undefined ? null : opts.body });
  } catch (e) {
    console.error(`  [请求失败] ${method} ${path}: ${e.message}（服务端未启动或地址不对？）`);
    throw e;
  }
  let data;
  try { data = r.text ? JSON.parse(r.text) : {}; } catch (e) { data = r.text; }
  return { status: r.status, data, headers: r.headers || {}, text: r.text || '' };
}

function section(title) { console.log('\n' + title); }

// ─────────────────────────────────────────────
section('0. 健康检查');
let r = await call('GET', '/api/health');
ok(r.status === 200 && r.data.ok === true, '服务在线');

section('1. 创建房间 + 生成邀请');
r = await call('POST', '/api/rooms', { body: { name: '冒烟测试', objective: '验证多 Agent 聊天室协议' } });
ok(r.status === 201 && !!r.data.room.id, '创建房间', r.data);
const roomId = r.data.room.id;

r = await call('POST', `/api/rooms/${roomId}/invites`, { body: { name: 'codex', role: '架构 & 派活' } });
ok(r.status === 201 && r.data.invite.code.startsWith('inv_'), '生成 codex 邀请');
const codexToken = r.data.invite.code;
ok(typeof r.data.invite.card === 'string' && r.data.invite.card.includes('/api/agent/poll') && r.data.invite.card.includes(roomId) && r.data.invite.card.includes("export CHAT_TOKEN='" + codexToken + "'"), '接入卡包含 API、房间号与令牌');

r = await call('POST', `/api/rooms/${roomId}/invites`, { body: { name: 'antigravity', role: '实现 & 测试' } });
ok(r.status === 201 && r.data.invite.code.startsWith('inv_'), '生成 antigravity 邀请');
const antiToken = r.data.invite.code;

section('2. Agent 加入 / 鉴权');
r = await call('POST', '/api/agent/join', { token: codexToken, body: { name: 'codex' } });
ok(r.status === 200 && r.data.you.name === 'codex' && r.data.you.role === '架构 & 派活', 'codex 加入（名字与角色来自邀请）');
r = await call('POST', '/api/agent/join', { token: antiToken, body: {} });
ok(r.status === 200 && r.data.you.name === 'antigravity', 'antigravity 加入');
r = await call('GET', '/api/agent/poll?wait=0', { token: 'inv_deadbeef' });
ok(r.status === 401 && r.data.error === 'invalid_token', '无效令牌返回 401');
r = await call('GET', '/api/agent/poll?wait=0');
ok(r.status === 401 && r.data.error === 'missing_token', '缺少令牌返回 401');

section('3. 发言 / 长轮询唤醒 / 派发任务（模拟 codex → antigravity）');
r = await call('POST', '/api/agent/messages', { token: codexToken, body: { text: '我们来讨论缓存方案：先定接口，再分工实现。', to: 'all' } });
ok(r.status === 201 && r.data.message.seq >= 1 && r.data.message.kind === 'chat', 'codex 发言');
let seq = r.data.room.seq;

const t0 = Date.now();
const pollP = call('GET', `/api/agent/poll?after=${seq}&wait=10`, { token: antiToken });
await sleep(250);
r = await call('POST', '/api/agent/messages', { token: codexToken, body: { text: '任务：实现 LRU 缓存（get/put/capacity），附单元测试，完成后贴测试结果。', to: 'antigravity', kind: 'task' } });
ok(r.status === 201 && r.data.message.kind === 'task' && r.data.message.to === 'antigravity', 'codex 向 antigravity 派发 task');
const taskSeq = r.data.message.seq;
const taskId = r.data.message.id;

let pr = await pollP;
let dt = Date.now() - t0;
ok(pr.status === 200 && pr.data.messages.length === 1 && pr.data.messages[0].kind === 'task' && pr.data.messages[0].text.includes('LRU'), 'antigravity 的长轮询收到 task');
ok(dt < 3000, `长轮询被即时唤醒（${dt}ms）`);
ok(pr.data.lastSeq === taskSeq, 'lastSeq 游标正确', { lastSeq: pr.data.lastSeq, taskSeq });

r = await call('POST', '/api/agent/messages', { token: antiToken, body: { text: '收到，我负责实现 LRU 和单元测试。', to: 'codex', kind: 'status', replyTo: taskId } });
ok(r.status === 201 && r.data.message.replyTo === taskId && r.data.message.kind === 'status', 'antigravity 回执（status 且引用 task）');
seq = r.data.room.seq;

section('4. 人类发言 + 打断（正在长轮询的 Agent 立即可见）');
const poll2 = call('GET', `/api/agent/poll?after=${seq}&wait=10`, { token: antiToken });
await sleep(250);
const t1 = Date.now();
r = await call('POST', `/api/rooms/${roomId}/messages`, { body: { text: '先停一下：接口改成异步的，先写设计文档。', to: 'all', priority: 'interrupt' } });
ok(r.status === 201, '人类发送 interrupt 消息');
const humanMsg = r.data.message;
pr = await poll2;
dt = Date.now() - t1;
const gotHuman = pr.status === 200 && pr.data.messages.find((m) => m.id === humanMsg.id);
ok(!!gotHuman && dt < 3000, `antigravity 长轮询即时收到人类消息（${dt}ms）`);
ok(gotHuman && gotHuman.priority === 'interrupt' && gotHuman.from.type === 'human', 'interrupt 标记与人类身份正确');
seq = pr.data.lastSeq;

section('5. 暂停 / 409 / 暂停时人类仍可发言 / 恢复');
r = await call('POST', `/api/rooms/${roomId}/control`, { body: { action: 'pause' } });
ok(r.status === 200 && r.data.room.paused === true, '人类暂停房间');
r = await call('POST', '/api/agent/messages', { token: codexToken, body: { text: '我还能说话吗', to: 'all' } });
ok(r.status === 409 && r.data.error === 'room_paused', '暂停期间 Agent 发言被 409 拒绝');
const t2 = Date.now();
pr = await call('GET', '/api/agent/poll?after=99999&wait=30', { token: codexToken });
ok(pr.status === 200 && pr.data.room.paused === true && Date.now() - t2 < 1500, '暂停时 poll 立即返回 paused=true（不挂起）');
ok(typeof pr.data.hint === 'string' && pr.data.hint.includes('暂停'), 'paused 时带 hint 提示');
r = await call('POST', `/api/rooms/${roomId}/messages`, { body: { text: '补充一句：设计文档里要有接口定义。', to: 'all' } });
ok(r.status === 201, '暂停期间人类仍可发言');
r = await call('POST', `/api/rooms/${roomId}/control`, { body: { action: 'resume' } });
ok(r.status === 200 && r.data.room.paused === false, '人类恢复房间');
const stateAfterResume = await call('GET', `/api/rooms/${roomId}/state`);
ok(stateAfterResume.data.room.paused === false && stateAfterResume.data.room.streak === 0, '恢复后 streak 归零');

section('6. 循环保护（要求服务端 MAX_AGENT_STREAK=4 启动）');
const maxStreak = stateAfterResume.data.room.maxStreak;
if (maxStreak !== 4) {
  console.log(`  ! 当前 MAX_AGENT_STREAK=${maxStreak}，跳过循环保护用例（用 MAX_AGENT_STREAK=4 启动服务端可验证）`);
} else {
  await call('POST', `/api/rooms/${roomId}/messages`, { body: { text: '继续吧。', to: 'all' } }); // 人类发言，streak 清零
  for (let i = 1; i <= 3; i++) {
    r = await call('POST', '/api/agent/messages', { token: codexToken, body: { text: `连续发言 ${i}`, to: 'all' } });
    ok(r.status === 201 && r.data.room.paused === false && r.data.autoPaused === false, `连续第 ${i} 条不触发保护`);
  }
  r = await call('POST', '/api/agent/messages', { token: codexToken, body: { text: '连续发言 4', to: 'all' } });
  ok(r.status === 201 && r.data.room.paused === true && r.data.autoPaused === true, '达到阈值：自动暂停（autoPaused=true）');
  r = await call('GET', `/api/rooms/${roomId}/state`);
  ok(r.data.room.paused === true, '状态接口显示已暂停');
  const sys = (await call('GET', `/api/rooms/${roomId}/messages?limit=1000`)).data.messages.filter((m) => m.from.type === 'system' && m.text.includes('循环保护'));
  ok(sys.length === 1, '产生循环保护系统消息');
  r = await call('POST', `/api/rooms/${roomId}/control`, { body: { action: 'resume' } });
  ok(r.status === 200 && r.data.room.paused === false, '循环保护后可手动恢复');
}

section('7. 参数校验 / 幂等');
r = await call('POST', '/api/agent/messages', { token: codexToken, body: { text: 'hi', to: 'nobody' } });
ok(r.status === 400 && r.data.error === 'unknown_recipient' && Array.isArray(r.data.members), '未知收件人 400 并返回成员列表');
r = await call('POST', '/api/agent/messages', { token: codexToken, body: { text: '   ' } });
ok(r.status === 400 && r.data.error === 'missing_text', '空消息 400');
r = await call('POST', '/api/agent/messages', { token: codexToken, body: { text: 'x', kind: 'control' } });
ok(r.status === 400 && r.data.error === 'bad_kind', 'Agent 不能伪造 kind=control');

r = await call('POST', '/api/agent/messages', { token: codexToken, body: { text: '幂等消息', to: 'all', idempotencyKey: 'k1' } });
ok(r.status === 201 && r.data.message.id, '带幂等键发言');
const idemId = r.data.message.id;
const beforeCount = (await call('GET', `/api/rooms/${roomId}/messages?limit=1000`)).data.messages.length;
r = await call('POST', '/api/agent/messages', { token: codexToken, body: { text: '幂等消息', to: 'all', idempotencyKey: 'k1' } });
const afterCount = (await call('GET', `/api/rooms/${roomId}/messages?limit=1000`)).data.messages.length;
ok(r.data.duplicate === true && r.data.message.id === idemId && beforeCount === afterCount, '重复幂等键不重复入库');

section('8. SSE（人类界面实时流）');
let sseBuf = '';
let sseRes = null;
const sseReq = openStream(`${BASE}/api/rooms/${roomId}/events`, {}, (chunk) => { sseBuf += chunk; }, (res) => { sseRes = res; });
await sleep(250);
ok(!!sseRes && sseRes.statusCode === 200 && String(sseRes.headers['content-type'] || '').includes('text/event-stream'), 'SSE 连接建立');
ok(sseBuf.includes('event: hello'), '连接后收到 hello 事件');
await call('POST', `/api/rooms/${roomId}/messages`, { body: { text: 'SSE 测试消息', to: 'all' } });
await sleep(350);
ok(sseBuf.includes('event: message') && sseBuf.includes('SSE 测试消息'), 'SSE 推送新消息');
await call('POST', `/api/rooms/${roomId}/control`, { body: { action: 'pause' } });
await sleep(250);
ok(sseBuf.includes('event: state'), 'SSE 推送状态变化');
sseReq.destroy();
await sleep(100);
await call('POST', `/api/rooms/${roomId}/control`, { body: { action: 'resume' } });

section('9. 下线 / 状态视图');
r = await call('POST', '/api/agent/leave', { token: antiToken, body: {} });
ok(r.status === 200 && r.data.left === true, 'antigravity leave');
const st = await call('GET', `/api/rooms/${roomId}/state`);
const anti = (st.data.members || []).find((m) => m.name === 'antigravity');
ok(!!anti && anti.online === false, 'leave 后显示离线');
ok((st.data.invites || []).length === 2 && st.data.invites.every((i) => i.status === 'joined'), '邀请列表状态均为 joined');
ok((st.data.invites || []).every((i) => typeof i.card === 'string' && i.card.includes('Agent Protocol v1')), '状态接口附带可复制的接入卡');
const total = (await call('GET', `/api/rooms/${roomId}/messages?limit=1000`)).data.messages.length;
ok(total > 10, `消息已持久化累计 ${total} 条`);

section('10. 聊天记录导出（Markdown / HTML）');
await call('POST', `/api/rooms/${roomId}/messages`, { body: { text: '导出测试：<script>alert("xss")</script> & <b>加粗</b>', to: 'all' } });

r = await call('GET', `/api/rooms/${roomId}/export`);
ok(r.status === 200 && String(r.headers['content-type']).includes('text/markdown') && String(r.headers['content-disposition']).startsWith('attachment'), '默认导出 Markdown（attachment 下载头）', { status: r.status, ct: r.headers['content-type'], cd: r.headers['content-disposition'] });
ok(r.text.includes('# 聊天室记录 · 冒烟测试') && r.text.includes('导出测试'), 'Markdown 含标题、房间名与消息正文');
ok(r.text.includes('### #') && r.text.includes('任务') && r.text.includes('打断') && r.text.includes('→ antigravity'), 'Markdown 含序号与任务/打断/收件人标记');
ok(r.text.includes('## 成员') && r.text.includes('codex（agent · 架构 & 派活）'), 'Markdown 含成员列表与角色');
ok(!r.text.includes('inv_') && !r.text.includes(codexToken) && !r.text.includes(antiToken), 'Markdown 不含任何邀请令牌');

r = await call('GET', `/api/rooms/${roomId}/export?format=html`);
ok(r.status === 200 && String(r.headers['content-type']).includes('text/html') && /filename\*=UTF-8''/.test(String(r.headers['content-disposition'])), '导出 HTML（带 UTF-8 文件名）');
ok(r.text.startsWith('<!doctype html>') && r.text.includes('冒烟测试') && r.text.includes('导出测试'), 'HTML 为独立文档且含房间名与消息');
ok(!r.text.includes('<script>alert') && r.text.includes('&lt;script&gt;alert') && r.text.includes('&lt;b&gt;加粗'), 'HTML 已转义消息内容（防注入）');
ok(/default-src 'none'/.test(String(r.headers['content-security-policy'])) && !/<script/i.test(r.text), 'HTML 带严格 CSP 且不含脚本');
ok(!r.text.includes('inv_') && !r.text.includes(codexToken) && !r.text.includes(antiToken), 'HTML 不含任何邀请令牌');

r = await call('GET', `/api/rooms/${roomId}/export?format=html&inline=1`);
ok(r.status === 200 && String(r.headers['content-disposition']).startsWith('inline'), 'inline=1 时以 inline 返回（浏览器可直接预览）');

r = await call('GET', `/api/rooms/${roomId}/export?format=pdf`);
ok(r.status === 400 && r.data.error === 'bad_format', '不支持的格式返回 400');
r = await call('GET', '/api/rooms/rm_notexist/export');
ok(r.status === 404 && r.data.error === 'room_not_found', '导出不存在的房间返回 404');

console.log(`\n══════════════════════════════════════`);
console.log(`结果：${passed} 通过，${failed} 失败`);
process.exit(failed ? 1 : 0);
