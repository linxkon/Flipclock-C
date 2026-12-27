import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PlatePointer, lipHeight, insetAt } from '../src/environment/plate.js'
import { Snow } from '../src/weather/snow.js'
import { crossing } from '../src/weather/particles.js'

test('glass silhouette agrees with the collision plane on curved and flat portions', () => {
  const card = { x: 80, y: 110, w: 350 }
  for (const u of [0.02, 0.06, 0.16, 0.28, 0.5, 0.9, 0.98]) {
    const x = card.x + card.w * u
    const y = card.y + lipHeight(u) * card.w
    assert(Math.abs(insetAt(card, x, y)) < 1e-6)
    assert(Math.abs(crossing(card, x, y - 5, x, y + 5, 0) - u) < 1e-7)
  }
  const x = card.x + card.w * 0.074
  assert.equal(crossing(card, x, card.y - 3, x, card.y + 3, 0), null)
})
test('snow only settles on the flat portion of the glass', () => {
  const snow = new Snow()
  for (let i = 0; i < 6; i++) {
    snow.deposit(0.11, 200, 5, 0)
    snow.deposit(0.48, 200, 5, 0)
  }
  assert(snow.top(0.48) > 0)
  assert.equal(snow.top(0.11), 0)
})
test('cursor approaches each target, decays at rest and can stop immediately', () => {
  const c = new PlatePointer()
  c.move(35, 45)
  c.advance(0)
  assert.equal(c.x, 35)
  assert(c.intensity > 0 && c.intensity < 1)
  c.move(201, 210)
  c.advance(35)
  assert(c.x > 35 && c.x < 201)
  for (let i = 36; i < 900; i += 16) c.advance(i)
  assert(!c.moving && c.x === 201 && c.intensity === 1)
  c.leave()
  for (let i = 910; i < 2100; i += 16) c.advance(i)
  assert(!c.moving && !c.intensity && !c.advance(2300))
  c.move(77, 60)
  c.advance(2400)
  c.reset()
  assert.equal(c.intensity, 0)
  assert(!c.moving)
})
test('hover strength and lag are independent of weather frame rate', () => {
  const sample = (fps) => {
    const c = new PlatePointer()
    c.move(20, 40)
    c.advance(0)
    c.move(200, 240)
    for (let i = 1; i <= fps / 5; i++) c.advance((i * 1000) / fps)
    return c
  }
  const slow = sample(15)
  for (const n of [30, 60]) {
    const c = sample(n)
    assert(Math.abs(c.x - slow.x) < 0.001 && Math.abs(c.intensity - slow.intensity) < 0.001)
  }
})
