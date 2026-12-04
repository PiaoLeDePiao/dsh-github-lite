// dsh-github-lite — 轻量 GitHub 仓库管理插件（Android / DSH 本机引擎）
//
// 只做纯 agent 工具：不依赖 webServer / connection 等 web profile 服务，
// 只依赖 dsh 的 `tools` 服务 + Node 内置 fetch，因此可在 DSH-Android 本机引擎运行。
//
// 认证：GitHub Personal Access Token（PAT），读取顺序：
//   1. 环境变量 DSH_GITHUB_TOKEN 或 GITHUB_TOKEN
//   2. 文件 $DSH_HOME/github-lite/token.txt
// 建议 PAT 勾选 repo + workflow 权限（上传 .github/workflows 需要 workflow）。
//
// 工具：创建仓库 / 列出仓库 / 列目录 / 下载文件 / 批量上传（含 .github）/ 批量删除 /
//       列 workflows / 列运行记录 / 列构建产物 / 下载构建产物 / 建 Release / 上传附件 / 下载附件。

import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { join, basename, dirname } from 'node:path'
import { homedir } from 'node:os'
import { execFileSync } from 'node:child_process'

const API = 'https://api.github.com'
const UPLOAD_API = 'https://uploads.github.com'
const UA = 'dsh-github-lite/0.1.0'

const str = description => ({ type: 'string', description })
const int = (description, extra = {}) => ({ type: 'integer', description, ...extra })
const bool = description => ({ type: 'boolean', description })
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false })

function tokenPath() {
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  return join(home, 'github-lite', 'token.txt')
}

function readToken() {
  const fromEnv = process.env.DSH_GITHUB_TOKEN || process.env.GITHUB_TOKEN
  if (typeof fromEnv === 'string' && fromEnv.trim()) return fromEnv.trim()
  try { return readFileSync(tokenPath(), 'utf8').trim() } catch { return '' }
}

function encodePath(path) {
  return path.split('/').map(encodeURIComponent).join('/')
}

function walk(root, exclude) {
  const skip = exclude || ['.git']
  const out = []
  const stack = ['']
  while (stack.length > 0) {
    const rel = stack.pop()
    const abs = join(root, rel)
    for (const name of readdirSync(abs)) {
      if (skip.includes(name)) continue
      const childRel = rel ? rel + '/' + name : name
      const childAbs = join(root, childRel)
      const st = statSync(childAbs)
      if (st.isDirectory()) stack.push(childRel)
      else if (st.isFile()) out.push({ abs: childAbs, rel: childRel })
    }
  }
  return out
}

class GitHubAPI {
  constructor() { this._login = undefined }

