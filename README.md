# dsh-github-lite

轻量 GitHub 仓库管理插件，**专为 DeepSeek Harness 的 Android 本机引擎（DSH-Android / DSH Go）设计**。

只提供纯 agent 工具（不依赖 `webServer` / `connection` 等网页版服务），因此在本机引擎上可以正常工作——而多数 GitHub 插件只能在 web profile 运行。

## 功能

| 工具 | 说明 |
|---|---|
| `github_create_repository` | 创建新仓库（个人/组织） |
| `github_list_repositories` | 列出可访问仓库 |
| `github_list_files` | 列出仓库目录（含 `.github` 等点目录） |
| `github_download_file` | 下载仓库文件到本机 |
| `github_upload_files` | 批量上传/覆盖本机文件或目录（递归，支持 `.github` 文件夹） |
| `github_delete_files` | 批量删除仓库文件 |
| `github_list_workflows` | 列出 Actions workflows |
| `github_list_workflow_runs` | 列出运行记录 |
| `github_list_artifacts` | 列出 Actions 构建产物（artifact） |
| `github_download_artifact` | 下载构建产物并自动解压 |
| `github_create_release` | 创建 Release |
| `github_upload_release_asset` | 上传附件到 Release |
| `github_download_release_asset` | 下载 Release 附件 |

配套 `SKILL.md`（技能名 `github-lite`）规范 AI 调用流程。

## 安装（Android 本机引擎，手工接入）

1. 拷贝本目录到 `$DSH_HOME/profiles/android/` 可访问的位置（例如 `~/github-lite`）。
2. 在 `$DSH_HOME/profiles/android/cordis.patch.yml` 末尾追加：

```yaml
- insert:
    - id: github-lite
      name: 'file://<插件目录>/index.js'
```

3. 重启 DSH（本机 HMR 关闭，必须重启）。

> 发布到 npm 后也可用 `dsh plugin add` 安装（依赖本目录的 `dsh.bundle.patch`）。

## 配置 GitHub Token

认证使用 Personal Access Token（PAT），读取顺序：

1. 环境变量 `DSH_GITHUB_TOKEN` 或 `GITHUB_TOKEN`
2. 文件 `$DSH_HOME/github-lite/token.txt`（一行，纯 token）

PAT 权限：**`repo`（读写仓库）+ `workflow`（上传 `.github/workflows` 必需）**。

在 GitHub → Settings → Developer settings → Personal access tokens → Tokens (classic) 生成。

## 限制

- 不负责本地 git 操作（无 `git`/`gh` 依赖），只走 GitHub REST API。
- Contents API 单文件上限约 100MB（base64 后更小）；大构建产物请走 Release 附件。
- 网络需可访问 `api.github.com` 与 `uploads.github.com`。

## License

MIT
