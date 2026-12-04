# dsh-github-lite 开发进度（交接用）

## 已完成（2026-12-04）
- 插件实现：`index.js`（13 个 github_* 工具，纯 agent 工具，无 web 依赖）
- 技能规范：`$DSH_HOME/skills/github-lite/SKILL.md`
- 注册：`$DSH_HOME/profiles/android/cordis.patch.yml` 末尾 insert github-lite
- 验证：
  - 真实 cordis 内核加载 → 13 工具全部注册
  - mock 测试：批量上传（含 .github）、删除、建库、产物列表/下载、无 token 报错
- 发布材料：`README.md` / `LICENSE` / `SKILL.md` / `package.json` / `cordis.patch.yml`
- 发布包：`/sdcard/Download/dsh-github-lite-0.1.0.tgz`

## 阻塞项（等待用户）
1. 用户完全退出并重启 DSH，插件才会加载（本机 HMR 关闭，必须重启）
2. 用户提供 GitHub PAT（classic，勾 repo + workflow）

## 重启后的验证步骤
- 调 `github_list_repositories`：应返回「未配置 GitHub Token」（说明工具已挂载）
- 用户给 PAT 后写入 `$DSH_HOME/github-lite/token.txt`（一行）
- 真实测试：建库 → 上传含 .github 的目录 → 拉取构建产物 → 删除

## 发布到 GitHub
- 仓库名默认 `dsh-github-lite`（用户确认后）
- 用插件自身工具发布：github_create_repository + github_upload_files
- 标注：DSH-Android 轻量插件
