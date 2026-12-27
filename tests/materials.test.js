import { test } from 'node:test'
import assert from 'node:assert/strict'
import { WindowRain } from '../src/weather/windowRain.js'
import { Rain } from '../src/weather/rain.js'
import { section, normalLight } from '../src/weather/snowRelief.js'
import { sampleSurface } from '../src/depth/project.js'
import { coupling, projectReceivers } from '../src/environment/receivers.js'
import { ContactField } from '../src/environment/glassField.js'
const card = { x: 0, y: 0, w: 200 }
const noop = () => {}
function panePair() {
  const pane = new WindowRain()
  pane.configure(1000, 1000, 1, 50, 1)
  pane.drops.length = pane.target = 2
  for (const [i, d] of pane.drops.entries())
    Object.assign(d, { x: 100 + i * 7.1, y: 50, r: 3 + i, age: 1, wait: 5, pin: 9 })
  return pane
}
test('one continuous lens replaces two lobes before joining, independent of FPS', () => {
  for (const fps of [15, 30, 60]) {
    const pane = panePair()
    pane.target = 1 // isolate the pair from automatic replenishment
    let last = 8,
      frames = 0
    for (let i = 0; i < fps; i++) {
      pane.step(1 / fps)
      if (pane.drops.length === 1) break
      const [a, b] = pane.drops
      assert(a.bond && b.bond === a.bond)
      assert(b.x - a.x <= last && b.x >= a.x)
      last = b.x - a.x
      const batch = []
      pane.draw((...args) => batch.push(args), [])
      assert.equal(batch.length, 1)
      assert.equal(batch[0][5], 9)
      assert(batch[0].every(Number.isFinite))
      frames++
    }
    assert(frames >= 2)
    const [d] = pane.drops
    assert.equal(d.r, 5)
    assert(Math.abs(d.x - 104.544) < 1e-6)
    assert(!d.bond)
  }
})
test('pair locks release after expiry or rescaling and exclude a third bead', () => {
  const pane = panePair()
  pane.drops.push({ ...pane.drops[1], x: 109 })
  pane.step(0.01)
  assert(!pane.drops[2].bond)
  pane.configure(500, 700, 1, 40, 2)
  assert(pane.drops.every((d) => !d.bond))
  const other = panePair()
  other.step(0.01)
  const [a, b] = other.drops
  b.life = b.age
  other.step(0.01)
  assert(!a.bond && !other.drops.includes(b))
})
test('plate bridge wets the gap and conserves area before release', () => {
  const rain = new Rain()
  for (const u of [0.4, 0.425]) rain.hit(u, card)
  for (const d of rain.drops) d.r = 2.4
  const batch = []
  rain.step(0.01, card, (...v) => batch.push(v), noop)
  assert.equal(batch[0][5], 9)
  const field = new ContactField(96)
  field.fill({ cards: [{ ...card, rain }], particles: [] }, 0, 0)
  assert(field.data[39 * 4 + 3] > 0)
  for (let i = 0; i < 12; i++) rain.step(0.02, card, noop, noop)
  assert.equal(rain.drops.length, 1)
  assert(Math.abs(rain.drops[0].r ** 2 - 11.52) < 1e-6)
})
test('snow cap follows fresh fraction, aspect and neighbouring heights', () => {
  const h = [0, 0.02, 0.03],
    n = [0.5, 0.5, 0.5]
  const fresh = section(h, h, n, 1),
    packed = section(h, [0, 0, 0], n, 1)
  assert(fresh.cap > packed.cap && fresh.lip > packed.lip && fresh.slope > 0)
  assert(normalLight(0.4, -0.5, 0.6) > normalLight(0.4, 0.5, 0.6))
  assert.equal(section(h, h, n, 0).lip, 0)
})
const terrain = {
  rect: [0, 0, 1, 1],
  map: { width: 2, height: 1, data: Uint8Array.of(140, 255, 255, 255, 212, 0, 0, 255) },
}
const crop = { x: 0, y: 0, z: 1 }
test('receiver clips foreground, distant sky and untrusted depth, including displaced crop', () => {
  for (const leaf of [true, false]) {
    assert(coupling([0.5, 1], 0.7, leaf) > 0.95)
    for (const field of [
      [0.85, 1],
      [0.08, 1],
      [0.5, 0],
    ])
      assert.equal(coupling(field, 0.7, leaf), 0)
    assert.equal(coupling([0.4, 1], 1.4, leaf), 0)
  }
  assert(sampleSurface(terrain, 0.25, 0.5, [], { x: 0.5, y: 0 })[0] > 0.7)
})
test('moving shadows follow the source and projection preserves the original particle', () => {
  const p = {
    x: 25,
    y: 50,
    size: 36,
    angle: 0.5,
    blur: 0.15,
    depth: 0.72,
    kind: 2,
    index: 3,
    opacity: 1,
    visibility: 0.7,
  }
  const initial = { ...p },
    pool = []
  const draw = (x, t = terrain) =>
    projectReceivers(pool, [p], t, { direction: [x, 0.1] }, crop, 100, 100, 0, 0)
  assert.equal(draw(0), 1)
  assert(pool[0].x > 25 && pool[0].y > 50 && pool[0].index === p.index)
  draw(1)
  assert(pool[0].x < 25)
  assert.deepEqual(p, initial)
  assert.equal(draw(1, null), 0)
  p.hold = { card }
  assert.equal(draw(1), 0)
})
test('firefly bounce follows pulse, colour and visibility in both receiver layers', () => {
  const p = { x: 25, y: 50, size: 42, depth: 0.72, kind: 3, seed: 0.99, opacity: 1, visibility: 0.7 }
  const pool = []
  const draw = () => projectReceivers(pool, [p], terrain, {}, crop, 100, 100, 0, 0)
  assert.equal(draw(), 1)
  assert(pool[0].size > p.size)
  p.opacity = 0.25
  draw()
  assert.equal(pool[0].opacity, 0.175)
  const f = new ContactField(64)
  const total = () =>
    f.fill({ cards: [card], particles: [p] }, 0, 0).reduce((s, x, i) => s + (i % 4 === 0 ? x : -x), 0)
  assert(total() > 0)
  p.seed = 0.01
  assert(total() < 0)
  p.visibility = 0
  assert.equal(draw(), 0)
  assert.equal(total(), 0)
})
