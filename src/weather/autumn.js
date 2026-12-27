import { GLASS_RADIUS } from '../environment/plate.js'
import { clamp, rand } from '../environment/wind.js'

// Size is independent of fall speed, wind response and the per-photo slider.
const leafSpan = 0.75

// Distance is expressed as inverse distance to the focus plane (the glass).
// The projected velocity, blur circle and apparent span share this distance.
export function leafScale(w, h) {
  return clamp(Math.sqrt((w * h) / 1100000), 0.54, 1.62)
}
export function resizeLeaf(p, w, h) {
  const next = leafScale(w, h)
  const multiplier = next / p.scale
  p.span *= multiplier
  p.speed *= multiplier
  p.size *= multiplier
  p.scale = next
}
export function makeLeaf(p, w, h, first) {
  const d = [rand(0.22, 0.43), rand(0.46, 0.79), rand(0.9, 1.08), rand(1.19, 1.68), rand(1.94, 2.48)][
    p.layer
  ]
  const scale = leafScale(w, h)
  p.depth = p.distance = d
  p.phase = rand(0, Math.PI * 2)
  p.kind = 2
  p.index = Math.floor(rand(0, 16))
  p.scale = scale
  p.span = rand(41, 70) * scale * leafSpan
  p.size = p.span * d
  p.speed = rand(37, 67) * scale
  p.alpha = 1
  p.aspect = rand(0.89, 1.13)
  p.pitch = rand(-0.55, 0.55)
  p.twist = rand(-0.4, 0.4)
  p.pace = rand(0.86, 1.64)
  p.sign = Math.random() < 0.5 ? -1 : 1
  p.sway = rand(0, 6.28)
  p.omega = rand(-0.95, 0.95)
  p.dx = 0
  p.dy = p.speed * d
  p.flipOffset = 0
  p.turnAt = rand(3.2, 9.5)
  if (!first) p.y = -p.size
  if (p.layer === 4) p.x = w * (p.sign < 0 ? rand(0.02, 0.21) : rand(0.79, 0.98))
  return p
}

// Introduce a few leaves on paths that intersect the clock. They still have
// to reach the actual lip. There is no artificial row of attached leaves.
export function seedAutumn(world) {
  const { cards, particles, w, h } = world
  const ratio = leafScale(w, h)
  for (let i = 0; i < Math.min(2, cards.length); i++) {
    const card = cards[(i + Math.floor(cards.length / 2)) % cards.length]
    const p = particles[i]
    Object.assign(p, {
      layer: 2,
      depth: 1,
      distance: 1,
      front: false,
      x: card.x + card.w * (i ? 0.35 : 0.57),
      y: card.y - (i ? 125 : 44) * ratio,
      age: 0,
      span: rand(54, 74) * ratio * leafSpan,
      index: i ? 6 : 0,
      pace: 0.95,
      speed: 64 * ratio,
    })
  }
  const hero = particles[2]
  Object.assign(hero, {
    layer: 3,
    front: true,
    depth: 1.49,
    distance: 1.49,
    span: 75 * ratio * leafSpan,
    index: 9,
    x: w * 0.13,
    y: h * 0.25,
    speed: 43 * ratio,
    phase: 0.72,
    age: 1.2,
    pace: 0.86,
  })
}

function approachAngle(a, b, response) {
  const delta = b - a
  return a + Math.atan2(Math.sin(delta), Math.cos(delta)) * response
}

export function releaseLeaf(p, power, dir) {
  p.hold = null
  p.front = true
  p.layer = 3
  p.distance = rand(1.15, 1.43)
  p.spin = dir * rand(4.6, 8.4) * power
  p.u = dir * rand(72, 172) * power * p.scale
  p.v = -rand(156, 251) * power * p.scale
  p.turnAt = p.age + 0.035
  p.free = 1.9
}

