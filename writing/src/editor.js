import { CrepeBuilder } from '@milkdown/crepe/builder'
import { toolbar } from '@milkdown/crepe/feature/toolbar'
import { cursor } from '@milkdown/crepe/feature/cursor'
import { listItem } from '@milkdown/crepe/feature/list-item'
import { linkTooltip } from '@milkdown/crepe/feature/link-tooltip'
import { imageBlock } from '@milkdown/crepe/feature/image-block'
import { blockEdit } from '@milkdown/crepe/feature/block-edit'
import { placeholder } from '@milkdown/crepe/feature/placeholder'
import { table } from '@milkdown/crepe/feature/table'
import { codeMirror } from '@milkdown/crepe/feature/code-mirror'
import { editorViewCtx, remarkStringifyOptionsCtx } from '@milkdown/kit/core'
import { callCommand, $prose } from '@milkdown/kit/utils'
import { isMarkActive } from '@milkdown/kit/prose'
import { clearTextInCurrentBlockCommand } from '@milkdown/kit/preset/commonmark'
import { uploadConfig } from '@milkdown/kit/plugin/upload'
import { Plugin } from '@milkdown/kit/prose/state'
import { ALargeSmall } from 'lucide'
import { extensions, insertMedia, needsSource, safeURL } from './media.js'
import { ARTICLE_FONTS, articleFontRemark, articleFontSchema } from './typography.js'

const fontIcon =
  '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  ALargeSmall.map(
    ([tag, attrs]) =>
      '<' +
      tag +
      ' ' +
      Object.entries(attrs)
        .map(([key, value]) => `${key.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase())}="${value}"`)
        .join(' ') +
      '/>',
  ).join('') +
  '</svg>'

function protectIndentedFontSpans(markdown) {
  const fonts = Object.keys(ARTICLE_FONTS).join('|')
  const leadingFontSpan = new RegExp(`^( {4,})(?=<span data-article-font="(?:${fonts})">)`, 'gm')
  return markdown.replace(leadingFontSpan, (indent) => '&#x20;' + indent.slice(1))
}

