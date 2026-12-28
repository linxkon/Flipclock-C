// Exercise the offline entry point, including its runtime-only test switches.
const { chromium } = require('playwright')
const { pathToFileURL } = require('node:url')
const path = require('node:path')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const out = 'test-results/lighting'
fs.mkdirSync(out, { recursive: true })

// Identical dark pictures isolate the change of glass model from the photo fade.
async function checkGlassFade(browser, sample) {
  const p = await browser.newPage({ offline: true, viewport: { width: 800, height: 500 } })
  await p.addInitScript(() => {
    window.plates = []
    const proto = WebGL2RenderingContext.prototype
    const draw = proto.drawElementsInstanced
    proto.drawElementsInstanced = function (...args) {
      const result = draw.apply(this, args)
      if (this.canvas.id === 'plateGlass') {
        const program = this.getParameter(this.CURRENT_PROGRAM)
        const value = (name) => this.getUniform(program, this.getUniformLocation(program, name))
        const pixel = new Uint8Array(4)
        const w = this.canvas.height
        this.readPixels(0.8 * w, 0.2 * w, 1, 1, this.RGBA, this.UNSIGNED_BYTE, pixel)
        plates.push({
          fade: value('dissolve'),
          glass: value('glassEnhance'),
          tone: value('enhanced'),
          red: pixel[0],
        })
      }
      return result
    }
    // Allow slow software renderers to sample both ends and the midpoint.
    const animate = Element.prototype.animate
    Element.prototype.animate = function (frames, timing) {
      if (this.classList.contains('wallpaper') && timing.duration === 370)
        timing = { ...timing, duration: 1400 }
      return animate.call(this, frames, timing)
    }
  })
  await p.goto(pathToFileURL(path.resolve(require('../artifact.cjs'))).href)
  await p.setInputFiles(
    '#upload',
    [1, 2].map((i) => ({
      name: i + '.png',
      mimeType: 'image/png',
      buffer: Buffer.from(sample, 'base64'),
    })),
  )
  await p.waitForSelector('body.photo', { state: 'attached' })
  await p.evaluate(() => {
    for (const s of ['#autoPhoto', '[data-id=air]', '#evolving', '#zoom'])
      document.querySelector(s).click()
  })
  await p.waitForFunction(() => plates.at(-1)?.glass === 1)
  for (const [button, target] of [
    ['nextPhoto', 0],
    ['prevPhoto', 1],
  ]) {
    const before = await p.evaluate((id) => {
      const last = plates.at(-1)
      plates.length = 0
      document.getElementById(id).click()
      return last.red
    }, button)
    await p.waitForFunction((t) => plates.at(-1)?.fade === 1 && plates.at(-1).glass === t, target)
    const after = await p.evaluate(() => plates.at(-1).red)
    const frames = await p.evaluate(() => plates.filter((f) => f.fade < 1))
    assert(frames.length && frames[0].fade < 0.05)
    assert(Math.abs(frames[0].red - before) <= 2, JSON.stringify({ before, first: frames[0] }))
    const middle = frames.filter((f) => f.fade > 0.25 && f.fade < 0.75)
    assert(
      middle.some((f) => f.red > Math.min(before, after) + 1 && f.red < Math.max(before, after) - 1),
    )
    for (const f of frames) {
      const weight = target ? f.fade : 1 - f.fade
      assert(Math.abs(f.glass - weight) < 0.001 && Math.abs(f.tone - weight) < 0.001)
    }
    console.log('Glass transition', button, before, frames[0].red)
  }
  await p.close()
}
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
  })
  try {
    const p = await browser.newPage({
      offline: true,
      viewport: { width: 800, height: 500 },
      recordVideo: { dir: out, size: { width: 800, height: 500 } },
    })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    await p.addInitScript(() => {
      window.__flipLightingTest = { off: [] }
      window.meterReads = 0
      const proto = CanvasRenderingContext2D.prototype
      const read = proto.getImageData
      proto.getImageData = function (...args) {
        if (this.canvas.width * this.canvas.height === 112 * 68) window.meterReads++
        return read.apply(this, args)
      }
    })
    await p.goto(pathToFileURL(path.resolve(require('../artifact.cjs'))).href)
    const samples = await p.evaluate(() =>
      ['#fff', '#161922'].map((color) => {
        const c = document.createElement('canvas')
        c.width = 1600
        c.height = 1000
        const ctx = c.getContext('2d')
        ctx.fillStyle = color
        ctx.fillRect(0, 0, c.width, c.height)
        return c.toDataURL().split(',')[1]
      }),
    )
    const click = (sel) => p.evaluate((s) => document.querySelector(s).click(), sel)
    const range = (id, value) =>
      p.evaluate(
        ([id, value]) => {
          const el = document.getElementById(id)
          el.value = value
          el.dispatchEvent(new Event('input'))
        },
        [id, value],
      )
    const read = () => p.evaluate(() => window.__flipLightingTest.snapshot())
    const settings = () => p.evaluate(() => JSON.parse(localStorage.getItem('zheshi.settings.v2')))
    await p.setInputFiles(
      '#upload',
      samples.map((s, i) => ({
        name: i + '.png',
        mimeType: 'image/png',
        buffer: Buffer.from(s, 'base64'),
      })),
    )
    await p.waitForSelector('body.photo', { state: 'attached' })
    await click('#autoPhoto')
    await click('[data-id=rain]')
    await click('#secs')
    const reads = () => p.evaluate(() => window.meterReads)
    const before = await settings()
    assert.equal(await reads(), 1)
    const full = await read()
    assert.equal(full.cards.length, 3)
    assert.equal(full.sun, null)
    assert(full.shade < 0.22)
    assert.equal(full.preset, 'still')
    for (const off of [
      ['lighting'],
      ['glass'],
      ['background'],
      ['lighting', 'glass', 'background'],
      [],
    ]) {
      await p.evaluate((off) => (window.__flipLightingTest.off = off), off)
      await click('[data-id=rain]')
      const s = await read()
      assert.deepEqual(
        s.cards.map((c) => c.rect),
        full.cards.map((c) => c.rect),
      )
      assert.deepEqual(s.crop, full.crop)
      assert.equal(s.preset, full.preset)
      assert.equal(s.shade, off.includes('background') ? 0.22 : full.shade)
      assert.equal(s.exposure === full.exposure, !off.includes('lighting'))
      assert.deepEqual(await settings(), before)
    }
    await click('#clear')
    assert((await read()).cards.every((c) => +c.shadow > 0.8))
    await p.screenshot({ path: out + '/sky.png' })
    await click('#replay')
    await p.waitForTimeout(180)
    await p.screenshot({ path: out + '/flip.png' })
    await p.waitForTimeout(600)
    await click('#frost')
    assert.equal(await reads(), 1, 'Switching modes or flipping should reuse the same photo sample')
    await range('blur', 10)
    for (const [w, h] of [
      [800, 500],
      [500, 800],
    ]) {
      await p.setViewportSize({ width: w, height: h })
      await p.waitForTimeout(400)
      const crop = (await read()).crop
      const scale = Math.max(w / 1600, h / 1000) * (1 + 60 / Math.min(w, h))
      const sw = w / scale,
        sh = h / scale
      const expected = [(1600 - sw) / 2, (1000 - sh) / 2, sw, sh]
      assert(crop.every((v, k) => Math.abs(v - expected[k]) < 0.001))
    }
    await p.setViewportSize({ width: 800, height: 500 })
    await range('blur', 0)
    await p.waitForTimeout(400)
    const lastReads = await reads()
    await p.mouse.move(280, 230)
    await p.mouse.move(540, 245, { steps: 14 })
    assert.equal(await reads(), lastReads, 'Pointer light must not sample the photo again')
    await click('#nextPhoto')
    await p.waitForFunction(() => document.querySelector('#photoCount').textContent === '2 / 2')
    await click('[data-id=fire]')
    await p.waitForTimeout(1100)
    assert.equal((await read()).sun, null)
    await click('#prevPhoto')
    await p.waitForFunction(() => document.querySelector('#photoCount').textContent === '1 / 2')
    await p.waitForTimeout(600)
    assert.equal((await read()).shade, full.shade)
    await range('strength', 0)
    assert.equal((await read()).shade, 0.22)
    await range('strength', 55)
    await click('[data-id=still]')
    assert.equal((await read()).shade, 0.22)
    await click('[data-id=rain]')
    await p.reload()
    await p.waitForSelector('body.photo', { state: 'attached' })
    const restored = await settings()
    for (const k of ['shade', 'light', 'tint', 'placeX', 'placeY', 'photoScale'])
      assert.equal(restored[k], before[k])
    assert.equal((await read()).shade, full.shade)
    assert.deepEqual(errors, [])
    const video = p.video()
    await p.close()
    fs.renameSync(await video.path(), out + '/interaction.webm')
    console.log('Offline switches, bright sky, portrait blur, raw mode and persistence OK')
    await checkGlassFade(browser, samples[1])
  } finally {
    await browser.close()
  }
})()
