import { version } from '../package.json'
import { initInstall, standaloneApple } from './install.js'
import { initDiagnostics } from './diagnostics.js'
import { initSiteStats } from './siteStats.js'
import { t, initLanguage } from './i18n.js'
import { transfers } from './album/transfer.js'
import './styles/clock.css'
import './styles/panel.css'
import './styles/scene.css'
import { initClock } from './clock/clock.js'
import { initGallery } from './album/gallery.js'
import { initScenes } from './scenes/controller.js'
const $ = (id) => document.getElementById(id),
  clock = $('clock'),
  panel = $('panel'),
  display = $('display')
const defaults = {
  h24: false,
  seconds: false,
  date: false,
  plates: true,
  wake: false,
  clockVisible: true,
  scale: 96,
  photoScale: 0,
  light: 100,
  placeX: 0.5,
  placeY: 0.5,
  weatherEnabled: true,
  spatial: true,
  adaptive: true,
  shade: 22,
  blur: 0,
  tint: 45,
  tempo: 1,
}
const key = 'zheshi.settings.v2',
  cfg = { ...defaults }
try {
  const saved = JSON.parse(localStorage.getItem(key))
  for (const k in cfg) if (typeof saved?.[k] === typeof cfg[k]) cfg[k] = saved[k]
} catch {}
const reduce = matchMedia('(prefers-reduced-motion:reduce)')
const fullPath = $('corners').getAttribute('d')
const tiles = []
const { createTile, tick, syncTempo, replayFlip, tempoButtons } = initClock({
  $,
  clock,
  tiles,
  cfg,
  reduce,
  onMotionChange,
  onFlip: (...args) => flip(...args),
})
const g = initGallery({
  $,
  key,
  panel,
  reduce,
  render,
  size,
  show,
  forget: (id) => forget(id),
  isPositioning: () => editor.active,
  queueSample: () => queueSample(),
  prepareScene: (...args) => prepareScene(...args),
  openPanel,
})
const {
  syncMotion,
  flip,
  currentScene,
  sceneState,
  refreshStage,
  queueSample,
  prepareScene,
  editor,
  forget,
} = initScenes({
  $,
  g,
  clock,
  tiles,
  cfg,
  key,
  display,
  reduce,
  panel,
  show,
  size,
  replayFlip,
  onMotionChange,
  save,
})

let idleTimer,
  notice,
  lock,
  requesting = false
