import test from 'node:test'
import assert from 'node:assert/strict'
import { hinge, durations } from '../src/clock/flip.js'
import { Snow } from '../src/weather/snow.js'
import { Rain } from '../src/weather/rain.js'
import { Wind } from '../src/environment/wind.js'
import { spawn, animateParticle, crossing, types, lift } from '../src/weather/particles.js'
import { region } from '../src/scenes/analyze.js'

const tile = { x: 100, y: 200, w: 300 }
const noop = () => {}
test('V4.0 hinge timings, occlusion and rebound', () => {
  assert.deepEqual(durations, [315, 445, 645])
  assert.equal(hinge(0).covered, 1)
  assert.equal(hinge(0.86).back, true)
  assert(Math.abs(hinge(0.93).settle - 1) < 1e-6)
  assert.equal(hinge(1).covered, 1)
  let switches = 0,
    last = false
  for (let i = 0; i <= 1000; i++) {
    const p = hinge(i / 1000)
    assert(p.covered >= 0 && p.covered <= 1)
    if (last !== p.back) switches++
    last = p.back
  }
  assert.equal(switches, 1)
})
test('fast moving drops cross the top once, never from below', () => {
  assert.equal(crossing(tile, 250, 80, 250, 300, 1), 0.5)
  assert.equal(crossing(tile, 250, 300, 250, 80, 1), null)
  assert.equal(crossing(tile, 40, 70, 56, 300, 1), null)
})
test('snow starts empty, grows locally, sheds, caps and melts', () => {
  const s = new Snow()
  assert(s.h.every((x) => !x))
  for (let i = 0; i < 100; i++) s.deposit(0.5, 300, 3, 6)
  assert(s.top(0.5) > 0 && s.top(0.5) < 0.06)
  assert.equal(s.top(0.1), 0)
  const before = s.top(0.5)
  let emitted = 0
  s.shed(tile, 0.5, 0.12, 0.95, () => emitted++)
  assert(emitted > 0 && s.top(0.5) < before * 0.2)
  s.deposit(0.5, 300, 3, 6)
  for (let i = 0; i < 2600; i++) s.step(0.25, tile, noop)
  assert(s.h.every((x) => x === 0))
})
test('drops merge conserving area and eventually detach', () => {
  const rain = new Rain()
  rain.hit(0.5, tile)
  rain.hit(0.5, tile)
  const area = rain.drops.reduce((a, d) => a + d.r * d.r, 0)
  rain.step(0.01, tile, noop, noop)
  assert.equal(rain.drops.length, 1)
  assert(Math.abs(rain.drops[0].r ** 2 - area) < 0.0001)
  let falls = 0
  for (let i = 0; i < 1100; i++) rain.step(0.02, tile, noop, () => falls++)
  assert.equal(falls, 1)
})
test('pointer sweep has inertia and expires', () => {
  const wind = new Wind(),
    p = { x: 245, y: 210, u: 0, v: 0, spin: 0 }
  wind.pointer(170, 200, 0, 1)
  wind.pointer(276, 200, 65, 1)
  let swept = 0
  wind.advance(70, [tile], () => swept++, noop)
  wind.sample(p, 0.016, 1)
  assert(p.u > 0 && swept > 0)
  const count = swept
  wind.advance(180, [tile], () => swept++, noop)
  assert.equal(swept, count)
  assert(wind.sources.length > 0)
  wind.advance(1300, [tile], noop, noop)
  assert.equal(wind.sources.length, 0)
})
test('wind follows the hinge, latch triggers once even with dropped frames', () => {
  for (const duration of durations) {
    const wind = new Wind()
    wind.flip(0, 100, duration, 1)
    let drops = 0
    const at = (t) => wind.advance(100 + t * duration, [tile], noop, () => drops++)
    at(0.1)
    assert(wind.sources[0].force < 0)
    at(0.63)
    assert(wind.sources[0].force > 0)
    assert.equal(drops, 0)
    at(1.02)
    at(1.12)
    assert.equal(drops, 1)
    at(5)
    assert.equal(wind.sources.length, 0)
  }
})
test('leaf rests on the rim then responds to a gust', () => {
  const p = spawn('leaf', 800, 600, true)
  Object.assign(p, {
    layer: 2,
    size: 20,
    span: 20,
    depth: 1,
    distance: 1,
    dy: 70,
    x: 250,
    y: 196,
    speed: 70,
    bounced: true,
  })
  animateParticle(
    { w: 800, h: 600, time: 0, mode: 'leaf', cards: [tile], wind: new Wind(), breeze: 0 },
    p,
    0.024,
  )
  assert.equal(p.hold.card, tile)
  lift(p, 1, -1)
  assert(!p.hold && p.front && p.v < 0 && p.u < 0)
})
test('all weather types remain finite through repeated gusts', () => {
  for (const mode of Object.keys(types)) {
    const wind = new Wind(),
      s = {
        mode,
        w: 800,
        h: 500,
        time: 0,
        breeze: 14,
        wind,
        cards: [{ ...tile, snow: new Snow(), rain: new Rain() }],
        splash: noop,
      }
    let p = spawn(mode, 800, 500, true)
    for (let i = 0; i < 1200; i++) {
      s.time = i / 60
      if (i % 60 === 0) wind.flip(0, s.time * 1000, 445, 0.15)
      wind.advance(s.time * 1000, s.cards, noop, noop)
      if (!animateParticle(s, p, 1 / 60)) {
        p = spawn(mode, 800, 500)
        continue
      }
      assert([p.x, p.y, p.opacity, p.angle, p.u, p.v].every(Number.isFinite))
    }
  }
})
test('visible area readings prefer empty regions', () => {
  const stats = { w: 2, h: 1, lum: [0.3, 0.5], detail: [0, 0.45], mean: 0.4 }
  assert(region(stats, 0, 0, 0.5, 1).busy < region(stats, 0.5, 0, 0.5, 1).busy)
})
