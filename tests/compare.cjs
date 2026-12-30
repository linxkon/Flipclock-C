// Offline A/B captures. Restore only into an ephemeral, isolated browser context.
const { chromium } = require('playwright')
const { pathToFileURL } = require('node:url')
const path = require('node:path')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const out = 'test-results/' + (process.env.RUN || 'candidate')
fs.mkdirSync(out, { recursive: true })
async function metrics(p, png) {
  return p.evaluate(async (data) => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + data
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.width
    c.height = img.height
    const ctx = c.getContext('2d')
    ctx.drawImage(img, 0, 0)
    function sample(x, y, w, h) {
      const pixels = ctx.getImageData(x, y, w, h).data
      const hist = new Uint32Array(256)
      for (let i = 0; i < pixels.length; i += 4)
        hist[Math.round(0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2])]++
      const [p05, p50, p95] = [0.05, 0.5, 0.95].map((q) => {
        let count = 0
        return hist.findIndex((n) => (count += n) >= w * h * q)
      })
      return { p05, p50, p95, clipped: hist[255] / (w * h), contrast: p95 - p05 }
    }
    return {
      frame: sample(0, 0, c.width, c.height),
      cards: Array.from(document.querySelectorAll('.tile'), (el) => {
        const { x, y, width, height } = el.getBoundingClientRect()
        return sample(...[x, y, width, height].map((n) => Math.round(n * devicePixelRatio)))
      }),
    }
  }, png.toString('base64'))
}
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: [
      '--no-sandbox',
      '--enable-unsafe-swiftshader',
      ...(process.env.CPU ? ['--disable-webgl'] : []),
    ],
  })
  try {
    const p = await browser.newPage({
      offline: true,
      viewport: process.env.PORTRAIT ? { width: 390, height: 844 } : { width: 1280, height: 720 },
      deviceScaleFactor: process.env.PORTRAIT ? 2 : 1,
    })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (m) => {
      if (m.type() === 'error' || /INVALID_|WebGLProgram|GL_ERROR/.test(m.text()))
        errors.push(m.text().slice(0, 500))
    })
    await p.clock.setFixedTime(new Date('2026-12-28T10:28:36'))
    await p.addInitScript(
      (off) => {
        window.__flipLightingTest = { off }
        let seed = 5028
        Math.random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
        const raf = requestAnimationFrame,
          pending = new Map()
        let id = 0,
          t = 0
        window.requestAnimationFrame = (fn) => {
          pending.set(++id, fn)
          return id
        }
        window.cancelAnimationFrame = (i) => pending.delete(i)
        window.stepScene = () =>
          new Promise((resolve) =>
            raf(() => {
              const jobs = [...pending.values()]
              pending.clear()
              t += 80
              jobs.forEach((fn) => fn(t))
              resolve()
            }),
          )
      },
      (process.env.OFF || '').split(','),
    )
    await p.goto(pathToFileURL(path.resolve(process.env.BENCH || require('../artifact.cjs'))).href)
    p.once('dialog', (d) => d.accept())
    await Promise.all([
      p.waitForEvent('load'),
      p.setInputFiles('#restoreFile', process.env.ALBUM || 'example/FlipClock-2026-12-28.flipclock'),
    ])
    await p.waitForFunction(() => document.body.classList.contains('photo'), null, { polling: 100 })
    await p.evaluate(() => {
      for (const id of ['autoPhoto', 'adaptive']) {
        const el = document.getElementById(id)
        if (el.checked) el.click()
      }
    })
    await p.addStyleTag({
      content:
        '#tools,#status{visibility:hidden!important} .noClock #stage,.raw #scene>:not(.wallpaper),.raw #nearAir{visibility:hidden!important}',
    })
    const results = []
    for (let i = 1; i <= 5; i++) {
      await p.evaluate((i) => document.querySelectorAll('#strip button[aria-pressed]')[i - 1].click(), i)
      await p.waitForFunction(
        (i) => document.getElementById('photoCount').textContent === i + ' / 5',
        i,
        { polling: 100 },
      )
      await p.waitForTimeout(1050)
      await p.evaluate(async () => {
        for (const a of document.getAnimations())
          if (a.effect.getTiming().iterations === Infinity) {
            a.pause()
            a.currentTime = 0
          }
        for (let k = 0; k < 24; k++) await window.stepScene()
      })
      const result = await p.evaluate(() => {
        const gl = document.getElementById('air').getContext('webgl2')
        const debug = gl?.getExtension('WEBGL_debug_renderer_info')
        return {
          gpu: debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
          dpr: devicePixelRatio,
          adaptive: document.getElementById('adaptive').checked,
          quality: [...document.querySelectorAll('.quality button')].findIndex(
            (b) => b.getAttribute('aria-pressed') === 'true',
          ),
          reading: document.getElementById('reading').textContent,
          dimensions: ['air', 'nearAir', 'plateGlass'].map((id) => {
            const c = document.getElementById(id)
            return c && [c.width, c.height]
          }),
          lighting: window.__flipLightingTest.snapshot?.(),
        }
      })
      for (const layer of ['raw', 'scene', 'full']) {
        await p.evaluate((layer) => {
          document.body.classList.toggle('noClock', layer !== 'full')
          document.body.classList.toggle('raw', layer === 'raw')
        }, layer)
        result[layer] = await metrics(
          p,
          await p.screenshot({ path: out + '/' + i + '-' + layer + '.png' }),
        )
      }
      results.push(result)
      console.log(i, result.reading, result.scene.frame, result.lighting?.confidence)
      fs.writeFileSync(
        out + '/results.json',
        JSON.stringify({ browser: browser.version(), results }, null, 2),
      )
    }
    // The grassland has two similarly bright openings. A single CSS pixel
    // used to swap the light direction and toggle shafts on portrait screens.
    if (process.env.PORTRAIT && !process.env.BENCH && !process.env.OFF) {
      await p.evaluate(() => document.querySelector('#strip button[aria-pressed]').click())
      await p.waitForFunction(
        () => document.querySelector('#photoCount').textContent === '1 / 5',
        null,
        { polling: 50 },
      )
      await p.evaluate(() => document.querySelector('[data-id=air]').click())
      const crops = []
      for (let width = 375; width <= 405; width++) {
        await p.setViewportSize({ width, height: 844 })
        await p.waitForFunction(
          (w) => {
            const { crop } = window.__flipLightingTest.snapshot()
            return Math.abs(crop[2] / crop[3] - w / 844) < 0.00001
          },
          width,
          { polling: 20 },
        )
        const { direction, confidence, sun } = await p.evaluate(() =>
          window.__flipLightingTest.snapshot(),
        )
        assert.equal(sun, null, 'Ambiguous sky at width ' + width)
        if (crops.length) {
          const [x, y] = crops.at(-1).direction
          assert(
            Math.hypot(direction[0] - x, direction[1] - y) < 0.02,
            'Unstable light at width ' + width,
          )
        }
        crops.push({ width, direction, confidence })
      }
      fs.writeFileSync(out + '/crops.json', JSON.stringify(crops, null, 2))
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
})()
