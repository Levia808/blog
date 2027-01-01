import {validateDesign} from '../../static/js/cover-model.js'
import { LIMIT, safeURL, checkBody } from './media.js'
export function stamp(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  const tz = -d.getTimezoneOffset(),
    abs = Math.abs(tz)
  return (
    new Date(d.getTime() + tz * 60000).toISOString().slice(0, 19) +
    (tz < 0 ? '-' : '+') +
    pad(Math.floor(abs / 60)) +
    ':' +
    pad(abs % 60)
  )
}
export function validate(data, pending = false) {
  if (!data.title?.trim() || !data.body?.trim()) return '请填写标题和正文。'
  if (/[<>]/.test(data.title.replace(/<br\s*\/?>/gi, ''))) return '标题只支持竖线或 <br> 换行。'
  if (data.entry_title_color && !/^#[\da-f]{3,8}$/i.test(data.entry_title_color))
    return '请检查标题颜色。'
  if (!data.date || !Number.isFinite(Date.parse(data.date))) return '请填写有效的发布日期。'
  for (const key of ['entry_title_font_file', 'entry_title_font', 'background']) {
    if (data[key] && !safeURL(data[key], pending)) return '请检查字体和底图地址。'
  }
  if ([data.cover?.image, data.cover?.video].some((s) => s && !safeURL(s, pending)))
    return '封面地址无效。'
  if (data.cover?.design?.version === 1 && !validateDesign(data.cover.design,pending)) return '请检查全屏设计的属性和资源地址。'
  return checkBody(data.body)
}
export function uploadManager(bridge, show, restored = []) {
  const jobs = new Set()
  const pending = new Map()
  function stage(file, path, publicUrl, url = URL.createObjectURL(file)) {
    pending.set(url, { file, path, publicUrl })
    bridge.onStage?.()
    return url
  }
  for (const item of restored) stage(item.file, item.path, item.publicUrl, item.url)
  async function upload(file, kind = 'img', staging = pending) {
    if (!file) return ''
    if (
      !file.size ||
      file.size > LIMIT ||
      !(
        kind === 'video' ? /^video\/(mp4|webm|quicktime)$/ : /^image\/(jpeg|png|gif|webp|avif)$/
      ).test(file.type) ||
      /\.svgz?$/i.test(file.name)
    ) {
      bridge.notice('请使用 25 MiB 以内的有效图片或视频，暂不支持 SVG。')
      return ''
    }
    const job = { file }
    jobs.add(job)
    try {
      return await new Promise((resolve) => {
        job.cancel = () => {
          jobs.delete(job)
          show([...jobs])
          resolve('')
        }
        job.run = async () => {
          job.failed = false
          show([...jobs])
          try {
            const ext = file.type.split('/')[1].replace('quicktime', 'mov')
            const name = 'post-' + crypto.randomUUID() + '.' + ext
            const path = URL.createObjectURL(file)
            staging.set(path,{file,path:'static/media/posts/'+name,publicUrl:'/media/posts/'+name})
            if(staging===pending)bridge.onStage?.()
            if (!jobs.has(job)) return
            if (!safeURL(path, true)) throw Error('无效的附件路径')
            jobs.delete(job)
            show([...jobs])
            resolve(path)
            if(staging===pending)bridge.notice('附件已暂存，保存文章时会一同上传。')
          } catch (error) {
            if (jobs.has(job)) {
              job.failed = error.message
              show([...jobs])
            }
          }
        }
        job.run()
      })
    } catch (error) {
      jobs.delete(job)
      bridge.notice(error.message)
      return ''
    }
  }
  return {
    upload,
    jobs,
    pending,
    saved() {
      for (const url of pending.keys()) URL.revokeObjectURL(url)
      pending.clear()
      bridge.onStage?.()
    },
    destroy() {
      for (const job of jobs) job.cancel()
      for (const url of pending.keys()) URL.revokeObjectURL(url)
      pending.clear()
    },
  }
}
