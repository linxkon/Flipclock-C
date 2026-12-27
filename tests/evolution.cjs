const { chromium } = require('playwright')
const { pathToFileURL } = require('node:url')
const path = require('node:path')
const assert = require('node:assert/strict')
;(async () => {
  const cpu = !!process.env.CPU
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', ...(cpu ? ['--disable-webgl'] : [])],
  })
  try {
    const p = await browser.newPage({ viewport: { width: 442, height: 340 }, offline: true })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (m) => {
      if (
        m.type() === 'error' ||
        /ERROR: [0-9]|INVALID_OPERATION|WebGLProgram|transition ended early/.test(m.text())
      )
        errors.push(m.text().slice(0, 400))
    })
    p.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push(r.url())
    })
    await p.addInitScript(() => {
      const gl = WebGL2RenderingContext.prototype
      const draw = gl.drawElementsInstanced
      window.samples = []
      window.contexts = new Set()
      gl.drawElementsInstanced = function (...args) {
        if (this.canvas.id === 'air') {
          window.contexts.add(this)
          if (window.capture) {
            const prog = this.getParameter(this.CURRENT_PROGRAM)
            const get = (k) => {
              const loc = this.getUniformLocation(prog, k)
              return loc ? this.getUniform(prog, loc) : null
            }
            window.samples.push({
              at: performance.now(),
              fade: get('fade'),
              sun: get('solar'),
              rain: get('lensPixels') !== null,
              count: args[4],
            })
          }
        }
        return draw.apply(this, args)
      }
    })
    await p.goto(pathToFileURL(path.resolve('dist/FlipClock-V5.8.html')).href)
    const files = await p.evaluate(() =>
      [0, 1].map((i) => {
        const c = document.createElement('canvas')
        c.width = 640
        c.height = 480
        const g = c.getContext('2d')
        g.fillStyle = '#b8d5e4'
        g.fillRect(0, 0, 640, 480)
        g.fillStyle = '#ffffda'
        g.beginPath()
        g.arc(205, 75, 48, 0, 7)
        g.fill()
        for (let j = 0; j < 3; j++) {
          g.fillStyle = ['#8299a3', '#375362', '#142e34'][j]
          for (let x = 0; x < 640; x++)
            g.fillRect(
              x,
              155 + 99 * j + 31 * Math.sin(x * 0.028 + 2 * j + i) + 9 * Math.cos(x * 0.19),
              1,
              480,
            )
        }
        return c.toDataURL().split(',')[1]
      }),
    )
    const click = (s) => p.evaluate((s) => document.querySelector(s).click(), s)
    const photo = (i) =>
      p.waitForFunction((i) => document.querySelector('#photoCount').textContent === i + ' / 2', i)
    await p.setInputFiles(
      '#upload',
      files.map((f, i) => ({
        name: i + '.png',
        mimeType: 'image/png',
        buffer: Buffer.from(f, 'base64'),
      })),
    )
    await photo(1)
    await click('#autoPhoto')
    await click('[data-id=air]')
    assert(await p.isChecked('#evolving'))
    assert(!(await p.isChecked('#cycle')))
    await click('#cycle')
    await p.waitForFunction(() => !document.querySelector('#cloudShade').hidden)
    const shadow = () =>
      p.evaluate(() => {
        const c = document.querySelector('#cloudShade')
        const a = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
        let count = 0,
          m = 0
        for (let i = 3; i < a.length; i += 4) {
          count += a[i]
          m = Math.max(m, a[i])
        }
        return [count, m]
      })
    await p.waitForTimeout(2200)
    const early = await shadow()
    await p.waitForTimeout(2200)
    const later = await shadow()
    console.log('Cloud fields', early, later)
    assert.notDeepEqual(early, later)
    assert(Math.max(early[1], later[1]) > 0)
    const mode = (state) =>
      p.waitForFunction(
        (state) => document.querySelector('#cycleHint').textContent.includes(state),
        state,
        { timeout: 150000 },
      )
    if (!process.env.SHORT) {
      await mode('当前为细雨')
      console.log('Air to rain')
      await p.evaluate(() => (window.capture = true))
      await p.waitForTimeout(4300)
      await p.evaluate(() => (window.capture = false))
      const samples = await p.evaluate(() => window.samples)
      if (!cpu) {
        assert(samples.some((s) => s.rain && s.fade > 0 && s.fade < 0.8))
        assert(samples.some((s) => !s.rain && s.fade > 0 && s.fade < 0.8))
        assert(samples.some((s) => s.sun > 0 && s.sun < 1))
      }
      assert.equal(await p.getAttribute('[data-id=air]', 'aria-pressed'), 'true')
      await mode('当前为晴光')
      console.log('Rain to air')
      await p.waitForTimeout(8600)
    }
    await click('#cycle')
    await click('[data-id=snow]')
    await p.waitForSelector('.shelf', { state: 'attached' })
    await click('[data-id=rain]')
    await p.waitForSelector('.shelf', { state: 'detached' })
    await click('#evolving')
    assert(await p.isDisabled('#cycle'))
    await p.waitForFunction(() => document.querySelector('#cloudShade').hidden)
    await click('#nextPhoto')
    await photo(2)
    assert(await p.isChecked('#evolving'))
    await click('#prevPhoto')
    await photo(1)
    assert(!(await p.isChecked('#evolving')))
    await click('#evolving')
    await click('#cycle')
    await p.waitForTimeout(450)
    await p.reload()
    await photo(1)
    assert(await p.isChecked('#cycle'))
    assert.equal(await p.getAttribute('[data-id=rain]', 'aria-pressed'), 'true')
    for (const m of ['snow', 'air', 'fire', 'leaf', 'rain', 'fog', 'frost', 'rain']) {
      await click('[data-id=' + m + ']')
      await p.waitForTimeout(175)
    }
    await p.waitForTimeout(2000)
    assert.equal(await p.locator('.shelf,.retiringGlass,.retiringFilm,.outgoing').count(), 0)
    assert.match(await p.textContent('#engine'), cpu ? /Canvas/ : /WebGL/)
    if (!cpu) assert.equal(await p.evaluate(() => window.contexts.size), 1)
    await click('#weatherEnabled')
    assert(await p.isHidden('#cloudShade'))
    assert.equal(await p.textContent('#engine'), '')
    assert.deepEqual(errors, [])
    console.log('Evolution, storage, migration between photos, rapid changes, resources and stop OK')
  } finally {
    await browser.close()
  }
})()
