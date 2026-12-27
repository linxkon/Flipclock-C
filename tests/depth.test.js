import test from 'node:test'
import assert from 'node:assert/strict'
import { estimate } from '../src/depth/estimate.js'
import { projectDepth, sampleDepth } from '../src/depth/project.js'
import { cameraCrop } from '../src/environment/optics.js'

function fixture(rgb, width = 192, height = 108) {
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const c = rgb(x, y)
      pixels.set(Array.isArray(c) ? [...c, 255] : [c, c, c, 255], 4 * (x + y * width))
    }
  return estimate({ pixels, width, height })
}
const ridge = fixture((x, y) =>
  x < 96 ? [196, 207, 214] : [30 + ((x * 5 + y * 3) % 43), 61 + ((x + y) % 20), 16],
)
const whole = { map: ridge, rect: [0, 0, 1, 1] }
test('flat images, smooth gradients and unstructured noise keep the weather unobstructed', () => {
  let seed = 1
  for (const fn of [
    () => 127,
    (x, y) => x * 0.8 + y * 0.5,
    () => (seed = Math.imul(seed, 1664525) + 1013904223) >>> 24,
  ]) {
    const map = fixture(fn)
    assert(map.confidence < 0.08)
    assert(sampleDepth({ map, rect: whole.rect }, 0.5, 0.8, 0.25) > 0.93)
  }
  assert.equal(fixture(() => 0, 1, 1).confidence, 0)
})
test('a cool, open background passes distant particles, a textured ridge masks them', () => {
  assert(ridge.confidence > 0.85)
  assert.equal(sampleDepth(whole, 0.45, 0.62, 0.36), 1)
  assert(sampleDepth(whole, 0.55, 0.62, 0.36) < 0.2)
  assert.equal(sampleDepth(whole, 0.75, 0.62, 0.99), 1)
  assert.equal(sampleDepth(null, 0.75, 0.62, 0.36), 1)
  assert(ridge.data[(60 * 192 + 155) * 4 + 2] > ridge.data[(60 * 192 + 35) * 4 + 2] + 60)
})
test('depth transition is soft and monotonic and confidence caps extinction', () => {
  const map = { width: 1, height: 1, data: new Uint8Array([150, 120, 0, 255]) }
  const samples = [0.2, 0.55, 0.58, 0.61, 0.72, 1.5].map((z) =>
    sampleDepth({ map, rect: whole.rect }, 0.5, 0.2, z),
  )
  assert.deepEqual(
    samples,
    [...samples].sort((a, b) => a - b),
  )
  assert(samples[0] > 0.5 && samples[0] < 0.6)
  assert(samples[2] > 0.66 && samples[2] < 0.8)
  assert.equal(samples.at(-1), 1)
})
test('source crop and inverse camera transform follow focal point, blur, zoom and overscan', () => {
  const stats = { sourceRect: [900, 200, 800, 600], fx: 35, fy: 48 }
  const view = projectDepth(ridge, stats, { naturalWidth: 1920, naturalHeight: 1080 })
  const { x, y, z } = cameraCrop(800, 600, stats, 1.04, 0.8, -0.4, 0.64)
  for (const u of [0.02, 0.1, 0.7, 0.95]) {
    const sx = (u + x - 0.5) * z + 0.5,
      sy = (0.53 + y - 0.5) * z + 0.5
    const value = sampleDepth(view, (sx - 0.5) / z + 0.5 - x, (sy - 0.5) / z + 0.5 - y, 0.4)
    assert(
      Math.abs(value - sampleDepth(whole, (900 + 800 * u) / 1920, (200 + 0.53 * 600) / 1080, 0.4)) <
        1e-6,
    )
  }
})
test('night foliage retains confidence without treating a black frame as foreground', () => {
  const map = fixture((x, y) => (y > 60 ? [7, 18 + ((x * 3 + y * 5) % 28), 11] : [78, 87, 107]))
  const view = { map, rect: whole.rect }
  assert(sampleDepth(view, 0.63, 0.84, 0.36) < 0.32)
  assert.equal(sampleDepth(view, 0.63, 0.21, 0.36), 1)
})
