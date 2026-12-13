import fs from 'node:fs'
import path from 'node:path'
import { chromium, firefox } from 'playwright'
const { MockGitHub } = await import(process.env.SVELTIA_SOURCE + '/e2e/fixtures/github.js')
const origin = 'http://127.0.0.1:37802'
export async function host({
  file = '',
  content,
  legacy = false,
  browser = 'chrome',
  dark = false,
  width = 1440,
  height = 900,
  root = '../static',
} = {}) {
  const b = await (browser === 'firefox' ? firefox : chromium).launch({
    executablePath: { chrome: '/usr/bin/google-chrome', edge: process.env.EDGE }[browser],
  })
  const p = await b.newPage({
    viewport: { width, height },
    locale: 'zh-CN',
    colorScheme: dark ? 'dark' : 'light',
    serviceWorkers: 'block',
  })
  const git = new MockGitHub()
  git.owner = 'Levia808'
  git.repo = 'blog'
  git.commit({
    'data/cards.yaml': 'style: fullscreen',
    ...(file ? { ['content/posts/' + file + '.md']: content } : {}),
  })
  const errors = [],
    requests = []
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.log('ERROR', e.stack?.slice(0, 390))
  })
  p.on('console', (m) => {
    if (
      process.env.DEBUG_CMS &&
      !m.text().startsWith('Failed to load') &&
      (['warning', 'error'].includes(m.type()) || process.env.DEBUG_CMS)
    )
      console.log(m.text().slice(0, 300))
  })
  await p.context().route('**/*', async (r) => {
    const u = new URL(r.request().url())
    if (u.pathname === '/js/supabase.js')
      return r.fulfill({
        contentType: 'text/javascript',
        body: 'window.Admin={isAdmin:async()=>true};window.Auth={user:async()=>({id:"mock"})}',
      })
    if (u.pathname.includes('immutable@'))
      return r.fulfill({
        path: 'node_modules/immutable/dist/immutable.es.js',
        headers: { 'Access-Control-Allow-Origin': '*' },
      })
    if (u.pathname.endsWith('/zh-CN.json'))
      return r.fulfill({
        path: 'node_modules/@sveltia/cms/locales/zh-CN.json',
        headers: { 'Access-Control-Allow-Origin': '*' },
      })
    const pkg = u.pathname.split('/dist/')[1]
    let loc =
      u.origin === origin
        ? path.resolve(root, '.' + decodeURI(u.pathname).replace(/\/$/, '/index.html'))
        : u.pathname.includes('@sveltia/cms@5.7.5/dist/')
          ? path.resolve('node_modules/@sveltia/cms/dist', pkg)
          : ''
    if (
      loc &&
      (loc.startsWith(path.resolve(root) + '/') ||
        loc.startsWith(path.resolve('node_modules/@sveltia/cms/dist') + '/')) &&
      fs.existsSync(loc) &&
      fs.statSync(loc).isFile()
    ) {
      requests.push([u.pathname, fs.statSync(loc).size])
      return r.fulfill({ path: loc, headers: { 'Access-Control-Allow-Origin': '*' } })
    }
    if (process.env.DEBUG_CMS) console.log('blocked', u.origin, u.pathname.slice(0, 100))
    return r.abort()
  })
  await git.install(p)
  const url =
    origin +
    '/admin-cms/' +
    (legacy ? '?editor=classic' : '') +
    '#/collections/posts/' +
    (file ? 'entries/' + encodeURIComponent(file) : 'new')
  await p.goto(url, { waitUntil: 'domcontentloaded' })
  return { p, b, git, url, errors, requests }
}
