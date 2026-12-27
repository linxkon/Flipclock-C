import { clamp } from '../environment/wind.js'

const tau = 2 * Math.PI
export const ease = (t) => {
  const x = clamp(t)
  return x * x * (3 - 2 * x)
}
export const canCycle = (mode) => mode === 'air' || mode === 'rain'
const mix = (a, b, t) => a + (b - a) * t
// The simulation runs on weather time only. Sample a continuous, aperiodic
// envelope instead of generating new random targets at frame boundaries.
export function fronts(t, phase) {
  const a = t * 0.142 + phase,
    b = t * 0.277 - phase * 0.71
  const pressure = 0.5 + 0.29 * Math.sin(a) + 0.15 * Math.cos(b) + 0.085 * Math.sin(0.49 * t + phase)
  const cover = ease((pressure - 0.09) / 0.82)
  const squall = ease(
    (0.64 * Math.sin(0.81 * t + phase) + 0.36 * Math.cos(1.39 * t + phase) - 0.08) / 0.85,
  )
  const flow = Math.sin(0.179 * t + phase) + 0.44 * Math.cos(0.417 * t + phase * 0.83)
  const gust = (0.46 + 0.54 * cover) * squall
  const wind = clamp(7 + flow * 19 + gust * 40 * Math.tanh(flow * 2.5), -59, 68)
  return { cover, wind, gust }
}
// Stable ranks vary the number of active streaks without touching particle
// budgets. Inactive trajectories remain in flight and cannot hit the glass.
export function wetFraction(p, rate) {
  if (rate >= 1) return 1
  const rank = (p.seed * 37.19) % 1
  return ease((rate * 1.13 - rank) / 0.13)
}
export class Evolution {
  time = 0
  drift = 0
  streamSpeed = 1
  amount = 0
  wind = 0
  gust = 0
  cover = 0
  rain = 1
  gain = 0
  constructor(seed = Math.random()) {
    this.phase = seed * tau
    this.period = 84 + 24 * seed
  }
  select(base, scene) {
    const cycle = !!scene.cycle && scene.evolving !== false && canCycle(base)
    if (this.base !== base || cycle !== this.cycle) {
      this.start = this.time
      this.base = base
      this.cycle = cycle
      this.mode = base
    }
    return this.mode
  }
  advance(dt, scene) {
    this.time += dt
    const enabled = scene.evolving !== false
    this.gain = clamp(this.gain + ((enabled ? 1 : -1) * dt) / 1.65)
    const amount = ease(this.gain)
    const t = this.time
    const front = fronts(t, this.phase)
    const lag = fronts(t - 2.6, this.phase)
    const phase = (t - this.start) / this.period + (this.base === 'rain' ? 0.5 : 0)
    // Clouds lead the rain. The same curve drives both halves of the cycle.
    const overcast = (at) => ease(0.5 - 0.5 * Math.cos(tau * at))
    const storm = this.cycle ? overcast(phase + 0.1) : this.mode === 'rain' ? 1 : 0
    if (this.cycle) this.mode = Math.cos(tau * phase) >= 0 ? 'air' : 'rain'
    this.wetness = mix(this.wetness ?? storm, storm, 1 - Math.exp(-dt / 2.6))
    const wet = this.wetness
    this.amount = amount
    this.wind = front.wind
    this.gust = front.gust * amount
    this.cover = clamp(0.07 + 0.67 * front.cover + 0.3 * wet)
    const shower = ease((lag.cover * 0.82 + front.gust * 0.18 - 0.07) / 0.83)
    const cycleRate = this.cycle ? 0.32 + 0.68 * overcast(phase) : 1
    this.rain = mix(1, (0.43 + 0.57 * shower) * cycleRate, amount)
    this.drift += dt * (0.004 + this.wind * 0.00049)
    this.streamSpeed = 1 + amount * clamp((this.wind - 10) * 0.011, -0.61, 0.68)
    return this.mode
  }
  breeze(localTime) {
    const base = 9 + 15 * Math.sin(localTime * 0.39) + 6 * Math.sin(localTime * 0.71)
    return mix(base, this.wind, this.amount)
  }
  local(p, w, h) {
    // A moving gust reaches different parts of the frame at different times.
    const ripple = Math.sin((5.1 * p.x) / w + (2.6 * p.y) / h - 1.26 * this.time + this.phase)
    const scale = 0.64 + 0.36 * clamp(p.depth)
    return ripple * (4 * this.amount + 14 * this.gust) * scale
  }
}
