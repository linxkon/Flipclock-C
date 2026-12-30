// Track both fingers independently so pinches and one stationary finger never turn a page.
export function photoSwipe(stage, enabled, step) {
  const fingers = new Map()
  let paired = false,
    blocked = false
  function reset() {
    fingers.clear()
    paired = blocked = false
  }
  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return
    if (e.isPrimary) reset()
    if (!stage.contains(e.target) || !enabled() || paired) blocked = true
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, dx: 0, dy: 0 })
    if (fingers.size === 2 && !blocked) {
      // Ignore weather interaction before the second finger landed.
      const first = fingers.values().next().value
      first.x += first.dx
      first.y += first.dy
      first.dx = first.dy = 0
      paired = true
    }
  })
  function move(e) {
    const finger = fingers.get(e.pointerId)
    if (!finger) return
    finger.dx = e.clientX - finger.x
    finger.dy = e.clientY - finger.y
  }
  document.addEventListener('pointermove', move, { passive: true })
  document.addEventListener('pointercancel', reset)
  window.addEventListener('blur', reset)
  document.addEventListener('visibilitychange', reset)
  document.addEventListener('pointerup', (e) => {
    if (!fingers.has(e.pointerId)) return
    move(e)
    if (paired && !blocked && enabled()) {
      const [a, b] = fingers.values()
      const distance = Math.min(96, Math.max(48, stage.clientWidth * 0.08))
      const horizontal = ({ dx, dy }) => Math.abs(dx) >= distance && Math.abs(dx) > 2 * Math.abs(dy)
      if (a.dx * b.dx > 0 && horizontal(a) && horizontal(b)) step(a.dx < 0 ? 1 : -1)
    }
    blocked = true
    fingers.delete(e.pointerId)
    if (!fingers.size) reset()
  })
  return () => paired
}
