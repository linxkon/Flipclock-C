import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ContactField, glassLayout } from '../src/environment/glassField.js'
import { lensTexture } from '../src/environment/water.js'

const card = { x: 10, y: 10, w: 192 }
const peak = (bytes, channel) =>
  bytes.reduce((max, value, i) => (i % 4 === channel ? Math.max(max, value) : max), 0)
const point = (kind, x, y) => ({ kind, x, y, depth: 1, opacity: 1, seed: 0.3, size: 20, aspect: 1 })

test('glass pixel budgets, orientation and device pixel ratio', () => {
  for (let q = 0; q < 3; q++) {
    const [w, h] = glassLayout(4600, 1500, q, 3)
    assert(w * h <= [381000, 842000, 1702000][q])
    assert(w <= 4096)
    assert.deepEqual(glassLayout(1500, 4600, q, 3), [h, w])
  }
  assert.deepEqual(glassLayout(400, 192, 2, 1), [400, 192])
})

test('wet footprint and caustic remain on the right tile while dragging or stacking', () => {
  const field = new ContactField(96)
  const rain = { scale: 1.2, drops: [{ x: 0.5, r: 4, y: 9 }] }
  const draw = (x, y) => field.fill({ cards: [card, { x, y, w: 192, rain }], particles: [] }, 0, 0)
  const state = draw(225, 10).slice()
  const stride = 96 * 96 * 4
  assert(!state.slice(0, stride).some(Boolean))
  assert(peak(state, 3) > 190 && peak(state, 1) > 10)
  assert(!state.slice(stride * 2).some(Boolean))
  assert.deepEqual(draw(15, 236), state)
  assert(field.changed())
  assert(!field.changed())
  rain.drops.length = 0
  assert(!draw(15, 236).some(Boolean))
  assert(field.changed())
})

test('thicker snow attenuates and cools the top lip locally', () => {
  const h = new Float32Array(144)
  const f = new ContactField(96)
  const draw = () => f.fill({ cards: [{ ...card, snow: { h } }], particles: [] }, 0, 0)
  assert(!draw().some(Boolean))
  h[42] = 0.009
  const thin = peak(draw(), 2)
  h[42] = 0.049
  const data = draw()
  assert(peak(data, 2) > thin && thin > 0 && peak(data, 1) > 0)
  assert(!data.slice(12 * 96 * 4).some(Boolean))
})
test('firefly light follows distance, pulse and visibility, with no stale light', () => {
  const f = new ContactField(64),
    p = point(3, 108, 106)
  const draw = () => peak(f.fill({ cards: [card], particles: [p] }, 0, 0), 0)
  const bright = draw()
  p.depth = 2.1
  assert(draw() > 0 && draw() < bright)
  p.depth = 1
  p.opacity = 0.3
  assert(draw() < bright * 0.4)
  p.x = 1000
  assert.equal(draw(), 0)
})

test('a resting leaf darkens the lip, airborne rain stays dry and dust scatters warm light', () => {
  const f = new ContactField(96)
  const draw = (p) => f.fill({ cards: [card], particles: [p] }, 0, 0)
  const leaf = { ...point(2, 70, 8), hold: { card } }
  assert(peak(draw(leaf), 2) > peak(draw(leaf), 0))
  const rain = draw(point(1, 76, 90))
  assert(peak(rain, 1) > 0 && !peak(rain, 3))
  assert(peak(draw(point(4, 76, 20)), 0) > 0)
})

test('rain and plate reuse source pixels but own independent GPU textures', () => {
  let crops = 0
  const stats = { sourceRect: [0, 0, 1900, 1000] }
  const original = globalThis.document
  try {
    globalThis.document = {
      createElement: () => ({
        getContext: () => ({
          drawImage() {
            crops++
          },
        }),
      }),
    }
    const a = lensTexture({}, stats, 1),
      b = lensTexture({}, stats, 1)
    assert.equal(crops, 1)
    assert.notEqual(a, b)
    assert.equal(a.image, b.image)
    assert.equal(a.image.width, 1280)
    a.dispose()
    const c = lensTexture({}, stats, 1)
    assert.equal(c.image, b.image)
    b.dispose()
    c.dispose()
    const d = lensTexture({}, stats, 1)
    assert.equal(crops, 2)
    d.dispose()
  } finally {
    if (original === undefined) delete globalThis.document
    else globalThis.document = original
  }
})
