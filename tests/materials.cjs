// Exercise the actual instanced compositor and its Canvas fallback with
// fixed particles. Bundle in memory so the release has no test hooks.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { build } = require('esbuild')
;(async () => {
  const code = await build({
    stdin: {
      contents: `
 import {Weather} from './src/environment/weather.js'
 import {Snow} from './src/weather/snow.js'
 import {projectReceivers} from './src/environment/receivers.js'
 import {bindDrops,bridgeLens} from './src/weather/bridge.js'
 import {lightProbe} from './src/environment/lighting.js'
 window.fixture={Weather,Snow,projectReceivers,bindDrops,bridgeLens,lightProbe}
 `,
      resolveDir: process.cwd(),
    },
    loader: { '.png': 'dataurl' },
    bundle: true,
    write: false,
  })
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: [
      '--no-sandbox',
      '--enable-unsafe-swiftshader',
      ...(process.env.CPU ? ['--disable-webgl'] : []),
    ],
  })
  try {
    const page = await browser.newPage({ offline: true, viewport: { width: 256, height: 256 } })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error' || /ERROR: [0-9]|INVALID_OPERATION|WebGLProgram/.test(m.text()))
        errors.push(m.text().slice(0, 300))
    })
    await page.setContent(
      '<canvas id="air"></canvas><canvas id="nearAir"></canvas><span id="engine"></span>',
    )
    await page.addScriptTag({ content: code.outputFiles[0].text })
    const values = await page.evaluate(async () => {
      const { Weather, Snow, projectReceivers, bindDrops, bridgeLens, lightProbe } = window.fixture
      const $ = (id) => document.getElementById(id)
      const paper = document.createElement('canvas')
      paper.width = paper.height = 256
      const g = paper.getContext('2d', { willReadFrequently: true })
      g.fillStyle = '#243339'
      g.fillRect(0, 0, 256, 256)
      const stats = {
        confidence: 0,
        w: 256,
        h: 256,
        sourceRect: [0, 0, 256, 256],
        data: g.getImageData(0, 0, 256, 256).data,
      }
      const data = new Uint8Array(256 * 256 * 4)
      for (let i = 0; i < 256 * 256; i++) data.set([i % 256 < 128 ? 148 : 222, 255, 92, 255], 4 * i)
      const terrain = { map: { data, width: 256, height: 256 }, rect: [0, 0, 1, 1] }
      const options = { terrain, shift: { x: 0, y: 0 }, shade: 0 }
      const w = new Weather($, [])
      const crop = { x: 0, y: 0, z: 1 },
        probe = lightProbe(stats)
      const results = { images: {} }
      const shot = (batch, front, name) => {
        w.renderer.draw(front ? [[], batch] : [batch, []], 1, 0, 0, crop, [])
        const c = $(front ? 'nearAir' : 'air')
        const copy = document.createElement('canvas')
        copy.width = copy.height = 256
        const ctx = copy.getContext('2d')
        ctx.drawImage(c, 0, 0)
        const image = ctx.getImageData(0, 0, 256, 256)
        results.images[name] = copy.toDataURL().split(',')[1]
        return (x, y) => image.data[4 * (x + y * 256) + 3]
      }
      w.configure('rain', 1, stats, paper, true, 60, options)
      const a = { x: 96, y: 128, r: 32, seed: 0.4 },
        b = { x: 160, y: 128, r: 32, seed: 0.4 }
      bindDrops(a, b, 1, 1)
      w.beadCount = 0
      bridgeLens(w.bead, a.bond, 1, 1, 0, 0, 1)
      let read = shot(w.front, true, 'bridge')
      results.neck = [read(96, 128), read(128, 128), read(160, 128), read(128, 102), read(96, 102)]
      const p = {
        kind: 3,
        x: 112,
        y: 128,
        size: 48,
        depth: 0.75,
        visibility: 1,
        opacity: 1,
        angle: 0,
        seed: 0.32,
        index: 0,
        roll: 0,
        pitch: 0,
        twist: 0,
        u: 0,
        v: 0,
        dx: 0,
        dy: 0,
        aspect: 1,
        blur: 0,
      }
      const pool = []
      w.configure('fire', 1, stats, paper, true, 60, options)
      const emit = () => projectReceivers(pool, [p], terrain, probe, crop, 256, 256, 0, 0)
      emit()
      read = shot(pool, false, 'bounce')
      results.bounce = [read(112, 128), read(88, 128), read(138, 128)]
      p.opacity = 0.25
      emit()
      results.dim = shot(pool, false, 'dim')(112, 128)
      w.configure('leaf', 0, stats, paper, true, 60, options)
      for (let i = 0; i < 100 && !w.renderer.views[0].atlas.ready; i++)
        await new Promise((resolve) => setTimeout(resolve, 20))
      Object.assign(p, { kind: 2, x: 126, y: 85, size: 104, opacity: 1 })
      emit()
      read = shot(pool, false, 'shadow')
      const totals = [0, 0]
      for (let y = 0; y < 256; y++)
        for (let x = 0; x < 256; x++) if (x < 123 || x > 133) totals[x < 128 ? 0 : 1] += read(x, y)
      results.shadow = totals
      results.engine = $('engine').textContent
      const snow = new Snow()
      for (let i = 18; i < 126; i++) {
        snow.h[i] = 0.035 + 0.005 * Math.sin(i * 0.32)
        snow.loose[i] = snow.h[i] * (i < 72 ? 0.9 : 0.1)
        snow.noise[i] = 0.5 + 0.44 * Math.cos(i * 2)
      }
      const card = { el: document.body, x: 0, y: 125, w: 256 }
      snow.paint(card, probe, crop, 0)
      results.images.snow = snow.canvas.toDataURL().split(',')[1]
      const x = 210,
        y = snow.canvas.height >> 1
      const sample = (dy) => [...snow.canvas.getContext('2d').getImageData(x, y + dy, 1, 1).data]
      results.snow = [sample(-13), sample(0), sample(7)]
      snow.shed(card, x / snow.canvas.width, 0.18, 1, () => {})
      snow.paint(card, probe, crop, 0)
      results.swept = sample(-13)
      return results
    })
    if (process.env.SNAPSHOT)
      for (const [key, bytes] of Object.entries(values.images))
        require('fs').writeFileSync(process.env.SNAPSHOT + key + '.png', Buffer.from(bytes, 'base64'))
    delete values.images
    console.log(values)
    assert.deepEqual(errors, [])
    assert.match(values.engine, process.env.CPU ? /Canvas/ : /WebGL/)
    const [a, n, b, gap, side] = values.neck
    assert(
      a > 125 && b > 125 && n > 125 && gap < 40 && side > 90,
      'one connected lens with a narrow waist',
    )
    const [hot, mid, blocked] = values.bounce
    assert(hot > 30 && hot > mid && mid > 4 && blocked < 3)
    assert(values.dim < hot * 0.4 && values.dim > 0)
    assert(values.shadow[0] > 1000 && values.shadow[1] === 0)
    const [top, base, ao] = values.snow
    assert(top[0] > base[0] + 20 && base[3] > 180 && ao[3] < 100 && values.swept[3] === 0)
  } finally {
    await browser.close()
  }
})()
