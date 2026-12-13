import React from 'react'
import { createRoot } from 'react-dom/client'
import { parse } from 'yaml'
import { App } from './app.jsx'

export async function start() {
  const response = await fetch('config.yml', { cache: 'no-store' })
  if (!response.ok) throw new Error('未能加载文章字段配置。')
  const config = parse(await response.text())
  const collection = config.collections?.find((item) => item.name === 'posts')
  if (!collection?.fields?.some((field) => field.name === 'body' && field.widget === 'markdown'))
    throw new Error('文章字段配置不完整。')

  window.React = React
  const stylesheet = document.createElement('link')
  stylesheet.rel = 'stylesheet'
  const stylesheetUrl = new URL('writing/workspace.css', window.location.href)
  stylesheetUrl.searchParams.set('v', window.BLOG_ASSET_VERSION || 'dev')
  stylesheet.href = stylesheetUrl.href
  document.head.append(stylesheet)
  await new Promise((resolve, reject) => {
    stylesheet.onload = resolve
    stylesheet.onerror = () => reject(new Error('文章编辑器样式加载失败。'))
  })
  const root = document.getElementById('writingRoot')
  if (!root) throw new Error('找不到文章编辑器挂载点。')
  createRoot(root).render(React.createElement(App, {
    schema: Object.fromEntries(collection.fields.map((field) => [field.name, field])),
  }))
}