function size() {
  g.positionPhoto()
  $('weatherOptions').hidden = !g.hasPhoto || g.isVideo || !cfg.weatherEnabled
  $('qualityOptions').hidden = !g.hasPhoto || g.isVideo
  $('weatherGroup').hidden = g.isVideo
  $('videoHint').hidden = !g.isVideo
  const w = $('stage').clientWidth,
    h = $('stage').clientHeight,
    n = tiles.length,
    p = 1 / 12
  const availH =
    h - (cfg.date ? $('calendar').offsetHeight + parseFloat(getComputedStyle(display).gap) : 0)
  const length = n + (n - 1) * p
  const row = Math.min(w / length, availH),
    col = Math.min(w, availH / length)
  display.classList.toggle('vertical', col > row)
  if (g.hasPhoto && (cfg.photoScale < 30 || cfg.photoScale > 100)) {
    const old = currentScene().scale
    cfg.photoScale = old >= 30 && old <= 100 ? old : 52
    save()
  }
  const scale = g.hasPhoto ? cfg.photoScale : cfg.scale
  $('sizeScope').textContent = g.hasPhoto ? t('整个相册') : ''
  $('scale').value = scale
  $('scaleValue').value = scale + '%'
  const width = Math.max(8, Math.round((Math.max(row, col) * scale * 0.00982) / 2) * 2)
  const style = display.style
  style.setProperty('--w', width + 'px')
  style.setProperty('--h', width + 'px')
  style.setProperty('--gap', Math.round(width * p) + 'px')
  style.setProperty('--cut', Math.max(1, Math.round(width * (g.hasPhoto ? 0.009 : 0.012))) + 'px')
  style.setProperty('--ink', 'hsl(0 0% ' + ((g.hasPhoto ? 98 : 73) * cfg.light) / 100 + '%)')
  document.body.style.setProperty(
    '--bleed',
    1 + (cfg.blur * 6) / Math.max(1, Math.min(innerWidth, innerHeight)),
  )
  refreshStage()
}
function render() {
  syncTempo()
  for (const k in cfg) {
    const control = $(k)
    if (!control) continue
    if (typeof cfg[k] === 'boolean') control.checked = cfg[k]
    else {
      control.value = cfg[k]
      cfg[k] = Number(control.value)
      $(k + 'Value').value = cfg[k] + (k === 'blur' ? ' px' : '%')
    }
  }
  document.body.classList.toggle('photo', g.hasPhoto)
  $('edits').hidden = !g.hasPhoto
  $('weatherHint').textContent = !cfg.weatherEnabled
    ? t('所有照片已暂停天气，设置已保留')
    : g.hasPhoto
      ? t('全局开关，效果按照片保存')
      : t('导入照片后可选择天气')
  $('pick').hidden = g.hasPhoto
  display.hidden = !cfg.clockVisible
  $('editPosition').disabled = !cfg.clockVisible
  $('tintRow').hidden = !cfg.plates
  $('mode12').setAttribute('aria-pressed', String(!cfg.h24))
  $('mode24').setAttribute('aria-pressed', String(cfg.h24))
  $('frost').setAttribute('aria-pressed', String(cfg.plates))
  $('clear').setAttribute('aria-pressed', String(!cfg.plates))
  document.body.style.setProperty('--shade', cfg.shade / 100)
  document.body.style.setProperty('--blur', cfg.blur + 'px')
  display.style.setProperty('--tint', cfg.tint / 100)
  const count = cfg.seconds ? 3 : 2
  while (tiles.length < count) tiles.push(createTile())
  while (tiles.length > count) {
    const t = tiles.pop()
    t.finish?.()
    t.el.remove()
  }
  display.classList.toggle('plain', !cfg.plates)

  $('calendar').hidden = !cfg.date
  $('hour').textContent = cfg.h24 ? '24H' : '12H'
  $('hour').title = cfg.h24 ? t('切换到 12 小时制 (H)') : t('切换到 24 小时制 (H)')
  $('hour').setAttribute('aria-label', $('hour').title)
  $('secs').setAttribute('aria-pressed', String(cfg.seconds))
  tick(false)
  size()
}
function save() {
  try {
    localStorage.setItem(key, JSON.stringify(cfg))
  } catch {}
}
function set(k, v) {
  if (k === 'scale' && g.hasPhoto) {
    k = 'photoScale'
  }
  cfg[k] = v
  save()
  render()
  if (k === 'wake') syncWake()
}
async function syncWake() {
  if (!navigator.wakeLock) {
    $('wake').disabled = true
    $('wakeHint').textContent = t('当前浏览器不支持屏幕常亮')
    return
  }
  $('wakeHint').textContent = ''
  if (!cfg.wake || document.hidden) {
    const prev = lock
    lock = null
    await prev?.release().catch(() => {})
    return
  }
  if (lock || requesting) return
  requesting = true
  try {
    const handle = await navigator.wakeLock.request('screen')
    lock = handle
    handle.addEventListener('release', () => {
      if (lock !== handle) return
      lock = null
      if (cfg.wake && !document.hidden) $('wakeHint').textContent = t('系统已暂停常亮，可重新开启。')
    })
    if (!cfg.wake || document.hidden) {
      lock = null
      await handle.release()
    }
  } catch {
    $('wakeHint').textContent = t('浏览器未允许常亮，请检查省电或权限设置。')
  } finally {
    requesting = false
  }
}
function show(text) {
  clearTimeout(notice)
  $('note').textContent = text
  $('note').hidden = false
  notice = setTimeout(() => ($('note').hidden = true), 3000)
}
function isFull() {
  return document.fullscreenElement || document.webkitFullscreenElement
}
async function fullscreen() {
  if (standaloneApple() && !isFull()) return
  const root = document.documentElement,
    enter = root.requestFullscreen || root.webkitRequestFullscreen
  try {
    if (isFull()) await (document.exitFullscreen || document.webkitExitFullscreen).call(document)
    else if (enter) await enter.call(root)
    else throw Error()
  } catch {
    show(t('全屏不可用，请使用浏览器的全屏功能'))
  }
}
function syncFullscreenButton() {
  const hide = standaloneApple() && !isFull()
  $('full').hidden = $('fullLabel').hidden = $('fullKey').hidden = hide
  $('corners').setAttribute('d', isFull() ? 'M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5' : fullPath)
  $('full').title = isFull() ? t('退出全屏 (F)') : t('全屏 (F)')
  $('full').setAttribute('aria-label', $('full').title)
}
function fullState() {
  syncFullscreenButton()
  size()
}
function reveal() {
  document.body.classList.remove('idle')
  clearTimeout(idleTimer)
  idleTimer = setTimeout(() => {
    if (!panel.open && !editor.active && !document.querySelector('#tools :focus-visible'))
      document.body.classList.add('idle')
  }, 3200)
}
const settingsPages = { clockTab: 'timePage', bgTab: 'photoPage', systemTab: 'systemPage' }
$('appVersion').textContent = 'V' + version

