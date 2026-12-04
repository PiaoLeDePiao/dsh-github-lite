import { readFileSync } from 'node:fs'
const mod = await import('./index.js')
const tools = []
mod.apply({ inject: (_s, cb) => cb({ tools: { register: t => { tools.push(t); return () => {} } }, effect: fn => fn(), get: () => undefined, on: () => {} }) })
const upload = tools.find(t => t.name === 'github_upload_files')
const r = await upload.execute({
  owner: 'PiaoLeDePiao', repo: 'dsh-github-lite',
  localPath: '/data/user/0/io.github.jackwener.dsh/files/home/github-lite',
  message: 'chore: v0.2.0（单 commit 批量提交）同步 package.json 与 SKILL.md',
})
const p = JSON.parse(r.content)
console.log('UPLOAD:', r.isError ? 'FAIL ' + r.content.slice(0, 300) : 'OK commit=' + (p.commit || '').slice(0, 8) + ' files=' + (p.files || []).join(', '))
