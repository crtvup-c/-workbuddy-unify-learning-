# MCP 工具速查表

所有业务工具（除 `list-my-projects` 外）均要求显式传入 `projectId`；所有创建/编辑/绑定工具均采用强类型参数，具体参数类型与必填项由 MCP `tools/list` Schema 直接声明。

## 1. 项目与课程只读查询
| 工具名 | 性质 | 说明 |
| :--- | :---: | :--- |
| `list-my-projects` | 只读 | 获取当前登录用户有权限的项目列表及默认当前项目（**第一步必调**） |
| `search-courses` | 只读 | 分页查询项目下当前用户有权限的课程（支持 `keyword`、`categoryId`） |
| `get-course` | 只读 | 获取课程详情（含 `ResourceLibraryId`、`CourseSubjectId`） |
| `get-course-outline` | 只读 | 聚合获取课程详情 + 全部蓝本课 + 各蓝本课下的章节与活动 |
| `list-categories` | 只读 | 分页查询课程分类 |
| `list-course-versions` | 只读 | 列出课程下的蓝本课 |
| `list-scales` | 只读 | 分页查询量表，支持按 `name` 关键字模糊筛选 |

## 2. 蓝本课结构、通用活动与证书
| 工具名 | 性质 | 说明 |
| :--- | :---: | :--- |
| `edit-course-version` | 编辑 | 局部修改蓝本课信息（只传要改的字段，不可删除） |
| `list-sections` / `create-section` / `edit-section` / `remove-section` | 查/增/改/删 | 蓝本课章节查询、创建、局部修改、删除（`remove-section` 为高危操作） |
| `order-sections` | 写入 | 调整同层章节顺序（`items` 至少两项 `[{id, sortValue}]`） |
| `list-activities` / `get-activity` / `create-activity` / `edit-activity` / `remove-activity` | 查/增/改/删 | 蓝本课通用活动（Content/Url/Html/Scorm/Video）查询、创建、局部修改、删除 |
| `order-activities` | 写入 | 调整同章节下活动顺序（`items` 至少两项） |
| `list-certificates` / `get-certificate` / `create-certificate` / `edit-certificate` / `remove-certificate` | 查/增/改/删 | 蓝本课证书分页、详情、创建、局部修改、删除 |

## 3. 蓝本课专项活动联动（测验 / 作业 / 讨论区 / 活动证书）
| 工具名 | 性质 | 说明 |
| :--- | :---: | :--- |
| `list-questionbank-quizzes` | 只读 | 分页查询课程关联题库中已有的测验组卷（获取 `quizId`） |
| `create-quiz-activity` / `get-quiz-activity` / `edit-quiz-activity` | 增/查/改 | 联动创建蓝本课测验（支持 `questions` 自动出题组卷或 `existingQuizId` 复用已有组卷，可选同时传 `certificateIds` 绑证书；后续步骤失败时尝试自动补偿回滚活动及测验配置，不回滚已入题库题目/组卷） |
| `create-assign-activity` / `get-assign-activity` / `edit-assign-activity` | 增/查/改 | 联动创建/查看/局部修改蓝本课作业（后续步骤失败时尝试自动补偿回滚活动） |
| `create-forum-activity` / `get-forum-activity` / `edit-forum-activity` | 增/查/改 | 联动创建/查看/局部修改蓝本课讨论区（后续步骤失败时尝试自动补偿回滚活动） |
| `list-activity-certificates` / `save-activity-certificates` / `remove-activity-certificates` | 查/写/删 | 查询、覆盖绑定（`certificateIds` 数组）、解除活动关联证书 |

## 4. 蓝本课成就
| 工具名 | 性质 | 说明 |
| :--- | :---: | :--- |
| `list-version-achievements` | 只读 | 分页查询蓝本课成就（未初始化成就模块时返回空列表） |
| `get-achievement` | 只读 | 按成就 Id 获取详情与规则 |
| `create-version-achievement` | 创建 | 创建蓝本课成就（自动确保存在 `PlatformModule`，传 `rules` 规则数组） |
| `edit-version-achievement` | 编辑 | 局部修改蓝本课成就（不传 `rules` 时自动保留原有规则） |
| `remove-achievement` | 删除 | 删除成就（高危操作） |

## 5. 能力框架、能力树与知识点
| 工具名 | 性质 | 说明 |
| :--- | :---: | :--- |
| `list-frameworks` / `create-framework` / `edit-framework` | 查/增/改 | 查询、创建、局部修改能力框架（不提供删除） |
| `list-version-frameworks` / `bind-version-framework` | 查/写 | 查询/绑定蓝本课能力框架 |
| `list-competencies` / `create-competency` / `edit-competency` / `remove-competency` | 查/增/改/删 | 查询能力树、创建、局部修改、删除能力 |
| `list-activity-competencies` / `bind-activity-competencies` | 查/写 | 查询/批量绑定活动关联的能力 |
| `list-knowledge-sets` / `list-version-knowledge` / `bind-version-knowledge` | 查/查/高危写 | 查询知识库、查询/绑定蓝本课知识库（传 `knowledgeSetId` + `knowledgeSetName` 单选绑定，写入 `Type=CourseVersion` 记录；**换绑会清空活动已有知识点**） |
| `search-knowledge-points` | 只读 | 按关键字或父节点查询项目知识点（获取 `knowledgeSetId`/`knowledgePointId`） |
| `list-activity-knowledge` / `bind-activity-knowledge` / `clear-activity-knowledge` | 查/写/删 | 查询、覆盖绑定、清除蓝本课活动关联的知识点 |

## 6. 批次、小组与直播
| 工具名 | 性质 | 说明 |
| :--- | :---: | :--- |
| `list-course-batches` / `get-batch-outline` / `get-batch-progress` | 只读 | 查询课程批次、批次大纲（含覆盖名称）、学生人数与完成记录 |
| `list-batch-students` / `list-batch-teachers` | 只读 | 分页查批次学生、查批次授课教师 |
| `list-groups` / `create-group` / `edit-group` / `remove-group` | 查/增/改/删 | 批次小组分页、创建、局部修改、删除 |
| `list-lives` | 只读 | 分页查询项目直播（支持 `keyword`、`liveType`、`startTime`、`endTime`） |
| `create-live` / `edit-live` | 增/改 | 创建/局部修改批次直播（自动校验 `startTime < endTime` 及讲师属于该批次） |
