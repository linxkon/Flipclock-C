// Wait most of the time between slow weather frames, then align the draw
// with vsync. The clock and its hinge always have their own scheduler.
export class WeatherCadence {
  constructor(draw, host = globalThis) {
    this.host = host
    this.draw = draw
  }
  start(quality) {
    const interval = 1000 / [15, 30, 60][quality]
    if (this.interval === interval) return
    this.stop()
    this.interval = interval
    this.request()
  }
  stop() {
    if (this.timer != null) this.host.clearTimeout(this.timer)
    if (this.frame != null) this.host.cancelAnimationFrame(this.frame)
    this.interval = this.frame = this.timer = this.next = this.last = null
  }
  request = () => {
    this.timer = null
    if (this.interval) this.frame = this.host.requestAnimationFrame(this.tick)
  }
  tick = (t) => {
    this.frame = null
    const period = this.interval
    if (!period) return
    if (this.next == null) this.next = t
    if (t >= this.next - 0.7) {
      const dt = this.last == null ? period : t - this.last
      this.last = t
      this.next += period * Math.max(1, Math.floor((t - this.next + 0.7) / period) + 1)
      this.draw(Math.min(85, dt) * 0.001, t)
    }
    if (!this.interval || this.frame != null) return
    const wait = this.next - this.host.performance.now() - 7
    if (period > 20 && wait > 5) this.timer = this.host.setTimeout(this.request, wait)
    else this.request()
  }
}
