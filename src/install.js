import { t } from './i18n.js'

const standalone = matchMedia('(display-mode: standalone)')
const appleMobile =
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const launched = () => standalone.matches || navigator.standalone === true
export const standaloneApple = () => appleMobile && launched()

// Keep the hosted and downloadable versions in one HTML file.
function icon(size) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.scale(size / 32, size / 32)
  ctx.fillStyle = '#242425'
  ctx.fillRect(0, 0, 32, 32)
  ctx.fillStyle = 'white'
  ctx.fill(new Path2D('M7 9l6-3v20H9V11l-2 1zm10 0 6-3v20h-4V11l-2 1z'))
  ctx.fillStyle = 'black'
  ctx.fillRect(0, 16, 32, 1)
  return { src: canvas.toDataURL(), sizes: size + 'x' + size, type: 'image/png' }
}
function addManifest() {
  const start = location.origin + location.pathname
  const icons = [192, 512].map(icon)
  if (icons.includes(null)) return
  const manifest = {
    name: '折时 · FlipClock',
    short_name: '折时',
    id: start,
    start_url: start,
    scope: new URL('.', start).href,
    display: 'standalone',
    background_color: '#000000',
    theme_color: '#000000',
    icons,
  }
  const link = document.createElement('link')
  link.rel = 'manifest'
  link.href = 'data:application/manifest+json,' + encodeURIComponent(JSON.stringify(manifest))
  const touch = document.createElement('link')
  touch.rel = 'apple-touch-icon'
  touch.href = icons[0].src
  document.head.append(touch, link)
}

function instructions() {
  if (location.protocol === 'file:' || !window.isSecureContext)
    return t('请通过 HTTPS 打开折时网站，再从系统设置安装。')
  if (appleMobile)
    return t(
      '在 Safari 点「共享」→「添加到主屏幕」。如有「作为网页 App 打开」，请开启它，再点「添加」。从主屏幕打开即可。',
    )
  if (/Android/.test(navigator.userAgent)) return t('在 Chrome 菜单中选择「添加到主屏幕」→「安装」。')
  if (/Macintosh/.test(navigator.userAgent) && /Version\/.+Safari/.test(navigator.userAgent))
    return t('在 Safari 的「文件」菜单中选择「添加到程序坞」。')
  return t(
    '在 Chrome 或 Edge 中点击地址栏的安装图标，或在菜单中查找「安装应用」。若已安装，请从应用列表打开。',
  )
}

export function initInstall($, syncFullscreen) {
  const button = $('installApp')
  const help = $('installHelp')
  let prompt,
    installed = false,
    pending = false,
    expanded = false
  function refresh() {
    const done = launched() || installed
    button.disabled = done || pending
    button.textContent = done ? t('已安装为 PWA 应用') : t('安装为 PWA 应用')
    help.hidden = done || !expanded
    if (!help.hidden) $('installHint').textContent = instructions()
    if (prompt || done) button.removeAttribute('aria-expanded')
    else button.setAttribute('aria-expanded', String(!help.hidden))
    syncFullscreen()
  }
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    prompt = event
    expanded = false
    refresh()
  })
  window.addEventListener('appinstalled', () => {
    installed = true
    prompt = null
    refresh()
  })
  standalone.addEventListener?.('change', refresh)
  button.onclick = async () => {
    if (!prompt) {
      expanded = !expanded
      refresh()
      return
    }
    const request = prompt
    prompt = null
    pending = true
    refresh()
    try {
      await request.prompt()
      const choice = await request.userChoice
      if (choice?.outcome === 'accepted') installed = true
    } catch {
      expanded = true
    } finally {
      pending = false
      refresh()
    }
  }
  refresh()
  if (window.isSecureContext && location.protocol !== 'file:') addManifest()
  return refresh
}
