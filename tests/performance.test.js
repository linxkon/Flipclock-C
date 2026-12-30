import test from 'node:test'
import assert from 'node:assert/strict'
import { FrameBudget, pixelRatios } from '../src/scenes/budget.js'
import { Clouds } from '../src/climate/clouds.js'
import { density } from '../src/climate/valley.js'
import { initClock } from '../src/clock/clock.js'

function driver(q = 1) {
  const b = new FrameBudget()
  b.reset(q, true)
  let t = 0
  function run(seconds, dt = b.period, cost = 2) {
    for (let i = 0; i < Math.round((seconds * 1000) / dt); i++) b.sample((t += dt), cost)
  }
  return { b, run }
}
test('sustained overload, bounded resolution, gradual recovery and anti-oscillation', () => {
  for (const q of [0, 1, 2]) {
    const { b, run } = driver(q)
    run(2)
    run(0.8, b.period * 2)
    run(5)
    assert.equal(b.level, 0)
    run(3.4, b.period * 2)
    assert.equal(b.level, 1)
    run(20, b.period, 0.9 * b.period)
    assert.equal(b.level, 3)
    run(9)
    assert.equal(b.level, 2)
    run(4, b.period * 2)
    assert.equal(b.level, 3)
    assert(b.backoff > 0)
    run(10)
    assert.equal(b.level, 3)
    run(60)
    assert.equal(b.level, 0)
    b.reset(q, false)
    run(30, b.period * 2, b.period)
    assert.equal(b.level, 0)
  }
})
test('stable 12-hour simulation with single-frame stalls and suspension', () => {
  const { b, run } = driver(1)
  for (let minute = 0; minute < 720; minute++) {
    run(59.5)
    run(0.5, 500)
    if (minute % 60 === 0) run(40, 40000)
    assert.equal(b.level, 0)
    assert(b.frames <= 31)
  }
  for (const t of [0, 0.125, 50.8, 333.75, 999.999]) {
    assert(Math.abs(density(0.78, 0.6, t) - density(0.78, 0.6, t + 1000)) < 1e-10)
  }
})
test('weather surface limits apply independently, with a sharper near layer', () => {
  assert.deepEqual(pixelRatios(800, 500, 1, 2, 0), [1.5, 1.5])
  assert.deepEqual(pixelRatios(800, 500, 1, 1, 3), [0.73, 1])
  for (const q of [0, 1, 2])
    for (const [w, h] of [
      [7680, 4320],
      [844, 390],
      [320, 16000],
    ]) {
      let last = Infinity
      for (let i = 0; i < 4; i++) {
        const [far, near] = pixelRatios(w, h, q, 3, i)
        assert(far < last && far <= near && near * Math.max(w, h) <= 4096.001)
        assert(near * near * w * h <= [900001, 2300001, 5200001][q])
        last = far
      }
    }
})
test('cloud lighting follows accumulated crop movement and terrain displacement', () => {
  const ctx = {
    createImageData: (width, height) => ({
      width,
      height,
      data: new Uint8ClampedArray(4 * width * height),
    }),
    putImageData() {},
  }
  const c = new Clouds({ getContext: () => ctx }, { style: {} })
  const sky = { amount: 1, phase: 0, cover: 0.3, drift: 0, time: 0 }
  const probe = { direction: [0.5, 0.3], field: new Uint8Array(16).fill(180), w: 2, h: 2, exposure: 1 }
  const shift = { x: 0, y: 0 }
  const draw = (x) => {
    sky.time += 1
    c.draw(sky, probe, null, shift, { x, y: 0, z: 1 }, 800, 500, 0, 100, 1)
  }
  draw(0)
  const a = c.anchor,
    bytes = c.bytes.slice()
  sky.drift += 0.5
  draw(0.0001)
  assert.equal(c.anchor, a)
  assert.notDeepEqual(c.bytes, bytes)
  draw(0.001)
  assert.notEqual(c.anchor, a)
  const b = c.anchor
  shift.x = 0.01
  draw(0.001)
  assert.notEqual(c.anchor, b)
  c.clear()
  assert.equal(c.surface, null)
})
test('minute clock sleeps until the boundary, flips on time and skips missed turns', () => {
  const real = globalThis.Date
  let now = +new real(2026, 0, 1, 10, 5, 0, 100),
    timer,
    flips = 0
  const restore = []
  function mock(key, value) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    restore.push(() => (old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]))
    globalThis[key] = value
  }
  const node = () => ({
    style: { setProperty() {}, removeProperty() {} },
    classList: { add() {}, remove() {} },
    append() {},
    remove() {},
    getAttribute() {},
    setAttribute() {},
  })
  try {
    mock(
      'Date',
      class extends real {
        constructor() {
          super(now)
        }
        static now() {
          return now
        }
      },
    )
    mock('document', { hidden: false, title: 'FlipClock', createElement: node })
    mock('requestAnimationFrame', () => 1)
    mock('cancelAnimationFrame', () => {})
    mock('setTimeout', (f, ms) => (timer = { f, ms }))
    mock('clearTimeout', () => (timer = null))
    const cfg = { h24: true, tempo: 1, seconds: false, clockVisible: true }
    const tiles = [0, 1, 2].map(() => ({ el: node(), upper: node(), lower: node() }))
    const { tick, replayFlip } = initClock({
      clock: node(),
      tiles,
      cfg,
      reduce: { matches: false },
      onMotionChange() {},
      onFlip() {
        flips++
      },
    })
    tick(false)
    assert.equal(timer.ms, 59908)
    now += timer.ms
    timer.f()
    assert.equal(flips, 1)
    assert.equal(tiles[1].value, '06')
    assert.equal(timer.ms, 60000)
    now += 185000
    timer.f()
    assert.equal(flips, 1)
    assert.equal(tiles[1].value, '09')
    cfg.seconds = true
    tick(false)
    assert.equal(timer.ms, 1000)
    now += timer.ms
    timer.f()
    assert.equal(flips, 2)
    cfg.clockVisible = false
    tick(false)
    replayFlip()
    assert.equal(timer, null)
    assert.equal(document.title, 'FlipClock')
    assert.equal(flips, 2)
    now += 10000
    cfg.clockVisible = true
    tick(false)
    assert.equal(tiles[2].value, String(new real(now).getSeconds()).padStart(2, '0'))
    assert.equal(timer.ms, 1000)
    assert.equal(flips, 2)
    document.hidden = true
    tick(false)
    assert.equal(timer, null)
  } finally {
    for (const reset of restore.reverse()) reset()
  }
})
