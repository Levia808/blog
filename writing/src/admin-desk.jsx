import React, { useState, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import {
  createElement,
  Bell,
  Sun,
  Moon,
  Search,
  ChevronDown,
  ArrowUpRight,
  User,
  LogOut,
  X,
  Users,
  Files,
  MessagesSquare,
  RefreshCw,
  ExternalLink,
  PenLine,
  Plus,
  Ellipsis,
  PanelLeft,
  ChevronRight,
} from 'lucide'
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

const icons = {
  'panel-left': PanelLeft,
  'chevron-right': ChevronRight,
  ellipsis: Ellipsis,
  bell: Bell,
  sun: Sun,
  moon: Moon,
  search: Search,
  'chevron-down': ChevronDown,
  'arrow-up-right': ArrowUpRight,
  user: User,
  'log-out': LogOut,
  x: X,
  files: Files,
  users: Users,
  'messages-square': MessagesSquare,
  'refresh-cw': RefreshCw,
  'external-link': ExternalLink,
  'pen-line': PenLine,
  plus: Plus,
}
for (const el of document.querySelectorAll('.admin-wrap i[data-icon]')) {
  el.replaceChildren(createElement(icons[el.dataset.icon], { 'aria-hidden': true, 'stroke-width': 1.65 }))
}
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
      <div className="desk-summary">
        {summary.map(([name, value]) => (
          <div key={name}>
            <NumberTicker value={value} reduced={reduced} />
            <small>{name}</small>
          </div>
        ))}
      </div>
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
    </>
  )
}

function Activity({ entries, status }) {
  const [limit, setLimit] = useState(100)
  const reduced = useSyncExternalStore(subscribe, () => motionPref.matches)
  if (!entries)
    return (
      <>
        <div className="desk-activity desk-wait" role="status">
          <div className="desk-caption">
            <h2>仓库活跃度</h2>
          </div>
          <p>正在读取提交记录…</p>
        </div>
        <div className="desk-history desk-wait" aria-hidden="true">
          <div className="desk-caption">
            <h2>最近提交</h2>
          </div>
        </div>
      </>
    )
  const activeLimit = entries.length <= 60 ? Math.min(60, limit) : limit
  const items = entries.slice(0, activeLimit)
  if (!entries.length)
    return (
      <p className="desk-placeholder" role="status">
        {status || '仓库暂无提交'}
      </p>
    )
  return (
    <>
      <MagicCard className="desk-activity" reduced={reduced}>
        <div className="desk-caption">
          <h2>仓库活跃度</h2>
          {entries.length > 30 && (
            <div className="desk-filters" role="group" aria-label="参与统计的最近提交数">
              {[30, 60, 100]
                .filter((n) => n !== 100 || entries.length > 60)
                .map((n) => (
                  <button key={n} onClick={() => setLimit(n)} aria-pressed={activeLimit === n}>
                    近 {n} 次
                  </button>
                ))}
            </div>
          )}
        </div>
        <Heatmap items={items} reduced={reduced} />
      </MagicCard>
      <MagicCard className="desk-history" reduced={reduced}>
        <div className="desk-caption">
          <h2>最近提交</h2>
          <a href={repository + 'commits/main/'} target="_blank" rel="noopener" className="desk-link">
            全部记录
          </a>
        </div>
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
      </MagicCard>
    </>
  )
}

window.createAdminDesk = ({ ghFetch, getGhToken, repo, getPosts, getContent }) => {
  const root = createRoot(document.getElementById('activityRoot'))
  const draw = (entries, status) => root.render(<Activity entries={entries} status={status} />)
  const chrome = mountChrome({ getPosts, getContent, motionPref })
  let active
  async function collect() {
    if (!getGhToken()) return draw([], '连接 GitHub 后可查看仓库活动、草稿和近期文章')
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
    refresh() {
      if (!active)
        active = collect().finally(() => {
          active = null
        })
      return active
    },
  }
}
