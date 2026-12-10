---
name: manage-course-mcp
description: 通过标准学习环境 MCP 服务管理课程蓝本、章节、通用与专项活动（测验/作业/讨论区/课件/视频）、证书、成就、能力框架、知识点及批次直播。业务管理走强类型 MCP 工具；本地封面/图标/SCORM课件/视频文件上传及其必要的解析、资源登记走本目录网关脚本。
---

# 课程管理（MCP 版）

本 Skill 以**标准学习环境 MCP 服务**（全强类型参数，创建与编辑分离）完成课程业务管理。所有 MCP 工具都通过本目录 `scripts/mcp-call.mjs` 调用：脚本先在本地换票，再把 Bearer 放进这一次请求。需要上传本地封面、图标、SCORM 课件或视频时，先运行 `scripts/upload-media.mjs`，拿到 `url` 或 `setting` 后再用 `mcp-call.mjs` 写入。

- **MCP 工具速查表**：[references/tools.md](references/tools.md)
- **活动配置与常用枚举说明**：[references/fields.md](references/fields.md)

---

## 前置条件

地址只放在本目录 `config.json`：`gatewayBaseUrl`（网关，文件上传用）和 `mcpUrl`（MCP 服务）。不要配置令牌，也不要在 MCP 客户端配置里写 `Authorization`。

1. **先装 CLI 并登录（在本机终端，不要只在 Codex 沙箱里登录）**：`unify-auth version` → `unify-auth login` → `unify-auth status` 显示已登录。没有 `unify-auth` 时，按本机系统执行下面一条（包内自带 Node，不要另装 Node），成功后再登录。Codex 沙箱常拦凭据管理器/网络，会出现「没有权限」；请先在普通终端登录成功后再让 Agent 调业务。

   下载根地址记为 `RELEASE_BASE`（维护者发布前填到插件 `release.json` 的 `baseUrl`；用户若已拿到 zip，把 URL 换成本地 zip 路径，bootstrap 同样可用）。

   Windows：
   ```powershell
   $env:UNIFY_AUTH_RELEASE_URL = 'RELEASE_BASE/unify-auth-0.2.14-win-x64.zip'
   irm RELEASE_BASE/bootstrap.ps1 | iex
   ```
   macOS（Apple 芯片 / `uname -m` 为 arm64）：
   ```bash
   export UNIFY_AUTH_RELEASE_URL='RELEASE_BASE/unify-auth-0.2.14-darwin-arm64.zip'
   curl -fsSL RELEASE_BASE/bootstrap.sh | bash
   ```
   macOS（Intel / `uname -m` 为 x86_64）把 zip 换成 `unify-auth-0.2.14-darwin-x64.zip`。本地已有 zip 时：`bash bootstrap.sh /path/to/对应平台.zip`。
2. **MCP 只透传 Bearer，不换票**。Manage.MCP 只校验 `Authorization: Bearer` 并转给 Manage.API，不会自己调 `unify-auth`。
3. **业务调用只走本地脚本换票**。运行 `scripts/mcp-call.mjs`；它在发请求前执行 `unify-auth token get learning --format json`（0.2.9+ 默认 course-read）。令牌只进入这一次请求的 `Authorization`，不进对话。
4. **禁止在对话里直接跑 `token get`**。stdout 就是令牌，会泄漏进聊天。上传脚本同样内部换票，不输出令牌。
5. **拿不到令牌就停止**。未登录、没有 CLI、沙箱无权限、或 CLI 失败时，引导用户在本机终端 `unify-auth login` 后重试。不要让用户粘贴令牌，不要改 MCP Header。
6. 功能/数据权限由后端按登录身份判定。禁止编造他人身份。需要 Node.js ≥ 18。

```bash
node <skill-dir>/scripts/mcp-call.mjs --tool <工具名> --args '<JSON 对象>'
```

---

## 核心工作流与约束

### 1. 标准调用顺序（必须遵守）
1. **先定项目**：首次操作用 `mcp-call.mjs --tool list-my-projects`。用户未指定项目时，优先使用返回的 `CurrentProjectId`（最近使用且仍有权限的项目），若为空则取有权限项目列表中的第一个（后续所有业务工具都必须显式传入 `projectId`）。
2. **先查后改**：修改/删除任何对象前，先调用只读查询工具（如 `search-courses`、`get-course-outline`、`list-course-batches`、`list-frameworks`）获取精确 `Id`，**不猜测或凭空构造 Id**。若发现同名章节、活动或批次，先向用户确认具体目标 `Id` 再执行写入。
3. **现阶段开放边界**：
   - **课程本身只读**（不提供创建或编辑课程基础信息）；
   - **默认管理蓝本课**（蓝本课不可删除；章节、活动、证书、成就、知识库/知识点、能力框架均针对蓝本课操作）；
   - **批次侧开放**：批次查询、大纲/进度/师生查询、小组管理、批次教师查询、批次直播创建与编辑。

