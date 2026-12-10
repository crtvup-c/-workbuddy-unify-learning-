#!/usr/bin/env node
/**
 * 首次使用时检查、下载、校验并安装 unify-auth，未登录才打开浏览器。
 * 不读取、不打印 Access Token / Refresh Token / Client Secret。
 * baseUrl 或 sha256 缺失时失败，不弹出文件选择框。
 */
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));

export class EnsureError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function platformAssetKey(platform, arch) {
  if (platform === 'win32' && arch === 'x64') return 'win-x64';
  if (platform === 'darwin' && arch === 'arm64') return 'darwin-arm64';
  if (platform === 'darwin' && arch === 'x64') return 'darwin-x64';
  return '';
}

export function compareSemver(left, right) {
  const parse = (value) => String(value || '').split(/[^0-9]+/).filter(Boolean).map((part) => Number(part));
  const a = parse(left);
  const b = parse(right);
  const count = Math.max(a.length, b.length);
  for (let i = 0; i < count; i += 1) {
    const diff = (a[i] || 0) - (b[i] || 0);
    if (diff !== 0) return diff < 0 ? -1 : 1;
  }
  return 0;
}

export function fileSpec(entry) {
  if (!entry) return { name: '', sha256: '' };
  if (typeof entry === 'string') return { name: entry, sha256: '' };
  return { name: String(entry.name || ''), sha256: String(entry.sha256 || '').trim().toLowerCase() };
}

function defaultLauncher() {
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(local, 'unify-auth', 'bin', 'unify-auth.cmd');
  }
  return path.join(os.homedir(), '.local', 'share', 'unify-auth', 'bin', 'unify-auth');
}

function spawnCli(launcher, args, io) {
  if (io.spawnCli) return io.spawnCli(launcher, args);
  const result = spawnSync(launcher, args, {
    encoding: 'utf8',
    windowsHide: true,
    shell: process.platform === 'win32' && String(launcher).toLowerCase().endsWith('.cmd'),
    timeout: 180000,
  });
  return {
    status: result.status == null ? 1 : result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
  };
}

function readVersion(launcher, io) {
  const result = spawnCli(launcher, ['version'], io);
  const match = `${result.stdout}\n${result.stderr}`.match(/(\d+\.\d+\.\d+)/);
  return match ? match[1] : '';
}

function readLoggedIn(launcher, io) {
  const result = spawnCli(launcher, ['status', '--format', 'json'], io);
  let parsed;
  try {
    parsed = JSON.parse(String(result.stdout || '').trim());
  } catch {
    throw new EnsureError(1, '无法读取登录状态（status --format json 无有效输出）。请安装满足最低版本的 unify-auth。');
  }
  return parsed.loggedIn === true && result.status === 0;
}

async function downloadFile(url, dest, io) {
  const fetchImpl = io.fetch || globalThis.fetch;
  const timeoutMs = io.timeoutMs || 60000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { signal: controller.signal });
    if (!response.ok) {
      throw new EnsureError(1, `下载失败：HTTP ${response.status} ${url}`);
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, bytes);
    return dest;
  } catch (error) {
    if (error instanceof EnsureError) throw error;
    if (error?.name === 'AbortError') throw new EnsureError(1, `下载超时：${url}`);
    throw new EnsureError(1, `下载失败：${error?.message || error}`);
  } finally {
    clearTimeout(timer);
  }
}

export function sha256File(file) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(file));
  return hash.digest('hex');
}

function verifySha256(file, expected) {
  const actual = sha256File(file);
  if (actual !== expected) {
    fs.rmSync(file, { force: true });
    throw new EnsureError(1, '安装包 SHA-256 不一致，已拒绝安装。');
  }
}

async function installZip(zipPath, io) {
  if (io.installZip) return io.installZip(zipPath);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'unify-auth-setup-'));
  try {
    if (process.platform === 'win32') {
      const expanded = spawnSync('powershell.exe', [
        '-NoProfile',
        '-Command',
        `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${temp.replace(/'/g, "''")}' -Force`,
      ], { encoding: 'utf8', windowsHide: true });
      if (expanded.status !== 0) throw new EnsureError(1, '解压安装包失败');
    } else {
      const expanded = spawnSync('unzip', ['-qo', zipPath, '-d', temp], { encoding: 'utf8' });
      if (expanded.status !== 0) throw new EnsureError(1, '解压安装包失败');
    }
    const installerName = process.platform === 'win32' ? 'install.ps1' : 'install.sh';
    const installer = findFile(temp, installerName);
    if (!installer) throw new EnsureError(1, `安装包中没有 ${installerName}`);
    const command = process.platform === 'win32' ? 'powershell.exe' : 'bash';
    const args = process.platform === 'win32'
      ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', installer]
      : [installer];
    const installed = spawnSync(command, args, {
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, UNIFY_AUTH_SKIP_LOGIN: '1', UNIFY_AUTH_SKIP_SKILL: '1' },
    });
    if (installed.status !== 0) throw new EnsureError(installed.status || 1, '安装器失败');
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

