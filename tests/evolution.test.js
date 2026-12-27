import test from 'node:test'
import assert from 'node:assert/strict'
import { Evolution, wetFraction, fronts } from '../src/climate/evolution.js'
import { shadowAt, Clouds, bindClouds } from '../src/climate/clouds.js'
import { lightProbe } from '../src/environment/lighting.js'
import { WindowRain } from '../src/weather/windowRain.js'
import { spawn, animateParticle } from '../src/weather/particles.js'
import { Wind } from '../src/environment/wind.js'
import { pack, unpack } from '../src/album/backup.js'

test('a changing breeze reverses, advects local gusts and delays showers', () => {
  const sky = new Evolution(0.45),
    s = { evolving: true }
  sky.select('rain', s)
  let lo = Infinity,
    hi = -Infinity,
    lull = 1,
    storm = 0,
    delta = 0
  for (let i = 0; i < 4500; i++) {
    const before = sky.rain
    sky.advance(1 / 30, s)
    lo = Math.min(lo, sky.wind)
    hi = Math.max(hi, sky.wind)
    delta = Math.max(delta, Math.abs(before - sky.rain))
    if (i > 90) {
      lull = Math.min(lull, sky.rain)
      storm = Math.max(storm, sky.rain)
    }
    assert(sky.rain >= 0.42 && sky.rain <= 1 && sky.cover >= 0 && sky.cover <= 1)
    assert(sky.streamSpeed > 0)
  }
  assert(lo < -8 && hi > 37 && storm > 0.88 && lull < 0.55 && delta < 0.035)
  const a = sky.local({ x: 100, y: 20, depth: 1 }, 800, 600)
  assert.notEqual(a, sky.local({ x: 400, y: 20, depth: 1 }, 800, 600))
  assert.notEqual(fronts(sky.time, sky.phase).cover, fronts(sky.time - 2.6, sky.phase).cover)
})
test('same continuous weather across quality tiers, no change of selected preset', () => {
  const s = { cycle: true, evolving: true, preset: 'air' }
  const paths = [15, 30, 60].map((fps) => {
    const sky = new Evolution(0.32)
    sky.select(s.preset, s)
    let states = []
    for (let i = 0; i < 110 * fps; i++) {
      sky.advance(1 / fps, s)
      if ((i + 1) % fps === 0) states.push([sky.mode, sky.wind, sky.rain, sky.drift])
    }
    return states
  })
  for (let i = 0; i < 110; i++)
    for (const path of paths.slice(1)) {
      const [mode, wind, rain, drift] = paths[0][i]
      assert.equal(mode, path[i][0])
      assert(Math.abs(wind - path[i][1]) < 1e-6)
      assert(Math.abs(rain - path[i][2]) < 1e-6)
      assert(Math.abs(drift - path[i][3]) < 0.002)
    }
  assert.deepEqual([paths[0][0][0], paths[0][45][0], paths[0][92][0]], ['air', 'rain', 'air'])
  assert.equal(s.preset, 'air')
})
test('cycling is limited to opted-in sunshine and rain, disabling restores V5.6', () => {
  const sky = new Evolution(0.4)
  for (const base of ['snow', 'frost', 'leaf', 'fog', 'fire', 'rain', 'air']) {
    const s = { cycle: !['air', 'rain'].includes(base) }
    sky.select(base, s)
    for (let i = 0; i < 2200; i++) assert.equal(sky.advance(0.05, s), base)
  }
  const s = { cycle: true }
  sky.select('rain', s)
  for (let i = 0; i < 950; i++) sky.advance(0.05, s)
  assert.equal(sky.mode, 'air')
  s.evolving = false
  sky.select('rain', s)
  for (let i = 0; i < 40; i++) sky.advance(0.05, s)
  assert.equal(sky.mode, 'rain')
  assert.equal(sky.rain, 1)
  assert.equal(sky.amount, 0)
  assert.equal(sky.breeze(3), 9 + 15 * Math.sin(3 * 0.39) + 6 * Math.sin(3 * 0.71))
})
test('rain bands suppress both invisible streaks and their collisions', () => {
  const count = (r) =>
    Array.from({ length: 1000 }, (_, i) => wetFraction({ seed: i / 1000 }, r)).reduce((a, b) => a + b)
  assert(count(0.41) < 450 && count(0.92) > 900 && count(1) === 1000)
  const sky = new Evolution(0)
  sky.select('rain', {})
  sky.advance(0.03, {})
  const tile = {
    x: 0,
    y: 100,
    w: 200,
    rain: {
      hit() {
        hits++
      },
    },
  }
  const world = {
    mode: 'rain',
    breeze: 1,
    time: 1,
    w: 600,
    h: 500,
    sky,
    wind: new Wind(),
    cards: [tile],
    splash() {},
  }
  let hits = 0
  const drop = (rate) => {
    const p = Object.assign(spawn('rain', 600, 500, true), {
      x: 99,
      y: 98,
      layer: 2,
      depth: 1,
      speed: 410,
      size: 2,
      seed: 0.02,
    })
    sky.rain = rate
    animateParticle(world, p, 0.02)
    return p.opacity
  }
  assert.equal(drop(0.25), 0)
  assert.equal(hits, 0)
  assert(drop(1) > 0)
  assert.equal(hits, 1)
})
test('a lull does not truncate beads while a new shower replenishes gradually', () => {
  const pane = new WindowRain()
  pane.configure(800, 600, 1, 65, 1)
  pane.drops.forEach((d, i) =>
    Object.assign(d, { x: (i % 20) * 35, y: Math.floor(i / 20) * 35, r: 1, age: 1, life: 10 }),
  )
  const n = pane.target
  pane.step(0.03, 0.3)
  assert.equal(pane.drops.length, n)
  pane.drops.length = Math.round(0.61 * n)
  const before = pane.drops.length
  pane.step(0.03, 0.93)
  assert(pane.drops.length > before && pane.drops.length < before + 4)
})
test('relief changes shadow projection only with evidence, dark surfaces receive less', () => {
  const sky = new Evolution(0.24)
  sky.select('air', {})
  sky.advance(5, {})
  let delta = 0
  for (let x = 0; x < 1.8; x += 0.03) {
    const read = (d, t, a = 1) => shadowAt(x, 0.4, sky, d, t, a)
    assert.equal(read(0.2, 0), read(0.8, 0))
    assert(read(0.5, 1, 0) <= read(0.5, 1))
    delta += Math.abs(read(0.2, 1) - read(0.8, 1))
  }
  assert(delta > 1)
})
test('illumination uploads are isolated by renderer, reusable, capped and disposed on stop', () => {
  const canvas = {
    getContext() {
      return {
        createImageData: (width, height) => ({
          width,
          height,
          data: new Uint8ClampedArray(width * height * 4),
        }),
        putImageData() {},
      }
    },
  }
  const clouds = new Clouds(canvas, { style: {} })
  const sky = new Evolution(0.41)
  sky.select('rain', {})
  sky.advance(6, {})
  const draw = (strength) =>
    clouds.draw(sky, lightProbe(), null, null, { x: 0, y: 0, z: 1 }, 4096, 2160, 2, strength, 1)
  draw(80)
  assert.equal(clouds.img.width, 176)
  assert(clouds.solar < 1 && clouds.solar > 0)
  const slots = () => ({ cloudActive: {}, cloudField: {}, solar: {} })
  const a = slots(),
    b = slots()
  assert(bindClouds(a, clouds))
  assert(bindClouds(b, clouds))
  assert.notEqual(a.cloudField.value, b.cloudField.value)
  assert.equal(a.cloudField.value.image.data, b.cloudField.value.image.data)
  assert(!bindClouds(b, clouds))
  bindClouds(a, null)
  assert.equal(a.cloudField.value, null)
  assert(b.cloudField.value)
  draw(0)
  assert(canvas.hidden)
  assert.equal(clouds.solar, 1)
  assert(bindClouds(b, clouds))
  assert.equal(b.cloudField.value, null)
})
test('photo-specific switches survive backups, old albums inherit conservative cycling defaults', async () => {
  const source = {
    settings: {},
    quality: 1,
    prefs: { period: 8, unit: 60, current: 'a', play: false, points: {} },
    items: ['a', 'b'].map((id) => ({ id, blob: new Blob(['a'], { type: 'image/png' }) })),
    scenes: { a: { preset: 'rain', cycle: true, evolving: false }, b: { preset: 'snow' } },
  }
  const { items, scenes } = await unpack(await pack(source), {})
  const values = items.map(({ id }) => [scenes[id].cycle, scenes[id].evolving])
  assert.deepEqual(values, [
    [true, false],
    [false, true],
  ])
  source.scenes.a.cycle = 'yes'
  await assert.rejects(unpack(await pack(source), {}))
})
