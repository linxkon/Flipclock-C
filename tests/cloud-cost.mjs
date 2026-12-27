// CPU-only A/B, including subpixel zoom. Image upload and the GPU are excluded.
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Clouds } from '../src/climate/clouds.js'
import assert from 'node:assert/strict'
const previous = process.env.BEFORE
const ref = previous
  ? (await import(pathToFileURL(resolve(previous, 'src/climate/clouds.js')))).Clouds
  : Clouds
const ctx = {
  createImageData: (width, height) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  }),
  putImageData() {},
}
const canvas = { getContext: () => ctx }
const probe = {
  direction: [0.6, 0.2],
  exposure: 1,
  w: 112,
  h: 68,
  field: Uint8Array.from({ length: 112 * 68 * 4 }, (_, i) =>
    Math.floor(126 + 88 * Math.sin(0.0005 * i)),
  ),
}
const terrain = {
  rect: [0.2, 0.1, 0.75, 0.79],
  map: {
    width: 200,
    height: 120,
    data: Uint8Array.from({ length: 200 * 120 * 4 }, (_, i) =>
      Math.floor(128 + 67 * Math.cos(0.002 * i)),
    ),
  },
}
const shift = { x: 0, y: 0 }
const frames = 120
function run(Type) {
  const c = new Type(canvas, { style: {} })
  const sky = { amount: 1, cover: 0.5, phase: 0.2 }
  const start = process.cpuUsage()
  for (let i = 0; i < frames; i++) {
    sky.time = i * 0.09
    sky.drift = i * 0.002
    const crop = { x: 0, y: 0, z: 1 + 0.035 * (1 - Math.cos((Math.PI * sky.time) / 60)) * 0.5 }
    c.draw(sky, probe, terrain, shift, crop, 1920, 1080, 1, 70, 1)
  }
  const usage = process.cpuUsage(start)
  return { ms: (usage.user + usage.system) / 1000 / frames, bytes: c.bytes }
}
const sample = [[], []]
for (let round = 0; round < 8; round++) {
  const order = round % 2 ? [0, 1] : [1, 0]
  const bytes = []
  for (const i of order) {
    const result = run(i ? Clouds : ref)
    if (round) sample[i].push(result.ms)
    bytes[i] = result.bytes
  }
  let peak = 0
  for (let i = 0; i < bytes[0].length; i++) peak = Math.max(peak, Math.abs(bytes[0][i] - bytes[1][i]))
  assert(peak <= 1, 'cloud image difference exceeds 1/255 on final sample')
}
const median = sample.map((list) => list.sort((a, b) => a - b)[3].toFixed(3))
console.log('Median CPU ms per cloud update, 7 runs × 120 samples', previous ? median : median[1])