// Project a ring inside the lamina with the same fold and twist as the shader.
// A small amount of overhang is deliberate, so the underside can be occluded.
export function contactHeight(p) {
  const width = [4, 5, 6, 7, 12, 13, 14].includes(p.index) ? 0.148 : 0.206
  let bottom = 0
  const cr = Math.cos(p.roll),
    sr = Math.sin(p.roll),
    cp = Math.cos(p.pitch),
    sp = Math.sin(p.pitch)
  const ca = Math.cos(p.angle),
    sa = Math.sin(p.angle)
  for (let k = 0; k < 16; k++) {
    const x = width * Math.cos((k * Math.PI) / 8),
      y = 0.034 + 0.236 * Math.sin((k * Math.PI) / 8)
    const z =
      (0.35 + 0.55 * p.seed) * y * y +
      Math.hypot(x, 0.015) * (0.2 + 0.18 * p.seed) +
      p.twist * y * x * 1.9 -
      0.043
    const rotatedX = x * cr - z * sr
    const rotatedY = y * p.aspect * cp - (x * sr + z * cr) * sp
    bottom = Math.max(bottom, rotatedX * sa - rotatedY * ca)
  }
  return Math.max(-0.012, bottom - 0.041)
}

function sit(p, card, u, t, dt, cards, breeze) {
  const a = p.hold,
    elapsed = p.age - a.start
  if (!cards.includes(card) || p.age >= a.until || Math.min(u, 1 - u) < GLASS_RADIUS - 0.015) {
    releaseLeaf(p, 0.63, breeze > 0 ? 1 : -1)
    return
  }
  // Rotate around the midrib, settle slowly and rock on the breeze.
  const settle = 1 - Math.exp(-dt * 9)
  const tremor = Math.sin(t * 1.74 + p.sway) * 0.038 + Math.sin(4.1 * t + p.phase) * 0.017
  const tap = 0.23 * Math.exp(-elapsed * 6) * Math.sin(22 * elapsed)
  p.angle = approachAngle(p.angle, a.angle + tremor * 0.62 + tap, settle)
  p.roll = approachAngle(p.roll, a.roll + tremor + tap, settle)
  p.pitch = approachAngle(p.pitch, a.pitch + tremor, settle)
  p.twist += (a.twist - p.twist) * settle
  p.dx = p.dy = 0
  p.depth += (1 - p.depth) * settle
  p.size = p.span * p.depth
  p.x = card.x + card.w * u
  const edge = contactHeight(p)
  p.y = card.y - p.size * (Math.min(a.height, edge) + tap * 0.09 + tremor * 0.08)
  p.opacity = 1
}

