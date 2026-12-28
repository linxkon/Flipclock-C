import test from 'node:test'
import assert from 'node:assert/strict'
import { withLighting } from '../src/scenes/analyze.js'
import { lightProbe, surfaceRGB, displayRGB } from '../src/environment/lighting.js'
import { backdrop, cardLight } from '../src/scenes/compensation.js'

function sample(pixel, w = 112, h = 68) {
  const lum = new Float32Array(w * h),
    data = new Uint8Array(4 * w * h)
  let sum = 0
  for (let i = 0; i < lum.length; i++) {
    const value = pixel(((i % w) + 0.5) / w, (Math.floor(i / w) + 0.5) / h)
    const [r, g, b] = Array.isArray(value) ? value : [value, value, value]
    data.set([r, g, b, 255], 4 * i)
    lum[i] = (0.213 * r + 0.715 * g + 0.072 * b) / 255
    sum += lum[i]
  }
  return { lum, data, w, h, mean: sum / lum.length }
}
test('solid black, white, neutral and saturated skies have finite diffuse probes', () => {
  for (const color of [0, 255, 193, [180, 30, 11]]) {
    const stats = withLighting(sample(() => color))
    assert.equal(stats.sun, null)
    const { field, ...probe } = lightProbe(stats)
    assert.equal(probe.key, 0)
    assert.equal(probe.confidence, 0)
    assert(!JSON.stringify(probe).includes('null'))
    assert(probe.exposure >= 0.39 && probe.exposure <= 1.04)
  }
})
test('reject overcast skies, clipped edges, isolated lamps and ambiguous highlights', () => {
  const disk = (x, y, x0) => Math.hypot(x - x0, y - 0.24) < 0.07
  const lamp = withLighting(sample((x, y) => (disk(x, y, 0.26) ? 255 : 19)))
  assert(lamp.point)
  assert.equal(lamp.sun, null)
  for (const image of [
    (x, y) => (y < 0.52 ? 244 : 100),
    (x, y) => (disk(x, y, 0.01) ? 255 : 82),
    (x, y) => (disk(x, y, 0.26) || disk(x, y, 0.74) ? 255 : 82),
    (x) => Math.floor(255 * x),
  ])
    assert.equal(withLighting(sample(image)).sun, null)
})
test('competing highlights keep a stable light direction across adjacent crops', () => {
  for (const [w, h] of [
    [112, 68],
    [68, 112],
  ]) {
    const directions = []
    for (const shift of [-0.005, -0.001, 0, 0.001, 0.005]) {
      const stats = withLighting(
        sample(
          (x, y) => {
            const r = Math.hypot(Math.abs(x - shift - 0.5) - 0.24, y - 0.24)
            return r < 0.07 ? 255 : 82
          },
          w,
          h,
        ),
      )
      assert.equal(stats.sun, null)
      directions.push(lightProbe(stats).direction[0])
    }
    assert(Math.max(...directions) - Math.min(...directions) < 0.025, directions.join(', '))
  }
})
test('direction follows a moving opening in both orientations and metering is repeatable', () => {
  for (const [w, h] of [
    [112, 68],
    [68, 112],
  ])
    for (const center of [0.33, 0.35]) {
      const stats = sample(
        (x, y) => (Math.hypot(x - center, y - 0.24) < 0.075 ? [255, 245, 215] : 94),
        w,
        h,
      )
      const result = withLighting(stats)
      assert(result.sun?.confidence > 0.75)
      assert(Math.abs(result.sun.x - center) < 0.01)
      assert.equal(withLighting(stats), result)
      assert.deepEqual(result, withLighting({ ...stats }))
      const probe = lightProbe(result)
      assert.equal(probe, lightProbe(result))
      assert.deepEqual(probe, lightProbe(withLighting({ ...stats })))
      assert(probe.sun[0] > probe.sun[2])
      const shade = (solar) =>
        surfaceRGB(probe, [0.21, 0.22, 0.23, 1], [0.7, 0.7, 0.7], 0.2, 0.8, solar)[0]
      assert(shade(0) > 0 && shade(1) > shade(0))
    }
})
test('metering protects a small bright region without changing weather statistics', () => {
  const uniform = sample(() => 120)
  const sky = sample((x, y) => (y < 0.03 ? 251 : 120))
  const before = sky.lum.slice()
  const a = lightProbe(withLighting(uniform))
  const b = lightProbe(withLighting(sky))
  assert.equal(a.median, b.median)
  assert.equal(a.white, b.white)
  assert(b.peak > a.peak && b.exposure < a.exposure && b.knee < a.knee)
  assert.deepEqual(sky.lum, before)
})

test('both shoulders remain neutral, bounded and monotone', () => {
  for (const enhanced of [true, false]) {
    let previous = 0
    for (let i = 0; i <= 4096; i++) {
      const [r, g, b] = displayRGB(Array(3).fill(i / 512), 0.56, enhanced)
      assert(r === g && g === b && r >= previous && r <= 255)
      previous = r
    }
    assert.deepEqual(displayRGB([1e35, 0, 0], 0.56, enhanced), [255, 0, 0])
  }
})
test('independent local contrast keeps shade monotone and preserves V5.8 when disabled', () => {
  const probe = { median: 0.6, white: 1 }
  let last = -1
  for (let i = 0; i <= 85; i++) {
    assert.equal(backdrop(i, null).shade, i / 100)
    const { shade } = backdrop(i, probe)
    assert(shade > last && shade <= i / 100)
    last = shade
  }
  const card = (light, plates, active = true) => cardLight({ light, busy: 0 }, 0.22, 45, active, plates)
  assert(card(1, true).tint > card(0, true).tint)
  assert(card(1, false).shadow > card(1, true).shadow)
  assert(card(0, false).ink < card(1, false).ink)
  assert.equal(card(0, true, false).ink, 1)
})
