# WorkBuddy 市场（crtvup-workbuddy）

给 WorkBuddy 添加一次本目录后，可搜索并安装「标准学习环境」。

## 本机先试用（不用 GitHub）

WorkBuddy 对话或插件页添加市场，源填本目录的绝对路径，例如：

```text
E:\OUCP-cli\workbuddy-marketplace
```

然后搜索「课程」或「学习环境」，安装 **unify-learning**。

第一次对话可以说：「安装统一认证并登录」。技能会按系统安装 CLI。发布地址还没填时，把本机 zip 交给它，例如 Mac：

```bash
bash bootstrap.sh ~/Downloads/unify-auth-0.2.14-darwin-arm64.zip
```

`bootstrap.sh` 在安装包解压目录里，或用仓库根目录那份。

## 让别人搜到

仓库：https://github.com/crtvup-c/-workbuddy-unify-learning-

1. 仓库根目录就是本市场（根上有 `.codebuddy-plugin/marketplace.json`）。
2. 在 `plugins/unify-learning/release.json` 填写 `baseUrl`（zip 和 `bootstrap.ps1` / `bootstrap.sh` 的下载根，不要末尾斜杠）。CLI 安装包不在这个 Git 仓库里。
3. 用户在 WorkBuddy 添加市场，源填：

```text
crtvup-c/-workbuddy-unify-learning-
```

4. 搜索「课程」「学习环境」或「unify-auth」，点安装 **unify-learning**。

官方默认市场要另外向 WorkBuddy 申请上架；未上架前，只有添加过这个市场的人能搜到。

## 更新技能内容

改完 `learning-skill/manage-course-mcp` 后执行：

```bash
node scripts/sync-workbuddy-plugin.mjs
```
