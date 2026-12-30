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
    const p = await browser.newPage({
      offline: true,
      hasTouch: true,
      viewport: { width: 760, height: 490 },
    })
    p.setDefaultTimeout(20000)
    const errors = []
    p.on('console', (m) => {
      if (m.type() === 'error' || /INVALID_OPERATION|WebGLProgram|ERROR: [0-9]/.test(m.text()))
        errors.push(m.text().slice(0, 240))
    })
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push(r.url())
    })
    // Observe actual GPU uploads without exposing test access from the app.
    await p.addInitScript(() => {
      window.readFilm = () => {
        const gl = document.querySelector('#plateGlass')?.getContext('webgl2')
        if (!gl) return null
        const prog = gl.getParameter(gl.CURRENT_PROGRAM)
        if (!prog) return null
        return ['filmPower', 'iceMode', 'growth'].map((k) =>
          gl.getUniform(prog, gl.getUniformLocation(prog, k)),
        )
      }
      for (const name of ['texImage2D', 'texSubImage2D']) {
        const proto = WebGL2RenderingContext.prototype
        const fn = proto[name]
        proto[name] = function (...args) {
          const src = args.find((v) => v instanceof Uint8Array && v.length === 96 * 96 * 3)
          if (this.canvas.id === 'plateGlass' && src) window.heat = src.slice()
          return fn.apply(this, args)
        }
      }
    })
    await p.goto(pathToFileURL(path.resolve(require('../artifact.cjs'))).href)
    const click = (s) => p.evaluate((s) => document.querySelector(s).click(), s)
    const set = (id, v) =>
      p.evaluate(
        ([id, v]) => {
          const el = document.getElementById(id)
          el.value = v
          el.dispatchEvent(new Event('input'))
        },
        [id, v],
      )
    await p.keyboard.press('?')
    assert(await p.isVisible('#shortcuts[open] .keys'))
    await p.keyboard.press('Escape')
    const img = await p.evaluate(() => {
      const c = document.createElement('canvas')
      c.width = 760
      c.height = 490
      const g = c.getContext('2d')
      for (let i = 0; i < 5; i++) {
        g.fillStyle = ['#d4e7e9', '#9caabb', '#617281', '#243742', '#1f2729'][i]
        for (let j = 0; j < c.width; j++)
          g.fillRect(j, i * 100 + Math.sin(j * 0.023 + i * 3) * i * 10, 1, c.height)
      }
      return c.toDataURL().split(',')[1]
    })
    await p.setInputFiles(
      '#upload',
      [1, 2].map((i) => ({
        name: i + '.png',
        mimeType: 'image/png',
        buffer: Buffer.from(img, 'base64'),
      })),
    )
    const index = (i) =>
      p.waitForFunction((i) => document.querySelector('#photoCount').textContent === i + ' / 2', i)
    await index(1)
    await click('#autoPhoto')
    await p.keyboard.press('w')
    await p.click('[data-id="fog"]')
    assert.equal(await p.textContent('#coverLabel'), '玻璃凝露')
    assert(!(await p.isVisible('#particleRow')))
    assert.equal(await p.inputValue('#strength'), '50')
    assert.equal(await p.inputValue('#cover'), '50')
    if (!cpu) await p.waitForFunction(() => Math.abs(window.readFilm()?.[0] - 0.24) < 0.001)
    await set('cover', 83)
    await click('#close')
    await p.waitForTimeout(950)
    if (cpu) await p.waitForSelector('.filmOverlay')
    else await p.waitForFunction(() => Math.abs(window.readFilm()?.[0] - 0.7416) < 0.001 && window.heat)
    const wiped = (i) =>
      p.evaluate((i) => {
        const c = document.querySelectorAll('.filmOverlay')[i]
        if (c) {
          const alpha = c
            .getContext('2d')
            .getImageData(Math.round(0.5 * c.width), Math.round(0.5 * c.height), 1, 1).data[3]
          return alpha < 10
        }
        return window.heat[i * 96 * 96 + 48 * 96 + 48] > 145
      }, i)
    const tile = async (i) => p.locator('.tile').nth(i).boundingBox()
    const cdp = await p.context().newCDPSession(p)
    async function swipe(i, stop = false) {
      const { x, y, width: w } = await tile(i)
      const touch = (type, u) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: u == null ? [] : [{ x: x + w * u, y: y + w * 0.5 }],
        })
      await touch('touchStart', 0.18)
      await touch('touchMove', 0.82)
      await touch(stop ? 'touchCancel' : 'touchEnd')
      await p.waitForTimeout(290)
    }
    assert(!(await wiped(0)))
    await swipe(0, true)
    assert(await wiped(0), 'sparse touch clears the centre of the first plate')
    assert(!(await wiped(1)), 'neighbour is unaffected')
    await click('#wipe')
    await swipe(1)
    assert(!(await wiped(1)), 'disabled hand gestures should be ignored')
    await click('#wipe')
    const r = await tile(1)
    await p.mouse.move(r.x + r.width * 0.5, r.y + r.width * 0.5)
    assert(!(await wiped(1)), 'hover leaves humidity intact')
    await p.mouse.down()
    await p.mouse.move(r.x + r.width * 0.8, r.y + r.width * 0.5)
    await p.mouse.up()
    await p.waitForTimeout(230)
    assert(await wiped(1), 'pressed mouse clears the second plate')
    console.log('Keyboard help, touch, cancel, independent tiles, toggle and mouse OK')
    await click('#nextPhoto')
    await index(2)
    await click('[data-id="frost"]')
    assert.equal(await p.inputValue('#strength'), '50')
    assert.equal(await p.inputValue('#cover'), '50')
    if (!cpu) await p.waitForFunction(() => Math.abs(window.readFilm()?.[0] - (0.32 * 32) / 52) < 0.001)
    await set('cover', 94)
    await p.waitForTimeout(980)
    assert.equal(await p.locator('.retiringGlass,.retiringFilm').count(), 0)
    assert(!(await wiped(0)))
    if (!cpu) {
      const f = await p.evaluate(() => window.readFilm())
      assert(Math.abs(f[0] - (0.9184 * 32) / 52) < 0.001 && f[1] === 1)
      await p.waitForFunction((age) => window.readFilm()[2] > age + 0.012, f[2])
    }
    await p.setViewportSize({ width: 390, height: 750 })
    await p.waitForTimeout(300)
    await swipe(1)
    assert(await wiped(1))
    await click('#clear')
    assert.equal(await p.locator('.filmOverlay,.groundGlass').count(), 0)
    await click('#enableGlass')
    await p.waitForTimeout(460)
    await p.reload()
    await index(2)
    assert.equal(await p.inputValue('#cover'), '94')
    assert.equal(await p.getAttribute('[data-id="frost"]', 'aria-pressed'), 'true')
    await click('#prevPhoto')
    await index(1)
    assert.equal(await p.inputValue('#cover'), '83')
    await p.waitForTimeout(850)
    await p.emulateMedia({ reducedMotion: 'reduce' })
    // Chromium may defer the media change until the next clock tick.
    await p.waitForFunction(() => document.querySelector('#replay').disabled, null, { timeout: 3000 })
    assert.equal(await p.textContent('#engine'), '')
    // The static plate uploads the cleared film on its next animation frame.
    if (!cpu) await p.waitForFunction(() => window.readFilm()?.[0] === 0, null, { timeout: 3000 })
    assert.equal(await p.locator('.filmOverlay').count(), 0)
    await p.emulateMedia({ reducedMotion: 'no-preference' })
    await p.waitForTimeout(600)
    await click('[data-id="snow"]')
    await p.waitForSelector('.shelf', { state: 'attached' })
    assert.equal(await p.locator('.filmOverlay').count(), 0)
    if (!cpu) assert.equal((await p.evaluate(() => window.readFilm()))[0], 0)
    assert.deepEqual(errors, [])
    console.log('Frost, portrait, persistence, reduced motion and snow restoration OK')
  } finally {
    await browser.close()
  }
})()
