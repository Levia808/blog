// Run against a local Hugo server only. No login or requests to external services.
const { chromium } = require(require.resolve('playwright', { paths: [__dirname + '/../writing', __dirname] }))
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const base = 'http://127.0.0.1:' + Number(process.env.ADMIN_PORT || 1450)
const root = path.join(__dirname, '..')
const report = process.env.REPORT

// Synthetic times and titles never enter the shipped admin scripts.
function sampleCommits() {
  const titles = ['调整文章封面与摘要', '更新专辑资料', '优化播放器布局', '整理影视收藏']
  return Array.from({ length: 100 }, (_, i) => ({
    sha: Math.imul(0x236d172b, i + 1)
      .toString(16)
      .replace('-', 'a')
      .padEnd(40, '0'),
    commit: {
      message: titles[i % 4],
      committer: {
        date: new Date(
          Date.UTC(2026, 11, 25, 10) - (i * 218 + Math.floor(i * i * 1.71)) * 60000,
        ).toISOString(),
      },
    },
  }))
}
async function fixture(browser, width = 1440, mode = 'light', access = 'admin') {
  const mobile = width <= 820
  const page = await browser.newPage({
    viewport: { width, height: mobile ? 844 : 900 },
    hasTouch: mobile,
    isMobile: mobile,
    reducedMotion: mobile ? 'reduce' : 'no-preference',
    colorScheme: mode === 'default' ? 'light' : mode,
    serviceWorkers: 'block',
  })
  if (mode !== 'default')
    await page.addInitScript((theme) => localStorage.setItem('blog.admin.theme', theme), mode)
  page.setDefaultTimeout(5500)
  const calls = [],
    writes = [],
    errors = []
  const state = { badFile: 0, conflict: false }
  const article = (i) =>
    '---\ntitle: ' +
    ['建立自己的影像档案', '一周的阅读与记录', '一场关于冬天的放映', '写作和生活之间', '博客更新日志'][i] +
    (i === 4 ? '\ntags: [摄影, 影像]' : '') +
    '\ndate: 2026-12-1' +
    i +
    '\ndraft: ' +
    (i === 3 || i === 1) +
    '\narchived: ' +
    (i === 2) +
    '\n---\n正文示例\ndraft: false\n'
  const files = new Map(
    Array.from({ length: 5 }, (_, i) => [
      'content/posts/blog-' + i + '.md',
      { sha: 'sample' + i, text: article(i) },
    ]),
  )
  for (const f of [
    'site.yaml',
    'scenes.yaml',
    'cards.yaml',
    'welcome.yaml',
    'player.yaml',
    'perception.json',
    'perception-films.json',
  ])
    files.set('data/' + f, {
      sha: 'sample-version',
      text: fs.readFileSync(path.join(root, 'data', f), 'utf8'),
    })
  files.set('static/moments-archive/index.html', {
    sha: 'snapshot',
    text: fs.readFileSync(path.join(root, 'static/moments-archive/index.html'), 'utf8'),
  })
  page.on('pageerror', (error) => errors.push(error.stack || error.message))
  await page.route('**/*', (r) => {
    const req = r.request(),
      url = new URL(req.url()),
      p = decodeURIComponent(url.pathname)
    if (url.origin === base && req.method() === 'GET') return r.continue()
    if (url.hostname === 'l3via.cc.cd' && p === '/admin-cms/')
      return r.fulfill({ body: "const BLOG_BUILD_VERSION = '" + (state.build || 'b').repeat(40) + "';" })
    if (url.hostname === 'media.test' && req.method() === 'HEAD')
      return r.fulfill({ status: state.playable ? 200 : 503, contentType: 'audio/ogg', body: '' })
    if (url.hostname !== 'api.github.com') return r.abort()
    calls.push(p)
    const f = p.split('/contents/')[1],
      entry = files.get(f)
    if (req.method() === 'PUT' || req.method() === 'DELETE') {
      const data = req.postDataJSON()
      writes.push({ f, ...data })
      if (state.conflict || data.sha !== entry?.sha)
        return r.fulfill({ status: 409, json: { message: '模拟冲突' } })
      if (req.method() === 'DELETE') files.delete(f)
      else files.set(f, { text: Buffer.from(data.content, 'base64').toString(), sha: 'new-' + writes.length })
      return r.fulfill({
        json: { content: { sha: 'new-' + writes.length }, commit: { sha: 'a'.repeat(40) } },
      })
    }
    if (req.method() !== 'GET') return r.abort()
    if (access === 'invalid' && p === '/user') return r.fulfill({ status: 401, json: { message: 'Invalid' } })
    if (p.endsWith('/deploy.yml/runs'))
      return r.fulfill({
        json: {
          workflow_runs: [
            {
              id: 37,
              status: 'completed',
              conclusion: 'success',
              head_sha: 'a'.repeat(40),
              updated_at: '2026-12-20T18:00:00Z',
            },
          ],
        },
      })
    if (p.endsWith('/commits')) return r.fulfill({ json: sampleCommits() })
    if (p === '/user') return r.fulfill({ json: { id: 1, login: 'example' } })
    if (p === '/repos/Levia808/blog') return r.fulfill({ json: { permissions: { push: true } } })
    const posts = [...files]
      .filter(([key]) => key.startsWith('content/'))
      .map(([key, { sha }]) => ({ type: 'blob', name: path.basename(key), sha, path: key }))
    if (p.endsWith('/git/trees/main')) return r.fulfill({ json: { tree: posts } })
    if (p.includes('/git/blobs/')) {
      const item = posts.find((x) => x.sha === p.split('/').pop())
      return r.fulfill({ json: { content: Buffer.from(files.get(item.path).text).toString('base64') } })
    }
    if (state.mediaError && f === 'assets/images') return r.fulfill({ status: 503, body: 'offline' })
    if (f === 'content/posts') return r.fulfill({ json: posts })
    if ((state.badFile && f?.endsWith('.md')) || (f === state.badConfig && f))
      return r.fulfill({ status: state.badFile || 503, body: 'temporary error' })
    if (f === 'data/published_music/demo.json' && !entry)
      return r.fulfill({ status: 404, json: { message: 'missing' } })
    if (entry)
      return r.fulfill({
        json: { sha: entry.sha, encoding: 'base64', content: Buffer.from(entry.text).toString('base64') },
      })
    return r.fulfill({ json: [] })
  })
  await page.route('**/vendor/pinned/supabase-*.js', (r) =>
    r.fulfill({
      contentType: 'text/javascript',
      body:
        '(' +
        function (access) {
          if (['admin', 'collaborator', 'invalid'].includes(access))
            localStorage.setItem('blog_gh_publish_token', 'local-sample')
          const admin = {
            id: 'sample',
            username: 'editor',
            display_name: '编辑',
            email: 'editor@example.org',
            role: 'superadmin',
            account_status: 'active',
          }
          const user = access === 'guest' || access === 'collaborator' ? null : admin
          const users = [
            admin,
            ...Array.from({ length: 22 }, (_, i) => ({
              ...admin,
              id: 'user' + i,
              username: 'reader' + i,
              display_name: '读者 ' + i,
              email: 'reader' + i + '@example.org',
              role: 'user',
            })),
          ]
          const comments = users.map((u, i) => ({
            ...u,
            content:
              i === 0 ? '这篇文章在更新后还能看到原来的内容吗？'.repeat(10) : '谢谢分享，很喜欢这里的排版。',
            post_path: '/posts/blog-4/',
            moderation_status: i < 3 ? 'pending' : 'approved',
            created_at: '2026-12-10T10:10:00Z',
          }))
          window.rpcCalls = []
          window.changes = []
          window.uploads = []
          const created_at = '2026-12-10T10:10:00Z'
          const tables = (window.studioFixtures = {
            moments: [
              {
                id: 'm1',
                updated_at: created_at,
                created_at,
                content: '城市街角的冬天',
                profiles: admin,
                location: { name: '杭州' },
                visibility: 'public',
                media: [],
                moment_likes: [{ count: 3 }],
                moment_comments: [{ count: 1 }],
              },
              {
                id: 'm2',
                updated_at: created_at,
                created_at,
                content: '一段散步的记录',
                profiles: users[1],
                visibility: 'whitelist',
                visible_to: ['user0'],
                media: [],
              },
            ],
            blog_sticky_notes: [
              {
                id: 'b1',
                updated_at: created_at,
                page_path: '/about/#hill-scene',
                anchor_key: 'id:main',
                message: '看山，听风',
                signature: '编辑',
              },
            ],
            moment_comments: [
              {
                id: 'c1',
                moment_id: 'm1',
                profiles: users[1],
                created_at,
                content: '喜欢这一张',
                moments: { content: '城市街角的冬天' },
              },
            ],
            moment_reports: [
              {
                id: 'r1',
                moment_id: 'm1',
                reply_id: 'c1',
                reason: '重复回复',
                created_at,
                moments: { content: '城市街角的冬天' },
                moment_comments: { content: '喜欢这一张' },
              },
            ],
            moment_hidden: [],
          })
          window.failRegistration = true
          window.supabase = {
            createClient: () => ({
              auth: {
                getUser: async () => {
                  await window.testLoginGate
                  return { data: { user } }
                },
                getSession: async () => ({ data: { session: user ? { user } : null } }),
                onAuthStateChange: () => ({ data: {} }),
              },
              storage: {
                from: () => ({
                  getPublicUrl: (path) => ({ data: { publicUrl: 'https://media.test/' + path } }),
                  upload: async (path) => {
                    uploads.push(path)
                    return uploads.indexOf(path) === uploads.length - 1 ? {} : { error: { status: 409 } }
                  },
                }),
              },
              functions: {
                invoke: async (name, { body }) => {
                  changes.push(body)
                  return { data: { profile: { display_name: body.display_name } } }
                },
              },
              from: (table) => {
                if (tables[table]) {
                  let data = tables[table],
                    patch
                  return {
                    select() {
                      return this
                    },
                    order() {
                      return this
                    },
                    get data() {
                      return data
                    },
                    is(key) {
                      return { count: data.filter((r) => !r[key]).length }
                    },
                    eq(key, value) {
                      data = data.filter((r) => r[key] === value)
                      return this
                    },
                    update(values) {
                      patch = values
                      return this
                    },
                    delete() {
                      patch = null
                      return this
                    },
                    range(a, b) {
                      return { data: structuredClone(data.slice(a, b + 1)) }
                    },
                    single() {
                      if (!data.length) return { error: { message: '版本已变化' } }
                      if (patch) Object.assign(data[0], patch)
                      else tables[table] = tables[table].filter((r) => r !== data[0])
                      changes.push([table, patch])
                      return { data: { id: data[0].id } }
                    },
                  }
                }
                const ob = {
                  select: () => ob,
                  eq: () => ob,
                  order: () => ob,
                  data:
                    table === 'music_library'
                      ? [
                          {
                            id: 'demo',
                            title: '清晨练习',
                            artist: '示例作者',
                            album: '片段',
                            file_name: 'sample.ogg',
                            file_size: 3600000,
                            duration: 210,
                            storage_path: window.samplePath || 'sample.ogg',
                            audio_url: 'https://media.test/sample.ogg',
                          },
                        ]
                      : [],
                }
                return ob
              },
              rpc(method, arg) {
                rpcCalls.push(method)
                if (method === 'moderate_moment') {
                  const id = arg.p_reply || arg.p_moment
                  if (arg.p_action === 'hide') tables.moment_hidden.push({ target_id: id })
                  if (arg.p_action === 'restore')
                    tables.moment_hidden = tables.moment_hidden.filter((o) => o.target_id !== id)
                  for (const r of tables.moment_reports)
                    if ((r.reply_id || r.moment_id) === id && !r.outcome) r.outcome = arg.p_action
                  return { error: null }
                }
                if (method === 'admin_dashboard_stats' && window.statsError)
                  return { error: new Error('统计服务不可用') }
                if (
                  method === 'register_blog_public_media' &&
                  arg.p_file_name === 'two.mp4' &&
                  window.failRegistration
                ) {
                  window.failRegistration = false
                  return { error: new Error('目录暂时不可用') }
                }
                if (method === 'admin_list_media')
                  return {
                    data: [
                      {
                        id: 'media1',
                        storage_bucket: 'blog-uploads',
                        file_name: '文章封面.jpeg',
                        public_url: '/media/posts/post-7d858953-0106-47f9-976e-0acc9f96418c.jpeg',
                        mime_type: 'image/jpeg',
                        size_bytes: 188800,
                      },
                    ],
                  }
                if (method === 'moderate_comment' && window.failModeration)
                  return { error: new Error('操作未完成') }
                if (method === 'moderate_comment')
                  comments.find((c) => c.id === arg.p_comment_id).moderation_status = arg.p_status
                if (method === 'admin_list_users' || method === 'admin_list_comments') {
                  let rows =
                    method === 'admin_list_users'
                      ? users
                      : comments.filter((c) => !arg.p_status || c.moderation_status === arg.p_status)
                  return {
                    get data() {
                      return rows
                    },
                    order() {
                      return this
                    },
                    or(expr) {
                      const term = expr.split('%')[1]
                      rows = rows.filter((row) => JSON.stringify(row).includes(term))
                      return this
                    },
                    range(a, b) {
                      return { data: rows.slice(a, b + 1) }
                    },
                  }
                }
                return {
                  data:
                    {
                      get_my_profile: [admin],
                      admin_dashboard_stats: {
                        open_reports: 0,
                        total_users: users.length,
                        total_comments: comments.length,
                        pending_comments: comments.filter((c) => c.moderation_status === 'pending').length,
                      },
                    }[method] || [],
                }
              },
            }),
          }
        }.toString() +
        ')(' +
        JSON.stringify(access) +
        ')',
    }),
  )
  const shot = async (name) => {
    if (report) await page.screenshot({ path: path.join(report, width + '-' + mode + '-' + name + '.png') })
  }
  const go = async (name) => {
    if (mobile) {
      await page.tap('#adminDrawerToggle')
      await page.tap('#adminDrawer [data-admin-section="' + name + '"]')
    } else {
      await page.locator('.admin-nav [data-admin-section="' + name + '"]').click()
    }
    await page.waitForSelector('[data-admin-panel="' + name + '"]:visible')
    await page.waitForTimeout(300)
  }
  await page.goto(base + '/admin/')
  return { page, go, calls, writes, errors, files, state, shot }
}
module.exports = { fixture }