  async request(method, path, opts) {
    const options = opts || {}
    const token = readToken()
    if (!token) throw new Error('未配置 GitHub Token：请把 PAT 写入 ' + tokenPath() + ' 或设置 DSH_GITHUB_TOKEN 环境变量')
    const body = options.body
    const res = await fetch(path.startsWith('http') ? path : API + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': UA,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'follow',
    })
    if (options.raw) return res
    const text = await res.text()
    let json = null
    try { json = text ? JSON.parse(text) : null } catch (e) {}
    if (!res.ok) {
      const message = (json && (json.message || json.error)) || text.slice(0, 300) || ('HTTP ' + res.status)
      const hints = []
      if (res.status === 401) hints.push('Token 无效或已过期')
      if (res.status === 403) hints.push('权限不足或触发限流')
      if (res.status === 404) hints.push('仓库/路径不存在，或 Token 无该仓库权限')
      if (res.status === 422) hints.push('参数被拒绝（上传 .github/workflows 需 workflow 权限；覆盖文件需带 sha）')
      throw new Error('GitHub API ' + res.status + ': ' + message + (hints.length ? '（' + hints.join('；') + '）' : ''))
    }
    return json
  }

  async login() {
    if (this._login !== undefined) return this._login
    const me = await this.request('GET', '/user')
    this._login = me.login
    return me.login
  }

  async defaultBranch(owner, repo) {
    const r = await this.request('GET', '/repos/' + owner + '/' + repo)
    return r.default_branch || 'main'
  }

  async createRepo(owner, name, opts) {
    const o = opts || {}
    const body = { name: name, description: o.description || '', private: !!o.privateRepo, auto_init: !!o.autoInit }
    const path = owner ? '/orgs/' + owner + '/repos' : '/user/repos'
    return this.request('POST', path, { body: body })
  }

  async listRepos(opts) {
    const o = opts || {}
    const q = new URLSearchParams({ per_page: String(o.perPage || 30), page: String(o.page || 1), sort: 'updated' })
    const path = o.owner ? '/orgs/' + o.owner + '/repos?' + q : '/user/repos?' + q
    return this.request('GET', path)
  }

  async listContents(owner, repo, path, ref) {
    const q = ref ? '?ref=' + encodeURIComponent(ref) : ''
    const p = path ? '/repos/' + owner + '/' + repo + '/contents/' + encodePath(path) + q : '/repos/' + owner + '/' + repo + '/contents' + q
    return this.request('GET', p)
  }

  async fileSha(owner, repo, path, ref) {
    try {
      const q = ref ? '?ref=' + encodeURIComponent(ref) : ''
      const r = await this.request('GET', '/repos/' + owner + '/' + repo + '/contents/' + encodePath(path) + q)
      return r && r.sha ? r.sha : null
    } catch (error) {
      if (/\b404\b/.test(error.message)) return null
      throw error
    }
  }

  async commitBatch(owner, repo, changes, opts) {
    const o = opts || {}
    if (!changes.length) throw new Error('没有可提交的变更')
    let baseSha = null
    let baseTree = null
    try {
      const ref = await this.request('GET', '/repos/' + owner + '/' + repo + '/git/ref/heads/' + encodeURIComponent(o.branch))
      baseSha = ref.object.sha
    } catch (error) {
      if (!/\b404\b/.test(error.message)) throw error
    }
    if (baseSha) {
      const c = await this.request('GET', '/repos/' + owner + '/' + repo + '/git/commits/' + baseSha)
      baseTree = c.tree.sha
    }
    if (o.overwrite === false && baseTree) {
      const existing = new Set()
      const t = await this.request('GET', '/repos/' + owner + '/' + repo + '/git/trees/' + baseTree + '?recursive=1')
      for (const e of t.tree || []) existing.add(e.path)
      for (const ch of changes) {
        if (ch.content !== null && existing.has(ch.path)) throw new Error('文件已存在（overwrite=false）：' + ch.path)
      }
    }
    const treeItems = []
    for (const ch of changes) {
      if (ch.content === null) {
        treeItems.push({ path: ch.path, mode: '100644', type: 'blob', sha: null })
      } else {
        const blob = await this.request('POST', '/repos/' + owner + '/' + repo + '/git/blobs', { body: { content: ch.content.toString('base64'), encoding: 'base64' } })
        treeItems.push({ path: ch.path, mode: '100644', type: 'blob', sha: blob.sha })
      }
    }
    const treeBody = { tree: treeItems }
    if (baseTree) treeBody.base_tree = baseTree
    const tree = await this.request('POST', '/repos/' + owner + '/' + repo + '/git/trees', { body: treeBody })
    const commitBody = { message: o.message, tree: tree.sha }
    if (baseSha) commitBody.parents = [baseSha]
    const commit = await this.request('POST', '/repos/' + owner + '/' + repo + '/git/commits', { body: commitBody })
    if (baseSha) {
      await this.request('PATCH', '/repos/' + owner + '/' + repo + '/git/refs/heads/' + encodeURIComponent(o.branch), { body: { sha: commit.sha, force: true } })
    } else {
      await this.request('POST', '/repos/' + owner + '/' + repo + '/git/refs', { body: { ref: 'refs/heads/' + o.branch, sha: commit.sha } })
    }
    return { sha: commit.sha, html_url: commit.html_url, files: changes.map(c => c.path) }
  }


  async downloadFile(owner, repo, path, destPath, ref) {
    const q = ref ? '?ref=' + encodeURIComponent(ref) : ''
    const r = await this.request('GET', '/repos/' + owner + '/' + repo + '/contents/' + encodePath(path) + q)
    if (Array.isArray(r)) throw new Error('这是目录，不是文件；请用 github_list_files')
    if (!r.content || r.encoding !== 'base64') throw new Error('该文件过大或不是文本/二进制内容，无法经 contents API 下载')
    const buf = Buffer.from(r.content, 'base64')
    mkdirSync(dirname(destPath), { recursive: true })
    writeFileSync(destPath, buf)
    return { path: r.path, size: buf.length, destPath: destPath }
  }

  async listWorkflows(owner, repo) {
    return this.request('GET', '/repos/' + owner + '/' + repo + '/actions/workflows?per_page=100')
  }

  async listRuns(owner, repo, opts) {
    const o = opts || {}
    const q = new URLSearchParams({ per_page: String(o.perPage || 20) })
    if (o.branch) q.set('branch', o.branch)
    if (o.status) q.set('status', o.status)
    const p = o.workflow
      ? '/repos/' + owner + '/' + repo + '/actions/workflows/' + encodeURIComponent(o.workflow) + '/runs?' + q
      : '/repos/' + owner + '/' + repo + '/actions/runs?' + q
    return this.request('GET', p)
  }

  async listArtifacts(owner, repo, opts) {
    const o = opts || {}
    const q = new URLSearchParams({ per_page: String(o.perPage || 100) })
    if (o.name) q.set('name', o.name)
    return this.request('GET', '/repos/' + owner + '/' + repo + '/actions/artifacts?' + q)
  }

  async downloadArtifact(owner, repo, artifactId, destDir) {
    const res = await this.request('GET', '/repos/' + owner + '/' + repo + '/actions/artifacts/' + artifactId + '/zip', { raw: true })
    if (!res.ok) throw new Error('下载产物失败 HTTP ' + res.status)
    mkdirSync(destDir, { recursive: true })
    const zipPath = join(destDir, 'artifact-' + artifactId + '.zip')
    writeFileSync(zipPath, Buffer.from(await res.arrayBuffer()))
    const outDir = join(destDir, 'artifact-' + artifactId)
    let extracted = false
    try {
      execFileSync('unzip', ['-o', zipPath, '-d', outDir], { stdio: 'ignore', timeout: 120000 })
      extracted = true
    } catch (error) {}
    return { zipPath: zipPath, outDir: extracted ? outDir : null, extracted: extracted }
  }

  async createRelease(owner, repo, opts) {
    const o = opts || {}
    if (!o.tag) throw new Error('tag 不能为空')
    const body = {
      tag_name: o.tag,
      ...(o.name ? { name: o.name } : {}),
      ...(o.body ? { body: o.body } : {}),
      ...(o.target ? { target_commitish: o.target } : {}),
      draft: !!o.draft,
      prerelease: !!o.prerelease,
    }
    return this.request('POST', '/repos/' + owner + '/' + repo + '/releases', { body: body })
  }

  async releaseByTag(owner, repo, tag) {
    return this.request('GET', '/repos/' + owner + '/' + repo + '/releases/tags/' + encodeURIComponent(tag))
  }

  async uploadReleaseAsset(owner, repo, opts) {
    const o = opts || {}
    if (!o.filePath) throw new Error('filePath 不能为空')
    const id = o.releaseId || (await this.releaseByTag(owner, repo, o.tag)).id
    const token = readToken()
    if (!token) throw new Error('未配置 GitHub Token')
    const data = readFileSync(o.filePath)
    const name = o.name || basename(o.filePath)
    const res = await fetch(UPLOAD_API + '/repos/' + owner + '/' + repo + '/releases/' + id + '/assets?name=' + encodeURIComponent(name), {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/octet-stream', 'User-Agent': UA },
      body: data,
    })
    const text = await res.text()
    let json = null
    try { json = text ? JSON.parse(text) : null } catch (e) {}
    if (!res.ok) throw new Error('上传附件失败 HTTP ' + res.status + ': ' + ((json && json.message) || text.slice(0, 200)))
    return json
  }

  async downloadReleaseAsset(owner, repo, opts) {
    const o = opts || {}
    const rel = await this.releaseByTag(owner, repo, o.tag)
    let asset = null
    if (o.assetId !== undefined) asset = (rel.assets || []).find(a => a.id === o.assetId)
    else if (o.assetName) asset = (rel.assets || []).find(a => a.name === o.assetName)
    else if ((rel.assets || []).length === 1) asset = rel.assets[0]
    if (!asset) throw new Error('找不到附件：' + (o.assetName || o.assetId))
    const token = readToken()
    const res = await fetch(asset.url, { headers: { Authorization: 'Bearer ' + token, Accept: 'application/octet-stream', 'User-Agent': UA } })
    if (!res.ok) throw new Error('下载附件失败 HTTP ' + res.status)
    mkdirSync(o.destDir, { recursive: true })
    const destPath = join(o.destDir, asset.name)
    writeFileSync(destPath, Buffer.from(await res.arrayBuffer()))
    return { name: asset.name, size: asset.size, destPath: destPath }
  }
}

