import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { chromium, firefox, webkit } from 'playwright'

const origin = 'http://127.0.0.1:37802'
const repoRoot = 'Levia808/blog'
const sha = (value) => createHash('sha1').update(value).digest('hex')
const utf8 = (value) => Buffer.from(value, 'utf8')

export class MemoryGitHub {
  constructor() {
    this.files = new Map()
    this.blobs = new Map()
    this.trees = new Map()
    this.commits = new Map()
    this.received = []
    this.failReadback = false
    this.failRefAck = false
    this.commit({
      'data/cards.yaml': 'style: fullscreen\n',
      ...(this.file && { [this.file]: this.content }),
    })
  }
  commit(entries = {}) {
    for (const [file, content] of Object.entries(entries)) {
      const bytes = Buffer.isBuffer(content) ? content : utf8(content)
      const id = sha(`blob ${bytes.length}\0${bytes.toString('binary')}`)
      this.blobs.set(id, bytes)
      this.files.set(file, { path: file, type: 'blob', sha: id, size: bytes.length })
    }
    this.syncHead()
  }
  syncHead() {
    const snapshot = new Map(this.files)
    const treeSha = sha([...snapshot.values()].map((item) => item.path + item.sha).join(''))
    this.trees.set(treeSha, snapshot)
    const commitSha = sha(treeSha + ':' + Date.now() + ':' + Math.random())
    this.commits.set(commitSha, { tree: { sha: treeSha }, snapshot })
    this.head = { sha: commitSha, tree: snapshot }
  }
  treeFor(id) {
    if (id === 'main' || id === this.head.sha) return this.head.tree
    return this.trees.get(id) || this.commits.get(id)?.snapshot || this.head.tree
  }
  async request(route) {
    const req = route.request()
    const url = new URL(req.url())
    const pathname = url.pathname.replace(/^\/repos\/Levia808\/blog\/?/, '')
    const method = req.method()
    const json = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) })
    if (url.origin !== 'https://api.github.com') return false
    if (pathname === '/user' || pathname === 'user') return json({ id: 1234, login: 'Levia808' })
    if (pathname === 'repos/Levia808/blog' || pathname === '') return json({ permissions: { push: true } })

    const listTree = (tree) => ({ truncated: false, tree: [...tree.values()] })
    if (/^git\/trees\/(main|[0-9a-f]+)$/.test(pathname) && method === 'GET') {
      const id = pathname.split('/').pop()
      return json(listTree(this.treeFor(id)))
    }
    if (pathname === 'git/ref/heads/main' && method === 'GET')
      return json({ object: { sha: this.head.sha } })
    if (pathname === 'git/commits/' + this.head.sha && method === 'GET')
      return json({ tree: this.commits.get(this.head.sha).tree })
    const commitMatch = /^git\/commits\/([0-9a-f]+)$/.exec(pathname)
    if (commitMatch && method === 'GET') {
      const value = this.commits.get(commitMatch[1])
      return value ? json({ tree: value.tree }) : json({ message: 'Not Found' }, 404)
    }
    const blobMatch = /^git\/blobs\/([0-9a-f]+)$/.exec(pathname)
    if (blobMatch && method === 'GET') {
      if (this.failReadback && this.received.length) return json({ message: 'Mock post-commit readback failure' }, 503)
      const bytes = this.blobs.get(blobMatch[1])
      return bytes ? json({ sha: blobMatch[1], content: bytes.toString('base64'), encoding: 'base64' }) : json({ message: 'Not Found' }, 404)
    }
    if (pathname === 'git/blobs' && method === 'POST') {
      const body = req.postDataJSON()
      const bytes = Buffer.from(body.content, body.encoding === 'base64' ? 'base64' : 'utf8')
      const id = sha(`blob ${bytes.length}\0${bytes.toString('binary')}`)
      this.blobs.set(id, bytes)
      return json({ sha: id }, 201)
    }
    if (pathname === 'git/trees' && method === 'POST') {
      const body = req.postDataJSON()
      const next = new Map(this.treeFor(body.base_tree))
      for (const item of body.tree) {
        if (!item.sha) next.delete(item.path)
        else next.set(item.path, { path: item.path, type: 'blob', sha: item.sha, size: this.blobs.get(item.sha)?.length || 0 })
      }
      const id = sha([...next.values()].map((item) => item.path + item.sha).join(''))
      this.trees.set(id, next)
      return json({ sha: id }, 201)
    }
    if (pathname === 'git/commits' && method === 'POST') {
      const body = req.postDataJSON()
      const snapshot = new Map(this.treeFor(body.tree))
      const id = sha(body.message + body.tree + body.parents.join(':') + Date.now())
      this.commits.set(id, { tree: { sha: body.tree }, snapshot, message: body.message })
      return json({ sha: id }, 201)
    }
    if (pathname === 'git/refs/heads/main' && method === 'PATCH') {
      const body = req.postDataJSON()
      const next = this.commits.get(body.sha)
      if (!next) return json({ message: 'Unknown commit' }, 422)
      this.files = new Map(next.snapshot)
      this.head = { sha: body.sha, tree: this.files }
      this.received.push({ sha: body.sha, message: next.message })
      if (this.failRefAck) return route.abort()
      return json({ ref: 'refs/heads/main', object: { sha: body.sha } })
    }
    if (pathname.startsWith('contents/')) {
      const filePath = decodeURIComponent(pathname.slice('contents/'.length))
      if (method === 'GET' && this.files.has(filePath)) {
        const item = this.files.get(filePath)
        const bytes = this.blobs.get(item.sha)
        return json({ name: path.posix.basename(filePath), path: filePath, sha: item.sha, encoding: 'base64', content: bytes.toString('base64') })
      }
      if (method === 'GET' && filePath === 'content/posts') {
        return json([...this.files.values()].filter((item) => item.path.startsWith('content/posts/') && item.path.endsWith('.md')).map((item) => ({ name: path.posix.basename(item.path), path: item.path, sha: item.sha, download_url: 'https://raw.githubusercontent.com/' + repoRoot + '/main/' + item.path })))
      }
      if (method === 'PUT') {
        const body = req.postDataJSON()
        const existing = this.files.get(filePath)
        if (existing && existing.sha !== body.sha) return json({ message: 'sha does not match' }, 409)
        const bytes = Buffer.from(body.content, 'base64')
        this.commit({ [filePath]: bytes })
        this.received.push({ sha: this.head.sha, message: body.message })
        return json({ content: this.files.get(filePath) }, 201)
      }
    }
    return json({ message: `Unhandled mock GitHub request: ${method} ${pathname}` }, 404)
  }
  readFile(file) {
    const item = this.files.get(file)
    return item ? this.blobs.get(item.sha).toString('utf8') : null
  }
}

