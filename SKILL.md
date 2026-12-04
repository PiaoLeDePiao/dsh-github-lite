---
name: github-lite
description: 用 github_* 工具在本机管理 GitHub 仓库（创建仓库、批量上传含 .github 文件夹、下载 Actions 构建产物、删除文件、Release 发布/下载）。当用户要求操作 GitHub 仓库、上传代码、拉取构建产物或发版时使用。
---

# github-lite 使用规范

本插件提供一组 `github_*` agent 工具，直接调用 GitHub REST API。认证用 Personal Access Token（PAT）。

## 认证前提
- PAT 必须已配置：环境变量 `DSH_GITHUB_TOKEN` / `GITHUB_TOKEN`，或文件 `$DSH_HOME/github-lite/token.txt`。
- PAT 权限：`repo`（读写仓库）+ `workflow`（上传 `.github/workflows` 必需）。
- 未配置时工具会报「未配置 GitHub Token」，应提示用户先放好 token 文件。

## 标准流程

### 1. 创建仓库
`github_create_repository(name, description?, private?, owner?)` → 返回仓库信息。
- 个人账号省略 owner；组织仓库传 owner。
- 创建后继续上传。

### 2. 批量上传代码（含 .github）
`github_upload_files(localPath, repo, remoteDir?, branch?, overwrite?, exclude?)`
- localPath 可以是单个文件或整个目录（递归遍历，含 `.github`、`.github/workflows`）。
- 目录下相对路径自动映射到仓库路径；默认排除 `.git`。
- overwrite 默认 true：同路径文件被替换，可重复执行。
- **上传与删除都走单 commit 批量提交（Git Data API）**，不会逐文件刷 commit 历史。
- 上传 `.github/workflows/*.yml` 需要 PAT 带 `workflow` 权限，否则 GitHub 返回 422。
- 大文件（>40MB）不要走这里，改用 Release 附件。

### 3. 查看/下载构建产物（Actions Artifact）
1. `github_list_workflow_runs(repo, workflow?, branch?, status?, perPage?)` 找运行。
2. `github_list_artifacts(repo, name?)` 拿 artifact_id 与大小、是否过期。
3. `github_download_artifact(repo, artifactId, destDir)` 下载并自动解压 zip。
- destDir 用本机绝对路径，如 `/sdcard/Download/gh-artifact`。
- 过期产物会 410，需重新触发构建。

### 4. 下载仓库文件
`github_download_file(repo, path, destPath, ref?)` → 保存到本机。

### 5. 删除文件
`github_delete_files(repo, paths, branch?, message?)` → 批量删除（内部取 sha）。
- paths 用仓库内路径数组。

### 6. 发布 Release 附件
1. `github_create_release(repo, tag, name?, body?, draft?)`。
2. `github_upload_release_asset(repo, tag, filePath)` 上传本机构建文件。
3. 需要下载附件：`github_download_release_asset(repo, tag, assetName?, destDir)`。

## 注意事项
- 所有工具 `owner` 省略时用已认证账号。
- 网络需能访问 `api.github.com` 与 `uploads.github.com`；网络不稳时如实报告失败，不要反复盲重试。
- 返回 `{isError:true}` 时读 `content` 里的 `error` 字段，按提示处理（401/403/404/422）。
- 上传/删除是写操作，执行前确认目标仓库与路径，避免误删默认分支重要文件。