function makeTool(name, description, parameters, run) {
  return {
    name: name,
    description: description,
    parameters: parameters,
    output: {
      schema: {
        type: 'object',
        properties: { content: { type: 'string' }, isError: { type: 'boolean' } },
        required: ['content', 'isError'],
        additionalProperties: false,
      },
      render: (_args, value) => [{ type: 'text', text: value.content }],
    },
    async execute(args) {
      try {
        const result = await run(args || {})
        return { content: JSON.stringify(result), isError: false }
      } catch (error) {
        return { content: JSON.stringify({ error: error.message }), isError: true }
      }
    },
  }
}

function createTools(api) {
  const repoArgs = () => ({ owner: str('GitHub 账号名，省略=已认证用户'), repo: str('仓库名') })
  return [
    makeTool('github_set_token', '配置 GitHub 个人访问令牌（PAT），并写入本地配置。当用户说“配置/设置我的 GitHub token 或 PAT”时调用：输入即验证，通过后保存。', obj({ token: str('GitHub PAT（classic，以 ghp_ 开头；需 repo + workflow 权限）') }, ['token']), async args => {
      const raw = (args.token || '').trim()
      if (!/^(ghp_|github_pat_)[A-Za-z0-9_]{10,}$/.test(raw)) throw new Error('token 格式不对：classic token 以 ghp_ 开头')
      const check = await fetch('https://api.github.com/user', { headers: { Authorization: 'Bearer ' + raw, 'User-Agent': UA } })
      if (!check.ok) throw new Error('token 校验失败 HTTP ' + check.status + '（可能过期或权限不足）')
      const me = await check.json()
      mkdirSync(dirname(tokenPath()), { recursive: true })
      writeFileSync(tokenPath(), raw + '\n', { mode: 0o600 })
      api._login = undefined
      return { ok: true, login: me.login, tokenPath: tokenPath() }
    }),
    makeTool('github_create_repository', '在当前账号（或指定组织）下创建一个新的 GitHub 仓库。默认私有=false。创建后可继续用 github_upload_files 上传代码。', obj({ name: str('仓库名'), description: str('仓库介绍，可省略'), private: bool('是否私有，默认 false'), owner: str('组织名；省略=个人账号'), auto_init: bool('是否自动创建初始提交，默认 false') }, ['name']), args => api.createRepo(args.owner, args.name, { description: args.description, privateRepo: args.private, autoInit: args.auto_init })),
    makeTool('github_list_repositories', '列出当前账号或指定组织可访问的仓库（按更新时间倒序）。', obj({ owner: str('组织名；省略=当前认证用户'), page: int('页码，从 1 开始', { minimum: 1 }), perPage: int('每页数量，1-100', { minimum: 1, maximum: 100 }) }), args => api.listRepos({ owner: args.owner, page: args.page || 1, perPage: args.perPage || 30 })),
    makeTool('github_list_files', '列出仓库某个目录下的文件与子目录（含 .github 等点目录）。返回 name/path/type/size/sha/download_url。', obj({ ...repoArgs(), path: str('仓库内路径，根目录省略'), ref: str('分支、标签或提交 SHA，省略=默认分支 HEAD') }, ['repo']), async args => api.listContents(args.owner || await api.login(), args.repo, args.path || '', args.ref)),
    makeTool('github_download_file', '把仓库中的某个文件下载到本机路径（destPath 为绝对路径，如 /sdcard/Download/x.bin）。', obj({ ...repoArgs(), path: str('仓库内文件路径，例如 src/index.js 或 .github/workflows/ci.yml'), destPath: str('本机保存的绝对路径'), ref: str('分支/标签/SHA，省略=默认分支') }, ['repo', 'path', 'destPath']), async args => api.downloadFile(args.owner || await api.login(), args.repo, args.path, args.destPath, args.ref)),
    makeTool('github_upload_files', '把本机文件或整个目录（递归，含 .github 文件夹）批量上传/覆盖到仓库。localPath 可为单个文件或目录；目录下相对路径自动映射到仓库。overwrite 默认 true（先取 sha 再覆盖）。上传 .github/workflows 需要 Token 具备 workflow 权限。大文件（>40MB）建议走 Release 附件。', obj({ ...repoArgs(), localPath: str('本机绝对路径：文件或目录，如 /sdcard/build/dist'), remoteDir: str('仓库内目标目录前缀，默认空=根目录'), branch: str('目标分支，默认仓库默认分支'), message: str('提交说明，默认自动生成'), overwrite: bool('已存在时是否覆盖，默认 true'), exclude: { type: 'array', items: { type: 'string' }, description: '要排除的文件/目录名，默认 [".git"]' } }, ['repo', 'localPath']), async args => {
      const owner = args.owner || await api.login()
      const branch = args.branch || await api.defaultBranch(owner, args.repo)
      const st = statSync(args.localPath)
      const files = st.isDirectory() ? walk(args.localPath, args.exclude || ['.git']) : [{ abs: args.localPath, rel: basename(args.localPath) }]
      if (files.length === 0) throw new Error('本地路径下没有可上传的文件')
      const changes = files.map(f => {
        const remote = (args.remoteDir ? args.remoteDir.replace(/^\/+|\/+$/g, '') + '/' : '') + f.rel
        return { path: remote, content: readFileSync(f.abs) }
      })
      const commit = await api.commitBatch(owner, args.repo, changes, { message: args.message || ('upload ' + changes.length + ' files'), branch: branch, overwrite: args.overwrite !== false })
      return { uploaded: changes.length, commit: commit.sha, html_url: commit.html_url, files: changes.map(c => c.path) }
    }),
    makeTool('github_delete_files', '批量删除仓库中的文件（需要先取 sha）。paths 为仓库内路径数组。', obj({ ...repoArgs(), paths: { type: 'array', items: { type: 'string' }, description: '要删除的仓库内文件路径' }, branch: str('目标分支，默认仓库默认分支'), message: str('提交说明，默认自动生成') }, ['repo', 'paths']), async args => {
      const owner = args.owner || await api.login()
      const branch = args.branch || await api.defaultBranch(owner, args.repo)
      const paths = (args.paths || []).filter(p => typeof p === 'string' && p.length > 0)
      if (paths.length === 0) throw new Error('paths 不能为空')
      const commit = await api.commitBatch(owner, args.repo, paths.map(p => ({ path: p, content: null })), { message: args.message || ('delete ' + paths.length + ' files'), branch: branch })
      return { deleted: paths.length, commit: commit.sha, html_url: commit.html_url, files: paths }
    }),
    makeTool('github_list_workflows', '列出仓库的 GitHub Actions workflows（名称、id、路径、状态）。', obj({ ...repoArgs() }, ['repo']), async args => api.listWorkflows(args.owner || await api.login(), args.repo)),
    makeTool('github_list_workflow_runs', '列出 workflow 运行记录（可指定 workflow、分支、状态），用于找到构建产物所属的运行。', obj({ ...repoArgs(), workflow: str('workflow 文件名或 id，如 build.yml；省略=全部'), branch: str('分支过滤'), status: str('状态过滤，如 success / failure / in_progress'), perPage: int('返回条数，1-100', { minimum: 1, maximum: 100 }) }, ['repo']), async args => api.listRuns(args.owner || await api.login(), args.repo, { workflow: args.workflow, branch: args.branch, status: args.status, perPage: args.perPage || 20 })),
    makeTool('github_list_artifacts', '列出仓库 Actions 的构建产物（artifact），含 id、名称、大小、是否过期、所属运行。先用它查 artifact_id，再用 github_download_artifact 下载。', obj({ ...repoArgs(), name: str('按产物名称过滤，可省略'), perPage: int('返回条数，1-100', { minimum: 1, maximum: 100 }) }, ['repo']), async args => api.listArtifacts(args.owner || await api.login(), args.repo, { name: args.name, perPage: args.perPage || 100 })),
    makeTool('github_download_artifact', '下载指定构建产物（artifact_id）到本机目录，并尝试自动解压 zip。destDir 为本机绝对路径。', obj({ ...repoArgs(), artifactId: int('artifact id（来自 github_list_artifacts）', { minimum: 1 }), destDir: str('本机解压/保存目录绝对路径，如 /sdcard/Download/artifact') }, ['repo', 'artifactId', 'destDir']), async args => api.downloadArtifact(args.owner || await api.login(), args.repo, args.artifactId, args.destDir)),
    makeTool('github_create_release', '为仓库创建 Release（标签不存在时自动创建）。用于发布构建产物。', obj({ ...repoArgs(), tag: str('版本标签，如 v1.0.0'), name: str('版本标题'), body: str('更新说明（Markdown）'), target: str('目标分支/提交，省略=默认分支'), draft: bool('是否草稿'), prerelease: bool('是否预发布') }, ['repo', 'tag']), async args => api.createRelease(args.owner || await api.login(), args.repo, { tag: args.tag, name: args.name, body: args.body, target: args.target, draft: args.draft, prerelease: args.prerelease })),
    makeTool('github_upload_release_asset', '把本机构建文件上传为 Release 附件。tag 或 releaseId 二选一。', obj({ ...repoArgs(), tag: str('Release 标签'), releaseId: int('Release id（与 tag 二选一）', { minimum: 1 }), filePath: str('本机文件绝对路径，如 /sdcard/build/app-release.apk'), name: str('附件名，省略=文件名') }, ['repo', 'filePath']), async args => api.uploadReleaseAsset(args.owner || await api.login(), args.repo, { tag: args.tag, releaseId: args.releaseId, filePath: args.filePath, name: args.name })),
    makeTool('github_download_release_asset', '下载 Release 附件到本机目录。assetName 或 assetId 指定附件；省略且只有一个附件时取它。', obj({ ...repoArgs(), tag: str('Release 标签'), assetName: str('附件名'), assetId: int('附件 id（与 assetName 二选一）', { minimum: 1 }), destDir: str('本机保存目录绝对路径') }, ['repo', 'tag', 'destDir']), async args => api.downloadReleaseAsset(args.owner || await api.login(), args.repo, { tag: args.tag, assetName: args.assetName, assetId: args.assetId, destDir: args.destDir })),
  ]
}

export const name = 'dsh-github-lite'

export function apply(ctx) {
  ctx.inject(['tools'], host => {
    const api = new GitHubAPI()
    for (const tool of createTools(api)) {
      host.effect(() => host.tools.register(tool))
    }
  })
}
