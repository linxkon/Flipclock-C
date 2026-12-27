import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { Rain } from '../src/weather/rain.js'
import { WindowRain, coalesce } from '../src/weather/windowRain.js'
import { spawn, rescaleParticle, types } from '../src/weather/particles.js'
import { Snow } from '../src/weather/snow.js'
import { pulse, flock, flight, reflectFire } from '../src/weather/fireflies.js'
import { identifySun, scatterMap } from '../src/environment/daylight.js'
const tile = { x: 100, y: 160, w: 220 }

test('V5.8 scheduler, original flipping and reviewed glass styling retain byte signatures', () => {
  const clock = readFileSync(new URL('../src/clock/clock.js', import.meta.url))
  const art = clock.subarray(clock.indexOf('  const pad'), clock.indexOf('  function tick'))
  assert.equal(
    createHash('sha256').update(art).digest('hex'),
    'b50be245d622705f66f28e48641f7390cfa5637446c2d478692c1512ebfd671b',
  )
  const expected = {
    'clock/clock.js': '64bd85134e1089fc70d274c05f00fac11126a4d3b7f07679c7d6e9725218d360',
    'clock/flip.js': '8ac5ea20482d86203de0197c09dd966283f802ba91a310daf15ad2cca6051f20',
    'styles/clock.css': 'be313cfef5fcdfdaef9bbc50d21b466eced0123d51ce91eb1fb08cdac23d8986',
  }
  for (const [name, hash] of Object.entries(expected)) {
    const bytes = readFileSync(new URL('../src/' + name, import.meta.url))
    assert.equal(createHash('sha256').update(bytes).digest('hex'), hash)
  }
})
test('all five particle sizes are reversible and preserve trajectories', () => {
  for (const mode of Object.keys(types)) {
    const p = spawn(mode, 900, 500, true)
    const { size, span, speed, x, y } = p
    rescaleParticle(p, 2)
    assert.equal(p.size, size * 2)
    rescaleParticle(p, 0.5)
    rescaleParticle(p, 1)
    assert.deepEqual([p.size, p.span, p.speed, p.x, p.y], [size, span, speed, x, y])
  }
})
test('pane coalescence conserves projected area and weighted momentum', () => {
  const a = { r: 3, x: 0, y: 4, vx: 0, vy: 20, age: 1, life: 22, wait: 3, run: 0 }
  coalesce(a, { r: 4, x: 5, y: 4, vx: 5, vy: 0, run: 0.2 })
  assert.equal(a.r, 5)
  assert.equal(a.x, 3.2)
  assert.equal(a.vx, 3.2)
  assert(Math.abs(a.vy - 7.2) < 1e-6)
  assert(a.wait < 0.3 && a.strain > 0)
})
test('pane trails retain a wet path, can be wiped and evaporate', () => {
  const pane = new WindowRain()
  pane.configure(800, 600, 1, 60, 1)
  const d = pane.drops[0]
  pane.drops = [d]
  pane.target = 2
  Object.assign(d, { x: 175, y: 170, vy: 60, r: 6, run: 1, residue: 0.2 })
  pane.step(0.025)
  assert.equal(pane.film.length, 1)
  assert(pane.drops.some((a) => a !== d && a.r < 1.5))
  const f = pane.film[0]
  pane.sweep({ x: f.x, y: f.y, u: 1, v: 0, p: 35 })
  assert.equal(f.life, 0)
  assert(d.vx > 0)
  pane.shake(tile, 1)
  assert(d.vy > 60)
  pane.step(0.025)
  assert(pane.film.length > 0)
  pane.target = 0
  pane.drops = []
  for (let i = 0; i < 160; i++) pane.step(0.03)
  assert.equal(pane.film.length, 0)
})
test('pane storage stays bounded through sustained rain, resize and intensity changes', () => {
  const pane = new WindowRain()
  for (const [w, h, q, size] of [
    [1280, 720, 2, 2],
    [390, 844, 0, 0.5],
    [900, 600, 1, 1],
  ]) {
    pane.configure(w, h, q, 100, size)
    for (let i = 0; i < 400; i++) {
      if (i % 30 === 0) pane.shake(tile, 1.4)
      pane.step(0.032)
      assert(pane.film.length <= 480)
      assert(pane.drops.length <= Math.ceil(pane.target * 1.13))
    }
    pane.draw((...args) => assert(args.every(Number.isFinite)), [tile])
  }
})
test('rim sweep only affects nearby beads', () => {
  const rain = new Rain()
  rain.hit(0.12, tile)
  rain.hit(0.7, tile)
  rain.shake(0.85, 0.12, 0.16)
  assert.equal(rain.drops[0].wobble, 0.85)
  assert.equal(rain.drops[1].wobble, 0)
})
test('loose snow settles faster than the packed layer', () => {
  const s = new Snow()
  s.deposit(0.5, tile.w, 3, 20)
  const total = (a) => a.reduce((u, v) => u + v, 0)
  const before = total(s.h)
  for (let i = 0; i < 15; i++) s.step(0.25, tile, () => {})
  assert(total(s.h) > 0 && total(s.h) < before)
  assert(total(s.loose) < total(s.h) * 0.8)
  assert(s.loose.every((x, i) => x >= 0 && x <= s.h[i]))
})
test('daylight gate rejects flat skies, low light, isolated peaks and low highlights', () => {
  const w = 80,
    h = 60,
    lum = new Float32Array(w * h).fill(0.18)
  const stats = { w, h, mean: 0.18, point: { x: 0.5, y: 0.25 }, lum }
  assert.equal(identifySun(stats), null)
  lum[w * 15 + 40] = 1
  assert.equal(identifySun(stats), null)
  lum.fill(0.97)
  assert.equal(identifySun(stats), null)
  lum.fill(0.18)
  for (let y = 11; y < 20; y++) for (let x = 36; x < 45; x++) lum[y * w + x] = 0.96
  assert(identifySun(stats)?.confidence > 0.6)
  stats.point.y = 0.87
  assert.equal(identifySun(stats), null)
})
test('a silhouette attenuates light behind it in the scatter map', () => {
  const w = 40,
    h = 30,
    lum = new Float32Array(w * h).fill(0.83)
  const stats = { w, h, mean: 0.47, lum, sun: { x: 0.5, y: 0.12 } }
  const open = scatterMap(stats)
  for (let y = 8; y < 13; y++) for (let x = 17; x < 23; x++) lum[y * w + x] = 0.15
  const blocked = scatterMap(stats)
  const pixel = 4 * (65 * open.width + 60)
  assert(blocked.data[pixel] < open.data[pixel] * 0.55)
  assert.equal(blocked.data[pixel - 4 * 47], open.data[pixel - 4 * 47])
})
test('firefly pulse decays, neighbours separate and clipped reflections fade with distance', () => {
  assert(pulse(0.06, 0.25) > pulse(0.46, 0.25) * 5)
  const a = spawn('fire', 800, 500, true),
    b = spawn('fire', 800, 500, true)
  Object.assign(a, { x: 200, y: 155, layer: 2, depth: 1, opacity: 1, u: 160 })
  Object.assign(b, { x: 215, y: 155, depth: 1 })
  flock([a, b])
  assert(a.groupX < 0 && b.groupX > 0)
  const batch = []
  reflectFire(a, tile, batch)
  assert.equal(batch[0].clip, tile)
  assert(batch[0].y > tile.y)
  a.y = 10
  reflectFire(a, tile, batch)
  assert.equal(batch.length, 1)
  flight({ w: 800, h: 500, cards: [tile], time: 1 }, a, 0.01)
  assert(a.alarm > 0.9)
})