function findFile(root, name) {
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) {
      const found = findFile(full, name);
      if (found) return found;
    } else if (entry.name === name) return full;
  }
  return '';
}

function findReleasePath() {
  let dir = scriptDir;
  for (let i = 0; i < 5; i += 1) {
    const candidate = path.join(dir, 'release.json');
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.join(scriptDir, '..', '..', '..', 'release.json');
}

export async function ensureCli(io = {}) {
  const log = io.log || ((text) => console.error(text));
  const releasePath = io.releasePath || findReleasePath();
  const release = io.release || JSON.parse(fs.readFileSync(releasePath, 'utf8'));
  const platform = io.platform || process.platform;
  const arch = io.arch || process.arch;
  const key = platformAssetKey(platform, arch);
  if (!key) {
    throw new EnsureError(2, platform === 'linux'
      ? '当前没有 Linux 安装包。'
      : `不支持的平台：${platform}-${arch}`);
  }
  const spec = fileSpec(release.files && release.files[key]);
  if (!spec.name) throw new EnsureError(2, `发行清单缺少 ${key} 安装包文件名`);
  if (!/^[a-f0-9]{64}$/.test(spec.sha256)) {
    throw new EnsureError(2, `发行清单缺少 ${key} 的 SHA-256，已停止，不会下载或弹出文件选择。`);
  }
  const minimum = String(release.minimumCliVersion || release.version || '').trim();
  if (!minimum) throw new EnsureError(2, '发行清单缺少 minimumCliVersion');

  const locate = io.locateLauncher || (() => {
    const candidate = defaultLauncher();
    return fs.existsSync(candidate) ? candidate : '';
  });
  let launcher = locate();
  let version = launcher ? readVersion(launcher, io) : '';
  const needsInstall = !launcher || !version || compareSemver(version, minimum) < 0;
  if (needsInstall) {
    log(launcher ? `unify-auth ${version || '未知版本'} 低于 ${minimum}，准备升级` : '未找到 unify-auth，准备安装');
    const packagePath = io.packagePath || '';
    let zipPath = packagePath;
    if (!zipPath) {
      const base = String(release.baseUrl || '').trim().replace(/\/+$/, '');
      if (!base) throw new EnsureError(2, 'release.json 的 baseUrl 未配置，无法自动下载。不会打开文件选择框。');
      const url = `${base}/${spec.name}`;
      zipPath = path.join(os.tmpdir(), spec.name);
      try {
        await downloadFile(url, zipPath, io);
        verifySha256(zipPath, spec.sha256);
        await installZip(zipPath, io);
      } finally {
        fs.rmSync(zipPath, { force: true });
      }
    } else {
      verifySha256(zipPath, spec.sha256);
      await installZip(zipPath, io);
    }
    launcher = locate();
    if (!launcher) throw new EnsureError(1, '安装完成但找不到 unify-auth 启动器');
    version = readVersion(launcher, io);
    if (!version || compareSemver(version, minimum) < 0) {
      throw new EnsureError(1, `安装后版本仍低于 ${minimum}`);
    }
  } else {
    log(`unify-auth ${version} 已满足要求，跳过下载`);
  }

  let loggedIn = false;
  try {
    loggedIn = readLoggedIn(launcher, io);
  } catch (error) {
    throw error;
  }
  if (loggedIn) {
    log('已登录，跳过浏览器登录');
    return 0;
  }
  log('未登录，打开浏览器');
  const login = spawnCli(launcher, ['login'], io);
  let confirmed = false;
  try {
    confirmed = readLoggedIn(launcher, io);
  } catch {
    confirmed = false;
  }
  if (!confirmed) {
    throw new EnsureError(login.status || 2, '登录未完成，已停止，不会调用课程接口。');
  }
  log('登录已确认');
  return 0;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const io = {};
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--release') io.releasePath = args[i + 1];
    if (args[i] === '--package') io.packagePath = args[i + 1];
  }
  ensureCli(io).then((code) => {
    process.exitCode = code;
  }).catch((error) => {
    console.error(error?.message || error);
    process.exitCode = error?.code || 1;
  });
}