export function drift(world, p, dt, crossing) {
  const { w, h, time: t, cards, wind, breeze } = world
  p.age += dt
  if (p.hold) {
    sit(p, p.hold.card, p.hold.u, t, dt, cards, breeze)
    return true
  }
  const x = p.x,
    y = p.y
  p.free = Math.max(0, (p.free || 0) - dt)
  if (p.age >= p.turnAt) {
    p.flipOffset += p.sign * Math.PI * 0.97
    p.turnAt = p.age + rand(4.8, 11.4)
  }
  const phase = p.phase + p.age * p.pace
  const slow = phase * 0.66 + p.sway
  const tilt = Math.sin(phase * 1.74) + Math.sin(slow * 2.12) * 0.34
  const distance = p.distance * (1 + 0.086 * Math.sin(slow) + 0.04 * Math.sin(phase * 1.38))
  p.depth += (distance - p.depth) * (1 - Math.exp(-dt * 2))
  const d = p.depth
  p.size = p.span * d
  p.opacity = clamp(p.age * 1.6) * clamp(0.38 + 0.87 * d) * clamp(1.73 - 0.405 * d, 0.55, 1)
  const drag = [0.06, 0.32, 1, 1.06, 0.63][p.layer]
  wind.sample(p, dt, drag)
  p.u *= Math.exp(-dt * 1.76)
  p.v *= Math.exp(-dt * 2.23)
  p.spin *= Math.exp(-dt * 1.85)
  const whirl = Math.sin(x * 0.003 + y * 0.005 + t * 0.8) + Math.sin(y * 0.006 - t * 0.6)
  const impulse = clamp(p.spin, -8, 8)
  const targetSpin = p.sign * (0.21 + 0.36 * Math.sin(phase * 0.59)) + 0.64 * tilt + 0.16 * whirl
  p.omega += (targetSpin - p.omega) * (1 - Math.exp(-dt * 2.85))
  p.angle += (p.omega + impulse) * dt
  p.roll = approachAngle(
    p.roll,
    p.flipOffset + 1.08 * tilt + 0.28 * Math.cos(phase * 2.2) + 0.15 * impulse,
    1 - Math.exp(-dt * 4.4),
  )
  p.pitch = approachAngle(
    p.pitch,
    0.68 * Math.cos(slow * 2.45) + 0.16 * Math.sin(4 * phase) + 0.08 * impulse,
    1 - Math.exp(-dt * 4),
  )
  p.twist = 0.28 * Math.sin(phase * 2.1) + 0.19 * Math.cos(slow) + 0.08 * impulse
  const tip = Math.sin(p.roll) * Math.cos(p.pitch)
  // Nearby air diverts a fraction of passing leaves around the housing.
  let eddy = 0
  if (p.front && !p.free)
    for (const c of cards) {
      const rx = (p.x - c.x) / c.w - 0.5,
        ry = (p.y - c.y) / c.w
      if (Math.abs(rx) < 0.89 && ry > -0.62 && ry < 0.64)
        eddy += Math.tanh(5 * rx) * clamp(1 - ry * ry * 2.6) * clamp(1.64 - Math.abs(rx) * 1.8) * 34
    }
  const glide =
    (eddy +
      (breeze + (world.sky?.local(p, w, h) ?? 0)) * 0.88 +
      whirl * 10 +
      tip * 32 +
      Math.sin(phase * 1.31) * 24) *
    p.scale *
    d
  const gravity = p.speed * d * (0.62 + Math.abs(tip) * 0.46 + 0.25 * Math.sin(phase * 2.7))
  const smooth = 1 - Math.exp(-dt * 3.85)
  p.dx += (glide - p.dx) * smooth
  p.dy += (gravity - p.dy) * smooth
  p.x += (p.dx + p.u) * dt
  p.y += (p.dy + p.v) * dt
  if (p.layer === 2 && !p.free) {
    for (const c of cards) {
      const r = p.size * 0.16
      const u = crossing(c, x, y, p.x, p.y, r)
      if (u === null) continue
      const occupied = world.particles?.some(
        (other) =>
          other.hold?.card === c && Math.abs(other.hold.u - u) * c.w < (p.size + other.size) * 0.38,
      )
      if (Math.min(u, 1 - u) < GLASS_RADIUS + 0.006 || occupied || p.size > c.w * 0.78) {
        releaseLeaf(p, 0.35, u < 0.5 ? -1 : 1)
        break
      }
      if (!p.bounced) {
        p.bounced = true
        p.v = -Math.max(0, p.dy) - rand(28, 59) * p.scale
        p.y = c.y - r - 0.4
        p.u = rand(-26, 26) * p.scale
        p.spin = p.sign * rand(1, 3.4)
        break
      }
      const dir = Math.cos(p.angle - 1.57) > 0 ? 1 : -1
      const lean = clamp((p.dx + p.u) / 170, -0.29, 0.29)
      p.hold = {
        card: c,
        u,
        start: p.age,
        until: p.age + rand(5.5, 13.5),
        angle: dir * 1.57 + lean + rand(-0.24, 0.24),
        roll: (p.roll < 0 ? -1 : 1) * rand(0.76, 1.23),
        pitch: rand(-0.57, 0.47),
        twist: rand(-0.33, 0.38),
        height: rand(0.04, 0.086),
      }
      p.front = true
      p.u = p.v = p.spin = 0
      break
    }
  }
  if (p.x < -p.size || p.x > w + p.size || p.y > h + p.size) return false
  return true
}
