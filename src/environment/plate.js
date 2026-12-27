// Normalized radii in the same units as the snow and leaf contact solver.
export const GLASS_RADIUS = 0.21
export function insetAt(c, x, y) {
  const r = GLASS_RADIUS * c.w
  const dx = Math.abs(x - c.x - c.w * 0.5) - c.w * 0.5 + r
  const dy = Math.abs(y - c.y - c.w * 0.5) - c.w * 0.5 + r
  return r - Math.min(0, Math.max(dx, dy)) - Math.hypot(Math.max(0, dx), Math.max(0, dy))
}
export function lipHeight(u) {
  const radius = GLASS_RADIUS
  const dx = Math.max(0, radius - Math.min(u, 1 - u))
  return radius - Math.sqrt(Math.max(0, radius * radius - dx * dx))
}

// Screen-space position stays independent of both camera motion and wind.
// Smoothing uses elapsed seconds, so the 3 weather tiers have the same response.
export class PlatePointer {
  x = 0
  y = 0
  intensity = 0
  goal = 0
  tx = 0
  ty = 0
  move(x, y, pressure = 1) {
    if (!this.intensity) {
      this.x = x
      this.y = y
    }
    this.tx = x
    this.ty = y
    this.goal = pressure
  }
  leave() {
    this.tx = this.x
    this.ty = this.y
    this.goal = 0
  }
  reset() {
    this.leave()
    this.intensity = 0
    this.last = null
  }
  get moving() {
    return this.goal !== this.intensity || this.tx !== this.x || this.ty !== this.y
  }
  advance(now) {
    if (!this.moving) {
      this.last = null
      return false
    }
    const dt = this.last == null ? 1 / 60 : Math.min(0.09, Math.max(0, (now - this.last) / 1000))
    this.last = now
    const smooth = (current, goal, tau, eps) => {
      const diff = (current - goal) * Math.exp(-dt / tau)
      return Math.abs(diff) < eps ? goal : goal + diff
    }
    this.x = smooth(this.x, this.tx, 0.055, 0.18)
    this.y = smooth(this.y, this.ty, 0.055, 0.18)
    this.intensity = smooth(this.intensity, this.goal, this.goal ? 0.068 : 0.135, 0.003)
    if (!this.moving) this.last = null
    return true
  }
}
