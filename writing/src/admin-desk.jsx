import React, { useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { mountNews } from './admin-news'
import { createRoot } from 'react-dom/client'
import { motion } from 'motion/react'
import { NumberTicker } from './magicui/number-ticker'
import { MagicCard } from './magicui/magic-card'
import { mountChrome } from './admin-navigation'
import { mountScrollbar } from './admin-scrollbar'

mountScrollbar()
const motionPref = matchMedia('(prefers-reduced-motion: reduce)')
const themeKey = 'blog.admin.theme'
const toggles = ['themeToggle', 'mobileThemeToggle'].map((id) => document.getElementById(id))
function applyTheme(theme) {
  const dark = theme !== 'light'
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
  document.querySelector('meta[name="theme-color"]').content = dark ? '#101011' : '#faf9f6'
  for (const button of toggles) button.setAttribute('aria-label', dark ? '切换到浅色模式' : '切换到深色模式')
}
// A single snapshot keeps cards, foreground and canvas in sync.
// Retarget a pending change using the latest choice, even before first paint.
let selectedTheme = document.documentElement.dataset.theme
let switching
function switchTheme(theme) {
  selectedTheme = theme === 'light' ? 'light' : 'dark'
  switching?.skipTransition()
  if (!document.startViewTransition || motionPref.matches || document.hidden) {
    applyTheme(selectedTheme)
    return
  }
  const root = document.documentElement
  const transition = document.startViewTransition(() => {
    root.classList.add('desk-theme-switch')
    applyTheme(selectedTheme)
  })
  switching = transition
  // Cancelling an obsolete snapshot rejects ready, but still runs the update.
  transition.ready.catch((error) => {
    if (error.name !== 'AbortError') throw error
  })
  transition.finished.finally(() => {
    if (transition === switching) {
      root.classList.remove('desk-theme-switch')
      switching = null
    }
  })
}
applyTheme(selectedTheme)
motionPref.addEventListener('change', () => switching?.skipTransition())
for (const toggle of toggles)
  toggle.onclick = () => {
    const next = selectedTheme === 'dark' ? 'light' : 'dark'
    switchTheme(next)
    try {
      localStorage.setItem(themeKey, next)
    } catch {}
  }
window.addEventListener('storage', (event) => {
  if (event.key === themeKey || event.key === null) switchTheme(event.newValue)
})

const subscribe = (callback) => {
  motionPref.addEventListener('change', callback)
  return () => motionPref.removeEventListener('change', callback)
}
const weekdays = ['一', '二', '三', '四', '五', '六', '日']
const pad = (n) => String(n).padStart(2, '0')
const stamp = (d) =>
  pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + ' · ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
const repository = 'https://github.com/Levia808/blog/'

function Heatmap({ items, reduced }) {
  const [cell, setCell] = useState(null)
  const counts = Array(84).fill(0)
  const dates = new Map()
  for (const { date } of items) {
    counts[((date.getDay() + 6) % 7) * 12 + Math.floor(date.getHours() / 2)]++
    const day = date.toDateString()
    dates.set(day, (dates.get(day) || 0) + 1)
  }
  const peak = Math.max(1, ...counts)
  const summary = [
    ['提交次数', items.length],
    ['活跃天数', dates.size],
    ['单日最高', Math.max(0, ...dates.values())],
  ]
  const explain = (i) =>
    '周' +
    weekdays[Math.floor(i / 12)] +
    ' ' +
    pad((i % 12) * 2) +
    '–' +
    pad((i % 12) * 2 + 2) +
    ' 时 · ' +
    counts[i] +
    ' 次'
  return (
    <>
      <div className="heat-board">
        <div className="heat-hours" aria-hidden="true">
          {['00', '06', '12', '18', '24'].map((hour) => (
            <span key={hour}>{hour}</span>
          ))}
        </div>
        <div className="heat-days" aria-hidden="true">
          {weekdays.map((name) => (
            <span key={name}>{name}</span>
          ))}
        </div>
        <div
          className="heat-cells"
          role="group"
          aria-label="按本地时间统计，使用方向键查看每两小时的提交次数，按 Esc 清除选择"
          aria-describedby="heatReadout"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Escape') return setCell(null)
            const i = cell ?? 0
            const start = i - (i % 12)
            const next = {
              ArrowLeft: Math.max(start, i - 1),
              ArrowRight: Math.min(start + 11, i + 1),
              ArrowUp: i >= 12 ? i - 12 : i,
              ArrowDown: i < 72 ? i + 12 : i,
              Home: start,
              End: start + 11,
            }[e.key]
            if (next === undefined) return
            e.preventDefault()
            setCell(next)
          }}
          onFocus={() => setCell((i) => i ?? 0)}
          onBlur={() => setCell(null)}
          onPointerLeave={(e) => {
            if (e.pointerType === 'mouse' && !e.currentTarget.matches(':focus')) setCell(null)
          }}
        >
          {counts.map((value, i) => (
            <span
              key={i}
              className={cell === i ? 'lit' : ''}
              aria-hidden
              onPointerEnter={(e) => {
                if (e.pointerType === 'mouse') setCell(i)
              }}
              onClick={(e) => {
                e.currentTarget.parentElement.focus({ preventScroll: true })
                setCell(i)
              }}
              data-density={value ? Math.ceil(Math.sqrt(value / peak) * 5) : 0}
            />
          ))}
        </div>
      </div>
      <div className="heat-legend">
        <span id="heatReadout" role="status">
          {cell == null ? '本地时间 · 每格 2 小时' : explain(cell)}
        </span>
        <span aria-hidden>
          少
          {[0, 1, 2, 3, 4, 5].map((n) => (
            <i key={n} data-density={n} />
          ))}
          多
        </span>
      </div>
      <div className="desk-summary">
        {summary.map(([name, value]) => (
          <div key={name}>
            <NumberTicker value={value} reduced={reduced} />
            <small>{name}</small>
          </div>
        ))}
      </div>
    </>
  )
}

