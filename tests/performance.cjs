const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const baseline = process.env.BENCH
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
      viewport: { width: 800, height: 500 },
      deviceScaleFactor: 1.5,
    })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (m) => {
      if (/INVALID_|WebGLProgram|GL_ERROR/.test(m.text())) errors.push(m.text().slice(0, 200))
    })
    await p.addInitScript(() => {
      window.counts = { air: 0, nearAir: 0, reads: 0, frames: 0, tex: 0, buffers: 0 }
      const raf = requestAnimationFrame
      window.requestAnimationFrame = (fn) =>
        raf((t) => {
          counts.frames++
          if (window.delayFrames) setTimeout(() => fn(performance.now()), 60)
          else fn(t)
        })
      const rect = Element.prototype.getBoundingClientRect
      Element.prototype.getBoundingClientRect = function () {
        if (this.classList.contains('tile')) counts.reads++
        return rect.call(this)
      }
      for (const [proto, op, key, delta] of [
        [CanvasRenderingContext2D.prototype, 'clearRect'],
        ...[
          ['clear'],
          ['createTexture', 'tex', 1],
          ['deleteTexture', 'tex', -1],
          ['createBuffer', 'buffers', 1],
          ['deleteBuffer', 'buffers', -1],
        ].map((a) => [WebGL2RenderingContext.prototype, ...a]),
      ]) {
        const orig = proto[op]
        proto[op] = function (...args) {
          const id = this.canvas.id
          if (id === 'air' || id === 'nearAir') {
            if (!key) counts[id]++
            else if (delta > 0 || args[0]) counts[key] += delta
          }
          return orig.apply(this, args)
        }
      }
    })
    await p.goto(pathToFileURL(path.resolve(baseline || 'dist/FlipClock-V5.8.html')).href)
    const click = (s) => p.evaluate((s) => document.querySelector(s).click(), s)
    const mode = (m) => click('[data-id=' + m + ']')
    await p.setInputFiles('#upload', 'src/assets/herbarium.png')
    await p.waitForSelector('body.photo', { state: 'attached' })
    await p.waitForSelector('[data-id=fog]', { state: 'attached' })
    const sample = async (label, delay = 1200) => {
      await p.evaluate(() => Object.assign(counts, { reads: 0, air: 0, nearAir: 0, frames: 0 }))
      await p.waitForTimeout(delay)
      const out = await p.evaluate(() => ({
        ...counts,
        pixels: ['air', 'nearAir', 'plateGlass'].map((id) => {
          const c = document.getElementById(id)
          return c ? c.width * c.height : 0
        }),
      }))
      console.log(label, out)
      return out
    }
    await mode('fog')
    if (!baseline) await p.waitForFunction(() => document.querySelector('#nearAir').width === 1)
    await p.waitForTimeout(3200)
    const fog = await sample('fog')
    await mode('rain')
    await p.waitForTimeout(3200)
    const rain = await sample('rain')
    await mode('still')
    await p.waitForTimeout(1300)
    const still = await sample('still')
    if (!baseline) {
      assert.equal(fog.nearAir, 0)
      assert.equal(fog.pixels[1], 1)
      assert(fog.air > 0 && rain.nearAir > 0)
      assert.equal(rain.reads + fog.reads, 0)
      assert.equal(still.air + still.nearAir, 0)
      assert.deepEqual(still.pixels.slice(0, 2), [1, 1])
      assert.equal(still.buffers, 0)
      await click('#adaptive')
      const wake = () =>
        p.waitForFunction(() => document.querySelector('#air').width === 1200 && counts.air > 0)
      await mode('rain')
      await wake()
      const freeze = () =>
        p.evaluate(() => {
          Object.defineProperty(document, 'hidden', { configurable: true, value: true })
          document.dispatchEvent(new Event('visibilitychange'))
          document.dispatchEvent(new Event('freeze'))
        })
      const resume = () =>
        p.evaluate(() => {
          document.dispatchEvent(new Event('resume'))
          delete document.hidden
          document.dispatchEvent(new Event('visibilitychange'))
        })
      await freeze()
      const frozen = await sample('frozen', 350)
      assert.equal(frozen.nearAir + frozen.air + frozen.buffers, 0)
      assert.deepEqual(frozen.pixels.slice(0, 2), [1, 1])
      if (!process.env.CPU) assert.equal(frozen.pixels[2], 1)
      await resume()
      await wake()
      if (!process.env.CPU)
        await p.waitForFunction(() => document.querySelector('#plateGlass').width > 1)
      assert.equal(await p.isChecked('#adaptive'), false)
      const runs = Number(process.env.ROUNDS || 3)
      for (let n = 0; n < runs; n++) {
        for (const m of ['leaf', 'snow', 'fire', 'frost', 'air', 'rain']) {
          const before = await p.evaluate(() => counts.air)
          await mode(m)
          await p.waitForFunction((k) => counts.air >= k + 3, before)
        }
        await mode('still')
        await p.waitForFunction(() => document.querySelector('#air').width === 1)
        const result = await sample('sleep ' + (n + 1), 600)
        assert.deepEqual([result.tex, result.buffers, result.air, result.nearAir], [still.tex, 0, 0, 0])
        assert.equal(
          await p.locator('.outgoing,.retiringGlass,.retiringFilm,.shelf,.shelfCopy').count(),
          0,
        )
      }
      await click('#adaptive')
      await mode('rain')
      await p.waitForFunction(() => counts.nearAir > 0)
      assert.equal(await p.isChecked('#adaptive'), true)
      assert.equal(await p.locator('#air,#nearAir').count(), 2)
      await p.evaluate(() => (window.delayFrames = true))
      await p.waitForFunction(() => document.querySelector('#air').width < 1200)
      const reduced = await sample('pressure', 200)
      assert(reduced.pixels[0] < reduced.pixels[1] && reduced.pixels[1] <= 900000)
      assert.equal(reduced.pixels[2], still.pixels[2])
      await p.evaluate(() => (window.delayFrames = false))
      await click('#adaptive')
      await wake()
      const fixed = await sample('fixed', 250)
      assert.deepEqual(fixed.pixels, [900000, 900000, still.pixels[2]])
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
