import { version } from '../package.json'
import { t } from './i18n.js'

const endpoint = 'https://flipclock.chucc.cn/api/diagnostics'
const key = 'flipclock.logs.' + location.pathname
const limit = 1500
let enabled = false,
  events = [],
  stats = {},
  timer,
  flushTimer,
  temporary = false
let snapshot, refresh
const ms = Math.round
function record(type, data = {}) {
  if (!enabled) return
  events.push({ at: Date.now(), type, ...data })
  if (events.length > limit) events.splice(0, events.length - limit)
}

function flush() {
  clearTimeout(flushTimer)
  flushTimer = null
  try {
    localStorage.setItem(key, JSON.stringify(events))
  } catch {
    temporary = true
  }
  refresh()
}

export function diagnostic(type, data) {
  if (!enabled) return
  record(type, data)
  if (!flushTimer) flushTimer = setTimeout(flush, 5000)
}

export function slideMetric(index, automatic, late, wait, work, frame, cached) {
  if (!enabled) return
  stats.slides = (stats.slides || 0) + 1
  stats.hits = (stats.hits || 0) + Number(cached)
  stats.maxLate = Math.max(stats.maxLate || 0, ms(late))
  stats.maxWait = Math.max(stats.maxWait || 0, ms(wait))
  stats.maxWork = Math.max(stats.maxWork || 0, ms(work))
  stats.maxDecode = Math.max(stats.maxDecode || 0, frame.decodeMs)
  if (!frame.item.video && !frame.map) stats.lateDepth = (stats.lateDepth || 0) + 1
  if (late > 150 || wait > 150 || work > 100)
    diagnostic('slow-slide', {
      index,
      automatic,
      late: ms(late),
      wait: ms(wait),
      work: ms(work),
      decode: frame.decodeMs,
      cached,
    })
}

function sample(type) {
  if (!enabled) return
  record(type, { ...snapshot(), ...stats })
  stats = {}
  flush()
}

function errorType(error) {
  const name = error?.name
  return [
    'TypeError',
    'RangeError',
    'ReferenceError',
    'SyntaxError',
    'SecurityError',
    'QuotaExceededError',
    'AbortError',
    'InvalidStateError',
  ].includes(name)
    ? name
    : 'Error'
}

export function initDiagnostics($, g, cfg) {
  const toggle = $('debugLogging'),
    upload = $('uploadLogs'),
    status = $('logStatus')
  let request
  const report = (text, ...args) => {
    status.textContent = t(text, ...args)
  }
  snapshot = () => ({
    uptime: ms(performance.now()),
    hidden: document.hidden,
    panel: $('panel').open,
    index: g.active + 1,
    photos: g.album.length,
    play: g.prefs.play,
    interval: g.prefs.period * g.prefs.unit,
    frames: g.frameCount,
    layers: document.querySelectorAll('.wallpaper').length,
    pixels: g.album[g.active]?.pixels || 0,
    heapMiB: performance.memory ? ms(performance.memory.usedJSHeapSize / 1048576) : null,
    viewport: [innerWidth, innerHeight],
    dpr: devicePixelRatio,
    weather: cfg.weatherEnabled,
    adaptive: cfg.adaptive,
    spatial: cfg.spatial,
    renderer: !$('engine').textContent
      ? 'idle'
      : $('engine').textContent.includes('WebGL')
        ? 'webgl'
        : 'canvas',
    air: [$('air').width, $('air').height],
  })
  refresh = () => {
    $('logActions').hidden = !enabled
    $('logCount').textContent = temporary
      ? t('存储不可用，日志仅在本页保留。')
      : t('本机已记录 {0} 条，最多保留 1500 条。', events.length)
  }
  function change(value) {
    if (!value) {
      request?.abort()
      sample('stop')
      clearInterval(timer)
    }
    enabled = toggle.checked = value
    status.textContent = ''
    if (enabled) {
      const browser = navigator.userAgent.match(/(?:Edg|Firefox|Chrome|Version)\/\d+/)?.[0] || 'other'
      record('start', {
        version,
        browser,
        cores: navigator.hardwareConcurrency,
        memoryGiB: navigator.deviceMemory,
      })
      sample('snapshot')
      timer = setInterval(() => sample('minute'), 60000)
    }
    refresh()
  }
  try {
    const stored = JSON.parse(localStorage.getItem(key))
    if (Array.isArray(stored)) events = stored.slice(-limit)
    if (localStorage.getItem(key + '.on') === '1') change(true)
  } catch {
    temporary = true
  }
  toggle.checked = enabled
  refresh()
  toggle.onchange = () => {
    try {
      localStorage.setItem(key + '.on', toggle.checked ? '1' : '0')
    } catch {
      temporary = true
    }
    change(toggle.checked)
  }
  for (const name of [
    'visibilitychange',
    'freeze',
    'resume',
    'webglcontextlost',
    'webglcontextrestored',
  ])
    document.addEventListener(name, () => sample(name), true)
  for (const name of ['pagehide', 'pageshow', 'offline', 'online'])
    window.addEventListener(name, () => sample(name))
  window.addEventListener('error', (e) => {
    if (enabled) diagnostic('error', { kind: errorType(e.error), line: e.lineno, column: e.colno })
  })
  window.addEventListener('unhandledrejection', (e) => {
    if (enabled) diagnostic('rejection', { kind: errorType(e.reason) })
  })
  function payload() {
    sample('snapshot')
    return JSON.stringify({ schema: 1, version, events })
  }
  $('clearLogs').onclick = () => {
    if (!confirm(t('清空本机调试日志？'))) return
    events = []
    stats = {}
    flush()
    report('本机日志已清空。')
  }
  $('exportLogs').onclick = () => {
    if (!enabled) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([payload()], { type: 'application/json' }))
    a.download = 'FlipClock-debug-' + Date.now() + '.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60000)
    report('已请求下载日志。')
  }
  upload.onclick = async () => {
    if (
      !enabled ||
      request ||
      !confirm(t('将本机调试日志发送至 flipclock.chucc.cn？服务器最多保留 14 天。'))
    )
      return
    const controller = (request = new AbortController())
    const timeout = setTimeout(() => controller.abort(), 20000)
    upload.disabled = true
    report('正在上传日志…')
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload(),
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
        signal: controller.signal,
      })
      if (!response.ok) throw Error()
      const { id } = await response.json()
      if (!/^[a-f0-9]{16}$/.test(id)) throw Error()
      report('上传成功，日志编号 {0}', id)
    } catch {
      if (enabled) report('上传失败，日志仍在本机。可稍后重试或导出。')
    } finally {
      clearTimeout(timeout)
      request = null
      upload.disabled = false
    }
  }
  return () => {
    status.textContent = ''
    refresh()
  }
}
