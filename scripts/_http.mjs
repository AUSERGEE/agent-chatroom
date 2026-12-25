/**
 * 零依赖小 HTTP 客户端（兼容 Node 14.18+，不依赖全局 fetch）
 * 仅供 scripts/ 下的测试与演示脚本使用。
 */
import http from 'http';
import https from 'https';
import { URL } from 'url';

export function request(method, url, options) {
  const opts = options || {};
  const timeoutMs = opts.timeoutMs === undefined ? 60_000 : opts.timeoutMs;
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch (e) { reject(new Error('URL 不合法: ' + url)); return; }
    const lib = u.protocol === 'https:' ? https : http;
    const headers = Object.assign({}, opts.headers);
    let payload = null;
    if (opts.body !== undefined && opts.body !== null) {
      payload = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
      if (!headers['Content-Type']) headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }
    const req = lib.request({
      protocol: u.protocol,
      hostname: u.hostname,
      port: u.port || (u.protocol === 'https:' ? 443 : 80),
      path: u.pathname + u.search,
      method,
      headers,
    }, (res) => {
      res.setEncoding('utf8');
      let text = '';
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => { req.destroy(new Error('请求超时（' + timeoutMs + 'ms）')); });
    if (payload !== null) req.write(payload);
    req.end();
  });
}

/** 打开一个持续读取的流（SSE 测试用），返回 http.ClientRequest，可 .destroy() 断开 */
export function openStream(url, options, onData, onResponse) {
  const opts = options || {};
  const u = new URL(url);
  const lib = u.protocol === 'https:' ? https : http;
  const req = lib.get({
    protocol: u.protocol,
    hostname: u.hostname,
    port: u.port || (u.protocol === 'https:' ? 443 : 80),
    path: u.pathname + u.search,
    headers: Object.assign({}, opts.headers),
  }, (res) => {
    res.setEncoding('utf8');
    if (onResponse) onResponse(res);
    res.on('data', (chunk) => { if (onData) onData(chunk, res); });
    res.on('error', () => { /* 断开时忽略 */ });
  });
  req.on('error', () => { /* 断开时忽略 */ });
  return req;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
