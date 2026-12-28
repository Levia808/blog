import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'

const feeds = [
  {
    name: '蓝点网',
    url: 'https://www.landian.news/feed',
    article: /^https:\/\/www\.landian\.news\/archives\/\d+\.html$/,
  },
  { name: '少数派', url: 'https://sspai.com/feed', article: /^https:\/\/sspai\.com\/post\/\d+$/ },
]
const pageSize = 4
const valid = (item) =>
  typeof item?.title === 'string' &&
  item.title.length > 0 &&
  item.title.length <= 300 &&
  Number.isFinite(new Date(item.date).getTime()) &&
  typeof item.date === 'number' &&
  typeof item.link === 'string' &&
  feeds.some((feed) => feed.name === item.source && feed.article.test(item.link))

async function readFeed(feed) {
  const response = await fetch(feed.url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    cache: 'no-cache',
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw Error(feed.name)
  const xml = await response.text()
  if (xml.length > 1000000 || /<!DOCTYPE/i.test(xml)) throw Error(feed.name)
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const items = [...doc.querySelectorAll('rss > channel > item')]
    .map((node) => {
      const field = (name) => node.querySelector(name)?.textContent.trim() || ''
      return {
        source: feed.name,
        title: field('title'),
        link: field('link'),
        date: Date.parse(field('pubDate')),
      }
    })
    .filter(valid)
  if (!items.length || doc.querySelector('parsererror')) throw Error(feed.name)
  return items
}

function savedItems(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || '[]').filter(valid)
  } catch {
    return []
  }
}

function Icon({ name }) {
  const ref = useRef(null)
  useEffect(() => {
    ref.current.replaceChildren(window.adminIcon(name))
  }, [name])
  return <i ref={ref} data-icon={name} aria-hidden="true" />
}

function News({ storageKey, items, failed, loading, retry, notify }) {
  const [saved, setSaved] = useState(() => savedItems(storageKey))
  const [library, setLibrary] = useState(false)
  const [page, setPage] = useState(0)
  const list = library ? saved : items
  const pages = Math.ceil(list.length / pageSize)
  const current = Math.max(0, Math.min(page, pages - 1))
  function toggle(item) {
    try {
      const existing = savedItems(storageKey)
      const remove = existing.some((entry) => entry.link === item.link)
      const next = remove ? existing.filter((entry) => entry.link !== item.link) : [item, ...existing]
      localStorage.setItem(storageKey, JSON.stringify(next))
      setSaved(next)
      notify(remove ? '已移出选题夹' : '已保存到本机选题夹', 'success')
    } catch {
      notify('无法更新选题夹，请检查浏览器存储空间。', 'error')
    }
  }
  useEffect(() => {
    const update = (e) => {
      if (!e.key || e.key === storageKey) setSaved(savedItems(storageKey))
    }
    window.addEventListener('storage', update)
    return () => window.removeEventListener('storage', update)
  }, [storageKey])
  return (
    <>
      <div className="desk-caption">
        <h2>
          <span aria-hidden="true">04</span>科技快讯
        </h2>
        <div className="desk-filters" role="group" aria-label="科技快讯视图">
          {['最新', '选题夹'].map((name, i) => (
            <button
              key={name}
              aria-pressed={library === !!i}
              onClick={() => {
                setLibrary(!!i)
                setPage(0)
              }}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      {list.length > 0 ? (
        <ol key={library + ':' + current} aria-busy={!library && loading}>
          {list.slice(current * pageSize, (current + 1) * pageSize).map((item) => {
            const pinned = saved.some((entry) => entry.link === item.link)
            const date = new Date(item.date)
            const stamp = date.toLocaleString('zh-CN', {
              month: '2-digit',
              day: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
              hourCycle: 'h23',
              ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }),
            })
            return (
              <li key={item.link}>
                <a href={item.link} target="_blank" rel="noopener noreferrer" title={item.title}>
                  <strong>{item.title}</strong>
                  <small>
                    {item.source}
                    <time dateTime={date.toISOString()}>{stamp}</time>
                  </small>
                </a>
                <button
                  aria-pressed={pinned}
                  title={pinned ? '移出选题夹' : '加入选题夹'}
                  aria-label={'收藏选题 ' + item.title}
                  onClick={() => toggle(item)}
                >
                  <Icon name="bookmark" />
                </button>
              </li>
            )
          })}
        </ol>
      ) : (
        <p role="status">
          {library
            ? '在「最新」中收藏感兴趣的新闻，选题会保存在此浏览器。'
            : loading
              ? '正在读取新闻…'
              : '暂时无法读取新闻。'}
        </p>
      )}
      <div className="news-foot">
        <small role="status">
          {library
            ? '本机收藏 · ' + saved.length
            : failed.length
              ? failed.join('、') + '未更新'
              : loading
                ? '更新中…'
                : feeds.map((feed) => feed.name).join(' · ')}
        </small>
        {!library && failed.length > 0 && (
          <button className="desk-link" onClick={retry} disabled={loading}>
            重试
          </button>
        )}
        {pages > 1 && (
          <div>
            <button aria-label="上一页快讯" disabled={!current} onClick={() => setPage(current - 1)}>
              <Icon name="chevron-left" />
            </button>
            <small>
              {current + 1} / {pages}
            </small>
            <button
              aria-label="下一页快讯"
              disabled={current + 1 === pages}
              onClick={() => setPage(current + 1)}
            >
              <Icon name="chevron-right" />
            </button>
          </div>
        )}
      </div>
    </>
  )
}

// Public RSS has its own lifecycle. Neither a timeout nor a retry holds the admin data refresh open.
export function mountNews(profileId, notify) {
  const root = createRoot(document.getElementById('deskNews'))
  const cache = new Map()
  let failed = [],
    loading = false,
    last = 0
  function draw() {
    const unique = new Map([...cache.values()].flat().map((item) => [item.link, item]))
    const items = [...unique.values()].sort((a, b) => b.date - a.date)
    root.render(
      <News
        storageKey={'blog.admin.topics.' + profileId}
        items={items}
        loading={loading}
        failed={failed.map((feed) => feed.name)}
        retry={() => refresh(failed)}
        notify={notify}
      />,
    )
  }
  async function refresh(sources = feeds) {
    if (loading || document.querySelector('[data-admin-panel=dashboard]').hidden || document.hidden) return
    loading = true
    draw()
    const results = await Promise.allSettled(sources.map(readFeed))
    failed = sources.filter((feed, index) => {
      const result = results[index]
      if (result.status === 'fulfilled') cache.set(feed.name, result.value)
      return result.status === 'rejected'
    })
    last = Date.now()
    loading = false
    draw()
  }
  const check = () => {
    if (Date.now() - last >= 600000) refresh()
  }
  document.addEventListener('visibilitychange', check)
  setInterval(check, 60000)
  return { check, refresh }
}