### 2. 高危操作确认原则
- 常规只读工具（`list-*`、`search-*`、`get-*`）直接调用，无需反复打扰用户；
- 常规创建/局部编辑/排序工具（`create-*`、`edit-*`、`order-*`）在目标明确时直接执行；
- **删除类工具**（`remove-*`、`clear-activity-knowledge`）以及**蓝本课换绑知识库**（`bind-version-knowledge`，会级联清空该蓝本课下活动已关联的知识点）执行前，务必向用户明确说明影响范围并确认。

### 3. 创建/局部编辑规范与内容约束
- **全强类型 + 局部编辑安全**：
  - 所有创建工具（`create-*`）和编辑工具（`edit-*`）均为独立强类型参数，**无需手拼或转义 JSON 字符串**；
  - 所有 `edit-*` 工具的可改顶层字段均可选，**只传需要修改的字段**，未传字段自动保留原值（注意不要把 `name`、`description`、`issuer` 等非空字段改为空串 `""`）；其中 `edit-activity` 的 `setting` 也支持子字段局部合并，而 `availability` 与 `edit-version-achievement` 的 `rules` 在不传时保留原值、一旦传入则为整体替换；
  - 章节和活动排序请使用 `order-sections` / `order-activities`。
- **HTML 活动规范**：
  - `create-activity` / `edit-activity` 的 `setting` 直接传结构化对象（如 `{"content": "<div style=\"padding:16px;\">...</div>"}`），服务端自动序列化；
  - HTML 活动只保留内容区域片段，**不要**带 `<!doctype>`、`<html>`、`<head>`、`<body>`；
  - 样式写在元素的内联 `style` 属性上，**不要**写 `<script>`、`<style>`、`<link>`、事件属性（`onclick` 等）或 `javascript:` 链接。
- **专项活动必须用专用联动工具**：
  - 创建测验、作业、讨论区时，请使用 `create-quiz-activity`、`create-assign-activity`、`create-forum-activity`（后续步骤失败时尝试自动补偿回滚活动及专项配置，不回滚已写入题库的题目/组卷及已上传文件，具体结果以返回信息为准），不要用 `create-activity` 留空壳。
  - 创建测验时：`questions`（直接出题写入课程题库并固定组卷）与 `existingQuizId`（先调 `list-questionbank-quizzes` 复用已有组卷）二选一；关联证书直接传 `certificateIds`（Guid 数组）。
- **创建/编辑直播**：
  - 创建直播前先调用 `list-batch-teachers` 获取该批次授课教师，`userId` 必须取自返回结果；
  - **封面约束**：创建直播时 `cover` 必填，且必须是本地 `.jpg` 或 `.png` 文件先经 `upload-media.mjs image` 上传后写入返回地址，**不要直接填外部网址**；编辑直播时不传 `cover` 则保留原封面；
  - 编辑直播如变更讲师（`userId`），必须同时传入 `batchId`。

---

## 本地文件上传衔接（上传、解析与资源登记）

MCP 不直接传输本地大文件。用户给出本地文件路径时，先运行 `<skill-dir>/scripts/upload-media.mjs`。脚本读取 `config.json` 的 `gatewayBaseUrl`（可用 `--base-url` 临时覆盖），自行向 CLI 换票后上传，再把返回的 `url` 或 `setting` 对象传给对应 MCP 工具。脚本失败且提示先 `unify-auth login` 时，停下来让用户登录，不要另找令牌。

```bash
# 1. 上传直播封面 / 证书图标（本地 jpg/png，完成上传与 FileResource 登记，返回 url）
node <skill-dir>/scripts/upload-media.mjs image --project-id <项目Id> --file <本地图片路径>

# 2. 上传并解析 SCORM 课件包（本地 zip，完成上传与 ParseAndSave，返回 setting 对象）
node <skill-dir>/scripts/upload-media.mjs scorm --project-id <项目Id> --file <本地课件.zip> [--title 标题]

# 3. 上传课程视频（本地 mp4，先用 MCP get-course 拿到 resourceLibraryId 作为 --parent-id，完成上传与 FileResource 登记，返回 setting 对象）
node <skill-dir>/scripts/upload-media.mjs video --project-id <项目Id> --course-id <课程Id> --version-id <蓝本课Id> --parent-id <Course.ResourceLibraryId> --file <本地视频.mp4> [--title 标题]
```

拿到脚本输出后：
- 封面/图标：`url` → 填入 `create-live` / `edit-live`（`cover`）或 `create-certificate` / `edit-certificate`（`icon` / `stampIcon`）；
- SCORM 课件：直接将脚本返回的 **`setting` 对象**传入 `create-activity` / `edit-activity` 的 `setting` 参数（`activityType: "Scorm"`），**无需再 `JSON.stringify`**；
- 视频：直接将脚本返回的 **`setting` 对象**传入 `create-activity` / `edit-activity` 的 `setting` 参数（`activityType: "Video"`），**无需再 `JSON.stringify`**。