function mountClock() {
  const clock = document.getElementById('deskClock')
  const date = document.getElementById('deskDate')
  const root = createRoot(clock)
  function tick() {
    const now = new Date()
    const minute = now.getMinutes()
    const time = pad(now.getHours()) + ':' + pad(minute)
    date.textContent = now.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' })
    date.dateTime = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-')
    root.render(
      <time dateTime={time} aria-label={'本地时间 ' + time}>
        <svg viewBox="0 0 200 200" aria-hidden="true">
          {Array.from({ length: 60 }, (_, i) => (
            <g key={i} transform={'rotate(' + i * 6 + ' 100 100)'} className={i <= minute ? 'elapsed' : ''}>
              <circle cx="100" cy="6" r={i === minute ? 3.7 : i % 5 ? 1.6 : 2.3} />
              <circle cx="100" cy="13" r="1.4" />
              {i % 5 === 0 && <circle cx="100" cy="20" r="1.2" />}
            </g>
          ))}
        </svg>
        {time}
      </time>,
    )
    setTimeout(tick, 60000 - (Date.now() % 60000))
  }
  tick()
}

function CommitChart({ entries, reduced }) {
  // Bucket by local calendar day, including days with no commits and DST changes.
  const counts = new Map()
  for (const { date } of entries) {
    const key = date.toDateString()
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  const today = new Date()
  const days = Array.from({ length: 21 }, (_, i) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 20 + i)
    return { label: stamp(date).slice(0, 5), count: counts.get(date.toDateString()) || 0 }
  })
  const peak = Math.max(...days.map((day) => day.count))
  if (!peak) return null
  return (
    <figure className="desk-trend">
      <div role="img" aria-label={days.map((day) => day.label + ' ' + day.count + ' 次').join('，')}>
        {days.map(({ label, count }) => (
          <span key={label} title={label + ' · ' + count + ' 次'}>
            <motion.i
              initial={reduced ? false : { scaleY: 0 }}
              animate={{ scaleY: Math.ceil((count / peak) * 10) / 10 }}
              transition={{ duration: reduced ? 0 : 0.36, ease: [0.2, 0.8, 0.2, 1] }}
            />
          </span>
        ))}
      </div>
      <figcaption>
        <span>{days[0].label}</span>最近 {entries.length} 次中的每日提交<span>{days.at(-1).label}</span>
      </figcaption>
    </figure>
  )
}

