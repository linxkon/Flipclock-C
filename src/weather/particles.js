import { wetFraction } from '../climate/evolution.js'
import { lipHeight, GLASS_RADIUS } from '../environment/plate.js'
import { flight, initFlight } from './fireflies.js'
import { clamp, rand } from '../environment/wind.js'
import { makeLeaf, drift } from './autumn.js'
export const types = {
  snow: { kind: 0, density: 481, speed: 59, size: 6.3, drag: 1.12 },
  rain: { kind: 1, density: 428, speed: 494, size: 1.63, drag: 0.29 },
  leaf: { kind: 2, density: 33, speed: 56, size: 28, drag: 1.38 },
  fire: { kind: 3, density: 49, speed: 12, size: 41, drag: 1.12 },
  air: { kind: 4, density: 172, speed: 8, size: 7, drag: 1.42 },
}
export function spawn(mode, w, h, first = false) {
  const type = types[mode],
    q = Math.random(),
    layer = q < 0.28 ? 0 : q < 0.54 ? 1 : q < 0.88 ? 2 : q < 0.975 ? 3 : 4
  const depth = [0.36, 0.63, 1, 1.43, 2.24][layer] * rand(0.84, 1.17)
  const scale = clamp(Math.sqrt((w * h) / 1e6), 0.74, 1.44)
  const size = type.size * depth * rand(0.63, 1.35) * scale
  const x = rand(0, w),
    y = first ? rand(0, h) : mode === 'fire' ? rand(0.35 * h, h) : mode === 'air' ? h + size : -size
  const p = {
    x,
    y,
    homeX: x,
    homeY: y,
    angle: rand(0, 6.28),
    spin: 0,
    roll: 0,
    u: 0,
    v: 0,
    layer,
    depth,
    kind: type.kind,
    front: layer >= 3,
    size,
    speed: type.speed * rand(0.7, 1.32) * depth * scale,
    seed: Math.random(),
    phase: rand(0, 6.28),
    alpha: [0.43, 0.66, 0.95, 0.78, 0.38][layer],
    opacity: 0,
    blur: 0,
    life: 0,
    age: first ? rand(1, 7) : 0,
    aspect: 1,
    hold: null,
  }
  if (mode === 'leaf') return makeLeaf(p, w, h, first)
  if (mode === 'fire') return initFlight(p)
  if (mode === 'snow' || mode === 'rain') {
    const mass = size / (type.size * depth * scale)
    p.drag = clamp(1.4 - 0.48 * mass, 0.55, 1.25)
    p.speed *= Math.sqrt(mass)
    if (!first) p.y = -p.size
  }
  return p
}
export function rescaleParticle(p, scale) {
  const change = scale / (p.particleScale || 1)
  p.size *= change
  if (p.kind === 2) p.span *= change
  p.particleScale = scale
  return p
}
export { releaseLeaf as lift } from './autumn.js'
// Swept intersection with the rounded upper lip. Reject side entries.
export function crossing(c, x0, y0, x, y, r) {
  if (y <= y0 || y + r < c.y - 0.065 * c.w || y0 + r > c.y + GLASS_RADIUS * c.w) return null
  let u = clamp((x - c.x) / c.w)
  const arc = lipHeight(u)
  const surface = c.y + c.w * (arc - (c.snow?.top(u) || 0))
  if (y0 + r > surface || y + r < surface) return null
  u = (x0 + ((x - x0) * (surface - y0 - r)) / (y - y0) - c.x) / c.w
  return u > 0 && u < 1 ? u : null
}
export function animateParticle(world, p, dt) {
  if (world.mode === 'leaf') return drift(world, p, dt, crossing)
  const { w, h, time: t, mode, cards, wind, sky } = world
  const breeze = world.breeze + (sky?.local(p, w, h) ?? 0)
  const type = types[mode],
    phase = p.phase + t * (0.7 + p.seed)
  p.age += dt
  p.opacity = p.alpha * clamp(p.age * 2)
  const x = p.x,
    y = p.y,
    d = p.depth
  p.free = Math.max(0, (p.free || 0) - dt)
  const drag = [0.015, 0.21, 1, 1.28, 0.72][p.layer] * type.drag
  wind.sample(p, dt, drag * (p.drag ?? 1))
  const damping = Math.exp(-dt * (mode === 'rain' ? 5 : 2.85))
  p.u *= damping
  p.v *= damping
  p.spin *= Math.exp(-dt * 2.25)
  let vx = (breeze + Math.sin(phase) * 15) * d,
    vy = p.speed
  p.angle += dt * p.spin
  if (mode === 'rain') {
    const rate = sky?.rain ?? 1
    p.wet = wetFraction(p, rate)
    vy *= 0.78 + 0.22 * rate
    vx = (breeze * (1 + 0.47 * (sky?.amount ?? 0)) - 48 + 9 * Math.sin(0.65 * phase)) * d
    p.angle = -Math.atan2(vx + p.u, vy + p.v)
    const shutter = 0.024 + 0.013 * p.seed
    p.aspect = clamp(
      ((Math.hypot(vx + p.u, vy + p.v) * shutter) / Math.max(0.1, p.size)) *
        Math.sqrt(p.particleScale || 1),
      2,
      27,
    )
    p.opacity *= 0.62 * p.wet * (0.76 + 0.24 * rate)
  } else if (mode === 'snow') {
    p.angle += dt * (0.32 + p.seed * 0.75)
    vy += Math.cos(phase * 0.89) * 8 + Math.sin(phase * 2.8) * 3
    vx += Math.sin(phase * 1.8 + p.y * 0.008) * 12 * p.drag
    p.aspect = 0.84 + 0.16 * Math.sin(phase * 1.7)
    p.opacity *= 0.84 + 0.13 * Math.cos(phase * 2.8)
  } else if (mode === 'fire') {
    ;[vx, vy] = flight(world, p, dt)
    if (sky) vx += breeze * 0.115 * sky.amount
  } else {
    vy = -p.speed + Math.cos(phase) * 5
    vx *= 0.34
    p.opacity *= 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(phase * 2))
    for (const c of cards) {
      if (x > c.x && x < c.x + c.w && Math.abs(y - c.y) < 24) {
        p.opacity *= 1.5
        vx += 16
        vy *= 0.35
        c.glow = Math.max(c.glow, p.opacity * 0.64)
      }
    }
  }
  p.x += (vx + p.u) * dt
  p.y += (vy + p.v) * dt
  if (p.layer === 2 && !p.free && mode !== 'fire' && mode !== 'air') {
    for (const c of cards) {
      const r = p.size * 0.27
      const u = crossing(c, x, y, p.x, p.y, r)
      if (u === null) continue
      if (Math.min(u, 1 - u) < GLASS_RADIUS - 0.015) {
        p.u = (u < 0.5 ? -1 : 1) * 84
        p.v = -p.speed * 0.35
        p.free = 0.36
        p.front = true
        break
      }
      if (mode === 'snow') {
        c.snow.deposit(u, c.w, p.size * 0.64, breeze)
        if (Math.random() < 0.24) {
          p.v = -p.speed - 32
          p.u = rand(-55, 55)
          p.y = c.y - r - c.snow.top(u) * c.w
          p.free = 0.1
          break
        }
      } else if (mode === 'rain') {
        if (p.wet < 1 && Math.random() >= p.wet) return false
        c.rain.hit(u, c)
        if (Math.random() < 0.74) world.splash(p.x, c.y)
      }
      return false
    }
  }
  if (mode === 'fire') return true
  if (mode === 'air' && p.y > h + p.size + 50) p.y = h

  if (p.x < -p.size - 8) p.x = w + p.size
  if (p.x > w + p.size + 10) p.x = -p.size
  return mode === 'air' ? p.y > -p.size : p.y < h + p.size + 18
}
