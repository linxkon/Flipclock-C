import test from 'node:test'
import assert from 'node:assert/strict'
import { offsetPosition } from '../src/scenes/position.js'
const box = { W: 1000, H: 800, w: 340, h: 320, marginX: 30, marginY: 40 }
test('dragging uses the space left inside the clock margins and preserves its origin', () => {
  const origin = [0.5, 0.5]
  assert.deepEqual(offsetPosition(origin, -150, 100, box), [0.25, 0.75])
  assert.deepEqual(offsetPosition(origin, 150, -100, box), [0.75, 0.25])
  assert.deepEqual(origin, [0.5, 0.5])
})
test('dragging stops at edges, including axes with no space to move', () => {
  assert.deepEqual(offsetPosition([0.5, 0.5], -920, 995, box), [0, 1])
  assert.deepEqual(offsetPosition([0.3, 0.7], 100, -10, { ...box, w: 940, h: 730 }), [0.3, 0.7])
})