export async function host({
  file = '',
  content,
  legacy = false,
  browser = 'chrome',
  dark = false,
  width = 1440,
  height = 900,
  root = '../static',
  recordVideo, hasTouch=false, headed=false,
} = {}) {
  const git = new MemoryGitHub()
  git.file = file ? 'content/posts/' + file.replace(/\.md$/, '') + '.md' : null
  git.content = content
  if (git.file) git.commit({ [git.file]: content })
  const b = await (browser === 'webkit' ? webkit : browser === 'firefox' ? firefox : chromium).launch({
    headless:!headed,
    executablePath: browser === 'webkit' ? undefined : browser === 'firefox'
      ? process.env.FIREFOX
      : browser === 'edge'
        ? process.env.EDGE
        : '/usr/bin/google-chrome',
  })
  const p = await b.newPage({
    viewport: { width, height }, recordVideo, hasTouch,
    locale: 'zh-CN',
    colorScheme: dark ? 'dark' : 'light',
    serviceWorkers: 'block',
  })
  await p.addInitScript(() => localStorage.setItem('blog_gh_publish_token', 'local-test-only'))
  const errors = []
  const requests = []
  p.on('pageerror', (error) => {
    errors.push(error.message)
    console.log('ERROR', error.stack?.slice(0, 390))
  })
  p.on('console', (message) => {
    if (process.env.DEBUG_CMS && ['warning', 'error'].includes(message.type()))
      console.log(message.text().slice(0, 300))
  })
  await p.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin === 'https://api.github.com') {
      requests.push([url.pathname, route.request().method()])
      return git.request(route)
    }
    if (url.origin === 'https://raw.githubusercontent.com') {
      const file = decodeURIComponent(url.pathname.replace(/^\/Levia808\/blog\/main\//, ''))
      const text = git.readFile(file)
      return text === null ? route.fulfill({ status: 404, body: '' }) : route.fulfill({ body: text, contentType: 'text/plain' })
    }
    if (url.origin === origin && url.pathname === '/js/supabase.js')
      return route.fulfill({ contentType: 'text/javascript', body: 'window.Admin={isAdmin:async()=>true};window.Auth={user:async()=>({id:"mock-owner"}),onAuthChange:()=>()=>{},session:async()=>null}' })
    if (url.origin === origin) {
      const rootPath = path.resolve(root)
      let file = path.resolve(rootPath, '.' + decodeURI(url.pathname).replace(/\/$/, '/index.html'))
      if (!file.startsWith(rootPath + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile())
        return route.fulfill({ status: 404, body: 'Not found' })
      requests.push([url.pathname, 'GET',fs.statSync(file).size])
      return route.fulfill({ path: file })
    }
    return route.abort()
  })
  const hash = file ? '#edit=' + encodeURIComponent('content/posts/' + file.replace(/\.md$/, '') + '.md') : '#new'
  const url = origin + '/admin-cms/' + (legacy ? '?editor=classic' : '') + hash
  await p.goto(url, { waitUntil: 'domcontentloaded' })
  return { p, b, git, url, errors, requests }
}
