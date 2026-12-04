# dsh-github-lite

> DeepSeek Harness 的 GitHub 仓库管理插件 —— 让 AI Agent 直接帮你建库、传文件、拉构建产物、删文件、发 Release。

## 这是什么

dsh-github-lite 为 DeepSeek Harness（DSH）提供一组 `github_*` 工具。装好并配置 Token 后，你可以直接在对话里对 AI 说：

- 「帮我把这个目录传到 GitHub，包括 .github 文件夹」
- 「下载最新一次 CI 的构建产物」
- 「把这个仓库里的 xxx 文件删掉」
- 「建一个新仓库叫 xxx」
- 「给 v1.0.0 发个 Release，把 apk 传上去」

AI 会调用对应工具完成，不需要你手动打开 GitHub 网页。

## 功能一览

| 工具 | 用途 |
| --- | --- |
| `github_create_repository` | 创建仓库（个人 / 组织） |
| `github_list_repositories` | 列出可访问仓库 |
| `github_list_files` | 列出目录（含 `.github` 等点目录） |
| `github_download_file` | 下载仓库文件到本机 |
| `github_upload_files` | 批量上传 / 覆盖本地文件或目录（含 `.github`） |
| `github_delete_files` | 批量删除文件 |
| `github_list_workflows` | 列出 Actions workflows |
| `github_list_workflow_runs` | 列出运行记录 |
| `github_list_artifacts` | 列出构建产物（artifact） |
| `github_download_artifact` | 下载构建产物并自动解压 |
| `github_create_release` | 创建 Release |
| `github_upload_release_asset` | 上传构建文件到 Release |
| `github_download_release_asset` | 下载 Release 附件 |

## 安装

### DSH / DSH-Android

1. 把插件目录放到任意位置（例如 `~/github-lite`）。
2. 在 profile 的 `cordis.patch.yml` 末尾追加：

```yaml
- insert:
    - id: github-lite
      name: 'file://<插件目录>/index.js'
```

3. 重启 DSH。

> 也支持通过 `dsh plugin add` 安装（`package.json` 已带 `dsh.bundle.patch`）。

## 配置 GitHub Token

插件通过 GitHub Personal Access Token（PAT）访问 API，读取顺序：

1. 环境变量 `DSH_GITHUB_TOKEN` 或 `GITHUB_TOKEN`
2. 文件 `$DSH_HOME/github-lite/token.txt`（一行 token）

生成方式：GitHub → Settings → Developer settings → Personal access tokens → **Tokens (classic)**，勾选 **`repo`** 与 **`workflow`**。

## AI Agent 使用指南

插件自带 Skill `github-lite`（见 [SKILL.md](./SKILL.md)），Agent 按它调用：

- 建库：`github_create_repository`，再用 `github_upload_files` 上传。
- 上传目录会自动递归（含 `.github`），`overwrite: true` 可重复覆盖。
- 拉构建产物：`github_list_workflow_runs` → `github_list_artifacts` → `github_download_artifact`。
- 删除前确认路径；写操作返回明细分项结果（成功 / 失败逐条列出）。

## 限制

- 需要网络能访问 `api.github.com` 与 `uploads.github.com`。
- Contents API 单文件上限约 100MB，大构建产物请走 Release 附件。
- 不执行本地 git 命令，全程走 GitHub REST API。

## 作者

- **PiaoLeDePiao** — 需求、验收与维护
- **DeepSeek** — AI 实现与文档协作

## License

MIT