function menu(ui) {
  const label = (label) => ({ label })
  return {
    textGroup: {
      label: '正文',
      text: label('正文 Text'),
      ...Object.fromEntries(
        [1, 2, 3, 4, 5, 6].map((i) => ['h' + i, label('标题 H' + i + ' · Heading')]),
      ),
      quote: label('引用 Quote'),
      divider: label('分隔线 Divider'),
    },
    listGroup: {
      label: '列表',
      bulletList: label('无序列表 Bullet'),
      orderedList: label('有序列表 Ordered'),
      taskList: label('任务列表 Task'),
    },
    advancedGroup: {
      label: '插入',
      image: label('图片 Image'),
      codeBlock: label('代码块 Code'),
      table: label('表格 Table'),
    },
    buildMenu(builder) {
      const group = builder.addGroup('blog', '媒体')
      for (const [kind, label, icon] of [
        ['audio', '音频 Audio', '♫'],
        ['video', '视频 Video', '▷'],
        ['server', '服务器媒体 Media', '↗'],
      ]) {
        group.addItem(kind, {
          label,
          icon,
          onRun: (ctx) => {
            callCommand(clearTextInCurrentBlockCommand.key)(ctx)
            if (kind === 'server') ui.pick()
            else insertMedia(ctx, { kind })
          },
        })
      }
    },
  }
}
export function engine(root, sourceRoot, ui) {
  let crepe,
    cm,
    view,
    sourceMode = false,
    closed = false,
    busy = false,
    dirty = false,
    timer
  let value = ui.initial
  let disposeFontMenu = () => {}
  let composing = false,
    changing = false
  function outline() {
    const rows = []
    if (view && !sourceMode)
      view.state.doc.descendants((node, pos) => {
        if (node.type.name === 'heading')
          rows.push({ pos, level: node.attrs.level, text: node.textContent })
        return !node.isTextblock
      })
    ui.outline(rows)
  }
  function flush() {
    clearTimeout(timer)
    if (dirty && !composing) {
      value = cm ? cm.text() : protectIndentedFontSpans(crepe.getMarkdown())
      dirty = false
      ui.change(value)
      outline()
    }
    return value
  }
  function changed() {
    if (closed || changing || (dirty && composing)) return
    dirty = true
    clearTimeout(timer)
    if (!composing) timer = setTimeout(flush, 220)
  }
  async function visual() {
    let fontMenu
    const closeFontMenu = () => {
      fontMenu?.remove()
      fontMenu = null
      document.removeEventListener('pointerdown', outsideFontMenu, true)
      document.removeEventListener('keydown', fontMenuKeydown, true)
    }
    disposeFontMenu = closeFontMenu
    const outsideFontMenu = (event) => {
      if (fontMenu && !fontMenu.contains(event.target)) closeFontMenu()
    }
    const fontMenuKeydown = (event) => {
      if (!fontMenu) return
      if (event.key === 'Escape') {
        event.preventDefault()
        closeFontMenu()
        view?.focus()
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const items = [...fontMenu.querySelectorAll('button')]
        const index = items.indexOf(document.activeElement)
        const delta = event.key === 'ArrowDown' ? 1 : -1
        items[(index + delta + items.length) % items.length]?.focus()
        event.preventDefault()
      }
    }
    const showFontMenu = (ctx) => {
      const editorView = ctx.get(editorViewCtx)
      const selection = editorView.state.selection
      if (selection.empty) {
        ui.notice('先选中要更改字体的文字。')
        return
      }
      closeFontMenu()
      fontMenu = document.createElement('div')
      fontMenu.className = 'writer-font-menu'
      fontMenu.setAttribute('role', 'menu')
      fontMenu.setAttribute('aria-label', '选择正文文字字体')
      const options = [
        { value: '', label: '正文默认' },
        ...Object.entries(ARTICLE_FONTS).map(([value, label]) => ({ value, label })),
      ]
      for (const option of options) {
        const item = document.createElement('button')
        item.type = 'button'
        item.setAttribute('role', 'menuitem')
        item.textContent = option.label
        if (option.value) item.classList.add('writer-font--' + option.value)
        item.addEventListener('pointerdown', (event) => event.preventDefault())
        item.addEventListener('click', () => {
          const state = editorView.state
          const from = Math.max(0, Math.min(selection.from, state.doc.content.size))
          const to = Math.max(from, Math.min(selection.to, state.doc.content.size))
          const markType = state.schema.marks.article_font
          let transaction = state.tr.removeMark(from, to, markType)
          if (option.value) transaction = transaction.addMark(from, to, markType.create({ font: option.value }))
          editorView.dispatch(transaction.scrollIntoView())
          closeFontMenu()
          editorView.focus()
        })
        fontMenu.append(item)
      }
      root.append(fontMenu)
      const rect = editorView.coordsAtPos(selection.from)
      const box = fontMenu.getBoundingClientRect()
      const left = Math.max(8, Math.min(rect.left, innerWidth - box.width - 8))
      const top = rect.bottom + box.height + 12 <= innerHeight ? rect.bottom + 8 : Math.max(8, rect.top - box.height - 8)
      fontMenu.style.left = left + 'px'
      fontMenu.style.top = top + 'px'
      document.addEventListener('pointerdown', outsideFontMenu, true)
      document.addEventListener('keydown', fontMenuKeydown, true)
      fontMenu.querySelector('button')?.focus()
    }
    const editor = new CrepeBuilder({ root, defaultValue: value, preserveSource: true })
      .addFeature(cursor)
      .addFeature(listItem)
      .addFeature(toolbar, {
        boldLabel: '粗体',
        italicLabel: '斜体',
        linkLabel: '链接',
        codeLabel: '行内代码',
        strikethroughLabel: '删除线',
        buildToolbar(builder) {
          builder.addGroup('blog-font', '字体').addItem('font-family', {
            icon: fontIcon,
            label: '更改所选文字的字体',
            active: (ctx) => isMarkActive(ctx.get(editorViewCtx).state, articleFontSchema.type(ctx)),
            onRun: showFontMenu,
          })
        },
      })
      .addFeature(linkTooltip, { inputPlaceholder: '粘贴链接' })
      .addFeature(table)
      .addFeature(codeMirror, { languages: [], copyText: '复制', searchPlaceholder: '搜索语言' })
      .addFeature(placeholder, { text: '开始书写，输入 / 插入内容', mode: 'doc' })
      .addFeature(blockEdit, menu(ui))
      .addFeature(imageBlock, {
        onUpload: ui.upload,
        proxyDomURL: (url) => (safeURL(url, true) ? url : ''),
        blockCaptionPlaceholderText: '图片替代文本',
        blockUploadButton: '选择图片',
        inlineUploadButton: '上传',
        blockConfirmButton: '插入',
        blockUploadPlaceholderText: '或粘贴图片链接',
        inlineUploadPlaceholderText: '图片链接',
        onImageLoadError: () => ui.notice('图片暂时无法加载，请检查地址或部署状态。'),
      })
    editor.editor
      .config((ctx) => {
        ctx.update(remarkStringifyOptionsCtx, (previous) => ({
          ...previous,
          handlers: {
            ...previous.handlers,
            articleFont(node, _parent, state, info) {
              if (!ARTICLE_FONTS[node.font]) return state.containerPhrasing(node, info)
              return '<span data-article-font="' + node.font + '">' + state.containerPhrasing(node, info) + '</span>'
            },
          },
        }))
        return ctx.update(uploadConfig.key, (config) => ({
          ...config,
          enableHtmlFileUploader: false,
          uploader: async (files, schema) => {
            const paths = await Promise.all(Array.from(files, (f) => ui.upload(f)))
            return closed
              ? []
              : paths
                  .filter(Boolean)
                  .map((src) => schema.nodes['image-block'].create({ src, alt: '图片说明' }))
          },
        }))
      })
      .use(extensions(ui))
      .use([articleFontRemark, articleFontSchema])
      .use(
        $prose(
          () =>
            new Plugin({
              props: {
                handleClick(_view, _pos, event) {
                  if (event.target.closest('a')) {
                    event.preventDefault()
                    return true
                  }
                  return false
                },
              },
              view: () => ({
                update(next, prev) {
                  if (prev.doc !== next.state.doc) changed()
                },
              }),
            }),
        ),
      )
    await editor.create()
    if (closed) {
      disposeFontMenu()
      await editor.destroy()
      return
    }
    crepe = editor
    view = editor.editor.action((ctx) => ctx.get(editorViewCtx))
    view.dom.setAttribute('aria-label', '文章正文')
    if (
      root.querySelectorAll('.writer-media').length !==
      (value.match(/^\{\{< (?:audio|video) src=/gm) || []).length
    ) {
      await editor.destroy()
      crepe = null
      view = null
      ui.notice('部分媒体不能安全转换，已切换到源码。')
      throw Error('Media count mismatch')
    }
  }
  async function mode(toSource, external) {
    if (closed || busy || composing) return
    busy = true
    try {
      if (external === undefined) flush()
      else {
        dirty = false
        value = external
      }
      changing = true
      disposeFontMenu()
      if (!toSource && needsSource(value)) {
        ui.notice('正文含扩展语法，已保留原文并切换到源码。')
        toSource = true
      }
      if (toSource) {
        const { source } = await import('./source.js')
        if (closed) return
        cm?.destroy()
        cm = source(sourceRoot, value, changed, ui.dark())
      } else {
        if (!crepe) await visual()
        else if (crepe.getMarkdown() !== value) crepe.setMarkdown(value)
        if (closed) return
        cm?.destroy()
        cm = null
      }
      root.hidden = toSource
      sourceRoot.hidden = !toSource
      sourceMode = toSource
      ui.mode(toSource)
      outline()
    } catch (e) {
      console.error(e)
      if (!closed && !toSource) {
        busy = false
        return mode(true, value)
      }
      ui.notice('编辑器加载失败，请保留当前页面并重试。')
    } finally {
      changing = false
      busy = false
    }
  }
  return {
    mode,
    flush,
    get ready() {
      return !composing && !busy && (cm || view)
    },
    get dirty() {
      return dirty
    },
    composition(on) {
      composing = on
      if (!on && dirty) changed()
    },
    theme: (dark) => cm?.theme(dark),
    find: () => cm?.find(),
    go(pos) {
      view?.nodeDOM(pos)?.scrollIntoView({ block: 'start', behavior: 'instant' })
    },
    active() {
      let last
      for (const el of root.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
        if (el.getBoundingClientRect().top > 150) break
        last = el
      }
      return last ? view.posAtDOM(last, 0) - 1 : null
    },
    insert(asset) {
      if (closed || busy) return false
      if (cm) cm.insert('\n\n' + asset.reference + '\n\n')
      else {
        const { selection, schema, tr } = view.state
        const node =
          asset.type === 'img'
            ? schema.nodes['image-block'].create({ src: asset.url, alt: '图片说明' })
            : schema.nodes.blog_media.create({
                kind: asset.type,
                src: asset.url,
                poster: asset.poster || '',
              })
        const pos = selection.$from
        if (
          selection.empty &&
          pos.depth &&
          pos.parent.isTextblock &&
          pos.parent.content.size &&
          pos.parentOffset === 0
        )
          tr.insert(pos.before(), node)
        else tr.replaceSelectionWith(node)
        view.dispatch(tr.scrollIntoView())
        view.focus()
      }
      return true
    },
    destroy() {
      closed = true
      disposeFontMenu()
      clearTimeout(timer)
      cm?.destroy()
      crepe?.destroy()
    },
  }
}