function Activity({ entries, status }) {
  const [limit, setLimit] = useState(100)
  const reduced = useSyncExternalStore(subscribe, () => motionPref.matches)
  const history = document.getElementById('historyRoot')
  if (!entries?.length) {
    const state = entries ? 'desk-placeholder' : 'desk-wait'
    return (
      <>
        <div className={'desk-tile desk-activity ' + state} role="status">
          <div className="desk-caption">
            <h2>
              <span aria-hidden="true">02</span>仓库活跃度
            </h2>
          </div>
          <p>{entries ? status || '仓库暂无提交' : '正在读取提交记录…'}</p>
        </div>
        {!entries &&
          createPortal(
            <div className="desk-tile desk-history desk-wait" aria-hidden="true">
              <div className="desk-caption">
                <h2>
                  <span aria-hidden="true">06</span>最近提交
                </h2>
              </div>
            </div>,
            history,
          )}
      </>
    )
  }
  const activeLimit = entries.length <= 60 ? Math.min(60, limit) : limit
  const items = entries.slice(0, activeLimit)
  return (
    <>
      <MagicCard className="desk-activity" reduced={reduced}>
        <div className="desk-caption">
          <h2>
            <span aria-hidden="true">02</span>仓库活跃度
          </h2>
          {entries.length > 30 && (
            <div className="desk-filters" role="group" aria-label="参与统计的最近提交数">
              {[30, 60, 100]
                .filter((n) => n !== 100 || entries.length > 60)
                .map((n) => (
                  <button key={n} onClick={() => setLimit(n)} aria-pressed={activeLimit === n}>
                    {n} 次
                  </button>
                ))}
            </div>
          )}
        </div>
        <Heatmap items={items} reduced={reduced} />
      </MagicCard>
      {createPortal(
        <MagicCard className="desk-history" reduced={reduced}>
          <div className="desk-caption">
            <h2>
              <span aria-hidden="true">06</span>最近提交
            </h2>
            <a href={repository + 'commits/main/'} target="_blank" rel="noopener" className="desk-link">
              全部记录
            </a>
          </div>
          <CommitChart entries={entries} reduced={reduced} />
          <ol>
            {entries.slice(0, 4).map(({ sha, title, date }) => (
              <li key={sha}>
                <a href={repository + 'commit/' + sha} target="_blank" rel="noopener" title={title}>
                  <strong>{title}</strong>
                  <small>
                    <code>{sha.slice(0, 7)}</code>
                    <time dateTime={date.toISOString()}>{stamp(date)}</time>
                  </small>
                </a>
              </li>
            ))}
          </ol>
        </MagicCard>,
        history,
      )}
    </>
  )
}

window.createAdminDesk = ({ profileId, notify, ghFetch, getGhToken, repo, getPosts, getContent }) => {
  mountClock()
  const root = createRoot(document.getElementById('activityRoot'))
  const draw = (entries, status) => root.render(<Activity entries={entries} status={status} />)
  const chrome = mountChrome({ getPosts, getContent, motionPref })
  let active
  async function collect() {
    if (!getGhToken()) return draw([], '连接 GitHub 后可查看提交记录')
    try {
      const data = await ghFetch('/repos/' + repo + '/commits?sha=main&per_page=100', {
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      })
      if (!Array.isArray(data)) throw Error('提交记录格式异常')
      const entries = data
        .map(({ sha, commit }) => ({
          sha,
          title: commit.message.split('\n')[0],
          date: new Date(commit.committer.date),
        }))
        .filter((entry) => Number.isFinite(+entry.date) && /^[a-f0-9]{40}$/.test(entry.sha))
      draw(entries)
    } catch (e) {
      draw([], '仓库活动未更新，可重试读取')
      throw e
    }
  }
  if (getGhToken()) draw(null)
  return {
    ...chrome,
    news: mountNews(profileId, notify),
    refresh() {
      if (!active)
        active = collect().finally(() => {
          active = null
        })
      return active
    },
  }
}
