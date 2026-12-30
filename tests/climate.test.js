import { test } from 'node:test'
import assert from 'node:assert/strict'
import { density, valleyStrength, vapor } from '../src/climate/valley.js'
import { Surface, MASK, WipeField } from '../src/climate/surface.js'
import { GlassFilm } from '../src/climate/film.js'
import { pack, unpack } from '../src/album/backup.js'

test('fog stays out of close terrain and sky, uncertain pixels soften the mask', () => {
  assert(valleyStrength(0.34, 1) > 0.96)
  assert(valleyStrength(0.84, 1) < 0.04)
  assert(valleyStrength(0.06, 1) < 0.04)
  assert.equal(valleyStrength(0.98, 0), valleyStrength(0.3, 0))
  assert(valleyStrength(0.86, 0.5) > valleyStrength(0.86, 1))
})
test('moving mist is continuous across texture seams, long times and small time steps', () => {
  assert(Math.abs(vapor(0.19, 0.08) - vapor(-0.81, 1.08)) < 1e-6)
  let movement = 0,
    low = 0,
    high = 0
  for (let x = 0; x < 2; x += 0.02) {
    const a = density(x, 0.54, 1200)
    assert(a >= 0 && a <= 1 && Number.isFinite(a))
    assert(Math.abs(a - density(x, 0.54, 1200.001)) < 0.015)
    movement += Math.abs(a - density(x, 0.54, 1212))
    low += a
    high += density(x, 0.01, 1200)
  }
  assert(movement > 3 && low > 3 * high)
})
test('a sparse swipe stays continuous across the plate, clips rounded corners and cools', () => {
  const f = new WipeField()
  f.stroke(1, -0.05, 0.5, 1.02, 0.5, 0.096)
  assert.equal(f.bytes[0], 0)
  const k = MASK * MASK
  assert(f.bytes.slice(k + 48 * MASK, k + 49 * MASK).every((v) => v === 255))
  assert(!f.bytes.slice(0, k).some(Boolean) && !f.bytes.slice(k * 2).some(Boolean))
  f.stroke(1, 0, 0, 0, 0, 0.08)
  assert.equal(f.bytes[k], 0)
  f.cool(5, 10)
  assert.equal(f.bytes[k + 48 * MASK + 48], 128)
  f.cool(6, 10)
  assert.equal(f.active, false)
  assert(!f.bytes.some(Boolean))
})
test('growth advances out from the perimeter and ice regrows more slowly than condensation', () => {
  const ice = new Surface('frost', 0),
    dew = new Surface('fog', 0)
  const seen = () => {
    let count = 0,
      edge = 0
    for (let j = 0; j < ice.n; j++)
      for (let i = 0; i < ice.n; i++) {
        const k = 4 * (j * ice.n + i)
        if (ice.atlas[k + 1] > 60 && ice.atlas[k + 2] / ice.atlas[k + 1] < ice.growth) {
          count++
          if (Math.min(i, j, ice.n - i, ice.n - j) < 0.2 * ice.n) edge++
        }
      }
    return { count, edge }
  }
  const early = seen()
  assert(early.count > 50 && early.edge / early.count > 0.95)
  for (const s of [ice, dew]) {
    s.mask.stroke(0, 0.5, 0.5, 0.5, 0.5, 0.12)
    s.advance(12)
  }
  assert(!dew.mask.active && ice.mask.active)
  const mid = seen()
  assert(mid.count > early.count * 2)
  ice.advance(30)
  assert(seen().count > mid.count && ice.growth === 1)
  assert(!ice.mask.active)
  assert(dew.atlas.every((v, k) => k % 4 !== 1 || v === 0))
})
test('glass retains wiped regions through tier changes and clears them on album switch', () => {
  const film = new GlassFilm()
  const opt = {
    mode: 'fog',
    paper: {},
    quality: 0,
    interactive: true,
    wipe: true,
    cover: 72,
    strength: 55,
  }
  film.configure(opt)
  film.surface.mask.stroke(0, 0.3, 0.4, 0.6, 0.4, 0.1)
  film.surface.advance(2)
  film.configure({ ...opt, quality: 1 })
  assert(film.surface.mask.active && film.surface.age === 2)
  film.configure({ ...opt, paper: {} })
  assert(!film.surface.mask.active && film.surface.age === 0)
  film.configure(null)
  assert.equal(film.surface, null)
})
test('per-image moisture and frost survive backup; missing V5.4 fields receive defaults', async () => {
  const record = {
    settings: {},
    quality: 1,
    prefs: { period: 10, unit: 1, current: 'a', play: false, points: {} },
    items: ['a', 'b'].map((id) => ({ id, blob: new Blob([id], { type: 'image/png' }) })),
    scenes: {
      a: { preset: 'frost', calibrated: true, dew: 0, frostCover: 79, wipe: false },
      b: { preset: 'air' },
    },
  }
  const { items, scenes } = await unpack(await pack(record), {})
  const [a, b] = items.map((i) => scenes[i.id])
  assert.deepEqual([a.preset, a.dew, a.frostCover, a.wipe], ['frost', 0, 79, false])
  assert.deepEqual([b.preset, b.dew, b.frostCover, b.wipe], ['air', 50, 50, true])
  record.scenes.a.dew = 105
  await assert.rejects(unpack(await pack(record), {}))
})
