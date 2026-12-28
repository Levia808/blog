import {
  createElement,
  Bell,
  Bookmark,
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
  Play,
  Pause,
  Info,
  TriangleAlert,
  ArrowLeft,
  Tv,
  List,
  Grid2X2,
  Film,
  LayoutDashboard,
  FileText,
  Activity,
  StickyNote,
  Disc3,
  MessageSquare,
  Folder,
  Music,
  AudioLines,
  SlidersHorizontal,
  Image,
  History,
  Link2,
  Upload,
  ImagePlus,
  ImageOff,
  Trash2,
  Check,
  Tags,
  KeyRound,
  ChevronLeft,
  ListChecks,
  ScanSearch,
  Download,
  ArrowUp,
  ArrowDown,
  Heart,
  Pin,
  LockKeyhole,
  EyeOff,
} from 'lucide'
const icons = {
  'panel-left': PanelLeft,
  'chevron-right': ChevronRight,
  ellipsis: Ellipsis,
  play: Play,
  pause: Pause,
  info: Info,
  warning: TriangleAlert,
  bell: Bell,
  bookmark: Bookmark,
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
  'arrow-left': ArrowLeft,
  tv: Tv,
  list: List,
  grid: Grid2X2,
  film: Film,
  dashboard: LayoutDashboard,
  posts: FileText,
  moments: Activity,
  notes: StickyNote,
  perception: Disc3,
  comments: MessageSquare,
  media: Folder,
  music: Music,
  player: AudioLines,
  settings: SlidersHorizontal,
  scenes: Image,
  releases: History,
  platform: Link2,
  upload: Upload,
  'image-plus': ImagePlus,
  'image-off': ImageOff,
  trash: Trash2,
  check: Check,
  tags: Tags,
  key: KeyRound,
  'chevron-left': ChevronLeft,
  tasks: ListChecks,
  scan: ScanSearch,
  download: Download,
  up: ArrowUp,
  down: ArrowDown,
  heart: Heart,
  pin: Pin,
  lock: LockKeyhole,
  hidden: EyeOff,
}
function adminIcon(name) {
  return createElement(icons[name], { 'aria-hidden': true, 'stroke-width': 1.65 })
}
window.adminIcon = adminIcon
for (const el of document.querySelectorAll('.admin-workspace i[data-icon]')) {
  if (Object.hasOwn(icons, el.dataset.icon)) el.replaceChildren(adminIcon(el.dataset.icon))
}

// Each collection remembers its own view. Buttons keep native keyboard activation.
for (const group of document.querySelectorAll('[data-views]')) {
  const target = document.getElementById(group.dataset.views)
  const buttons = group.querySelectorAll('button[data-view]')
  const key = 'blog.admin.' + group.dataset.views + '.view'
  const apply = (mode) => {
    target.dataset.view = mode
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.view === mode))
  }
  try {
    const saved = localStorage.getItem(key)
    if (saved === 'list' || saved === 'grid') apply(saved)
  } catch {}
  for (const button of buttons)
    button.onclick = () => {
      apply(button.dataset.view)
      try {
        localStorage.setItem(key, button.dataset.view)
      } catch {}
    }
}
