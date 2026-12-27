import test from 'node:test'
import assert from 'node:assert/strict'
import {
  lightProbe,
  localLight,
  surfaceRGB,
  linear,
  encode,
  displayRGB,
} from '../src/environment/lighting.js'
import { cameraCrop, confusion, focusParticle, cameraAperture } from '../src/environment/optics.js'
import { WeatherCadence } from '../src/scenes/cadence.js'

function photo(sample) {
  const w = 48,
    h = 32,
    data = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) data.set([...sample(x, y), 255], 4 * (x + w * y))
  return { w, h, data }
}
const near = (a, b, limit = 1e-7) => assert(Math.abs(a - b) < limit, `${a} != ${b}`)

test('sRGB round trip and hue preserving highlight rolloff', () => {
  for (let i = 0; i < 256; i++) near(encode(linear(i / 255)), i / 255)
  const [r, g, b] = displayRGB([5, 2, 1], 0.64).map((c) => linear(c / 255))
  assert(r < 1 && r > 0.9)
  near(g / r, 0.4, 0.009)
  near(b / r, 0.2, 0.009)
  assert.deepEqual(displayRGB([-0.4, 0, 0]), [0, 0, 0])
})

test('one cached probe per crop, without changing source pixels', () => {
  const stats = photo((x, y) => [5 * x, 7 * y, 130])
  const pixels = stats.data.slice()
  const a = lightProbe(stats)
  assert.equal(a, lightProbe(stats))
  assert.notEqual(a, lightProbe({ ...stats }))
  assert.deepEqual(pixels, stats.data)
  assert(a.black < a.median && a.median < a.white)
})

test('isolated bright pixel and overcast sky do not create a key light', () => {
  for (const v of [0, 70, 255]) {
    const p = lightProbe(photo((x, y) => (x === 8 && y === 3 ? [255, 255, 255] : [v, v, v])))
    assert.equal(p.key, 0)
    assert(p.exposure >= 0.36 && p.exposure <= 1.15)
  }
  const sky = lightProbe(photo((x, y) => (x < 17 && y < 10 ? [255, 230, 188] : [30, 32, 39])))
  assert(sky.key > 0.8 && sky.direction[0] < 0.4 && sky.direction[1] < 0.4)
  assert(sky.sky[0] > sky.ground[0] && sky.sun[0] > sky.sun[2])
  assert(localLight(sky, 0.1, 0.1)[3] > localLight(sky, 0.9, 0.9)[3])
})

test('bilinear interpolation decodes colours before filtering, alpha stays linear', () => {
  const p = { w: 2, h: 1, field: Uint8Array.from([0, 0, 0, 0, 255, 128, 0, 255]) }
  const v = localLight(p, 0.5, 1)
  near(v[0], 0.5)
  near(v[1], linear(128 / 255) / 2)
  near(v[3], 0.5)
  assert.equal(localLight(p, -5, 2)[0], 0)
  assert.equal(localLight(p, 3, -5)[0], 1)
})

test('local light tints neutral snow and tracks shade', () => {
  const probe = lightProbe(photo((x) => (x < 24 ? [189, 96, 58] : [58, 96, 189])))
  const tint = (x, shade = 0) => surfaceRGB(probe, localLight(probe, x, 0.5), [1, 1, 1], shade)
  const a = tint(0.1),
    b = tint(0.9)
  assert(a[0] > a[2] && b[2] > b[0])
  assert(tint(0.9, 0.8).every((n, i) => n < b[i]))
})

test('inverse projection tracks CSS overscan, focus, zoom and mouse offset', () => {
  for (const [w, h] of [
    [1550, 800],
    [360, 790],
  ]) {
    const margin = 1 + 16 / Math.min(w, h)
    const crop = cameraCrop(w, h, { fx: 84, fy: 30 }, margin, 0.6, -0.9, 0.7)
    const project = (u, f, m, dim) =>
      (0.5 - f) * 0.035 * 0.7 + 0.5 + ((u - 0.5) * margin + (m * 7) / dim) * (1 + 0.035 * 0.7)
    near((project(0.24, 0.84, 0.6, w) - 0.5) / crop.z + 0.5 - crop.x, 0.24)
    near((project(0.69, 0.3, -0.9, h) - 0.5) / crop.z + 0.5 - crop.y, 0.69)
  }
})

test('focus plane stays sharp, defocus reduces peak coverage without changing collision radius', () => {
  const a = cameraAperture(1280, 720)
  assert.equal(confusion(1, a), 0)
  for (const z of [0.999999, 1.000001]) assert(confusion(z, a) < 0.00001)
  for (const kind of [0, 1, 2, 3, 4]) {
    const p = { kind, size: 4, aspect: kind === 1 ? 10 : 1, depth: 2 }
    focusParticle(p, a)
    assert.equal(p.size, 4)
    assert.equal(p.aspect, kind === 1 ? 10 : 1)
    if (kind !== 2) assert(p.drawSize > 4 && p.coverage < 1)
    else assert(p.blur > 1)
    p.hold = {}
    focusParticle(p, a)
    assert.equal(p.drawSize, 4)
    assert.equal(p.coverage, 1)
    assert(p.blur <= 0.12)
  }
})

function virtualScreen(hz) {
  let t = 0,
    seq = 0,
    calls = 0
  const queue = new Map()
  function add(cb, at) {
    queue.set(++seq, { cb, at })
    return seq
  }
  const cancel = (id) => queue.delete(id)
  return {
    performance: { now: () => t },
    requestAnimationFrame(cb) {
      calls++
      return add(cb, ((Math.floor((t * hz) / 1000 + 1e-6) + 1) * 1000) / hz)
    },
    cancelAnimationFrame: cancel,
    clearTimeout: cancel,
    setTimeout: (cb, ms) => add(cb, t + ms),
    run(until) {
      while (queue.size) {
        assert.equal(queue.size, 1, 'only one pending wakeup allowed')
        const [id, { cb, at }] = queue.entries().next().value
        if (at > until) break
        queue.delete(id)
        t = at
        cb(t)
      }
    },
    pending: () => queue.size,
    calls: () => calls,
  }
}
test('15, 30 and 60 FPS stay on cadence for a simulated minute at 60 and 120 Hz', () => {
  for (const hz of [60, 120])
    for (const [q, fps] of [15, 30, 60].entries()) {
      let count = 0
      const host = virtualScreen(hz)
      const clock = new WeatherCadence((dt) => {
        near(dt, 1 / fps)
        count++
      }, host)
      clock.start(q)
      clock.start(q)
      host.run(60000)
      assert.equal(count, 60 * fps)
      if (q !== 2) assert(host.calls() <= count + 1)
      clock.stop()
      assert.equal(host.pending(), 0)
    }
})

test('quality changes cancel scheduled waits and resume without accumulated time', () => {
  const host = virtualScreen(60)
  const dt = []
  const clock = new WeatherCadence((d) => dt.push(d), host)
  clock.start(0)
  host.run(18)
  clock.start(1)
  host.run(38)
  clock.stop()
  host.run(900)
  assert.equal(dt.length, 2)
  near(dt[0], 1 / 15)
  near(dt[1], 1 / 30)
  clock.start(2)
  clock.stop()
  assert.equal(host.pending(), 0)
})
