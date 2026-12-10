#!/usr/bin/env node
/**
 * 轻量本地文件上传助手（配合 manage-course-mcp 使用）。
 * 负责本地二进制文件上传及其必要的课件解析、资源登记（走网关保留接口）：
 *   1) image：直播封面 / 证书图标（jpg/png，自动走小文件或 5MB 分片上传 + FileResource 登记）
 *   2) scorm：SCORM 课件包（zip 上传 + ParseAndSave 解析，返回可直接传入 create-activity / edit-activity 的 setting 对象）
 *   3) video：课程视频（mp4，自动查 ProjectResourceNode，5MB 以下直传、以上分片上传拿 Vid + FileResource 登记，返回可直接传入 create-activity / edit-activity 的 setting 对象）
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { UNAVAILABLE, authFail, fail, loadGatewayBaseUrl, readAccessToken } from './cli-auth.mjs';

const CHUNK_SIZE = 5 * 1024 * 1024;

const HELP = `用法:
  node upload-media.mjs image --project-id <项目Id> --file <本地.jpg/.png> [--upload-type CourseValue] [--dependent-id <Guid>] [--base-url <网关>]
  node upload-media.mjs scorm --project-id <项目Id> --file <本地.zip> [--title <课件标题>] [--base-url <网关>]
  node upload-media.mjs video --project-id <项目Id> --course-id <课程Id> --version-id <蓝本课Id> --parent-id <Course.ResourceLibraryId> --file <本地.mp4> [--title <视频标题>] [--base-url <网关>]

网关地址读 config.json 的 gatewayBaseUrl，可用 --base-url 临时覆盖。
令牌由脚本内部执行 unify-auth token get learning --profile course-read --format json 取得，不读取、不输出。`;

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

function enc(v) {
  return encodeURIComponent(String(v));
}

function md5(buf) {
  return crypto.createHash('md5').update(buf).digest('hex');
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createClient(baseUrl, token, projectId) {
  const root = String(baseUrl || '').replace(/\/+$/, '');
  if (!root) fail(2, '缺少网关地址 gatewayBaseUrl');
  if (!token) authFail('CLI 没有返回可用令牌');

  return async function call(method, urlPath, { jsonBody, formData } = {}) {
    const headers = {
      Authorization: `Bearer ${token}`,
      ...(projectId ? { projectId } : {}),
    };
    let body;
    if (formData) {
      body = formData;
    } else if (jsonBody !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(jsonBody);
    }
    const res = await fetch(`${root}${urlPath}`, { method, headers, body });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* ignore */ }
    if (res.status === 401) throw new Error(UNAVAILABLE);
    if (!res.ok) {
      const msg = json?.message || json?.msg || text.slice(0, 200) || `HTTP ${res.status}`;
      throw new Error(`HTTP ${res.status} ${urlPath}: ${msg}`);
    }
    return json;
  };
}

function unwrapApiReturn(body, fallback) {
  if (body && typeof body === 'object' && 'state' in body) {
    if (body.state === true) return body.data;
    throw new Error(body.message || fallback);
  }
  return body;
}

function unwrapMediaReturn(body, fallback) {
  if (body && typeof body === 'object') {
    if (body.state === false) throw new Error(body.message || fallback);
    if (body.code === 200) return body.data;
    if (body.state === true && body.data !== undefined) return body.data;
  }
  throw new Error(body?.msg || body?.message || fallback);
}

function requireFile(raw, allowedExts, label) {
  if (!raw || raw === true) fail(2, `缺少 --file（${label}路径）`);
  const full = path.resolve(String(raw));
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) fail(1, `找不到文件：${raw}`);
  const ext = path.extname(full).toLowerCase();
  if (allowedExts.length && !allowedExts.includes(ext)) {
    fail(1, `${label}仅支持 ${allowedExts.join(' / ')}`);
  }
  const size = fs.statSync(full).size;
  if (size <= 0) fail(1, `${label}文件为空`);
  return { full, name: path.basename(full), ext, size };
}

function buildUploadUrl(data, large) {
  const root = data?.rootUrl ?? '';
  const folder = large ? (data?.rootPath ?? '') : (data?.savePath ?? '');
  const fileName = data?.saveFileName || '';
  if (!fileName) throw new Error('文件上传未返回有效地址');
  return `${root}/${folder}${fileName}`;
}