async function recoverFilmModule(browser) {
  const { page, go, errors, writes } = await fixture(browser)
  await page.waitForSelector('.heat-cells')
  const urls = []
  await page.route('**/js/perception-films-admin*.js*', route => {
    urls.push(new URL(route.request().url()))
    return urls.length === 1 ? route.fulfill({ status: 404 }) : route.fallback()
  })
  await go('perception-films')
  await page.waitForSelector('[data-film-retry]')
  assert.doesNotMatch(await page.innerText('#filmAdminError'), /https?:|dynamically imported/)
  assert.equal(new URL(await page.getAttribute('[data-film-latest]', 'href')).origin, base)
  await page.click('[data-film-retry]')
  await page.waitForSelector('.fm-row strong')
  assert.equal(urls.length, 2)
  assert.equal(urls[1].origin, base)
  assert(urls[1].searchParams.has('retry'))
  assert(await page.isHidden('[data-film-recovery]'))
  await page.click('[data-film-new]')
  await page.waitForSelector('[data-query]')
  await page.goBack()
  await page.waitForSelector('#filmAdminQuery:visible')
  await page.goForward()
  await page.waitForSelector('[data-query]')
  await page.click('[data-film-back]')
  await page.locator('.fm-row button').first().click()
  await page.waitForSelector('#filmAdminEditor:visible')
  assert.deepEqual(errors, [])
  assert.deepEqual(writes, [])
  await page.close()
  console.log('OK local module retry after 404, browser navigation and film editor')
}

