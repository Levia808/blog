// Each editor owns the original file version. Never rebase a form automatically.
window.mountAdminSettings = function ({ getGhToken, readFile, writeFile, preview, confirmChange }) {
  const byId = (id) => document.getElementById(id)
  const editors = []
  const scenes = {
    apple: '红苹果',
    hill: '寂静山丘',
    autumn: '秋日湖畔',
    atrium: '微光庭院',
    bloom: '花与信号灯',
    museum: 'AUREUM 博物馆',
    blossom: '花开 · 无限绽放',
  }
  const menu = {
    moments: '动态',
    perception: '感知',
    habits: '追踪',
    archives: '归档',
    search: '搜索',
    tags: '标签',
    about: '关于',
  }
  function renderOrder(name) {
    const isMenu = name === 'site'
    const catalog = isMenu ? menu : scenes
    const field = byId(isMenu ? 'cfgMenu' : 'cfgScenes')
    const area = byId(isMenu ? 'menuOrder' : 'sceneOrder')
    const keys = field.value.split(',').filter((k) => Object.hasOwn(catalog, k))
    area.replaceChildren()
    if (!keys.length) return
    const set = (list, key, kind) => {
      field.value = list.join(',')
      field.dispatchEvent(new Event('input'))
      area.querySelector('[data-key="' + key + '"] ' + kind)?.focus({ preventScroll: true })
    }
    for (const key of new Set([...keys, ...Object.keys(catalog)])) {
      const i = keys.indexOf(key)
      const line = document.createElement('div')
      line.dataset.key = key
      line.className = 'studio-order'
      line.innerHTML = '<label class="form-switch"><input class="form-check-input" type="checkbox" role="switch"> ' + catalog[key] + '</label>'
      const check = line.querySelector('input')
      check.checked = i >= 0
      check.disabled = field.disabled || (keys.length === 1 && i === 0)
      check.onchange = () => set(check.checked ? [...keys, key] : keys.filter((k) => k !== key), key, 'input')
      if (!isMenu) {
        const a = document.createElement('a')
        a.href = '/about/#' + key + '-scene'
        a.target = '_blank'
        a.rel = 'noopener'
        a.textContent = i === 0 ? '默认 · 查看' : i < 0 ? '已隐藏' : '查看'
        if (i < 0) a.removeAttribute('href')
        line.append(a)
      }
      for (const shift of [-1, 1]) {
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'admin-row-action'
        btn.textContent = shift < 0 ? '上移' : '下移'
        btn.setAttribute('aria-label', btn.textContent + catalog[key])
        btn.disabled = field.disabled || i < 0 || i + shift < 0 || i + shift >= keys.length
        btn.onclick = () => {
          const next = keys.slice()
          next.splice(i, 1)
          next.splice(i + shift, 0, key)
          set(next, key, 'input')
        }
        line.append(btn)
      }
      area.append(line)
    }
    if (isMenu) previewHome()
  }
  const frame = byId('homePreview')
  let loadingPreview = false
  function resizePreview() {
    const width = byId('homePhone').getAttribute('aria-pressed') === 'true' ? 390 : 1280
    const scale = Math.min(1, frame.parentElement.clientWidth / width)
    frame.style.width = width + 'px'
    frame.style.height = (width === 390 ? 750 : 740) + 'px'
    frame.style.transform = 'scale(' + scale + ')'
    frame.parentElement.style.height = Math.ceil(frame.offsetHeight * scale) + 'px'
  }
  new ResizeObserver(resizePreview).observe(frame.parentElement)
  for (const key of ['homeDesktop', 'homePhone'])
    byId(key).onclick = () => {
      for (const k of ['homeDesktop', 'homePhone']) byId(k).setAttribute('aria-pressed', String(k === key))
      resizePreview()
    }
  async function previewHome() {
    const doc = frame.contentDocument
    if (!frame.isConnected) return
    if (!doc?.querySelector('.hero-home')) {
      if (loadingPreview) return
      loadingPreview = true
      try {
        const res = await fetch('/', { credentials: 'omit' })
        if (!res.ok) throw Error()
        const page = new DOMParser().parseFromString(await res.text(), 'text/html')
        const hero = page.querySelector('.hero-home')
        const journey = page.querySelector('.home-journey')
        if (!hero || !journey) throw Error()
        const css = [...page.querySelectorAll('link[rel=stylesheet]')]
          .filter((l) => new URL(l.href).origin === location.origin)
          .map((l) => l.outerHTML)
          .join('')
        frame.onload = () => {
          previewHome()
          resizePreview()
        }
        frame.srcdoc =
          '<!doctype html><html lang="zh-CN"><head>' +
          css +
          `<style>
          body{margin:0;overflow:auto!important}
          .hero-home,.hero-home *,.home-journey{opacity:1!important;visibility:visible!important;animation:none!important;transition:none!important}
          .hero-home .hero-lines i{transform:none!important}
          .hero-home .ht-wrap{position:absolute;left:4vw;top:58vh;transform:translateY(-100%)}
          .hero-home .hero-nav{position:absolute;display:flex;justify-content:space-between;padding:0 4vw}
          .hero-home .hn-link{position:static;transform:none}
          a{pointer-events:none}
          @media(max-width:820px){.hero-home .hero-nav{display:none}}
        </style></head><body class="home-page loaded"><main class="site-main">` +
          hero.outerHTML +
          '<div class="container blog-home">' +
          journey.outerHTML +
          '</div></main></body></html>'
      } catch {
        frame.parentElement.textContent = '首页预览加载失败，请刷新重试。'
      }
      return
    }
    if (!byId('cfgHero').disabled || byId('cfgHero').value)
      doc.querySelector('.l-text').textContent = byId('cfgHero').value
    if (!byId('cfgExplore').disabled || byId('cfgExplore').value)
      doc.querySelector('.home-journey__intro p').textContent = byId('cfgExplore').value
    const keys = byId('cfgMenu')
      .value.split(',')
      .filter((k) => Object.hasOwn(menu, k))
    if (keys.length)
      doc.querySelector('#heroNav').replaceChildren(
        ...keys.map((k) => {
          const a = doc.createElement('a')
          a.className = 'hn-link'
          a.textContent = menu[k]
          return a
        }),
      )
  }
  const schemas = [
    ['site', 'cfgNav', { navBehavior: 'cfgNavBehavior', menuOrder: 'cfgMenu' }],
    ['scenes', 'scene', { sceneOrder: 'cfgScenes' }],
    [
      'welcome',
      'cfg',
      {
        heroLine: 'cfgHero',
        loaderTag: 'cfgIntro',
        latestCount: 'cfgLatest',
        exploreText: 'cfgExplore',
        typewriterText: 'cfgTypewriterText',
        typeSpeed: 'cfgTypeSpeed',
        deleteSpeed: 'cfgDeleteSpeed',
        pause: 'cfgPause',
        titleVariationFrom: 'cfgVariationFrom',
        titleVariationTo: 'cfgVariationTo',
        proximityRadius: 'cfgRadius',
        proximityFalloff: 'cfgFalloff',
      },
    ],
    ['cards', 'cfgCard', { style: 'cfgCardStyle' }],
    [
      'player',
      'playerCfg',
      Object.fromEntries(
        'enabled autoLoad showPlaylist playlistId proxyBase limit level side fontSize spacing tilt curve fade minOpacity blur smoothing inset'
          .split(' ')
          .map((key) => [key, 'player' + key[0].toUpperCase() + key.slice(1)]),
      ),
    ],
  ]
  for (const [name, prefix, fields] of schemas) {
    const path = 'data/' + name + '.yaml'
    const status = byId(
      name === 'player' ? 'playerStatus' : name === 'cards' ? 'cfgCardHint' : prefix + 'Status',
    )
    const reload = byId(prefix + 'ReloadBtn')
    const conflict = document.createElement('div')
    conflict.className = 'config-conflict'
    conflict.hidden = true
    status.after(conflict)
    const buttons = [byId(prefix + 'SaveBtn'), byId(prefix + 'SaveBtn2')].filter(Boolean)
    const inputs = Object.entries(fields).map(([key, id]) => [key, byId(id)])
    let file,
      doc,
      busy = false,
      dirty = false
    const read = (input) => {
      if (input.type === 'checkbox') {
        if (input.dataset.on) return input.checked ? input.dataset.on : input.dataset.off
        return input.checked
      }
      if (input instanceof HTMLFieldSetElement) return input.querySelector('input:checked')?.value || ''
      if (input.type === 'number') return input.valueAsNumber
      return input.value
    }
    function changes() {
      return Object.fromEntries(
        inputs
          .filter(([key, input]) => read(input) !== doc.get(key))
          .map(([key, input]) => [key, read(input)]),
      )
    }
    function update(message) {
      const changed = doc ? Object.keys(changes()) : []
      dirty = changed.length > 0
      for (const [, input] of inputs) input.disabled = busy || !doc
      reload.disabled = busy
      for (const b of buttons) b.disabled = busy || !dirty
      status.textContent = message || (dirty ? '有 ' + changed.length + ' 项未保存' : '与仓库版本一致')
      status.classList.toggle('is-dirty', dirty)
      for (const b of buttons) b.closest('.sf-actions')?.classList.toggle('has-changes', dirty)
      if (name === 'player') {
        const external = read(byId('playerShowPlaylist'))
        for (const id of [
          'playerAutoLoad',
          'playerPlaylistId',
          'playerProxyBase',
          'playerLimit',
          'playerLevel',
        ])
          byId(id).closest('label').hidden = !external && !!doc
        byId('playerCfgHint').textContent = status.textContent
      }
      if (!dirty) conflict.hidden = true
      if (name === 'cards' && doc) preview()
      if (name === 'site' || name === 'scenes') renderOrder(name)
      if (name === 'welcome' && doc) previewHome()
    }
    function errorMessage(e) {
      return [409, 422].includes(e.status) ? '保存未完成，请核对仓库版本。本地修改仍保留。' : e.message
    }
    async function load(force = false) {
      if (busy || (doc && !force)) return
      if (
        dirty &&
        !(await confirmChange({
          title: '重新加载此分组？',
          message: '本组未保存的修改将丢失。',
          confirmText: '放弃修改并重载',
          danger: true,
        }))
      )
        return
      if (!getGhToken()) return update('连接 GitHub 后可加载配置。')
      busy = true
      update('正在读取配置…')
      let result
      try {
        const next = await readFile(path)
        const parsed = AdminDocuments.documentFields(next.text)
        const values = inputs.map(([key, input]) => {
          const value = parsed.get(key)
          if (key === 'sceneOrder' || key === 'menuOrder') {
            const options = key === 'sceneOrder' ? scenes : menu
            const keys = String(value).split(',')
            if (new Set(keys).size !== keys.length || keys.some((k) => !Object.hasOwn(options, k)))
              throw Error('未知或重复的排序项，请先核对 ' + key)
          }
          if (
            value == null ||
            typeof value !== typeof read(input) ||
            (input.dataset.on && ![input.dataset.on, input.dataset.off].includes(value)) ||
            (input instanceof HTMLFieldSetElement && ![...input.elements].some(option => option.value === value)) ||
            (input.options && ![...input.options].some((option) => option.value === String(value)))
          )
            throw Error('配置缺失或格式异常：' + key)
          return value
        })
        file = next
        doc = parsed
        inputs.forEach(([, input], i) => {
          if (input.type === 'checkbox')
            input.checked = input.dataset.on ? input.dataset.on === values[i] : values[i]
          else if (input instanceof HTMLFieldSetElement) {
            for (const option of input.elements) option.checked = option.value === values[i]
          } else input.value = values[i]
        })
      } catch (e) {
        result = '读取失败，请重新加载。' + errorMessage(e)
      } finally {
        busy = false
        update(result)
      }
    }
    async function compareVersions() {
      conflict.hidden = false
      conflict.textContent = '正在核对最新版本…'
      try {
        const latest = AdminDocuments.documentFields((await readFile(path)).text)
        const lines = []
        for (const [key, input] of inputs) {
          const remote = latest.get(key)
          if (remote === doc.get(key)) continue
          const label = input.getAttribute('aria-label') || input.closest('label')?.querySelector('span')?.textContent || input.querySelector('legend')?.textContent || key
          lines.push(label + ' · 原值 ' + doc.get(key) + ' → 仓库 ' + remote)
        }
        conflict.textContent = lines.join('\n') || '文件版本已变化，请先保留本地修改，重新加载后再提交。'
      } catch {
        conflict.textContent = '暂时无法获取新版本，稍后请重新核对。'
      }
    }
    async function save() {
      if (busy || !doc || !dirty) return
      for (const [, input] of inputs) {
        if (input.required && !input.value.trim()) input.setCustomValidity('请填写有效内容')
        else input.setCustomValidity('')
        if (!input.checkValidity()) {
          const details = input.closest('details')
          if (details) details.open = true
          input.reportValidity()
          return
        }
      }
      const delta = changes()
      busy = true
      update('正在提交…')
      let result
      try {
        const text = doc.update(delta)
        const sha = await writeFile(path, text, file.sha, '更新站点设置 · ' + name)
        if (!sha) throw Error('未确认文件版本，请重新加载核对。')
        file = { text, sha }
        doc = AdminDocuments.documentFields(text)
        result = '已提交，等待站点构建。'
      } catch (e) {
        result = '未保存。' + errorMessage(e)
        if (e.status === 409) await compareVersions()
      } finally {
        busy = false
        update(result)
      }
    }
    for (const [, input] of inputs) {
      if (input.type === 'number') input.required = true
      input.addEventListener('input', () => update())
    }
    buttons.forEach((b) => b.addEventListener('click', save))
    reload.addEventListener('click', () => load(true))
    editors.push({
      panel: ['scenes', 'player'].includes(name) ? name : 'settings',
      load,
      dirty: () => dirty || busy,
    })
    update('尚未载入')
  }
  window.addEventListener('beforeunload', (event) => {
    if (editors.some((item) => item.dirty())) {
      event.preventDefault()
      event.returnValue = true
    }
  })
  return (panel) => Promise.all(editors.filter((item) => item.panel === panel).map((item) => item.load()))
}