function openPanel(tab, weather = false) {
  g.pauseSlides()
  for (const [button, page] of Object.entries(settingsPages)) {
    $(page).hidden = button !== tab
    $(button).setAttribute('aria-pressed', String(button === tab))
  }
  document.body.classList.add('editing')
  if (!panel.open) panel.showModal()
  $(tab).focus({ preventScroll: true })
  panel.scrollTop = 0
  size()
  if (tab === 'bgTab') g.syncGallery()
  if (tab === 'systemTab') stats?.report()
  if (weather) $(g.isVideo ? 'videoHint' : 'weatherGroup').scrollIntoView({ block: 'start' })
}
tempoButtons.forEach(
  (id, i) =>
    ($(id).onclick = () => {
      cfg.tempo = i
      save()
      syncTempo()
      replayFlip()
    }),
)
$('replay').onclick = replayFlip
// Some embedded browsers update matches without delivering a change event.
let lastMotion = reduce.matches
function onMotionChange() {
  if (lastMotion === reduce.matches) return
  lastMotion = reduce.matches
  syncTempo()
  size()
}
reduce.addEventListener?.('change', () => tick(false))
for (const k in cfg)
  if ($(k)) $(k).oninput = (e) => set(k, e.target.type === 'range' ? +e.target.value : e.target.checked)
for (const tab of Object.keys(settingsPages)) $(tab).onclick = () => openPanel(tab)
$('mode12').onclick = () => set('h24', false)
$('mode24').onclick = () => set('h24', true)
$('enableGlass').onclick = $('frost').onclick = () => set('plates', true)
$('clear').onclick = () => set('plates', false)
$('reset').onclick = () => {
  for (const k of Object.keys(defaults))
    if (!['shade', 'blur', 'weatherEnabled', 'spatial'].includes(k)) cfg[k] = defaults[k]
  cfg.photoScale = 52
  render()
  save()
  syncWake()
}
$('hour').onclick = () => set('h24', !cfg.h24)
$('secs').onclick = () => set('seconds', !cfg.seconds)
$('full').onclick = fullscreen
$('setup').onclick = () => openPanel('clockTab')
$('wall').onclick = () => openPanel('bgTab')
$('close').onclick = () => panel.close()
panel.onclose = () => {
  document.body.classList.remove('editing')
  if (editor.active) $('positionBar').focus({ preventScroll: true })
  size()
  reveal()
  g.planSlide()
}
panel.onclick = (e) => {
  if (e.target !== panel) return
  const b = panel.getBoundingClientRect()
  if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
    panel.close()
}
$('editPosition').onclick = () => {
  editor.open()
  panel.close()
}
document.querySelector('main').ondblclick = () => {
  if (!editor.active) fullscreen()
}
document.onkeydown = (e) => {
  reveal()
  if (editor.active) return editor.keydown(e)
  if (e.altKey || e.metaKey || e.ctrlKey || e.repeat || e.isComposing) return
  if (
    (e.key === '?' || e.key === '？') &&
    !e.target.closest?.('input,select,textarea,[contenteditable]')
  ) {
    e.preventDefault()
    openPanel('systemTab')
    const keys = $('shortcuts')
    keys.open = true
    keys.querySelector('summary').focus({ preventScroll: true })
    keys.scrollIntoView({ block: 'start' })
    return
  }
  if (panel.open) return
  switch (e.key.toLowerCase()) {
    case 'arrowleft':
    case 'arrowright':
      if (g.album.length > 1) {
        e.preventDefault()
        g.stepSlide(e.key === 'ArrowLeft' ? -1 : 1)
      }
      break
    case 's':
      $('secs').click()
      break
    case 'h':
      $('hour').click()
      break
    case 'f':
      fullscreen()
      break
    case 'b':
      $('wall').click()
      break
    case 'w':
      openPanel('bgTab', true)
      break
    case 'o':
      $('setup').click()
      break
    case 'p':
      replayFlip()
      break
    case 'd':
      set('date', !cfg.date)
      break
  }
}
for (const ev of ['pointermove', 'pointerdown', 'focusin', 'focusout'])
  document.addEventListener(ev, reveal, { passive: true })
for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(ev, fullState)
window.addEventListener('resize', size)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) editor.cancel()
  tick(false)
  g.planSlide()
  syncWake()
  syncMotion()
  if (!document.hidden) reveal()
})
window.addEventListener('focus', () => {
  if (!document.hidden) tick(false)
})
window.addEventListener('pageshow', () => {
  tick(false)
  size()
})
const refreshLogs = initDiagnostics($, g, cfg)
const stats = initSiteStats($)
initLanguage($('language'), () => {
  refreshLogs()
  stats?.render()
  refreshInstall()
  $('status').textContent = t('图片和视频仅保存在当前浏览器，不会上传。')
  g.refreshSource()
  $('note').hidden = true
  render()
  g.syncGallery()
  syncWake()
})
const refreshInstall = initInstall($, syncFullscreenButton)
render()
reveal()
syncWake()
$('startup').remove()
g.start()
if (!document.documentElement.hasAttribute('data-remote'))
  transfers({ $, g, key, cfg, defaults, panel, sceneState, show })
