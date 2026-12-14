import { $node, $remark, $view } from '@milkdown/kit/utils'
import { editorViewCtx } from '@milkdown/kit/core'
import { ARTICLE_FONTS } from './typography.js'

export const LIMIT = 26214400
const shortcode =
  /^\{\{< (audio|video) src="([^"\n]*)"(?: poster="([^"\n]*)")?(?: caption="([^"\n]*)")? >\}\}$/
export function parseMedia(s) {
  const m = shortcode.exec(s)
  return m && !(m[1] === 'audio' && m[3] !== undefined)
    ? { kind: m[1], src: m[2], poster: m[3] || '', caption: m[4] || '', raw: s }
    : null
}
export function formatMedia({ kind, src, poster, caption, raw }) {
  if (raw) return raw
  return (
    '{{< ' +
    kind +
    ' src="' +
    src +
    '"' +
    (kind === 'video' && poster ? ' poster="' + poster + '"' : '') +
    (caption ? ' caption="' + caption + '"' : '') +
    ' >}}'
  )
}
export function safeURL(s, temporary = false) {
  if (!s || /[\x00-\x1f"<>\\]/.test(s) || /^\/\//.test(s) || /\.svgz?(?:[?#]|$)/i.test(s))
    return false
  try {
    const url = new URL(s, location.origin)
    return (
      (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) ||
      (temporary && url.protocol === 'blob:' && url.origin === location.origin)
    )
  } catch {
    return false
  }
}
export function needsSource(text) {
  const plain = text.replace(/^`{3,}[^\n]*\n[\s\S]*?^`{3,}\s*$/gm, '')
  // Milkdown stores leading paragraph indentation as a space entity so Markdown
  // serializers and HTML minifiers cannot mistake it for code or collapse it.
  return plain.replace(/&#x20;/gi, ' ').split(/\n\s*\n/).some((block) => {
    if (parseMedia(block.trim())) return false
    if (!/^&#x20;/i.test(block) && /^(?:    |\t)\S/.test(block)) return true
    const supportedFonts = block.replace(/<span data-article-font="([^"]+)">[\s\S]*?<\/span>/g, (span, font) =>
      ARTICLE_FONTS[font] ? '' : span,
    )
    return /\{\{[<%]|<\/?[a-z][^>]*>|<!--|^\s*\[[^\]]+\]:|^ {0,3}~~~|\$\$|^\s*\[\^/im.test(supportedFonts)
  })
}
export function checkBody(text) {
  const prose = text.replace(/^`{3,}[^\n]*\n[\s\S]*?^`{3,}\s*$/gm, '').replace(/`[^`\n]*`/g, '')
  if (
    /(?:javascript|vbscript|blob|file)\s*:|(?:\(|<|=|["'])\s*data:/i.test(prose) ||
    /<(?:script|iframe|object|embed|svg|style|form)\b|<[^>]+\bon\w+\s*=|!\[[^\]]*\]\([^)]*\.svg\b/i.test(
      prose,
    )
  )
    return '正文有临时地址、危险链接或不支持的 HTML，请在源码中检查。'
  for (const line of prose.split('\n')) {
    const m = parseMedia(line.trim())
    if (m && (!safeURL(m.src) || (m.poster && !safeURL(m.poster))))
      return '请检查音视频地址和封面。'
  }
}
export function extensions(ui) {
  const convert = $remark('blogMediaRemark', () => () => (tree, file) => {
    for (const block of tree.children) {
      if (block.type !== 'paragraph') continue
      const attrs = parseMedia(
        String(file).slice(block.position.start.offset, block.position.end.offset),
      )
      if (attrs) Object.assign(block, { type: 'blogMedia', attrs })
    }
  })
  const node = $node('blog_media', () => ({
    group: 'block',
    atom: true,
    draggable: true,
    selectable: true,
    attrs: Object.fromEntries(
      ['kind', 'src', 'poster', 'caption', 'raw'].map((k) => [k, { default: '' }]),
    ),
    toDOM: (n) => ['div', { 'data-blog-media': n.attrs.kind }, formatMedia(n.attrs)],
    parseMarkdown: {
      match: (n) => n.type === 'blogMedia',
      runner: (s, n, t) => s.addNode(t, n.attrs),
    },
    toMarkdown: {
      match: (n) => n.type.name === 'blog_media',
      runner: (s, n) => s.addNode('html', undefined, formatMedia(n.attrs)),
    },
  }))
  const view = $view(node, (ctx) => (initial, editor, getPos) => {
    const dom = document.createElement('figure')
    dom.className = 'writer-media'
    dom.contentEditable = 'false'
    let current = initial
    const video = current.attrs.kind === 'video'
    let player
    const preview = document.createElement('button')
    preview.type = 'button'
    preview.className = 'media-preview'
    preview.textContent = video ? '▷  预览视频' : '▷  试听音频'
    preview.onclick = () => {
      if (!safeURL(current.attrs.src, true)) return ui.notice('请先填写有效的媒体地址。')
      player = document.createElement(video ? 'video' : 'audio')
      player.controls = true
      player.preload = 'none'
      preview.replaceWith(player)
      update(current)
      player.play().catch(() => ui.notice('暂时无法播放，请检查地址和文件格式。'))
    }
    const head = document.createElement('div')
    const pick = document.createElement('button')
    pick.type = 'button'
    pick.textContent = '服务器媒体'
    const label = document.createElement('strong')
    label.textContent = video ? '视频' : '音频'
    head.append(label, pick)
    dom.append(head, preview)
    const inputs = {}
    const apply = (values) => {
      const pos = getPos()
      if (pos === undefined || editor.isDestroyed || editor.state.doc.nodeAt(pos) !== current)
        return
      editor.dispatch(
        editor.state.tr.setNodeMarkup(pos, null, { ...current.attrs, ...values, raw: '' }),
      )
    }
    pick.onclick = () =>
      ui.pick((asset) => {
        if (asset.type !== current.attrs.kind) return false
        apply({ src: asset.url, ...(asset.poster ? { poster: asset.poster } : {}) })
        return true
      })
    for (const [key, name] of Object.entries({
      src: label.textContent + '地址',
      ...(video ? { poster: '视频封面' } : {}),
      caption: '说明',
    })) {
      const input = document.createElement('input')
      inputs[key] = input
      input.placeholder = name
      input.setAttribute('aria-label', name)
      input.oninput = () => {
        const invalid = /["<>\r\n]/.test(input.value)
        input.setCustomValidity(invalid ? '请使用中文引号，避免破坏短代码。' : '')
        if (!invalid) apply({ [key]: input.value })
      }
      dom.append(input)
    }
    function update(n) {
      if (n.type !== initial.type || n.attrs.kind !== initial.attrs.kind) return false
      current = n
      for (const [key, input] of Object.entries(inputs))
        if (input.value !== n.attrs[key]) input.value = n.attrs[key]
      if (!player) {
        const poster = n.attrs.poster
        preview.style.backgroundImage =
          video && safeURL(poster, true) ? 'url(' + JSON.stringify(poster) + ')' : ''
        return true
      }
      for (const key of video ? ['src', 'poster'] : ['src']) {
        const url = n.attrs[key]
        if (!safeURL(url, true)) player.removeAttribute(key)
        else if (player.getAttribute(key) !== url) player.setAttribute(key, url)
      }
      return true
    }
    update(initial)
    return {
      dom,
      update,
      ignoreMutation: () => true,
      stopEvent: (e) => e.target !== dom,
      destroy() {
        if (!player) return
        player.pause()
        player.removeAttribute('src')
        player.load()
      },
    }
  })
  return [convert, node, view]
}
export function insertMedia(ctx, attrs) {
  const v = ctx.get(editorViewCtx)
  v.dispatch(
    v.state.tr.replaceSelectionWith(v.state.schema.nodes.blog_media.create(attrs)).scrollIntoView(),
  )
}
