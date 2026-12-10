#!/usr/bin/env node
/**
 * 调用远程 MCP 工具。
 * 每次请求前在本进程执行 unify-auth token get learning --format json，
 * 只把 access_token 放进该次请求的 Authorization: Bearer。不打印、不写文件、不改 MCP 配置。
 */
import { UNAVAILABLE, authFail, fail, loadMcpUrl, readAccessToken, redact } from './cli-auth.mjs';

const HELP = `用法:
  node mcp-call.mjs --tool <工具名> --args '<JSON 对象>' [--mcp-url <MCP 地址>]

每次调用都会先在本地执行：
  unify-auth token get learning --format json
令牌只进入这一次 MCP 请求的 Authorization 头。`;

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) {
      out._.push(a);
      continue;
    }
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[key] = true;
    else {
      out[key] = next;
      i++;
    }
  }
  return out;
}

function parseRpcMessages(text, contentType) {
  const raw = String(text || '');
  if (String(contentType || '').includes('text/event-stream')) {
    const out = [];
    for (const line of raw.split('\n')) {
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data && data !== '[DONE]') {
        try { out.push(JSON.parse(data)); } catch { /* 忽略无法解析的事件行 */ }
      }
    }
    return out;
  }
  try { return [JSON.parse(raw)]; } catch { return []; }
}

async function mcpPost(url, token, sessionId, body, projectId) {
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (sessionId) headers['Mcp-Session-Id'] = sessionId;
  if (projectId) headers.projectId = projectId;
  const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
  const text = await response.text();
  return {
    status: response.status,
    sessionId: response.headers.get('mcp-session-id') || sessionId || '',
    messages: parseRpcMessages(text, response.headers.get('content-type') || ''),
    text,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args.h || !args.tool || args.tool === true) {
    console.log(HELP);
    process.exit(args.tool ? 0 : 2);
  }

  let toolArgs = {};
  if (args.args && args.args !== true) {
    try {
      toolArgs = JSON.parse(args.args);
    } catch {
      fail(2, '--args 不是合法 JSON 对象');
    }
    if (!toolArgs || typeof toolArgs !== 'object' || Array.isArray(toolArgs)) {
      fail(2, '--args 必须是 JSON 对象');
    }
  }

  const token = readAccessToken();
  if (!token) authFail('CLI 没有返回可用令牌');

  const url = loadMcpUrl(args['mcp-url']);
  const projectId = typeof toolArgs.projectId === 'string' ? toolArgs.projectId.trim() : '';

  const init = await mcpPost(url, token, '', {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'manage-course-mcp', version: '1.0.0' },
    },
  }, projectId);

  if (init.status === 401) fail(2, UNAVAILABLE, 'AUTH_REQUIRED');
  if (init.status >= 400) fail(1, `MCP 连接失败：HTTP ${init.status}`);

  await mcpPost(url, token, init.sessionId, { jsonrpc: '2.0', method: 'notifications/initialized' }, projectId)
    .catch(() => {});

  const call = await mcpPost(url, token, init.sessionId, {
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: { name: String(args.tool), arguments: toolArgs },
  }, projectId);

  if (call.status === 401) fail(2, UNAVAILABLE, 'AUTH_REQUIRED');
  if (call.status >= 400) fail(1, `MCP 调用失败：HTTP ${call.status}`);

  const found = call.messages.find((m) => m.id === 2) || call.messages[0];
  if (!found) fail(1, 'MCP 没有返回可解析的结果');
  if (found.error) fail(1, found.error.message || 'MCP 返回错误');

  console.log(redact(JSON.stringify(found.result ?? found, null, 2)));
}

main().catch((err) => fail(1, err?.message || String(err)));