async function handleImage(call, projectId, args) {
  const file = requireFile(args.file, ['.jpg', '.png'], '图片');
  if (file.size > 200 * 1024 * 1024) fail(1, '图片大小不能超过 200MB');

  const uploadType = String(args['upload-type'] || 'CourseValue').trim();
  const dependentId = String(args['dependent-id'] || crypto.randomUUID()).trim();
  const bytes = fs.readFileSync(file.full);

  let url;
  if (bytes.length <= CHUNK_SIZE) {
    const form = new FormData();
    form.append('uploadFile', new Blob([bytes]), file.name);
    const data = unwrapApiReturn(
      await call('POST', `/Upload/${enc(uploadType)}/${enc(dependentId)}/Upload`, { formData: form }),
      '图片上传失败',
    );
    url = buildUploadUrl(data, false);
  } else {
    let taskId = unwrapApiReturn(
      await call('POST', `/Upload/${enc(uploadType)}/${enc(dependentId)}/${enc(file.name)}/${CHUNK_SIZE}/${bytes.length}/InitializeLarge`),
      '初始化分片上传失败',
    );
    let last = null;
    for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE) {
      const form = new FormData();
      form.append('filePart', new Blob([bytes.subarray(offset, offset + CHUNK_SIZE)]), file.name);
      const token = enc(Buffer.from(String(taskId), 'utf8').toString('base64'));
      last = unwrapApiReturn(await call('POST', `/Upload/LargeFileUpload/${token}`, { formData: form }), '图片分片上传失败');
      if (last?.taskId) taskId = String(last.taskId);
    }
    url = buildUploadUrl(last, true);
  }

  try {
    unwrapApiReturn(
      await call('POST', `/${enc(projectId)}/FileResource/Create`, {
        jsonBody: {
          fileName: file.name,
          fileExt: file.ext,
          relativelyUrl: url,
          fileSize: file.size,
          uploadSource: 'LearningManage',
          uploadType,
          projectId,
        },
      }),
      '图片资源登记失败',
    );
  } catch (err) {
    fail(1, `图片已上传（url=${url}），但 FileResource 登记失败：${err?.message || String(err)}`);
  }

  console.log(JSON.stringify({ ok: true, type: 'image', url, dependentId, fileName: file.name, fileSize: file.size, registered: true }, null, 2));
}

async function handleScorm(call, projectId, args) {
  const file = requireFile(args.file, ['.zip'], 'SCORM 课件包');
  const form = new FormData();
  form.append('uploadFile', new Blob([fs.readFileSync(file.full)]), file.name);
  const saved = unwrapApiReturn(
    await call('POST', `/ScormUpload/Scorm/${crypto.randomUUID()}/Upload`, { formData: form }),
    'SCORM 课件上传失败',
  );
  const saveFileName = saved?.saveFileName || saved?.SaveFileName;
  const savePath = saved?.savePath || saved?.SavePath || '';
  const relative = saveFileName ? `${savePath}/${saveFileName}` : '';
  if (!relative) throw new Error('SCORM 课件上传未返回相对路径');

  const pack = unwrapApiReturn(
    await call('POST', `/ScormPackage/ParseAndSave?url=${enc(relative)}&projectId=${enc(projectId)}`),
    'SCORM 课件解析失败',
  );
  const packageId = pack?.id || pack?.Id;
  if (!packageId) throw new Error('SCORM 课件解析未返回 PackageId');

  const setting = {
    Type: 'Scorm',
    Title: pack.title || pack.Title || args.title || path.basename(file.name, file.ext),
    PackageId: packageId,
    EntryPoint: pack.entryPoint || pack.EntryPoint || '',
    OssPath: pack.ossPath || pack.OssPath || '',
    Version: pack.version || pack.Version || '',
    FileSize: Number(pack.fileSize || pack.FileSize || file.size),
  };

  console.log(JSON.stringify({ ok: true, type: 'scorm', packageId, setting }, null, 2));
}

