import { t } from '../i18n.js'
import { readPhoto } from './storage.js'

export function filmstrip(strip, album, select, remove, isBusy) {
  // 60px tile + 6px flex gap, matching #strip in panel.css.
  const stride = 66,
    buffer = 6
  const left = document.createElement('span'),
    right = document.createElement('span')
  const visible = new Map()
  let active = -1,
    pending = 0
  function tile() {
    const root = document.createElement('div')
    const button = document.createElement('button')
    const mini = document.createElement('img')
    mini.alt = ''
    mini.draggable = false
    button.append(mini)
    const del = document.createElement('button')
    del.className = 'removePhoto'
    del.textContent = '×'
    const node = { root, button, del, mini }
    button.onclick = () => select(node.index)
    del.onclick = () => remove(node.index)
    root.append(button, del)
    return node
  }
  function clear(node) {
    node.controller?.abort()
    node.item = null
    if (node.url) URL.revokeObjectURL(node.url)
    node.url = null
    node.mini.removeAttribute('src')
    node.root.remove()
  }
  async function preview(node, item) {
    try {
      if (item.nas) node.controller = new AbortController()
      const blob = await readPhoto(location.pathname, item, 'thumb', node.controller?.signal)
      if (node.item !== item || !blob) return
      node.url = URL.createObjectURL(blob)
      node.mini.src = node.url
    } catch {}
  }
  function spacer(el, amount) {
    el.hidden = !amount
    el.style.flex = '0 0 ' + Math.max(0, amount * stride - 6) + 'px'
  }
  function hide() {
    if (album.length <= 2 * buffer || !visible.size) return
    for (const node of visible.values()) clear(node)
    visible.clear()
    strip.replaceChildren()
  }
  function draw(center = false, refresh = false) {
    const width = strip.clientWidth
    if (!width && album.length > 2 * buffer) return hide()
    let x = strip.scrollLeft
    const count = Math.ceil(width / stride) + 2 * buffer + 1
    if (center && active >= 0 && (active * stride < x || active * stride + 60 > x + width))
      x = Math.max(0, active * stride - (width - 60) / 2)
    const start = Math.max(0, Math.min(album.length - count, Math.floor(x / stride) - buffer))
    const end = Math.min(album.length, start + count)
    const pool = []
    for (const [i, node] of visible) {
      if (i < start || i >= end || album[i] !== node.item) {
        clear(node)
        visible.delete(i)
        pool.push(node)
      }
    }
    if (!left.parentNode) strip.append(left, right)
    spacer(left, start)
    spacer(right, album.length - end)
    let previous = left
    for (let i = start; i < end; i++) {
      let node = visible.get(i)
      const fresh = !node
      if (fresh) {
        node = pool.pop() || tile()
        node.index = i
        node.item = album[i]
        visible.set(i, node)
        previous.after(node.root)
        preview(node, node.item)
      }
      if (fresh || refresh) {
        const video = !!node.item.video
        node.button.classList.toggle('video', video)
        node.button.setAttribute('aria-label', t(video ? '显示第 {0} 个视频' : '显示第 {0} 张', i + 1))
        node.del.setAttribute('aria-label', t(video ? '移除第 {0} 个视频' : '移除第 {0} 张', i + 1))
        node.button.setAttribute('aria-pressed', String(active === i))
        node.del.disabled = isBusy()
      }
      previous = node.root
    }
    if (center && width) strip.scrollLeft = x
  }
  function schedule() {
    if (!pending)
      pending = requestAnimationFrame(() => {
        pending = 0
        if (strip.clientWidth) draw()
      })
  }
  strip.addEventListener('scroll', schedule, { passive: true })
  if (window.ResizeObserver) new ResizeObserver(schedule).observe(strip)
  return {
    hide,
    sync(index) {
      active = index
      draw(true, true)
    },
    setBusy(value) {
      for (const node of visible.values()) node.del.disabled = value
    },
  }
}
