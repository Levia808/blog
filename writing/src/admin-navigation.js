const id = (name) => document.getElementById(name)
export function mountChrome({ getPosts, getContent, motionPref }) {
  const shell = id('adminPage')
  const nav = id('adminSidebar').querySelector('nav')
  const links = [...nav.querySelectorAll('[data-admin-section]')]
  const slider = document.createElement('span')
  slider.className = 'desk-slider'
  nav.prepend(slider)
  const collapse = id('collapseNav')
  const compact = matchMedia('(max-width:1100px)')
  const key = 'blog.admin.sidebar'
  let preference
  try {
    preference = localStorage.getItem(key)
  } catch {}
  function size() {
    const folded = preference ? preference === 'compact' : compact.matches
    shell.classList.toggle('is-compact', folded)
    collapse.setAttribute('aria-expanded', String(!folded))
    collapse.title = folded ? '展开侧栏' : '收起侧栏'
    collapse.setAttribute('aria-label', collapse.title)
  }
  size()
  compact.addEventListener('change', size)
  collapse.onclick = () => {
    preference = shell.classList.contains('is-compact') ? 'expanded' : 'compact'
    size()
    try {
      localStorage.setItem(key, preference)
    } catch {}
  }
  if (!/Mac|iPhone|iPad/.test(navigator.platform))
    document.querySelector('.desk-find kbd').textContent = 'Ctrl K'
  function align() {
    const current = nav.querySelector('[aria-current]')
    if (!current || !nav.clientWidth) return
    slider.style.transform = 'translateY(' + current.offsetTop + 'px)'
    slider.style.height = current.offsetHeight + 'px'
    if (!slider.classList.contains('placed')) requestAnimationFrame(() => slider.classList.add('placed'))
    if (current.offsetTop < nav.scrollTop) nav.scrollTop = current.offsetTop
    else if (current.offsetTop + current.offsetHeight > nav.scrollTop + nav.clientHeight)
      nav.scrollTop = current.offsetTop + current.offsetHeight - nav.clientHeight
  }
  const observer = new ResizeObserver(align)
  observer.observe(nav)
  observer.observe(links[0])
  const menus = [...document.querySelectorAll('.desk-menu')]
  function open(target) {
    for (const menu of menus) {
      menu.firstElementChild.setAttribute('aria-expanded', String(menu === target))
      menu.lastElementChild.inert = menu !== target
    }
    if (target && target.lastElementChild.getBoundingClientRect().bottom > innerHeight - 12)
      target.lastElementChild.scrollIntoView({ block: 'end', behavior: 'instant' })
  }
  for (const menu of menus) {
    const trigger = menu.firstElementChild
    trigger.onclick = () => open(trigger.getAttribute('aria-expanded') === 'false' ? menu : null)
    menu.onkeydown = (e) => {
      if (e.key === 'Escape') {
        open(null)
        trigger.focus()
        return
      }
      if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return
      e.preventDefault()
      open(menu)
      const actions = [...menu.lastElementChild.querySelectorAll('a,button')]
      const i = actions.indexOf(document.activeElement)
      actions[e.key === 'ArrowUp' ? (i <= 0 ? actions.length - 1 : i - 1) : (i + 1) % actions.length].focus()
    }
  }
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.desk-menu') || e.target.closest('.desk-pop')) open(null)
  })
  document.addEventListener('focusin', (e) => {
    if (!e.target.closest('.desk-menu')?.querySelector('[aria-expanded=true]')) open(null)
  })
  // Keep the text cursor in the field while an option is selected.
  const search = id('deskSearch'),
    input = search.querySelector('input'),
    results = id('deskResults'),
    status = id('deskSearchStatus')
  let selected
  function select(option) {
    selected?.setAttribute('aria-selected', 'false')
    selected = option
    if (!selected) return input.removeAttribute('aria-activedescendant')
    selected.setAttribute('aria-selected', 'true')
    input.setAttribute('aria-activedescendant', selected.id)
    selected.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  }
  function showResults() {
    const text = input.value.trim().toLowerCase()
    const matches = (label) => label.toLowerCase().includes(text)
    results.replaceChildren()
    results.scrollTop = 0
    let count = 0
    function group(name, rows) {
      if (!rows.length) return
      const section = document.createElement('div')
      section.setAttribute('role', 'group')
      section.setAttribute('aria-label', name)
      const heading = document.createElement('strong')
      heading.textContent = rows.length > 12 && text ? name + ' · 前 12 项，共 ' + rows.length + ' 项' : name
      heading.setAttribute('aria-hidden', 'true')
      section.append(heading)
      for (const [label, href, detail, icon] of text ? rows.slice(0, 12) : rows) {
        const a = document.createElement('a')
        a.href = href
        a.id = 'deskOption' + count++
        a.tabIndex = -1
        a.setAttribute('role', 'option')
        a.setAttribute('aria-selected', 'false')
        if (icon) a.append(icon.cloneNode(true))
        const title = document.createElement('span')
        title.textContent = label
        a.append(title)
        if (detail) {
          const meta = document.createElement('small')
          meta.textContent = detail
          a.append(meta)
        }
        section.append(a)
      }
      results.append(section)
    }
    const navRows = links.map((link) => [
      link.getAttribute('aria-label'),
      link.hash,
      link.hasAttribute('aria-current') ? '当前栏目' : '',
      link.querySelector('svg'),
    ])
    group(
      '栏目',
      navRows.filter(([label]) => matches(label)),
    )
    const content = getContent()
    const posts = getPosts()
    const sources = ['栏目和快捷入口']
    if (posts.length) sources.push('文章标题')
    if (content.moments.length) sources.push('动态')
    if (content.notes.length) sources.push('便利贴')
    id('deskScope').textContent = '当前可查找' + sources.join('、')
    group(
      '快捷入口',
      content.shortcuts.filter(([label]) => matches(label)),
    )
    if (text) {
      const writer = id('cmsNewPost').href.split('#')[0]
      group(
        '文章',
        posts
          .filter((post) => matches(post.title))
          .map((post) => [
            post.title,
            writer + '#edit=' + encodeURIComponent(post.path),
            post.draft ? '草稿' : post.archived ? '仅链接' : '已发布',
          ]),
      )
      for (const [kind, name] of [
        ['moments', '动态'],
        ['notes', '便利贴'],
      ]) {
        group(
          name,
          content[kind]
            .filter(([label]) => matches(label))
            .map(([label, hash]) => {
              const start = Math.max(0, label.toLowerCase().indexOf(text) - 24)
              const end = start + Math.max(80, text.length + 24)
              const excerpt = (start ? '…' : '') + label.slice(start, end).replace(/\s+/g, ' ')
              return [excerpt + (label.length > end ? '…' : ''), hash]
            }),
        )
      }
    }
    status.textContent = count ? '显示 ' + count + ' 项' : '没有找到匹配项，试试更短的关键词'
    status.classList.toggle('desk-sr', Boolean(count))
    select(text ? results.querySelector('a') : null)
  }
  function find() {
    if (document.querySelector('dialog[open]')) return
    open(null)
    input.value = ''
    showResults()
    search.showModal()
  }
  document.querySelectorAll('[data-open-search]').forEach((button) => (button.onclick = find))
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !e.isComposing) {
      e.preventDefault()
      if (search.open) search.close()
      else find()
    }
  })
  input.oninput = showResults
  input.onkeydown = (e) => {
    if (e.isComposing || e.keyCode === 229) return
    if (e.key === 'Enter') {
      e.preventDefault()
      selected?.click()
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const items = [...results.querySelectorAll('a')]
      const index = items.indexOf(selected)
      const next = e.key === 'ArrowDown' ? index + 1 : index <= 0 ? items.length - 1 : index - 1
      if (items.length) select(items[next % items.length])
    }
  }
  search.onclick = (e) => {
    if (e.target.closest('a,button')) search.close()
    else if (e.target === search) {
      const r = search.getBoundingClientRect()
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
        search.close()
    }
  }
  search.onclose = () => {
    if (search.open) return
    select(null)
    results.replaceChildren()
    input.value = ''
  }
  document.querySelector('.skip-link').onclick = (event) => {
    const heading = document.querySelector('.admin-panel:not([hidden]) h1')
    if (!heading) return
    event.preventDefault()
    heading.tabIndex = -1
    heading.focus()
  }

  // One animation per surface. Read its interpolated values before cancelling
  // so a second click can redirect the in-flight transition immediately.
  const effects = new Map()
  function track(node, animation) {
    effects.get(node)?.cancel()
    effects.set(node, animation)
    animation.onfinish = () => {
      if (effects.get(node) === animation) effects.delete(node)
    }
  }
  function reveal(node, offset) {
    if (motionPref.matches || !node.animate) return
    const prev = effects.get(node)
    const style = prev && getComputedStyle(node)
    const from = prev
      ? { opacity: style.opacity, transform: style.transform }
      : { opacity: 0.68, transform: 'translateY(' + offset + 'px)' }
    track(
      node,
      node.animate([from, { opacity: 1, transform: 'none' }], {
        duration: offset > 3 ? 210 : 140,
        easing: 'cubic-bezier(.2,.8,.2,1)',
      }),
    )
  }
  // Follow the native selected state. Only the background travels, never the hit target.
  if (window.KeyframeEffect && 'pseudoElement' in KeyframeEffect.prototype) {
    new MutationObserver((changes) => {
      if (motionPref.matches || effects.has(id('deskPages'))) return
      for (const { target: before, oldValue } of changes) {
        if (oldValue !== 'true' && oldValue !== 'page') continue
        const group = before.parentElement
        if (!group?.matches('.btn-group,.desk-filters,.status-tabs')) continue
        const next = group.querySelector(':scope > [aria-pressed=true],:scope > [aria-current=page]')
        if (!next || before === next || !before.offsetWidth || !next.offsetWidth) continue
        const from = before.getBoundingClientRect()
        const to = next.getBoundingClientRect()
        if (Math.abs(from.top - to.top) > 2 || getComputedStyle(next, '::before').content === 'none') continue
        const live = new DOMMatrixReadOnly(getComputedStyle(before, '::before').transform)
        const dx = from.left + live.e - to.left
        const scale = (from.width * live.a) / to.width
        track(
          group,
          next.animate(
            [{ transform: 'translateX(' + dx + 'px) scaleX(' + scale + ')' }, { transform: 'none' }],
            { duration: 210, easing: 'cubic-bezier(.2,.8,.2,1)', pseudoElement: '::before' },
          ),
        )
      }
    }).observe(id('deskPages'), {
      subtree: true,
      attributeFilter: ['aria-pressed', 'aria-current'],
      attributeOldValue: true,
    })
  }
  motionPref.addEventListener('change', () => {
    effects.forEach((item) => item.cancel())
    effects.clear()
  })
  for (const target of [
    'adminPublishTable',
    'adminPostTable',
    'adminUserTable',
    'adminCommentTable',
    'adminMediaGrid',
    'adminMusicLibrary',
    'momentsList',
    'notesList',
    'releaseLog',
    'sceneOrder',
    'studioInbox',
    'recordList',
    'filmAdminList',
  ]) {
    const node = id(target)
    if (!node) continue
    new MutationObserver(() => {
      if (!effects.has(id('deskPages')) && node.getClientRects().length) reveal(node, 3)
    }).observe(node, { childList: true, attributeFilter: ['data-view'] })
  }
  return {
    activate(section, changed) {
      open(null)
      const link = links.find((link) => link.dataset.adminSection === section)
      let group = link.previousElementSibling
      while (group && !group.matches('.nav-group')) group = group.previousElementSibling
      id('deskGroup').textContent = group?.textContent || '管理后台'
      id('deskLocation').textContent = link.getAttribute('aria-label')
      align()
      if (changed) reveal(id('deskPages'), 6)
    },
  }
}
