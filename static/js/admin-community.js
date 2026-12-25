window.mountAdminCommunity = function ({
  renderUsers,
  updateStats,
  escapeHtml: esc,
  formatDate,
  notify,
  fail,
}) {
  const id = (name) => document.getElementById(name)
  const filter = id('adminCommentFilter')
  const states = { pending: '待审核', approved: '已通过', hidden: '已隐藏', rejected: '已拒绝' }
  const actions = { approved: '通过', hidden: '隐藏', rejected: '拒绝' }
  function renderComments(rows) {
    id('adminCommentTable').innerHTML =
      rows
        .map((comment) => {
          const status = comment.moderation_status
          const text = String(comment.content || '')
          const path = comment.post_path || ''
          const source =
            /^\/(?!\/)/.test(path) && !path.includes('\\')
              ? '<a href="' + esc(path) + '" target="_blank" rel="noopener">' + esc(path) + ' ↗︎</a>'
              : esc(path)
          return (
            '<article class="review-item"><div class="review-by"><strong>' +
            esc(comment.display_name || comment.username || '读者') +
            '</strong><time>' +
            formatDate(comment.created_at) +
            '</time><span>' +
            esc(states[status] || status) +
            '</span></div>' +
            '<p>' +
            esc(text.slice(0, 140)) +
            '</p>' +
            (text.length > 140
              ? '<details><summary>展开剩余内容</summary><p>' + esc(text.slice(140)) + '</p></details>'
              : '') +
            '<div class="review-foot">' +
            source +
            '<div class="admin-action-group">' +
            Object.keys(actions)
              .filter((s) => s !== status)
              .map(
                (s) =>
                  '<button type="button" class="admin-row-action" data-comment-action="' +
                  s +
                  '" data-comment-id="' +
                  esc(comment.id) +
                  '">' +
                  actions[s] +
                  '</button>',
              )
              .join('') +
            '</div></div></article>'
          )
        })
        .join('') ||
      '<p class="empty-state">' +
        (filter.value === 'pending' && !id('commentQuery').value
          ? '没有待审核的评论'
          : '没有符合条件的评论') +
        '</p>'
  }
  function pager(kind, query, target, nav, render) {
    let page = 0,
      generation = 0,
      timer
    const size = 20
    async function load(reset = false) {
      clearTimeout(timer)
      if (reset) page = 0
      const ticket = ++generation
      target.inert = true
      target.setAttribute('aria-busy', 'true')
      nav.textContent = '正在加载…'
      try {
        const result = await Admin.page(kind, {
          start: page * size,
          size,
          search: query.value.trim(),
          status: filter.value,
        })
        if (ticket !== generation) return
        if (page && !result.rows.length) {
          page--
          return load()
        }
        render(result.rows)
        target.inert = false
        if (!page && !result.more) {
          nav.replaceChildren()
          return
        }
        nav.innerHTML =
          '<button class="btn" ' +
          (!page ? 'disabled' : '') +
          '>上一页</button><span>第 ' +
          (page + 1) +
          ' 页</span>' +
          '<button class="btn" ' +
          (!result.more ? 'disabled' : '') +
          '>下一页</button>'
        nav.firstElementChild.onclick = () => {
          page--
          load()
        }
        nav.lastElementChild.onclick = () => {
          page++
          load()
        }
      } catch (e) {
        if (ticket !== generation) return
        nav.textContent = '加载失败，原列表已暂停操作。' + e.message
        const retry = document.createElement('button')
        retry.className = 'btn'
        retry.textContent = '重试'
        retry.onclick = () => load()
        nav.appendChild(retry)
      } finally {
        if (ticket === generation) target.removeAttribute('aria-busy')
      }
    }
    query.oninput = () => {
      generation++
      clearTimeout(timer)
      timer = setTimeout(() => load(true), 250)
    }
    return load
  }
  const users = pager('users', id('userQuery'), id('adminUserTable'), id('userPager'), renderUsers)
  const comments = pager(
    'comments',
    id('commentQuery'),
    id('adminCommentTable'),
    id('commentPager'),
    renderComments,
  )
  filter.onchange = () => {
    location.hash = 'comments/' + filter.value
  }
  id('adminCommentTable').onclick = async (event) => {
    const button = event.target.closest('[data-comment-action]')
    if (!button) return
    const group = button.closest('article')
    const error = id('adminCommentError')
    error.hidden = true
    group.querySelectorAll('button').forEach((b) => (b.disabled = true))
    try {
      await Admin.moderateComment(button.dataset.commentId, button.dataset.commentAction)
      notify('评论' + states[button.dataset.commentAction], 'success')
      await Promise.all([comments(), updateStats().catch(() => fail('审核已完成，统计未刷新。'))])
    } catch (e) {
      error.textContent = '审核失败。' + e.message
      error.hidden = false
      group.querySelectorAll('button').forEach((b) => (b.disabled = false))
    }
  }
  {
    const area = id('auditList')
    area.parentElement.ontoggle = async () => {
      if (!area.parentElement.open) return
      area.textContent = '正在读取…'
      try {
        const data = await Admin.getAuditLogs(30)
        area.replaceChildren()
        for (const entry of data) {
          const row = document.createElement('p')
          row.textContent = [
            formatDate(entry.created_at),
            entry.action,
            entry.entity_type,
            entry.entity_id,
            entry.metadata?.reason,
          ]
            .filter(Boolean)
            .join(' · ')
          area.appendChild(row)
        }
        if (!data.length) area.textContent = '暂无操作记录'
      } catch (e) {
        area.textContent = '暂时无法获取记录。' + e.message
      }
    }
  }
  return {
    users,
    comments,
    open(value) {
      const state = Object.hasOwn(states, value) || value === 'all' ? value : 'pending'
      const changed = filter.value !== state
      filter.value = state
      return comments(changed)
    },
  }
}
