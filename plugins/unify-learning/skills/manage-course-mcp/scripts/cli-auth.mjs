/**
 * 本地换票。令牌只留在进程内存，禁止打印或写入文件。
 * 命令：unify-auth token get learning --format json（默认 course-read）
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const skillRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const UNAVAILABLE = '当前不可用：没有拿到学习环境登录令牌。请先在本机终端执行 unify-auth login，登录完成后再重试（Codex 沙箱里若提示没有权限，请在沙箱外登录，或允许访问凭据/网络后重试）。';

const TOKEN_ARGS = ['token', 'get', 'learning', '--format', 'json'];
let heldToken = '';

export function redact(text) {
  let out = String(text ?? '');
  if (heldToken) out = out.split(heldToken).join('***');
  return out
    .replace(/Bearer\s+\S+/gi, 'Bearer ***')
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, '***');
}

export function fail(exitCode, message, errorCode = 'ERROR') {
  console.error(JSON.stringify({ ok: false, code: errorCode, message: redact(message) }));
  process.exit(exitCode);
}

export function authFail(reason) {
  fail(2, `${UNAVAILABLE}（${reason}）`, 'AUTH_REQUIRED');
}

function readConfig() {
  const file = path.join(skillRoot, 'config.json');
  if (!fs.existsSync(file)) fail(2, '缺少 config.json');
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    fail(2, 'config.json 不是合法 JSON');
  }
}

export function loadGatewayBaseUrl(override) {
  if (override && override !== true) return String(override).trim().replace(/\/+$/, '');
  const gateway = String(readConfig().gatewayBaseUrl || '').trim().replace(/\/+$/, '');
  if (!gateway) fail(2, 'config.json 缺少 gatewayBaseUrl');
  return gateway;
}

export function loadMcpUrl(override) {
  if (override && override !== true) return String(override).trim().replace(/\/+$/, '');
  const mcpUrl = String(readConfig().mcpUrl || '').trim().replace(/\/+$/, '');
  if (!mcpUrl) fail(2, 'config.json 缺少 mcpUrl');
  return mcpUrl;
}

export function resolveUnifyAuthCli() {
  const custom = String(process.env.UNIFY_AUTH_CLI || '').trim();
  if (custom) return custom;
  const winName = process.platform === 'win32' ? 'unify-auth.cmd' : 'unify-auth';
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const candidates = [
    path.join(localAppData, 'unify-auth', 'bin', winName),
    path.join(os.homedir(), '.local', 'share', 'unify-auth', 'bin', 'unify-auth'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return winName;
}

function runUnifyAuth(args) {
  const cli = resolveUnifyAuthCli();
  let command;
  let argv;
  if (cli.endsWith('.mjs')) {
    command = process.execPath;
    argv = [cli, ...args];
  } else if (process.platform === 'win32') {
    command = 'cmd.exe';
    argv = ['/d', '/s', '/c', cli, ...args];
  } else {
    command = cli;
    argv = args;
  }
  return execFileSync(command, argv, {
    encoding: 'utf8',
    windowsHide: true,
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 30000,
    maxBuffer: 256 * 1024,
  });
}

function authFailureReason(err) {
  if (err?.code === 'ENOENT' || err?.status === 127) return '本机没有 unify-auth 命令（请先安装 CLI）';
  if (err?.code === 'EPERM' || err?.code === 'EACCES') {
    return '没有权限访问 unify-auth 或凭据（Codex 沙箱常见；请在本机终端登录，或放宽沙箱后重试）';
  }
  const text = `${err?.stderr || ''}\n${err?.stdout || ''}\n${err?.message || ''}`;
  if (/access is denied|Access is denied|没有权限|EPERM|EACCES/i.test(text)) {
    return '没有权限访问 unify-auth 或凭据（Codex 沙箱常见；请在本机终端登录，或放宽沙箱后重试）';
  }
  if (/RESOURCE_PROFILE_REQUIRED/.test(text)) return 'CLI 返回 RESOURCE_PROFILE_REQUIRED（请升级 unify-auth 到 0.2.9+）';
  if (/不是内部或外部命令|not recognized as an internal or external command|command not found/i.test(text)) {
    return '本机没有 unify-auth 命令（请先安装 CLI）';
  }
  if (/未登录/.test(text)) return '尚未登录';
  return 'CLI 没有返回可用令牌';
}

export function rememberToken(token) {
  if (token) heldToken = token;
}

export function readAccessToken() {
  let stdout = '';
  try {
    stdout = runUnifyAuth(TOKEN_ARGS);
  } catch (err) {
    authFail(authFailureReason(err));
  }

  let parsed;
  try {
    parsed = JSON.parse(String(stdout || '').trim());
  } catch {
    authFail('CLI 没有返回可用令牌');
  }
  const token = parsed?.accessToken || parsed?.access_token || parsed?.token;
  if (!token || typeof token !== 'string') authFail('CLI 没有返回可用令牌');
  heldToken = token;
  return token;
}