async function handleVideo(call, projectId, args) {
  const file = requireFile(args.file, ['.mp4'], '视频');
  const courseId = String(args['course-id'] || '').trim();
  const versionId = String(args['version-id'] || '').trim();
  const parentId = String(args['parent-id'] || '').trim();
  if (!courseId) fail(2, '缺少 --course-id（用于视频 FileResource 资源登记）');
  if (!parentId) fail(2, '缺少 --parent-id（请先用 MCP get-course 获取课程的 ResourceLibraryId）');

  const node = unwrapApiReturn(
    await call('GET', `/iam/ProjectResourceNode/${enc(projectId)}`),
    '获取项目媒资节点失败',
  );
  const parentNode = node?.resourceNodeId ?? node?.ResourceNodeId;
  if (parentNode == null || parentNode === '') fail(1, '当前项目未配置媒资节点（ResourceNodeId 为空）');

  let vid = '';
  if (file.size <= CHUNK_SIZE) {
    const form = new FormData();
    form.append('ParentNode', String(parentNode));
    form.append('ParentId', parentId);
    form.append('file', new Blob([fs.readFileSync(file.full)]), file.name);
    const data = unwrapMediaReturn(await call('POST', '/Multimedia/Upload/Ai/1', { formData: form }), '视频上传失败');
    vid = data && data !== 0 ? String(data) : '';
  } else {
    const totalChunks = Math.ceil(file.size / CHUNK_SIZE);
    const timestamp = Date.now();
    const handle = await fs.promises.open(file.full, 'r');
    try {
      for (let index = 0; index < totalChunks; index++) {
        const length = Math.min(CHUNK_SIZE, file.size - index * CHUNK_SIZE);
        const buffer = Buffer.alloc(length);
        await handle.read(buffer, 0, length, index * CHUNK_SIZE);
        const identifier = `${md5(buffer)}_0_${timestamp}_${index}`;

        const check = unwrapMediaReturn(
          await call('POST', `/Multimedia/Upload/IsUpload?md5=${enc(identifier)}`),
          '检查分片状态失败',
        );
        let status = Number(check?.status ?? check?.Status ?? 0);
        if (status !== 0) continue;

        let uploaded = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const form = new FormData();
            form.append('ParentNode', String(parentNode));
            form.append('ParentId', parentId);
            form.append('ChunkNumber', String(index));
            form.append('Identifier', identifier);
            form.append('CurrentChunkSize', String(length));
            form.append('FileName', file.name);
            form.append('ChunkSize', String(CHUNK_SIZE));
            form.append('Ai', '1');
            form.append('Pid', '0');
            form.append('Uid', '');
            form.append('TotalSize', String(file.size));
            form.append('TotalChunks', String(totalChunks));
            form.append('file', new Blob([buffer]), file.name);
            uploaded = unwrapMediaReturn(
              await call('POST', `/Multimedia/Upload/Fileup/${enc(parentNode)}`, { formData: form }),
              `分片 ${index + 1} 上传失败`,
            );
            break;
          } catch (err) {
            if (attempt === 2) throw err;
            await delay(1000 * (2 ** attempt));
          }
        }

        if (uploaded != null && uploaded !== 0) {
          vid = String(uploaded);
        } else {
          for (let poll = 0; poll < 10 && status !== 1; poll++) {
            await delay(500);
            const polled = unwrapMediaReturn(
              await call('POST', `/Multimedia/Upload/IsUpload?md5=${enc(identifier)}`),
              '轮询分片状态失败',
            );
            status = Number(polled?.status ?? polled?.Status ?? 0);
          }
        }
      }
    } finally {
      await handle.close();
    }
  }

  if (!/^\d+$/.test(vid)) fail(1, '视频上传未返回有效数字媒资编号（Vid）');

  try {
    unwrapApiReturn(
      await call('POST', `/${enc(projectId)}/FileResource/Create`, {
        jsonBody: {
          fileName: file.name,
          fileExt: file.ext,
          relativelyUrl: vid,
          fileSize: file.size,
          uploadSource: 'LearningManage',
          uploadType: 'ActivityVideo',
          courseId,
          courseVersionId: versionId || undefined,
          projectId,
        },
      }),
      '视频资源登记失败',
    );
  } catch (err) {
    fail(1, `视频已上传（vid=${vid}），但 FileResource 登记失败：${err?.message || String(err)}`);
  }

  const setting = {
    Type: 'Video',
    Title: args.title || path.basename(file.name, file.ext),
    Vid: vid,
    Duration: 0,
    FileName: file.name,
    KnowledgePoint: null,
    DisableSeek: false,
  };

  console.log(JSON.stringify({ ok: true, type: 'video', vid, setting, registered: true }, null, 2));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const sub = args._[0];
  if (!sub || args.help || args.h) {
    console.log(HELP);
    process.exit(sub ? 0 : 2);
  }

  const projectId = String(args['project-id'] || '').trim();
  if (!projectId) fail(2, '缺少 --project-id');

  const baseUrl = loadGatewayBaseUrl(args['base-url']);
  const token = readAccessToken();
  const call = createClient(baseUrl, token, projectId);

  if (sub === 'image') await handleImage(call, projectId, args);
  else if (sub === 'scorm') await handleScorm(call, projectId, args);
  else if (sub === 'video') await handleVideo(call, projectId, args);
  else fail(2, `未知子命令：${sub}（仅支持 image、scorm、video）`);
}

main().catch((err) => fail(1, err?.message || String(err)));
