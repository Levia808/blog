// The workspace uses the signed-in client's row policies. No service credentials.
window.mountAdminStudio = function ({
  profile,
  repo,
  ghFetch,
  readFile,
  writeFile,
  getGhToken,
  confirmChange,
  guardEditor,
  stats,
  escapeHtml: esc,
  formatDate: date,
  notify,
  articles,
}) {
  const $ = (id) => document.getElementById(id)
  const db = window.blogSupabase
  const scope = { public: '公开', whitelist: '仅指定用户', blacklist: '排除指定用户' }
  const author = (o) => o.profiles?.display_name || o.profiles?.username || '未署名'
  const text = (o) => o.content || o.message || '附件动态'
  const button = (label, op) =>
    '<button type="button" class="admin-row-action" data-action="' + op + '">' + label + '</button>'
  const link = (label, path) =>
    '<a class="admin-row-action" href="' +
    esc(path) +
    '" target="_blank" rel="noopener">' +
    esc(label) +
    '</a>'
  const local = (path) =>
    typeof path === 'string' &&
    /^\/(?!\/)/.test(path) &&
    !/[\s\\]/.test(path) &&
    new URL(path, location.origin).origin === location.origin
  const badge = (o) => (hidden?.has(o.id) ? '已隐藏' : scope[o.visibility] || '受众未知')
  let hidden,
    archive,
    previousList,
    generation = 0,
    active = '',
    tab = '',
    currentTarget
  const cache = {},
    page = { moments: 0, notes: 0, archive: 0 }
  const noteType = (o) =>
    o.page_path.startsWith('/about/')
      ? '关于场景'
      : o.page_path.startsWith('/posts/')
        ? '文章'
        : o.page_path.startsWith('/moments/')
          ? '动态'
          : '其他页面'
  const unavailable = '动态审核尚未接通，请检查数据库迁移或访问权限。'
  async function ensureAdmin() {
    const user = await Auth.user()
    if (!user || user.id !== profile.id || !(await Admin.isAdmin()))
      throw Error('管理员身份已变化，请重新登录。')
  }
  async function result(request) {
    const { data, error } = await request
    if (error)
      throw Error(['PGRST202', 'PGRST205', '42P01'].includes(error.code) ? unavailable : error.message)
    if (data == null) throw Error('未确认操作结果，请刷新后核对。')
    return data
  }
  async function rows(table, fields = '*', order = 'created_at') {
    const items = []
    for (let start = 0; ; start += 200) {
      const query = db.from(table).select(fields).order(order, { ascending: false })
      if (table !== 'moment_hidden') query.order('id')
      const data = await result(query.range(start, start + 199))
      items.push(...data)
      if (data.length < 200) return items
    }
  }
  const live = () =>
    rows(
      'moments',
      'id,user_id,content,media,location,visibility,visible_to,hidden_from,created_at,updated_at,profiles(display_name,username),moment_likes(count),moment_comments(count)',
    )
  const notes = () => rows('blog_sticky_notes', '*', 'updated_at')
  const replies = () =>
    rows(
      'moment_comments',
      'id,moment_id,content,parent_id,created_at,profiles(display_name,username),moments(content)',
    )
  const reports = () =>
    rows(
      'moment_reports',
      'id,moment_id,reply_id,reason,created_at,outcome,moments(content),moment_comments(content)',
    )
  async function hiddenSet() {
    const data = await rows('moment_hidden', 'target_id', 'target_id')
    return new Set(data.map((o) => o.target_id))
  }
  function line(title, detail, path) {
    const name = esc(title)
    return (
      '<div class="studio-line">' +
      (path ? '<a href="' + esc(path) + '">' + name + '</a>' : '<strong>' + name + '</strong>') +
      '<span>' +
      esc(detail) +
      '</span></div>'
    )
  }
  function tabs(which, key) {
    document.querySelectorAll('[data-admin-panel="' + which + '"] .status-tabs a').forEach((a) => {
      if (a.hash === '#' + key) a.setAttribute('aria-current', 'page')
      else a.removeAttribute('aria-current')
    })
  }
  async function loadArchive() {
    const path = 'static/moments-archive/index.html'
    let source
    if (getGhToken()) source = await readFile(path)
    else {
      const res = await fetch('/moments-archive/', { cache: 'no-store' })
      if (!res.ok) throw Error('公开快照读取失败')
      source = { text: await res.text() }
    }
    const parts = [...source.text.matchAll(/<article>[\s\S]*?<\/article>/g)]
    const parsed = new DOMParser().parseFromString(source.text, 'text/html')
    if (parts.length !== parsed.querySelectorAll('article').length || !parsed.querySelector('h1'))
      throw Error('快照格式已变化，请核对原文件。')
    const items = parts.map(([raw], i) => {
      const template = document.createElement('template')
      template.innerHTML = raw
      const article = template.content
      return {
        raw,
        index: parts[i].index,
        content: article.querySelector('p')?.textContent,
        label: article.querySelector('small')?.textContent,
        media: [...article.querySelectorAll('img,video')].map((n) => n.getAttribute('src')),
      }
    })
    return { ...source, items, path, info: parsed.querySelector('body > p')?.textContent || '' }
  }
  function actions(o, key) {
    if (key === 'archive') return archive.sha ? button('从快照撤下', 'withdraw') : ''
    if (key === 'notes')
      return (
        (local(o.page_path) ? link('查看页面', o.page_path) : '') +
        button('编辑', 'edit') +
        button('永久删除', 'delete')
      )
    return (
      button('编辑与可见性', 'edit') +
      '<a class="admin-row-action" href="#comments/replies/' +
      esc(o.id) +
      '">回复</a>' +
      (hidden ? (hidden.has(o.id) ? button('恢复', 'restore') : button('隐藏', 'hide')) : '')
    )
  }
  function card(o, key, index) {
    const media = o.media || []
    const by =
      key === 'archive'
        ? o.label
        : key === 'notes'
          ? noteType(o) + ' · ' + (o.signature || '未署名')
          : author(o)
    const info =
      key === 'archive'
        ? '历史记录'
        : key === 'notes'
          ? o.page_path + ' · ' + (o.anchor_key || '页面坐标')
          : [
              badge(o),
              o.location?.name,
              media.length + ' 个附件',
              (o.moment_likes?.[0]?.count ?? '—') + ' 赞',
              (o.moment_comments?.[0]?.count ?? '—') + ' 回复',
            ]
              .filter(Boolean)
              .join(' · ')
    return (
      '<article class="review-item" data-index="' +
      index +
      '"><div class="review-by"><strong>' +
      esc(by) +
      '</strong><time>' +
      (key === 'archive' ? '' : date(o.created_at || o.updated_at)) +
      '</time></div><p>' +
      esc(text(o)) +
      '</p>' +
      (media.length
        ? '<details><summary>附件清单</summary>' +
          media.map((url) => '<p>' + esc(String(url).split('?')[0]) + '</p>').join('') +
          '</details>'
        : '') +
      '<div class="review-foot"><span>' +
      esc(info) +
      '</span><div class="admin-action-group">' +
      actions(o, key) +
      '</div></div></article>'
    )
  }
  function render(key) {
    const kind = key === 'archive' ? 'moments' : key
    const q = $(kind + 'Query')
      .value.trim()
      .toLowerCase()
    const filter = $(kind + 'Filter').value
    const media = $('momentsMedia').value
    const day = $('momentsDate').value
    const list = (cache[key] || []).filter((o) => {
      if (key === 'notes' && filter && filter !== noteType(o)) return false
      if (
        key === 'moments' &&
        ((filter && filter !== o.visibility) ||
          (media && (media === 'yes') !== !!o.media?.length) ||
          (day && new Date(o.created_at).toLocaleDateString('sv-SE') !== day))
      )
        return false
      return [text(o), author(o), o.location?.name, o.label, o.page_path, o.signature, o.anchor_key]
        .join(' ')
        .toLowerCase()
        .includes(q)
    })
    const total = Math.max(1, Math.ceil(list.length / 20))
    page[key] = Math.min(page[key], total - 1)
    const offset = page[key] * 20
    $(kind + 'Hint').textContent =
      list.length +
      ' 条 · ' +
      (key === 'archive'
        ? archive.info +
          ' 独立历史页和回退内容共用此文件。' +
          (archive.sha ? '仓库版本' : '当前站点 · 连接 GitHub 后可撤下')
        : key === 'notes'
          ? '公开便签 · 删除会对所有访客生效。'
          : '实时记录与公开快照分别维护。' + (hidden ? '' : ' ' + unavailable))
    const area = $(kind + 'List')
    area.innerHTML =
      list
        .slice(offset, offset + 20)
        .map((o, i) => card(o, key, i + offset))
        .join('') || '<p class="empty-state">没有符合条件的记录</p>'
    area.onclick = (e) => {
      const btn = e.target.closest('[data-action]')
      if (!btn) return
      const o = list[Number(btn.closest('article').dataset.index)]
      change(key, o, btn.dataset.action, btn)
    }
    const pager = $(kind + 'Pager')
    pager.innerHTML =
      total > 1
        ? '<button class="btn" ' +
          (offset ? '' : 'disabled') +
          '>上一页</button><span>' +
          (page[key] + 1) +
          ' / ' +
          total +
          '</span><button class="btn" ' +
          (page[key] + 1 === total ? 'disabled' : '') +
          '>下一页</button>'
        : ''
    pager.onclick = (e) => {
      if (e.target.tagName !== 'BUTTON') return
      page[key] += e.target === pager.firstChild ? -1 : 1
      render(key)
      $(kind + 'Query').focus()
    }
  }
  async function browse(kind, value, seq) {
    const snapshot = kind === 'moments' && value === 'archive'
    const key = snapshot ? 'archive' : kind
    if (key !== previousList && kind === 'moments') $('momentsQuery').value = ''
    previousList = key
    if (kind === 'moments') {
      tabs(kind, snapshot ? 'moments/archive' : 'moments')
      for (const name of ['momentsFilter', 'momentsMedia', 'momentsDate']) $(name).hidden = snapshot
    }
    const area = $(kind + 'List')
    delete cache[key]
    area.replaceChildren()
    $(kind + 'Pager').replaceChildren()
    $(kind + 'Hint').textContent = '正在读取…'
    $(kind + 'Reload').onclick = () => open(kind, value)
    $(kind + 'Tools').oninput = null
    try {
      const [data, flags] = await Promise.all([
        snapshot ? loadArchive() : kind === 'moments' ? live() : notes(),
        key === 'moments' ? hiddenSet().catch(() => null) : null,
      ])
      if (seq !== generation) return
      if (snapshot) archive = data
      if (key === 'moments') hidden = flags
      cache[key] = snapshot ? data.items : data
      const target = key === 'archive' ? -1 : cache[key].findIndex((o) => o.id === value)
      if (target >= 0) {
        $(kind + 'Query').value = ''
        $(kind + 'Filter').value = ''
        if (kind === 'moments') $('momentsMedia').value = $('momentsDate').value = ''
        page[key] = Math.floor(target / 20)
      }
      $(kind + 'Tools').oninput = () => {
        page[key] = 0
        render(key)
      }
      render(key)
      if (target >= 0) area.querySelector('[data-index="' + target + '"] button')?.focus()
    } catch (e) {
      if (seq === generation) $(kind + 'Hint').textContent = '读取失败，请刷新重试。' + e.message
    }
  }
  async function change(key, o, action, btn) {
    if (action === 'edit') return edit(o, key)
    if (action === 'hide' || action === 'restore') return moderate(o.id, null, action, text(o))
    const snapshot = key === 'archive'
    if (
      !(await confirmChange({
        title: snapshot ? '从公开快照撤下' : '永久删除公开便签',
        message:
          '「' +
          text(o).slice(0, 120) +
          '」' +
          (snapshot
            ? '将从历史页和动态回退内容移除，构建后生效。实时记录、附件和旧缓存不会被清除。'
            : '将从 ' + o.page_path + ' 删除，无法撤销。'),
        confirmText: snapshot ? '提交撤下' : '永久删除',
        danger: true,
      }))
    )
      return
    btn.disabled = true
    try {
      if (snapshot) {
        const { path, text: source, sha } = archive
        if (source.slice(o.index, o.index + o.raw.length) !== o.raw) throw Error('快照已变化，请刷新。')
        await writeFile(
          path,
          source.slice(0, o.index) + source.slice(o.index + o.raw.length),
          sha,
          '撤下一条公开历史动态',
        )
        notify('快照已提交，待核验两个公开入口。', 'success')
      } else {
        await ensureAdmin()
        await result(
          db
            .from('blog_sticky_notes')
            .delete()
            .eq('id', o.id)
            .eq('updated_at', o.updated_at)
            .select('id')
            .single(),
        )
        notify('已删除公开便签', 'success')
      }
      if (active === 'moments' || active === 'notes') open(active, tab, currentTarget)
    } catch (e) {
      notify('未确认变更，请刷新核对。' + e.message, 'error')
    } finally {
      btn.disabled = false
    }
  }
  function form(title, fields, save) {
    const dialog = document.createElement('dialog')
    dialog.className = 'work-confirm studio-dialog'
    dialog.setAttribute('aria-label', title)
    dialog.innerHTML =
      '<form><h2>' +
      esc(title) +
      '</h2>' +
      fields +
      '<p role="alert" class="auth-error" hidden></p><div class="an-actions"><button type="button" class="btn">取消</button><button type="submit" class="btn btn-primary">确认保存</button></div></form>'
    const cancel = dialog.querySelector('[type=button]'),
      submit = dialog.querySelector('[type=submit]'),
      error = dialog.querySelector('[role=alert]')
    cancel.onclick = guardEditor(dialog, () => submit.disabled)
    dialog.onclose = () => dialog.remove()
    dialog.querySelector('form').onsubmit = async (e) => {
      e.preventDefault()
      if (submit.disabled) return
      error.hidden = true
      submit.textContent = '正在保存…'
      submit.disabled = cancel.disabled = true
      dialog.querySelector('form').inert = true
      try {
        await ensureAdmin()
        await save(dialog)
        dialog.close()
        notify('已保存到实时服务。', 'success')
        open(active, tab, currentTarget)
      } catch (e) {
        error.textContent = '未确认保存。' + e.message
        error.hidden = false
        dialog.querySelector('form').inert = false
        submit.disabled = cancel.disabled = false
        submit.textContent = '确认保存'
        error.scrollIntoView({ block: 'nearest' })
      }
    }
    document.body.append(dialog)
    dialog.showModal()
    return dialog
  }
  async function impact(o, output) {
    const [snapshot, sticky] = await Promise.allSettled([loadArchive(), notes()])
    if (!output.isConnected) return
    const matches = snapshot.value?.items.filter(
      (item) =>
        (o.content.trim() && item.content?.trim() === o.content.trim()) ||
        item.media.some((url) => o.media.includes(url)),
    )
    const attached = sticky.value?.filter((n) => n.anchor_key?.split(':')[1] === o.id)
    output.textContent = [
      '附件 ' + o.media.length + ' 个',
      attached ? '关联便签 ' + attached.length + ' 条' : '便签未核对',
      !matches
        ? '快照未核对'
        : matches.length
          ? '疑似同一快照 ' + matches.length + ' 条，需手动核对'
          : '快照中未匹配到相同正文或附件',
    ].join(' · ')
  }
  async function edit(o, key) {
    const note = key === 'notes'
    const body = note ? 'message' : 'content'
    let fields =
      '<label class="sf-field"><span>' +
      (note ? '公开便签' : '动态正文') +
      '</span><textarea rows="5" maxlength="' +
      (note ? 211 : 2000) +
      '" name="body">' +
      esc(o[body]) +
      '</textarea></label>'
    if (note)
      fields +=
        '<label class="sf-field"><span>签名</span><input name="signature" maxlength="14" value="' +
        esc(o.signature) +
        '"></label><label class="sf-field"><span>定位锚点 · 清空后改用原页面坐标</span><input name="anchor" maxlength="256" value="' +
        esc(o.anchor_key) +
        '"></label>'
    else
      fields +=
        '<label class="sf-field"><span>可见范围</span><select name="visibility">' +
        Object.entries(scope)
          .map(
            ([k, v]) =>
              '<option value="' + k + '" ' + (k === o.visibility ? 'selected' : '') + '>' + v + '</option>',
          )
          .join('') +
        '</select></label><div class="studio-users"></div><p data-impact class="hint" role="status">正在检查公开副本…</p><p class="hint">修改实时内容不会移除公开快照、附件或关联便签。请另行核对。</p>'
    const dialog = form(note ? '编辑便利贴' : '编辑动态', fields, async (d) => {
      const value = d.querySelector('[name=body]').value
      if (!value.trim() && (note || !o.media?.length)) throw Error('请填写内容。')
      const patch = { [body]: value }
      if (note) {
        patch.signature = d.querySelector('[name=signature]').value
        const anchor = d.querySelector('[name=anchor]').value.trim()
        if (anchor !== (o.anchor_key || '')) {
          if (anchor && !/^(id:.+|block:\d+|moment:[0-9a-f-]+(?::-?\d+:-?\d+)?)$/i.test(anchor))
            throw Error('请填写页面元素、段落或动态锚点。')
          Object.assign(patch, {
            anchor_key: anchor || null,
            anchor_x: anchor ? (o.anchor_x ?? 0.5) : null,
            anchor_y: anchor ? (o.anchor_y ?? 0.5) : null,
          })
        }
      } else {
        const mode = d.querySelector('select').value
        if (!Object.hasOwn(scope, mode)) throw Error('请检查受众范围。')
        if (mode !== 'public' && o.media.some((url) => Admin.isPublicMediaUrl(url)))
          throw Error('仍有公开附件。请先从原帖移除附件并核对公开副本。')
        const selected = [...d.querySelectorAll('input:checked')].map((i) => i.value)
        if (mode !== 'public' && (!users || !selected.length)) throw Error('请选择受众，或稍后重新加载。')
        if (
          mode === 'public' &&
          o.visibility !== 'public' &&
          !(await confirmChange({
            title: '向所有人公开',
            message: '访客将可以阅读此动态及其附件。',
            confirmText: '确认公开',
          }))
        )
          throw Error('已取消公开。')
        Object.assign(patch, {
          visibility: mode,
          visible_to: mode === 'whitelist' ? selected : [],
          hidden_from: mode === 'blacklist' ? selected : [],
          updated_at: new Date().toISOString(),
        })
      }
      await result(
        db
          .from(note ? 'blog_sticky_notes' : 'moments')
          .update(patch)
          .eq('id', o.id)
          .eq('updated_at', o.updated_at)
          .select('id')
          .single(),
      )
    })
    if (note) return
    impact(o, dialog.querySelector('[data-impact]'))
    const select = dialog.querySelector('select'),
      area = dialog.querySelector('.studio-users')
    let users
    select.onchange = async () => {
      area.hidden = select.value === 'public'
      if (area.hidden) return
      area.textContent = '正在读取用户…'
      try {
        users = await Admin.getAllUsers()
        const selected = select.value === 'whitelist' ? o.visible_to : o.hidden_from
        if (selected?.some((id) => !users.some((u) => u.id === id))) throw Error('受众列表不完整，无法提交。')
        area.innerHTML = users
          .map(
            (u) =>
              '<label><input type="checkbox" value="' +
              esc(u.id) +
              '" ' +
              (selected?.includes(u.id) ? 'checked' : '') +
              '> ' +
              esc(u.display_name || u.username) +
              '</label>',
          )
          .join('')
      } catch (e) {
        users = null
        area.textContent = e.message
      }
    }
    select.onchange()
  }
  function moderate(moment, reply, action, sample, article) {
    const title = { keep: '保留并结案', hide: '隐藏', restore: '恢复' }[action]
    form(
      title + (article ? '文章评论' : reply ? '动态回复' : '动态'),
      '<p>' +
        esc(sample.slice(0, 200)) +
        '</p><p class="hint">' +
        (action === 'restore'
          ? '按原公开范围恢复。'
          : '同一对象的待处理举报将一并结案。' + (article ? '' : '仅修改实时记录，请另行核对静态副本。')) +
        '</p><label class="sf-field"><span>处理原因</span><textarea required maxlength="500" name="reason"></textarea></label>',
      async (d) => {
        const reason = d.querySelector('textarea').value.trim()
        if (!reason) throw Error('请填写处理原因。')
        if (article) await Admin.moderateComment(article, action === 'hide' ? 'hidden' : 'approved', reason)
        else {
          const { error } = await db.rpc('moderate_moment', {
            p_moment: moment,
            p_reply: reply,
            p_action: action,
            p_reason: reason,
          })
          if (error) throw Error(error.message)
        }
        stats().catch(() => {
          $('reportCount').textContent = '—'
        })
      },
    )
  }
  let counter = 0
  async function reportCount(n) {
    const seq = ++counter
    const reports = $('reportCount')
    reports.textContent = '—'
    reports.removeAttribute('data-partial')
    reports.removeAttribute('data-open')
    try {
      const { count, error } = await db
        .from('moment_reports')
        .select('id', { head: true, count: 'exact' })
        .is('outcome', null)
      if (error || !Number.isInteger(count) || n === null) throw Error()
      if (seq === counter) {
        reports.textContent = n + count
        reports.dataset.open = n + count > 0
      }
    } catch {
      if (seq === counter) {
        reports.dataset.partial = ''
        reports.textContent = n === null ? '待核对' : '文章 ' + n + ' · 动态待核对'
      }
    }
  }
  async function inbox(value, target, seq) {
    const area = $('studioInbox')
    const isReports = value === 'reports'
    area.hidden = !isReports && value !== 'replies'
    $('articleInbox').hidden = !area.hidden
    tabs('comments', 'comments/' + (area.hidden ? 'pending' : value))
    if (area.hidden) return
    area.textContent = '正在读取…'
    area.oninput = null
    const [data, flags, comments] = await Promise.allSettled([
      isReports ? reports() : replies(),
      hiddenSet(),
      isReports ? Admin.getReports(null) : [],
    ])
    if (seq !== generation) return
    const issues = []
    if (!data.value || !flags.value) issues.push(unavailable)
    if (!comments.value) issues.push('文章举报加载失败，请刷新重试。')
    const groups = new Map()
    function add(id, item, reason) {
      if (!groups.has(id)) groups.set(id, { ...item, reasons: [] })
      if (reason) groups.get(id).reasons.push(reason)
    }
    for (const o of comments.value || []) {
      add(
        'a' + o.comment_id + o.status,
        {
          label: '文章评论',
          article: o.comment_id,
          content: o.comment_content,
          context: o.comment_path,
          done: o.status !== 'open',
          time: o.created_at,
        },
        o.reason,
      )
    }
    const items = data.value || []
    const parents = new Map(items.map((o) => [o.id, o.content]))
    for (const o of items) {
      if (!isReports && target && o.moment_id !== target) continue
      const reply = isReports ? o.reply_id : o.id
      const id = reply || o.moment_id
      const body = isReports ? (reply ? o.moment_comments : o.moments) : o
      const parent = o.parent_id && parents.get(o.parent_id)
      add(
        id + (o.outcome || ''),
        {
          label: (reply ? '动态回复' : '动态') + (isReports ? '' : ' · ' + author(o)),
          content: body?.content || '附件动态',
          moment: o.moment_id,
          reply,
          hidden: flags.value?.has(id),
          time: o.created_at,
          done: !!o.outcome,
          context: reply
            ? ['原帖 ' + (o.moments?.content || '附件动态'), parent ? '回复 ' + parent : '']
                .filter(Boolean)
                .join(' · ')
            : '',
        },
        o.reason,
      )
    }
    const records = [...groups.values()].sort((a, b) => b.time.localeCompare(a.time))
    area.innerHTML =
      issues.map((t) => '<p class="hint">' + esc(t) + '</p>').join('') +
      (target && !isReports ? '<a href="#comments/replies">查看全部动态回复</a>' : '') +
      '<div class="list-tools"><input type="search" placeholder="搜索原文、回复或举报原因" aria-label="搜索互动"><select class="form-select" aria-label="处理状态">' +
      (isReports
        ? '<option value="open">待处理</option><option value="closed">已结案</option>'
        : '<option value="">全部回复</option><option value="hidden">已隐藏</option>') +
      '</select></div><div class="review-list"></div><button type="button" class="btn" hidden>显示更多</button>'
    const list = area.querySelector('.review-list'),
      more = area.lastElementChild
    let limit = 20
    function draw() {
      const state = area.querySelector('select').value,
        q = area.querySelector('input').value.trim().toLowerCase()
      const selected = records.filter(
        (r) =>
          (isReports ? r.done === (state === 'closed') : !state || r.hidden) &&
          [r.label, r.context, r.content, ...r.reasons].join(' ').toLowerCase().includes(q),
      )
      list.innerHTML =
        selected
          .slice(0, limit)
          .map((r, i) => {
            const canAct = !r.done && (r.article || flags.value)
            const actions = canAct
              ? (isReports ? button('保留并结案', 'keep') : '') +
                (r.hidden ? button('恢复', 'restore') : button('隐藏', 'hide'))
              : ''
            return (
              '<article class="review-item" data-index="' +
              i +
              '"><div class="review-by"><strong>' +
              esc(r.label) +
              '</strong><time>' +
              date(r.time) +
              '</time>' +
              (r.hidden ? '已隐藏' : '') +
              '</div><p>' +
              esc(r.content) +
              '</p><small>' +
              esc(r.context) +
              '</small>' +
              r.reasons.map((s) => '<p>举报原因 · ' + esc(s) + '</p>').join('') +
              '<div class="review-foot">' +
              (r.moment ? '<a href="#moments/' + esc(r.moment) + '">查看动态</a>' : '') +
              '<div class="admin-action-group">' +
              actions +
              '</div></div></article>'
            )
          })
          .join('') ||
        '<p class="empty-state">' +
          (issues.length ? '已读取的来源中未找到记录' : '没有符合条件的记录') +
          '</p>'
      more.hidden = selected.length <= limit
      list.onclick = (e) => {
        const btn = e.target.closest('[data-action]')
        if (!btn) return
        const o = selected[Number(btn.closest('article').dataset.index)]
        moderate(o.moment, o.reply, btn.dataset.action, o.content, o.article)
      }
    }
    area.oninput = () => {
      limit = 20
      draw()
    }
    more.onclick = () => {
      limit += 20
      draw()
    }
    draw()
  }
  async function releases(seq) {
    $('releaseLog').textContent = $('releaseRuns').textContent = getGhToken()
      ? '正在读取…'
      : '连接 GitHub 后查看仓库记录。'
    if (!getGhToken()) return
    const path = '/repos/' + repo
    await Promise.all(
      [
        ['releaseLog', '/commits?sha=main&per_page=20'],
        ['releaseRuns', '/actions/workflows/deploy.yml/runs?branch=main&per_page=10'],
      ].map(async ([key, endpoint]) => {
        try {
          const data = await ghFetch(path + endpoint, { cache: 'no-store' })
          if (seq !== generation) return
          const runs = key === 'releaseRuns'
          const records = runs ? data.workflow_runs : data
          if (!Array.isArray(records)) throw Error('未获得完整记录。')
          const states = {
            success: '部署成功',
            failure: '失败',
            in_progress: '构建中',
            queued: '排队中',
            cancelled: '已取消',
            waiting: '等待中',
          }
          $(key).innerHTML =
            records
              .map((o) => {
                const sha = runs ? o.head_sha : o.sha
                const state = o.conclusion || o.status
                return line(
                  runs ? states[state] || state : o.commit.message.split('\n')[0],
                  sha.slice(0, 8) + ' · ' + date(runs ? o.updated_at : o.commit.committer.date),
                  'https://github.com/' + repo + (runs ? '/actions/runs/' + o.id : '/commit/' + sha),
                )
              })
              .join('') || '暂无记录'
        } catch (e) {
          if (seq === generation) $(key).textContent = '读取失败，请刷新记录。' + e.message
        }
      }),
    )
  }
  $('releaseRefresh').onclick = () => open('releases')
  $('releaseCheck').onclick = async function () {
    this.disabled = true
    const area = $('releaseChecks')
    area.textContent = '正在核对 ' + location.host + ' …'
    const read = async (path) => {
      const res = await fetch(path, { cache: 'no-store', signal: AbortSignal.timeout(15000) })
      if (!res.ok || new URL(res.url).origin !== location.origin) throw Error('无法读取 ' + path)
      return res.text()
    }
    const checks = [
      [
        '站点版本',
        async () => {
          const v = (await read('/admin-cms/')).match(/BLOG_BUILD_VERSION\s*=\s*['"]([a-f0-9]{40})['"]/i)?.[1]
          return v ? v.slice(0, 12) : '未提供版本标识'
        },
      ],
      [
        '首页标语',
        async () => {
          const page = new DOMParser().parseFromString(await read('/'), 'text/html')
          const title = page.querySelector('.l-text')?.textContent.trim()
          if (!title) throw Error('找不到首屏标语。')
          if (getGhToken()) {
            const expected = AdminDocuments.documentFields((await readFile('data/welcome.yaml')).text).get(
              'heroLine',
            )
            return (title === expected ? '与仓库一致' : '与仓库不同') + ' · ' + title
          }
          return title
        },
      ],
      [
        '文章搜索',
        async () => {
          const data = JSON.parse(await read('/index.json'))
          if (!Array.isArray(data)) throw Error('索引格式异常')
          return data.length + ' 篇'
        },
      ],
      ...[
        ['首页订阅', '/index.xml', 'item > link'],
        ['站点地图', '/sitemap.xml', 'loc'],
      ].map(([name, path, selector]) => [
        name,
        async () => {
          const doc = new DOMParser().parseFromString(await read(path), 'application/xml')
          if (doc.querySelector('parsererror')) throw Error('格式异常')
          const urls = [...doc.querySelectorAll(selector)].map(
            (n) => new URL(n.textContent, location.origin).pathname,
          )
          const issues = urls.filter((p) => /^\/(admin|admin-cms|login|profile)\//.test(p))
          return (
            urls.length + ' 项 · ' + (issues.length ? '需排除 ' + issues.join('、') : '未收录后台与账号入口')
          )
        },
      ]),
      [
        '动态回退',
        async () => {
          const [a, b] = await Promise.all(
            ['/moments-archive/', '/moments/'].map(async (p) =>
              new DOMParser().parseFromString(await read(p), 'text/html'),
            ),
          )
          const source = [...a.querySelectorAll('article p')].map((n) => n.textContent)
          const copy = [
            ...b.querySelector('#momentsPublicArchive').content.querySelectorAll('article p'),
          ].map((n) => n.textContent)
          return JSON.stringify(source) === JSON.stringify(copy)
            ? source.length + ' 条 · 正文一致'
            : '历史页与回退正文不一致'
        },
      ],
    ]
    const values = await Promise.allSettled(checks.map(([, check]) => check()))
    area.innerHTML = values
      .map((v, i) => line(checks[i][0], v.status === 'fulfilled' ? v.value : '未核验 · ' + v.reason.message))
      .join('')
    this.disabled = false
  }
  async function references(name, trackId) {
    const matches = [],
      unknown = []
    const terms = [name, encodeURIComponent(name), trackId].filter(Boolean).map((t) => t.toLowerCase())
    const used = (value) => terms.some((t) => value.toLowerCase().includes(t))
    const sources = [
      [
        '文章',
        async () => {
          if (!getGhToken() || !articles().length) throw Error()
          return articles().map((p) => [p.title, p.search])
        },
      ],
      ['便利贴', async () => (await notes()).map((o) => [o.page_path, o.message])],
      [
        '动态',
        async () => (await live()).map((o) => [text(o).slice(0, 32), JSON.stringify([o.media, o.content])]),
      ],
      ['公开快照', async () => [['历史页与回退模板', (await loadArchive()).text]]],
      [
        '公开播放器',
        async () => {
          const r = await fetch('/published-music.json', { cache: 'no-store' })
          if (!r.ok) throw Error()
          return [['公开清单', await r.text()]]
        },
      ],
      ...['perception', 'perception-films'].map((key, i) => [
        i ? '影视' : '唱片',
        async () => [['感知目录', (await readFile('data/' + key + '.json')).text]],
      ]),
    ]
    const results = await Promise.allSettled(sources.map(([, get]) => get()))
    results.forEach((item, i) => {
      const label = sources[i][0]
      if (item.status === 'rejected') unknown.push(label)
      else for (const [title, v] of item.value) if (used(v)) matches.push(label + '「' + title + '」')
    })
    return (
      '已载入的文章及已核对的来源中，' +
      (matches.length
        ? '可能被引用 ' + matches.slice(0, 5).join('、') + '。'
        : '已读取内容未匹配到同名文件。') +
      (unknown.length ? '未核对 ' + unknown.join('、') + '。' : '') +
      '文件名匹配不能排除其他引用。'
    )
  }
  function open(section, value, target) {
    currentTarget = target
    active = section
    tab = value
    const seq = ++generation
    if (section === 'moments' || section === 'notes') return browse(section, value, seq)
    if (section === 'comments') return inbox(value, target, seq)
    if (section === 'releases') return releases(seq)
  }
  function search() {
    const shortcuts = [
      ['文章 · 分类与标签', '#posts/terms'],
      ['动态 · 公开快照', '#moments/archive'],
      ['互动 · 动态回复', '#comments/replies'],
      ['互动 · 举报', '#comments/reports'],
    ]
    const items = (kind) => (cache[kind] || []).map((o) => [text(o), '#' + kind + '/' + o.id])
    return { shortcuts, moments: items('moments'), notes: items('notes') }
  }
  return { open, reportCount, references, search }
}
