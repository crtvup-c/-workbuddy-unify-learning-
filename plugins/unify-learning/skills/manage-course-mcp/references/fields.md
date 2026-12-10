# 活动配置与常用枚举说明

所有 MCP 工具的参数名称、类型与是否必填均已通过强类型 Schema 直接暴露；本文件补充业务侧的枚举值与嵌套对象约定。

## 1. 通用活动 `setting` 对象（直接传 JSON 对象，无需转义成字符串）

`create-activity` 和 `edit-activity` 的 `setting` 参数直接接收结构化对象，MCP 服务端会自动按 `activityType` 序列化为后端所需的 JSON 字符串：

- **图文（`activityType: "Content"`）**：
  `{ "content": "<p>正文内容</p>" }`
- **网页地址（`activityType: "Url"`）**：
  `{ "url": "https://example.com", "openWay": "_blank" }`
- **HTML 片段（`activityType: "Html"`）**：
  `{ "content": "<div style=\"padding:16px;\">内容片段</div>" }`
  *(仅允许内容区域片段，禁止 `<!doctype>`、`html/head/body/script/style/link`、`on*` 事件属性与 `javascript:` 链接)*
- **SCORM 课件（`activityType: "Scorm"`）**：直接传入 `upload-media.mjs scorm` 返回的 **`setting`** 对象：
  `{ "title": "课件标题", "packageId": "<Guid>", "entryPoint": "...", "ossPath": "...", "version": "1.2", "fileSize": 12345 }`
- **视频（`activityType: "Video"`）**：直接传入 `upload-media.mjs video` 返回的 **`setting`** 对象：
  `{ "title": "视频标题", "vid": "123456", "duration": 0, "fileName": "demo.mp4", "knowledgePoint": null, "disableSeek": false }`

## 2. 测验 `create-quiz-activity` 说明

- **出题方式二选一**：
  - 方式 A：传 `questions` 数组（每题含 `stem`、`type`（`single`/`multiple`/`truefalse`）、`options`（`[{key, text}]`）、`answer`（如 `["A"]`）、可选 `analysis` 和 `score`），自动写入课程题库并固定组卷；
  - 方式 B：先调 `list-questionbank-quizzes` 拿到 `quizId`，再传 `existingQuizId` 直接复用已有组卷。
- **关联活动证书**：直接传 `certificateIds`（证书 Guid 数组）。
- **答题时长说明**：`timeLimitMinutes` **只写入题库组卷的 `quizTime`**；蓝本课 `Quiz` 记录上的 `timeLimit` 在服务端固定为 `0`。

## 3. 蓝本课成就 `rules` 枚举说明

- `actionType` 常见值：`ReadArticle`、`AnswerQuestion`、`WatchVideo`、`CompleteCourse`、`Live`
- `calcType`：`0` 次数、`1` 连续、`2` 时长、`3` 数值
- `edit-version-achievement` 不传 `rules` 时自动保留原有规则；传入 `rules` 时可为已有规则带上 `achievementRuleId`。

## 4. 能力映射 `ruleOutcome` 枚举说明

- `MarkAsComplete`：获得该能力（活动绑定能力默认值）
- `SendForReview`：送去审查
- `None`：什么都不做（蓝本课绑定能力框架默认值）

## 5. 访问限制 `availability` 对象（直接传结构化对象，无需手拼多态 `$type` JSON）

适用于 `create-section`、`edit-section`、`create-activity`、`edit-activity`、`create-quiz-activity`、`create-assign-activity`、`create-forum-activity`：

```json
{
  "limitType": "",
  "limitAnd": "&",
  "conditions": [
    { "type": "Date", "direction": ">=", "time": "2026-09-01 00:00:00", "isShow": true },
    { "type": "Completion", "activityId": "<前置活动Guid>", "equal": "markfinish", "isShow": true }
  ]
}
```

- `limitType`：`""`（必须满足）或 `"!"`（必须不满足）；`limitAnd`：`"&"`（全部）或 `"|"`（任意）；编辑时传 `{"conditions": []}` 可清空访问限制。
- `conditions[].type` 支持：`Completion`（`activityId` + `equal`: `markfinish`/`unmarkfinish`/`finishpass`/`finishnopass`）、`Date`（`direction`: `>=`/`<` + `time`）、`Grade`（`gradeItemId` + `min`/`max`）、`Profile`（`field` + `operator` + `value`）、`Group`（`groupId`）、`Progress`（`sectionId` + `equal`）、`RuleSet`（嵌套 `limitType`/`limitAnd`/`conditions`）。
