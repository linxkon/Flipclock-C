import { t } from '../i18n.js'
// Position changes are staged independently of preferences. Only Done writes them.
const anchors = ['左上', '上方', '右上', '左侧', '居中', '右侧', '左下', '下方', '右下']
const coords = (i) => [(i % 3) / 2, Math.floor(i / 3) / 2]
const unit = (n) => Math.max(0, Math.min(1, n))
export function offsetPosition(origin, dx, dy, { W, H, w, h, marginX, marginY }) {
  const move = (v, delta, space) => (space > 0 ? unit(v + delta / space) : v)
  return [move(origin[0], dx, W - w - 2 * marginX), move(origin[1], dy, H - h - 2 * marginY)]
}
export function positionEditor({ $, cfg, clock, g, save, size, bounds, preview }) {
  const bar = $('positionBar'),
    grid = $('placeGrid'),
    toggle = $('toggleGrid')
  let draft = null,
    drag = null
  function sync() {
    const pos = draft ?? [unit(cfg.placeX), unit(cfg.placeY)]
    // Move controls out of the way only between gestures.
    if (draft && !drag && (pos[1] > 0.65 || pos[1] < 0.35)) bar.classList.toggle('atTop', pos[1] > 0.65)
    let label = t('自定义')
    Array.from(grid.children).forEach((button, i) => {
      const [x, y] = coords(i)
      const selected = x === pos[0] && y === pos[1]
      button.setAttribute('aria-pressed', String(selected))
      if (selected) label = t(anchors[i])
    })
    $('positionName').textContent = label
    return pos
  }
  function showGrid(open) {
    grid.hidden = !open
    toggle.setAttribute('aria-expanded', String(open))
  }
  function release() {
    if (!drag) return
    const id = drag.id
    drag = null
    document.body.classList.remove('moving')
    if (clock.hasPointerCapture(id)) clock.releasePointerCapture(id)
  }
  function open() {
    if (draft) return
    draft = sync()
    g.pauseSlides()
    document.body.classList.add('positioning')
    bar.classList.toggle('atTop', draft[1] > 0.65)
    bar.hidden = false
  }
  function finish(commit) {
    if (!draft) return
    release()
    if (commit) {
      ;[cfg.placeX, cfg.placeY] = draft
      save()
    }
    draft = null
    showGrid(false)
    bar.hidden = true
    size()
    document.body.classList.remove('positioning')
    g.planSlide()
  }
  function choose(pos) {
    if (!draft) return
    release()
    draft = pos
    preview(pos)
    sync()
    if (!grid.hidden) toggle.focus({ preventScroll: true })
    showGrid(false)
  }
  anchors.forEach((name, i) => {
    const button = document.createElement('button')
    button.title = name
    button.setAttribute('aria-label', name)
    button.onclick = () => choose(coords(i))
    grid.append(button)
  })
  toggle.onclick = () => showGrid(grid.hidden)
  $('centerPosition').onclick = () => choose(coords(4))
  $('applyPosition').onclick = () => finish(true)
  $('cancelPosition').onclick = () => finish(false)
  clock.onpointerdown = (e) => {
    if (!draft || drag || !e.isPrimary || e.button !== 0) return
    showGrid(false)
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, origin: draft }
    clock.setPointerCapture(e.pointerId)
  }
  clock.onpointermove = (e) => {
    if (drag?.id !== e.pointerId) return
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y
    if (!drag.moved && Math.hypot(dx, dy) < 5) return
    if (!drag.moved) document.body.classList.add('moving')
    drag.moved = true
    draft = offsetPosition(drag.origin, dx, dy, bounds())
    preview(draft)
  }
  clock.onpointercancel = (e) => {
    if (drag?.id === e.pointerId) choose(drag.origin)
  }
  clock.onlostpointercapture = (e) => {
    if (drag?.id !== e.pointerId) return
    release()
    sync()
  }
  window.addEventListener('resize', release)
  window.addEventListener('pagehide', () => finish(false))
  function keydown(e) {
    if (e.altKey || e.metaKey || e.ctrlKey) return
    if (e.key === 'Escape') {
      e.preventDefault()
      finish(false)
    } else if (e.key === 'Enter' && (e.target === bar || !bar.contains(e.target))) {
      e.preventDefault()
      finish(true)
    } else if (e.key.startsWith('Arrow')) {
      e.preventDefault()
      const step = e.shiftKey ? 10 : 1
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
      choose(offsetPosition(draft, dx, dy, bounds()))
    }
  }
  return {
    open,
    sync,
    keydown,
    cancel: () => finish(false),
    get active() {
      return !!draft
    },
  }
}
