import test from 'node:test'
import assert from 'node:assert/strict'
import { lightProbe } from '../src/environment/lighting.js'
import { spawn, animateParticle } from '../src/weather/particles.js'
import { contactHeight, resizeLeaf, seedAutumn, leafScale } from '../src/weather/autumn.js'
import { Wind } from '../src/environment/wind.js'

function mockLighting(sun) {
  const w = 40,
    h = 24,
    n = w * h,
    data = new Uint8Array(n * 4),
    lum = new Float32Array(n)
  let mean = 0
  for (let i = 0; i < n; i++) {
    const hot = sun && i % w > 26 && i / w < 8
    const rgb = hot ? [255, 198, 142] : [66, 91, 122]
    data.set([...rgb, 255], 4 * i)
    lum[i] = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255
    mean += lum[i] / n
  }
  return lightProbe({ data, w, h, lum, mean })
}
test('sky probe separates directional light from overcast fill', () => {
  const blue = mockLighting(false),
    sun = mockLighting(true)
  assert(blue.key < 0.01 && blue.sky[2] > blue.sky[0])
  assert(sun.direction[0] > 0.65 && sun.key > 0.3 && sun.sun[0] > sun.sun[1])
})
test('leaf and its contact height track changes in viewport size', () => {
  const p = spawn('leaf', 1440, 850, true)
  const old = p.span
  resizeLeaf(p, 390, 844)
  assert(p.span < old * 0.7)
  for (let i = 0; i < 180; i++) {
    p.angle = i / 10
    p.roll = i / 12
    p.pitch = Math.sin(i)
    assert(Number.isFinite(contactHeight(p)))
  }
})
test('clock-edge attachment never duplicates an occupied position', () => {
  const card = { x: 50, y: 200, w: 200 }
  const first = spawn('leaf', 800, 500, true),
    second = spawn('leaf', 800, 500, true)
  const world = {
    w: 800,
    h: 500,
    time: 1,
    mode: 'leaf',
    wind: new Wind(),
    breeze: 0,
    cards: [card],
    particles: [first, second],
  }
  for (const p of world.particles) {
    Object.assign(p, {
      x: 150,
      y: 196.1,
      layer: 2,
      depth: 1,
      distance: 1,
      span: 20,
      dy: 82,
      bounced: true,
    })
    animateParticle(world, p, 0.02)
  }
  assert(first.hold?.card === card && !second.hold)
  world.cards = []
  animateParticle(world, first, 0.02)
  assert(!first.hold && first.front && first.v < 0)
})

test('ordinary, contact and foreground leaves use 75% of the former span', () => {
  for (const [w, h] of [
    [390, 844],
    [1440, 900],
    [3840, 2160],
  ]) {
    const particles = Array.from({ length: 48 }, () => spawn('leaf', w, h, true))
    const ratio = leafScale(w, h)
    for (const p of particles) {
      assert(p.span >= 41 * ratio * 0.75 && p.span <= 70 * ratio * 0.75)
      assert.equal(p.size, p.span * p.depth)
      assert(p.speed >= 37 * ratio && p.speed <= 67 * ratio)
    }
    const cards = [0, 1].map((i) => ({ x: (w * i) / 2, y: h / 2, w: w / 4 }))
    seedAutumn({ cards, particles, w, h })
    for (const p of particles.slice(0, 2))
      assert(p.span >= 54 * ratio * 0.75 && p.span <= 74 * ratio * 0.75)
    assert.equal(particles[2].span, 75 * ratio * 0.75)
  }
})