async function run(browser) {
  const { page: p, calls, files, state, go, writes, errors } = await fixture(browser)
  const text = (sel) => p.locator(sel).textContent()
  const waitText = (sel, part) => p.locator(sel).filter({ hasText: part }).waitFor({ state: 'attached' })
  const done = () => p.waitForSelector('#adminRefreshBtn:enabled')
  await waitText('#adminPostCount', '5')
  await done()
  assert.equal(await text('#adminUserCount'), '23')
  assert.equal(await text('#adminCommentCount'), '23')
  assert.equal(await text('#adminPendingCommentCount'), '3')
  assert.equal(await p.evaluate(() => rpcCalls.some((n) => /admin_list_(users|comments)/.test(n))), false)
  await p.click('#adminRefreshBtn')
  await done()
  assert.equal(calls.filter((v) => v.endsWith('content/posts')).length, 2)
  assert.equal(calls.filter((v) => v.endsWith('.md')).length, 5)
  await p.evaluate(() => (window.statsError = true))
  await p.click('#adminRefreshBtn')
  await waitText('#dashboardSyncHint', '未更新')
  await waitText('#adminError', '统计服务不可用')
  await p.evaluate(() => (window.statsError = false))
  const count = calls.filter((v) => v.endsWith('content/posts')).length
  await p.click('#retrySources')
  await waitText('#dashboardSyncHint', '同步于')
  assert.equal(calls.filter((v) => v.endsWith('content/posts')).length, count)
  await p.click('[data-recent=draft]')
  assert.equal(await p.locator('#adminPostTable tr').count(), 2)
  await p.click('[data-recent=all]')
  assert.equal(await p.locator('.heat-cells span').count(), 84)
  await p.click('.desk-activity [aria-pressed=false]')
  await p.keyboard.press('Control+k')
  await p.fill('#deskSearch input', '博客更新')
  await p.waitForSelector('#deskResults a[href*="edit="]')
  await p.keyboard.press('Escape')
  await p.keyboard.press('Escape')
  console.log('OK initial counts, lazy lists, cache, partial errors, activity, filters, quick search')
  await go('posts')
  await p.fill('#postQuery', '正文示例')
  await p.selectOption('#postOrder', 'asc')
  const file = 'content/posts/blog-4.md',
    original = files.get(file).text
  const row = '#adminPublishTable [data-post="blog-4.md"]'
  await p.click(row + ' a.admin-row-action')
  await p.waitForSelector('.wa-title', { timeout: 10000 })
  assert.equal(new URL(p.url()).hash, '#edit=' + encodeURIComponent(file))
  assert.equal(await p.inputValue('.wa-title'), '博客更新日志')
  await p.click('[aria-label="返回文章列表"]')
  await p.click('.wl-head a')
  await p.waitForSelector(row)
  assert.equal(await p.inputValue('#postQuery'), '正文示例')
  assert.equal(await p.inputValue('#postOrder'), 'asc')
  await p.fill('#postQuery', '')
  console.log('OK open exact article in writer and restore admin filter and order')
  const archive = async () => {
    await p.click(row + ' summary')
    await p.click(row + ' [data-op=archive]')
    await p.click('.work-confirm [value=ok]')
  }
  for (const code of [503, 404]) {
    state.badFile = code
    await archive()
    await waitText('#adminError', String(code))
    assert.equal(writes.length, 0)
  }
  state.badFile = 0
  files.get(file).text = 'missing front matter'
  await archive()
  await waitText('#adminError', '文章头部')
  assert.equal(writes.length, 0)
  files.get(file).text = original
  state.conflict = true
  await archive()
  await waitText('#adminError', '模拟冲突')
  assert.equal(writes.length, 1)
  assert.equal(files.get(file).text, original)
  state.conflict = false
  await archive()
  await waitText(row + ' .post-state', '仅链接')
  assert.equal(files.get(file).text, original.replace('archived: false', 'archived: true'))
  await p.evaluate(() => (location.hash = 'archive'))
  await p.waitForSelector('#ghArchiveNote:visible')
  assert.equal(await p.locator('#adminPublishTable tr').count(), 2)
  await go('dashboard')
  await p.click('#checkBuild')
  await waitText('#publishState', '尚未确认')
  assert.equal(await p.getAttribute('#delivery', 'data-phase'), 'submitted')
  state.build = 'a'
  await p.click('#checkBuild')
  await waitText('#publishState', '已上线')
  assert.equal(await p.getAttribute('#delivery', 'data-phase'), 'live')
  console.log('OK 503/404/missing YAML no write, 409 conflict, archive, legacy route, exact build check')
  state.badConfig = 'data/welcome.yaml'
  await go('settings')
  await waitText('#cfgStatus', '读取失败')
  assert(await p.isDisabled('#cfgSaveBtn'))
  state.badConfig = null
  await p.click('#cfgReloadBtn')
  await waitText('#cfgStatus', '一致')
  assert.equal(await p.inputValue('#cfgTypeSpeed'), '50')
  assert.equal(await p.inputValue('#cfgDeleteSpeed'), '50')
  assert.equal(await p.inputValue('#cfgTypewriterText'), '行至水穷处，坐看云起时。')
  assert(await p.isDisabled('#cfgSaveBtn'))
  const before = files.get('data/welcome.yaml').text
  await p.click('details:has(#cfgTypewriterText) summary')
  await p.fill('#cfgTypewriterText', '山水，无声。')
  state.conflict = true
  await p.click('#cfgSaveBtn')
  await waitText('#cfgStatus', '保留')
  assert.equal(await p.inputValue('#cfgTypewriterText'), '山水，无声。')
  assert.equal(files.get('data/welcome.yaml').text, before)
  state.conflict = false
  await p.click('#cfgSaveBtn')
  await waitText('#cfgStatus', '已提交')
  assert.equal(
    files.get('data/welcome.yaml').text,
    before.replace('行至水穷处，坐看云起时。', '山水，无声。'),
  )
  assert(await p.isDisabled('#cfgSaveBtn'))
  await go('player')
  await waitText('#playerStatus', '一致')
  assert(await p.isDisabled('#playerCfgSaveBtn'))
  const enabled = p.locator('#playerEnabled[role=switch]')
  const initialEnabled = await enabled.isChecked()
  const currentSide = await p.locator('#playerSide input:checked').inputValue()
  const nextSide = currentSide === 'left' ? 'right' : 'left'
  await p.check('#playerSide input[value=' + nextSide + ']')
  assert(await p.isEnabled('#playerCfgSaveBtn'))
  await enabled.press('Space')
  assert.equal(await enabled.isChecked(), !initialEnabled)
  await p.click('#playerCfgSaveBtn')
  await waitText('#playerStatus', '已提交')
  assert.equal(writes.at(-1).f, 'data/player.yaml')
  assert(files.get('data/player.yaml').text.includes('enabled: ' + !initialEnabled))
  await p.click('#playerCfgReloadBtn')
  await waitText('#playerStatus', '一致')
  assert.equal(await enabled.isChecked(), !initialEnabled)
  assert.equal(await p.locator('#playerSide input:checked').inputValue(), nextSide)
  console.log('OK untouched forms, UTF-8, settings load failure, conflict, minimal save, player')
  await go('users')
  const edit = '[data-user-edit="user0"]'
  await p.click(edit)
  assert.equal(await p.inputValue('#ueName'), '读者 0')
  await p.click('#ueSubmit')
  await p.waitForSelector('#ueName', { state: 'detached' })
  assert.equal(await p.evaluate(() => changes.length), 0)
  await p.click(edit)
  await p.fill('#ueName', '')
  await p.click('#ueSubmit')
  await p.waitForSelector('.work-confirm')
  await p.keyboard.press('Escape')
  await p.waitForSelector('.work-confirm', { state: 'detached' })
  await p.keyboard.press('Escape')
  const discard = '.work-confirm[open][data-danger]'
  await p.waitForSelector(discard)
  assert(await p.evaluate(() => document.activeElement.value === 'cancel'))
  await p.click(discard + ' [value=cancel]')
  await p.waitForSelector('.blog-dialog', { state: 'detached' })
  assert.equal(await p.inputValue('#ueName'), '')
  await p.click('.mv-cancel')
  await p.click(discard + ' [value=ok]')
  await p.waitForSelector('#ueName', { state: 'detached' })
  assert.equal(await p.evaluate(() => changes.length), 0)
  const role = '[data-user-menu="role"][data-user-id="user0"]'
  await p.click(role)
  assert.equal(await p.getAttribute(role, 'aria-expanded'), 'true')
  await p.keyboard.press('ArrowDown')
  assert(await p.evaluate(() => document.activeElement.matches('.apm-item:not(.is-active)')))
  await p.keyboard.press('Escape')
  assert(await p.locator(role).evaluate((el) => document.activeElement === el))
  await p.click(role)
  await p.click('.apm-item[data-user-value=admin]')
  await p.click('.work-confirm [value=cancel]')
  await p.waitForSelector('.work-confirm', { state: 'detached' })
  assert(await p.locator(role).evaluate((el) => document.activeElement === el))
  assert.equal(await p.evaluate(() => rpcCalls.includes('superadmin_update_role')), false)
  await p.click('#userPager button:last-child')
  await waitText('#userPager', '第 2 页')
  assert.equal(await p.locator('#adminUserTable tr').count(), 3)
  await p.fill('#userQuery', 'reader10')
  await p.waitForSelector('[data-user-edit="user10"]')
  assert.equal(await p.locator('#adminUserTable tr').count(), 1)
  await go('comments')
  await p.click('.review-item summary')
  assert.equal(await p.locator('.review-item details[open]').count(), 1)
  await p.evaluate(() => (window.failModeration = true))
  await p.click('[data-comment-action=approved]')
  await waitText('#adminCommentError', '审核失败')
  assert.equal(await text('#adminPendingCommentCount'), '3')
  await p.evaluate(() => (window.failModeration = false))
  await p.click('[data-comment-action=approved]')
  await waitText('#adminPendingCommentCount', '2')
  assert.equal(await p.locator('.review-item').count(), 2)
  console.log(
    'OK original user value, unchanged save, clearing/role cancellation, search, paging and moderation',
  )
  state.mediaError = true
  await go('media')
  await waitText('#adminMediaError', 'GitHub')
  await waitText('#adminMediaGrid', '文章封面.jpeg')
  await p.click('[data-views=adminMediaGrid] [data-view=list]')
  await p.waitForSelector('#adminMediaGrid[data-view=list]')
  assert(await p.isVisible('[data-views=adminMediaGrid] [data-view=list][aria-pressed=true]'))
  await p.click('[data-views=adminMediaGrid] [data-view=grid]')
  await p.waitForSelector('#adminMediaGrid[data-view=grid]')
  state.mediaError = false
  await p.setInputFiles(
    '#adminMediaInput',
    ['one.mp4', 'two.mp4'].map((name) => ({ name, mimeType: 'video/mp4', buffer: Buffer.from('test') })),
  )
  await waitText('#mediaFailures', 'two.mp4')
  await p.click('#retryMedia')
  await p.waitForSelector('#adminMediaUpload:enabled')
  const uploaded = await p.evaluate(() => uploads)
  assert.equal(uploaded.length, 3)
  assert.notEqual(uploaded[0], uploaded[1])
  assert.equal(uploaded[1], uploaded[2])
  assert.equal(await p.isHidden('#mediaRetry'), true)
  await go('music')
  await waitText('#adminMusicLibrary', '清晨练习')
  await p.fill('#adminMusicSearch', '其他')
  await waitText('#adminMusicLibrary', '没有匹配')
  await p.fill('#adminMusicSearch', '')
  await p.locator('[data-music-action=edit]').first().click()
  await p.fill('#adminMusicEditTitle', '本机修改')
  await p.click('#adminMusicCancel')
  await p.click(discard + ' [value=cancel]')
  await p.waitForSelector('.blog-dialog', { state: 'detached' })
  assert.equal(await p.inputValue('#adminMusicEditTitle'), '本机修改')
  await p.fill('#adminMusicEditTitle', '清晨练习')
  // The confirmation applies only to the publication the administrator saw.
  const musicWrites = writes.length
  await p.click('#adminMusicDelete')
  await p.waitForSelector(discard)
  files.set('data/published_music/demo.json', { sha: 'concurrent', text: '{}' })
  await p.click(discard + ' [value=ok]')
  await waitText('#adminMusicEditMessage', '歌单已变化')
  await p.click('#adminMusicDelete')
  await p.waitForSelector('[role=alertdialog][open]:not([data-danger])')
  files.delete('data/published_music/demo.json')
  await p.click('[role=alertdialog][open] [value=ok]')
  await p.waitForSelector('.blog-dialog', { state: 'detached' })
  await p.waitForSelector('#adminMusicPublish[role=switch]:not(:checked):enabled')
  assert.match(await p.textContent('#adminMusicEditMessage'), /歌单已变化/)
  assert.equal(writes.length, musicWrites)
  await p.keyboard.press('Escape')
  await p.waitForSelector('#adminMusicEditor[open]', { state: 'hidden' })
  const sample = Buffer.from('OggS-test')
  const samplePath =
    'sample/sha256-' + require('node:crypto').createHash('sha256').update(sample).digest('hex') + '.ogg'
  await p.evaluate((value) => (window.samplePath = value), samplePath)
  await p.setInputFiles('#adminMusicInput', { name: 'sample.ogg', mimeType: 'audio/ogg', buffer: sample })
  await p.waitForSelector('.retry-publication')
  const beforeRetry = writes.length
  state.playable = true
  await p.click('.retry-publication')
  await waitText('.music-upload-status', '已提交加入播放器')
  assert.equal(writes.length, beforeRetry + 1)
  assert.equal(writes.at(-1).f, 'data/published_music/demo.json')
  console.log('OK partial media, idempotent retry, music search, retry publication without upload')
  assert.deepEqual(errors, [])
  await p.close()
}
async function permissions(browser) {
  for (const access of ['guest', 'collaborator', 'unlinked', 'invalid']) {
    const { page, go, writes, errors } = await fixture(browser, 390, 'light', access)
    if (access === 'guest' || access === 'collaborator') {
      await page.waitForSelector(access === 'guest' ? '#adminUnauthorized' : '#repositoryMediaPanel')
      assert(await page.isHidden('.work-meta'))
      assert(await page.isHidden('#serverLibrary'))
      assert(await page.isHidden('#adminMediaUpload'))
      assert(!(await page.evaluate(() => rpcCalls.includes('admin_dashboard_stats'))))
    } else {
      await page.waitForSelector('#adminRefreshBtn:enabled')
      await page
        .locator('#dashboardGhStatus')
        .filter({ hasText: access === 'invalid' ? '待验证' : '连接 GitHub' })
        .waitFor()
      assert.equal(await page.textContent('#adminPostCount'), '—')
      if (access === 'unlinked') {
        assert.equal(await page.locator('.desk-placeholder').count(), 1)
        assert(await page.isHidden('#recentPosts'))
        assert(await page.isHidden('.desk-draft'))
        await go('settings')
        assert(await page.isDisabled('#cfgSaveBtn'))
      }
    }
    assert.deepEqual(errors, [])
    assert.deepEqual(writes, [])
    await page.close()
  }
  console.log('OK logged out, media-only, unlinked and unavailable GitHub')
}

