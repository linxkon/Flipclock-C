import test from 'node:test'
import assert from 'node:assert/strict'
import { pack, unpack } from '../src/album/backup.js'

const source = {
  settings: { photoScale: 61, weatherEnabled: false, placeX: 0.13 },
  quality: 2,
  prefs: { period: 8, unit: 60, current: 'b', play: false, points: { b: [25, 78] } },
  items: ['a', 'b'].map((id) => ({ id, blob: new Blob(['photo-' + id], { type: 'image/jpeg' }) })),
  scenes: { a: { preset: 'rain' }, b: { preset: 'fire', strength: 0, particleSize: 125, zoom: false } },
}
test('backup round trip preserves ordering, focal points and zero values; regenerates IDs', async () => {
  const restored = await unpack(await pack(source), source.settings)
  const { prefs, settings, scenes, items } = restored
  assert.equal(await items[0].blob.text(), 'photo-a')
  assert.equal(await items[1].blob.text(), 'photo-b')
  assert.notEqual(prefs.current, 'b')
  assert.equal(prefs.current, items[1].id)
  assert.deepEqual(prefs.points[prefs.current], [25, 78])
  assert.equal(scenes[prefs.current].strength, 0)
  assert.equal(scenes[prefs.current].zoom, false)
  assert.deepEqual(settings, source.settings)
})
test('truncation, substitutions, invalid settings and trailing data fail validation', async () => {
  const file = await pack(source)
  for (const bad of [
    file.slice(0, -1),
    new Blob([file.slice(0, -1), 'x']),
    new Blob([file, 'x']),
    await pack({ ...source, settings: { photoScale: 101 } }),
    await pack({ ...source, scenes: { a: { preset: 'unexpected' } } }),
  ]) {
    await assert.rejects(unpack(bad, source.settings))
  }
})

test('legacy weather is calibrated once and new slider values survive backup and restore', async () => {
  const scenes = {
    a: { preset: 'air', strength: 83, particleSize: 170 },
    b: { preset: 'frost', calibrated: true, strength: 55, frostCover: 85 },
  }
  const restored = await unpack(await pack({ ...source, scenes }), source.settings)
  const [air, frost] = restored.items.map(({ id }) => restored.scenes[id])
  assert.equal(air.strength, 50)
  assert.equal(air.particleSize, 100)
  assert.equal(air.dew, 50)
  assert.equal(frost.strength, 55)
  assert.equal(frost.frostCover, 85)
  const again = await unpack(await pack(restored), source.settings)
  assert.deepEqual(Object.values(again.scenes), [air, frost])
})
