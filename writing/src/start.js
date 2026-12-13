import { parse } from 'yaml'

const { CMS } = window
const React = CMS.React
const fields = new Map()
let active
export async function start() {
  const res = await fetch('config.yml', { cache: 'no-store' })
  if (!res.ok) throw Error('未能加载文章配置')
  const config = parse(await res.text())
  const posts = config.collections.find((c) => c.name === 'posts')
  const schema = Object.fromEntries(posts.fields.map((f) => [f.name, f]))
  posts.fields.unshift(
    posts.fields.splice(
      posts.fields.findIndex((f) => f.name === 'body'),
      1,
    )[0],
  )
  // A field only writes its own value. The body receives live snapshots of all siblings.
  function Metadata(props) {
    const key = props.field.get('name')
    React.useLayoutEffect(() => {
      fields.set(key, props)
      return () => fields.delete(key)
    })
    return React.createElement('i', { className: 'writing-bridge', hidden: true })
  }
  function Body(props) {
    const [Component, load] = React.useState(null)
    React.useEffect(() => {
      let cancelled = false
      const css = document.createElement('link')
      css.rel = 'stylesheet'
      css.href = 'writing/workspace.css'
      const styled = new Promise((resolve, reject) => {
        css.onload = resolve
        css.onerror = reject
      })
      document.head.append(css)
      Promise.all([import('./workspace.jsx'), styled])
        .then(([mod]) => {
          if (!cancelled) load(() => mod.Workspace)
        })
        .catch(console.error)
      return () => {
        cancelled = true
        css.remove()
      }
    }, [])
    return Component
      ? React.createElement(Component, {
          key: props.entry.get('path') || 'new',
          props,
          schema,
          fields,
          activate: (b) => {
            active = b
          },
        })
      : React.createElement(
          'div',
          { className: 'writing-mount' },
          '正在打开工作台… ',
          React.createElement('a', { href: '?editor=classic' + location.hash }, '传统编辑器'),
        )
  }
  CMS.registerFieldType('writingBody', Body)
  CMS.registerFieldType('writingMeta', Metadata)
  posts.fields = posts.fields.map(({ name, label, required, default: value }) =>
    name === 'cover'
      ? {
          ...schema.cover,
          required: true,
          collapsed: false,
          fields: schema.cover.fields.map(({ name, label }) => ({
            name,
            label,
            required: false,
            widget: 'writingMeta',
          })),
        }
      : {
          name,
          label,
          required: required ?? true,
          ...(['tags', 'categories'].includes(name)
            ? { default: [] }
            : value === undefined
              ? {}
              : { default: value }),
          widget: name === 'body' ? 'writingBody' : 'writingMeta',
        },
  )
  for (const name of ['preSave', 'postSave'])
    CMS.registerEventListener({
      name,
      handler: async ({ entry }) => {
        if (entry.get('collection') !== 'posts') return
        if (name === 'preSave' && !active) throw Error('请等待写作工作台加载。')
        await active?.[name]?.(entry.get('data').toJS())
        if (name === 'preSave') {
          // Older image-only entries omit video, while video entries include image: ''.
          const video = ['data', 'cover', 'video']
          let result = entry
          if (entry.getIn(video) === '') result = result.deleteIn(video)
          // CMS trims custom strings at both ends. Preserve leading code indentation.
          const source = active?.props.value
          if (
            typeof source === 'string' &&
            source.trimStart() !== source &&
            source.trim() === entry.getIn(['data', 'body'])
          ) {
            result = result.setIn(['data', 'body'], source.trimEnd())
          }
          if (result !== entry) return result
        }
      },
    })
  // Capture before Sveltia's Accel+S. No keyboard shortcut can commit.
  window.addEventListener(
    'keydown',
    (e) => {
      if (!active && !location.hash.startsWith('#/collections/posts/')) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (!e.isComposing) active?.local?.()
      }
    },
    true,
  )
  await CMS.init({ config: { ...config, load_config_file: false } })
}