async function sdk(browser) {
  // Use the site's pinned Supabase SDK and inspect its outgoing query locally.
  const page = await browser.newPage({ serviceWorkers: 'block' })
  const requests = []
  await page.route('**/*', (r) => {
    const url = new URL(r.request().url())
    if (url.origin === base && r.request().method() === 'GET') return r.continue()
    if (url.pathname.includes('/rest/v1/rpc/admin_list_')) {
      requests.push({ url, params: r.request().postDataJSON() })
      return r.fulfill({ json: [] })
    }
    return r.abort()
  })
  await page.goto(base + '/admin/')
  await page.evaluate(async () => {
    await Admin.page('users', { start: 20, size: 20, search: '读者,0' })
    await Admin.page('comments', { start: 0, size: 20, search: '', status: 'pending' })
  })
  assert.equal(requests.length, 2)
  const params = requests[0].url.searchParams
  assert.equal(params.get('limit'), '21')
  assert.equal(params.get('offset'), '20')
  assert.equal(params.get('order'), 'created_at.desc,id.desc')
  assert(params.get('or').includes('email.ilike."%读者,0%"'))
  assert.equal(requests[1].params.p_status, 'pending')
  await page.close()
  console.log('OK pinned Supabase SDK query, order, range, filters with mocked transport')
}

async function layouts(browser, width, mode) {
  const { page, go, shot, errors, writes } = await fixture(browser, width, mode)
  await page.locator('#adminPostCount').filter({ hasText: '5' }).waitFor()
  const mobile = width <= 820
  if (mobile) {
    await page.focus('#adminDrawerToggle')
    await page.keyboard.press('Enter')
    await page.waitForSelector('#adminDrawer[open]')
    assert(await page.evaluate(() => document.activeElement.closest('#adminDrawer') !== null))
    await page.keyboard.press('Tab')
    assert(await page.evaluate(() => document.activeElement.closest('#adminDrawer') !== null))
    await page.keyboard.press('Escape')
    await page.waitForSelector('#adminDrawer[open]', { state: 'hidden' })
    assert.equal(await page.evaluate(() => document.activeElement.id), 'adminDrawerToggle')
  }
  const check = async (name) => {
    const measures = await page.evaluate(() => {
      const panel = document.querySelector('.admin-panel:not([hidden])')
      const small = [...panel.querySelectorAll('.admin-row-action, .row-more summary, .admin-menu-btn')]
        .filter((e) => e.offsetHeight && (e.offsetWidth < 44 || e.offsetHeight < 44))
        .map((e) => [e.textContent, e.offsetWidth, e.offsetHeight])
      const wide = [
        ...panel.querySelectorAll('.admin-table-wrap, .font-preview-panel,.admin-table, .work-details'),
      ]
        .filter((e) => e.scrollWidth > e.clientWidth + 1)
        .map((e) => e.className)
      const bounds = document.getElementById('deskPages').getBoundingClientRect()
      const heading = panel.querySelector('h1')
      if (!heading || Math.abs(heading.getBoundingClientRect().left - bounds.left) > 1) wide.push('heading')
      const aligned = [
        document.querySelector('.work-meta'),
        panel,
        ...panel.querySelectorAll(
          ':scope > .an-head, :scope > .fm-top, .desk-actions-bar, .desk-grid, .admin-table-wrap',
        ),
      ]
      for (const node of aligned) {
        if (!node.offsetWidth) continue
        const rect = node.getBoundingClientRect()
        if (Math.abs(rect.left - bounds.left) > 1 || Math.abs(rect.right - bounds.right) > 1)
          wide.push('misaligned ' + node.className)
      }
      if (panel.dataset.adminPanel === 'dashboard') {
        const tiles = [...panel.querySelectorAll('.desk-tile,.magic-card')]
        const columns = bounds.width > 950 ? 3 : bounds.width > 630 ? 2 : 1
        if (tiles.length !== 6) wide.push('missing tile')
        for (let i = 0; i < tiles.length; i += columns) {
          const row = tiles.slice(i, i + columns)
          const rects = row.map((node) => node.getBoundingClientRect())
          const headings = row.map((node) => node.querySelector('h2').getBoundingClientRect().top)
          if (Math.max(...headings) - Math.min(...headings) > 1) wide.push('tile headings')
          if (Math.abs(rects[0].left - bounds.left) > 1 || Math.abs(rects.at(-1).right - bounds.right) > 1)
            wide.push('tile edges')
          for (const [j, rect] of rects.entries()) {
            if (Math.abs(rect.width - rects[0].width) > 1 || Math.abs(rect.height - rects[0].height) > 1)
              wide.push('tile sizing')
            if (i && Math.abs(rect.left - tiles[j].getBoundingClientRect().left) > 1) wide.push('tile columns')
          }
        }
        if (columns === 3) {
          const metrics = [...panel.querySelectorAll('.desk-total b, .desk-summary span')]
          const baseline = metrics.map((node) => node.getBoundingClientRect().bottom)
          if (Math.max(...baseline) - Math.min(...baseline) > 1) wide.push('metric alignment')
        }
      }
      return [document.documentElement.scrollWidth, panel.scrollWidth - panel.clientWidth, small, wide]
    })
    assert(
      measures[0] <= width + 1 && measures[1] <= 1 && !measures[3].length && (!mobile || !measures[2].length),
      width + ' ' + name + ' ' + JSON.stringify(measures),
    )
  }
  const contrast = async (sel) =>
    page
      .locator(sel)
      .first()
      .evaluate((e) => {
        const luminance = (rgb) => {
          const v = rgb
            .match(/[\d.]+/g)
            .slice(0, 3)
            .map((n) => Number(n) / 255)
            .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
          return v[0] * 0.2126 + v[1] * 0.7152 + v[2] * 0.0722
        }
        let bg = e
        while (getComputedStyle(bg).backgroundColor === 'rgba(0, 0, 0, 0)') bg = bg.parentElement
        const a = luminance(getComputedStyle(e).color),
          b = luminance(getComputedStyle(bg).backgroundColor)
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
      })
  let ratio
  for (const panel of [
    'dashboard',
    'moments',
    'notes',
    'releases',
    'scenes',
    'posts',
    'users',
    'comments',
    'settings',
    'player',
    'media',
    'music',
    'platform',
    'perception',
    'perception-films',
  ]) {
    if (panel !== 'dashboard') await go(panel)
    if (panel === 'dashboard') await page.waitForTimeout(250)
    if (panel === 'perception-films') await page.waitForSelector('.fm-row strong')
    await check(panel)
    await shot(panel)
    if (panel === 'music') {
      assert(
        await page
          .locator('.music-tools button')
          .evaluateAll((buttons) =>
            buttons.every((b) => b.scrollHeight <= b.clientHeight + 1 && b.scrollWidth <= b.clientWidth + 1),
          ),
      )
    }
    if (panel === 'posts') {
      await page.click('#adminPublishTable tr:first-child summary')
      await page.click('#adminPublishTable tr:first-child [data-op=archive]')
      await page
        .locator('.work-confirm')
        .evaluate((el) => Promise.allSettled(el.getAnimations().map((a) => a.finished)))
      const rect = await page.locator('.work-confirm').boundingBox()
      assert(Math.abs(rect.x + rect.width / 2 - width / 2) < 2 && rect.y > 50)
      await shot('confirm')
      await page.keyboard.press('Escape')
      await page.waitForSelector('.work-confirm', { state: 'detached' })
    }
    if (panel === 'users') {
      await page.click('[data-user-edit="user0"]')
      await page.waitForTimeout(250)
      if (width <= 600) {
        const sheet = await page.locator('.account-sheet').boundingBox()
        assert(sheet.height < 500 && Math.abs(sheet.y + sheet.height - 844) < 1)
      }
      await shot('user-edit')
      await page.keyboard.press('Escape')
      await page.waitForSelector('.account-sheet', { state: 'detached' })
    }
    if (panel === 'settings') {
      const c = await contrast('#cfgHero')
      assert(c >= 4.5, 'config contrast ' + c)
      for (const d of await page.locator('[data-admin-panel=settings] summary').all()) await d.click()
      await check('expanded settings')
    }
    if (panel === 'player') {
      for (const id of ['playerEnabled', 'playerShowPlaylist', 'playerAutoLoad']) {
        const input = page.locator('#' + id)
        assert(await input.evaluate(el => el.matches('input[type=checkbox][role=switch]') && !el.closest('details')))
      }
      const aligned = await page.locator('.desk-settings input').evaluateAll(inputs =>
        new Set(inputs.map(el => Math.round(el.getBoundingClientRect().right))).size === 1)
      assert(aligned, 'player switch alignment')
      await page.click('#playerAutoLoad')
      assert(await page.isEnabled('#playerCfgSaveBtn'))
      await page.click('#playerAutoLoad')
      await page.click('#playerShowPlaylist')
      assert(await page.isHidden('#playerAutoLoad'))
      assert(await page.isHidden('#playerLimit'))
      await page.click('#playerShowPlaylist')
      assert(await page.isDisabled('#playerCfgSaveBtn'))
    }
    if (panel === 'perception' && mobile) {
      await page.tap('[data-record-jump=recordTrackHead]')
      const pos = await page.locator('#recordTrackHead').boundingBox()
      assert(pos.y >= 90 && pos.y < 500, 'track section ' + JSON.stringify(pos))
    }
    if (panel === 'perception-films') {
      ratio = await contrast('.fm-row strong')
      assert(ratio >= 4.5, 'film title contrast ' + ratio)
      assert((await contrast('.fm-row small')) >= 4.5)
      assert(await page.isVisible('#filmAdminList[data-view=list]'))
      assert(await page.isVisible('.fm-columns'))
      await page.click('[data-views=filmAdminList] [data-view=grid]')
      await page.waitForSelector('#filmAdminList[data-view=grid]')
      assert(await page.isHidden('.fm-columns'))
      await page.click('[data-views=filmAdminList] [data-view=list]')
      await page.waitForSelector('#filmAdminList[data-view=list]')
      await page.click('[data-views=filmAdminList] [data-view=grid]')
      await page.waitForSelector('#filmAdminList[data-view=grid]')
      assert(await page.isHidden('[data-bulk]'))
      await page.locator('.fm-row input').first().check()
      await page.waitForSelector('[data-bulk]:visible')
      await page.fill('#filmAdminQuery', '星际')
      await page.click('[data-film-new]')
      await page.waitForSelector('[data-import]:visible')
      assert(await page.isHidden('.film-admin-collection'))
      assert(await page.isHidden('.fm-pane-head'))
      assert(await page.isVisible('.fi-modes'))
      assert(await page.isHidden('[data-topic]'))
      assert(await page.locator('[data-query]').evaluate(el => el === document.activeElement))
      const form = await page.locator('[data-import]').boundingBox()
      const area = await page.locator('.film-admin').boundingBox()
      assert(Math.abs(form.x - area.x) <= 1 && Math.abs(form.width - area.width) <= 1)
      await page.click('[data-batch-mode]')
      await page.fill('[data-lines]', '降临\n沙丘')
      const concurrency = page.locator('[data-concurrency]')
      if (await concurrency.evaluate(el => getComputedStyle(el).appearance === 'base-select')) {
        const value = await concurrency.inputValue()
        await concurrency.click()
        await page.waitForSelector('[data-concurrency]:open')
        await page.keyboard.press('End')
        await page.keyboard.press('Escape')
        assert.equal(await concurrency.inputValue(), value)
        assert(await concurrency.evaluate(el => !el.matches(':open') && el === document.activeElement))
        assert.equal(await page.inputValue('[data-lines]'), '降临\n沙丘')
        assert(await page.isVisible('[data-import]'))
      }
      await page.keyboard.press('Escape')
      assert(await page.locator('[data-film-new]').evaluate(el => el === document.activeElement))
      assert.equal(await page.inputValue('#filmAdminQuery'), '星际')
      assert(await page.isVisible('#filmAdminList[data-view=grid]'))
      assert(await page.isVisible('[data-bulk]'))
      await page.click('[data-film-new]')
      assert.equal(await page.inputValue('[data-lines]'), '降临\n沙丘')
      await page.click('[data-film-back]')
    }
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(writes, [])
  await page.close()
  console.log('OK', width, mode, '15 panels, film contrast', ratio.toFixed(2))
}

if (require.main === module)
  (async () => {
    const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined })
    try {
      await recoverFilmModule(browser)
      await run(browser)
      await permissions(browser)
      await sdk(browser)
      const modes = [
        [1440, 'dark'],
        [390, 'dark'],
        [1440, 'light'],
        [1280, 'dark'],
        [768, 'light'],
        [390, 'light'],
        [360, 'dark'],
      ]
      const results = await Promise.allSettled(modes.map((args) => layouts(browser, ...args)))
      const errors = results.filter((r) => r.status === 'rejected').map((r) => r.reason)
      if (errors.length) throw new AggregateError(errors, 'Layout checks')
    } finally {
      await browser.close()
    }
  })().catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
