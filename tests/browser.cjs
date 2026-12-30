const { chromium } = require('playwright'),
  path = require('node:path'),
  assert = require('node:assert/strict')
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || undefined,
    args: [
      '--no-sandbox',
      '--enable-unsafe-swiftshader',
      ...(process.env.CPU ? ['--disable-webgl'] : []),
    ],
  })
  try {
    const p = await browser.newPage({ viewport: { width: 850, height: 540 }, offline: true })
    const errors = []
    p.on('console', (m) => {
      if (
        m.type() === 'error' ||
        /shader is not compiled|ERROR: [0-9]|INVALID_OPERATION|WebGLProgram/.test(m.text())
      )
        errors.push(m.text().slice(0, 500))
    })
    p.on('pageerror', (e) => {
      console.log('error', e.stack)
      errors.push(e.message)
    })
    p.on('request', (req) => {
      if (/^https?:/.test(req.url())) errors.push(req.url().slice(0, 100))
    })
    // Count submissions on the two weather layers independently of clock timers.
    await p.addInitScript(() => {
      window.weatherDraws = 0
      window.glassDraws = 0
      function hook(proto, name) {
        if (!proto?.[name]) return
        const draw = proto[name]
        proto[name] = function (...args) {
          if (this.canvas.id === 'plateGlass') window.glassDraws++
          if (['air', 'nearAir'].includes(this.canvas.id)) window.weatherDraws++
          return draw.apply(this, args)
        }
      }
      hook(window.WebGL2RenderingContext?.prototype, 'drawElementsInstanced')
      hook(CanvasRenderingContext2D.prototype, 'clearRect')
    })
    p.setDefaultTimeout(30000)
    await p.goto(require('node:url').pathToFileURL(path.resolve(require('../artifact.cjs'))).href)
    assert.equal(await p.locator('.wallpaper').count(), 0)
    if (!process.env.CPU) {
      await require('./optics.cjs')(p)
      await require('./glass.cjs')(p)
    }
    const fixture = async (night) => {
      const png = await p.evaluate((night) => {
        const c = document.createElement('canvas')
        c.width = 800
        c.height = 500
        const ctx = c.getContext('2d')
        const light = ctx.createRadialGradient(180, 132, 18, 180, 132, 452)
        light.addColorStop(0, night ? '#225258' : '#fffde8')
        light.addColorStop(0.32, night ? '#123036' : '#b58150')
        light.addColorStop(1, night ? '#08111c' : '#343825')
        ctx.fillStyle = light
        ctx.fillRect(0, 0, c.width, c.height)
        ctx.fillStyle = '#152635'
        ctx.fillRect(265, 0, 22, 378)
        ctx.fillRect(225, 210, 125, 11)
        return c.toDataURL().split(',')[1]
      }, night)
      return {
        name: night ? 'night.png' : 'sun.png',
        mimeType: 'image/png',
        buffer: Buffer.from(png, 'base64'),
      }
    }
    const first = await fixture(false),
      second = await fixture(true)
    await p.setInputFiles('#upload', first)
    await p.waitForSelector('body.photo', { state: 'attached' })
    const press = (k) => p.keyboard.press(k)
    const click = (s) => p.evaluate((s) => document.querySelector(s).click(), s)
    const wait = (n) => p.waitForTimeout(n)
    const len = (s) => p.locator(s).count()
    const setMode = (m) => click('[data-id="' + m + '"]')
    const setRange = (id, value) =>
      p.evaluate(
        ([id, value]) => {
          const input = document.getElementById(id)
          input.value = value
          input.dispatchEvent(new Event('input'))
        },
        [id, value],
      )
    const checkEngine = async () =>
      assert.match(await p.locator('#engine').textContent(), process.env.CPU ? /Canvas/ : /Three/)
    async function plateCheck() {
      if (process.env.CPU) {
        assert.equal(await len('.groundGlass'), 0)
        return
      }
      await p.waitForSelector('.groundGlass #plateGlass', { state: 'visible' })
      await p.waitForFunction(() => {
        const canvas = document.querySelector('#plateGlass')
        const clock = document.querySelector('#clock')
        const rect = canvas.getBoundingClientRect()
        const box = clock.getBoundingClientRect()
        return (
          window.glassDraws > 0 &&
          Math.abs(rect.x - box.x) < 0.1 &&
          Math.abs(rect.y - box.y) < 0.1 &&
          Math.abs(rect.width - box.width) < 0.1 &&
          Math.abs(rect.height - box.height) < 0.1 &&
          Math.abs(canvas.width / canvas.height - box.width / box.height) < 0.025 &&
          getComputedStyle(document.querySelector('.tile')).backdropFilter === 'none'
        )
      })
    }
    const placement = () =>
      p.evaluate(() => {
        const { placeX, placeY } = JSON.parse(localStorage.getItem('zheshi.settings.v2'))
        return [placeX, placeY]
      })
    const centered = async () => {
      const box = await p.locator('#display').boundingBox()
      const { width, height } = p.viewportSize()
      assert(Math.abs(box.x + box.width / 2 - width / 2) <= 1)
      assert(Math.abs(box.y + box.height / 2 - height / 2) <= 1)
    }
    await centered()
    await setMode('leaf')
    await centered()
    assert.deepEqual(
      await p.locator('#panel header .seg button').evaluateAll((tabs) => tabs.map((tab) => tab.id)),
      ['clockTab', 'bgTab', 'systemTab'],
    )
    assert.equal(await len('#timePage .seg[aria-label="底板样式"] button'), 2)
    await press('w')
    assert(await p.isVisible('#photoPage #presets'))
    assert.equal(await p.locator('#bgTab').getAttribute('aria-pressed'), 'true')
    await click('#clockTab')
    const edit = async () => {
      if (!(await p.isVisible('#panel'))) await press('o')
      await click('#editPosition')
      await p.waitForSelector('body.positioning:not(.editing)', { state: 'attached' })
    }
    await edit()
    await click('#toggleGrid')
    await click('#placeGrid button:first-child')
    await click('#applyPosition')
    assert.deepEqual(await placement(), [0, 0])
    await edit()
    await click('#centerPosition')
    await centered()
    await press('Escape')
    assert.deepEqual(await placement(), [0, 0])
    assert(!(await p.isVisible('#positionBar')))
    await press('o')
    await setRange('scale', 64)
    await click('#bgTab')
    await click('#resetScene')
    assert.deepEqual(await placement(), [0, 0])
    assert.equal(await p.locator('#scale').inputValue(), '64')
    await click('#clockTab')
    await click('#reset')
    assert.deepEqual(await placement(), [0.5, 0.5])
    assert.equal(await p.locator('#scale').inputValue(), '52')
    await click('#close')
    await setMode('leaf')
    await wait(600)
    await checkEngine()
    await plateCheck()
    console.log('renderer', await p.locator('#engine').textContent())
    // Exercise the surface with both wind and camera parallax disabled.
    await click('#touchWind')
    await click('#parallax')
    await setMode('still')
    await wait(880)
    const glassIntensity = () => {
      const canvas = document.querySelector('#plateGlass')
      if (!canvas) return Number(document.querySelector('.tile').style.getPropertyValue('--hover-light'))
      const gl = canvas.getContext('webgl2')
      const pgm = gl.getParameter(gl.CURRENT_PROGRAM)
      if (!pgm) return 0
      return gl.getUniform(pgm, gl.getUniformLocation(pgm, 'cursor'))[2]
    }
    const tile = await p.locator('.tile').first().boundingBox()
    const stationary = await p.evaluate(() => window.weatherDraws)
    await p.mouse.move(tile.x + tile.width * 0.32, tile.y + 12)
    await p.waitForFunction(glassIntensity)
    assert((await p.evaluate(glassIntensity)) > 0)
    await p.mouse.move(tile.x + tile.width * 0.7, tile.y + tile.height * 0.57)
    await wait(220)
    assert.equal(await p.evaluate(() => window.weatherDraws), stationary)
    await p.mouse.move(1, 1)
    await p.waitForFunction(
      () => Number(document.querySelector('.tile').style.getPropertyValue('--hover-light')) === 0,
    )
    await wait(1100)
    assert.equal(await p.evaluate(glassIntensity), 0)
    const settled = await p.evaluate(() => window.glassDraws)
    await wait(210)
    assert.equal(await p.evaluate(() => window.glassDraws), settled)
    await setMode('leaf')
    await click('#touchWind')
    await click('#parallax')
    console.log('independent hover and settling OK')
    await press('p')
    await p.waitForSelector('.turning', { state: 'attached' })
    // Wait for the final paint on a busy renderer. Hinge timings are pinned separately.
    await p.waitForSelector('.turning', { state: 'detached', timeout: 3000 })
    assert.equal(await len('.turning'), 0)
    for (let k of ['s', 'h', 'd']) await press(k)
    assert.equal(await len('.tile'), 3)
    assert(await p.isVisible('#calendar'))
    await press('o')
    for (let s of ['#swift', '#normal', '#slow', '#replay']) await click(s)
    assert(await p.isChecked('#clockVisible'))
    await p.uncheck('#clockVisible')
    assert(!(await p.isVisible('#clock')))
    assert(!(await p.isVisible('#calendar')))
    assert(await p.isVisible('.wallpaper'))
    assert.equal(await len('.groundGlass'), 0)
    assert(await p.isDisabled('#editPosition'))
    await p.check('#clockVisible')
    assert(await p.isVisible('#calendar'))
    await plateCheck()
    const separators = () =>
      p.locator('.tile').evaluateAll((tiles) =>
        tiles.filter((tile) => {
          const style = getComputedStyle(tile, '::before')
          return style.content !== 'none' && style.borderRadius === '50%'
        }).length,
      )
    await click('#clear')
    assert.equal(await separators(), 2)
    await click('#seconds')
    assert.equal(await separators(), 1)
    await click('#seconds')
    assert.equal(await p.isVisible('#tintRow'), false)
    assert.equal(await len('.groundGlass'), 0)
    assert.equal(await p.isVisible('#plateGlass'), false)
    await click('#frost')
    assert.equal(await separators(), 0)
    assert(await p.isVisible('#tintRow'))
    await plateCheck()
    await click('#bgTab')
    await click('#motionSettings summary')
    await click('#previewAir')
    for (const n of [1, 2, 3]) await click('.quality button:nth-child(' + n + ')')
    for (const mode of ['rain', 'air', 'fire', 'leaf', 'still', 'snow']) {
      await setMode(mode)
      await wait(400)
      if (mode !== 'still') {
        await checkEngine()
        await setRange('particleSize', 155)
      } else assert.equal(await p.locator('#engine').textContent(), '')
      assert.deepEqual(errors, [])
    }
    await press('Escape')
    await wait(430)
    const rect = await p.locator('.tile').first().boundingBox()
    const { x, y, width: w } = rect
    await p.mouse.move(x + 7, y - 4)
    await p.mouse.move(x + w - 4, y - 4, { steps: 10 })
    const drag = async () => {
      await p.mouse.move(x + w * 0.5, y + 28)
      await p.mouse.down()
      await p.mouse.move(x + w * 0.5 - 55, y + 55, { steps: 3 })
      await p.mouse.up()
    }
    await drag()
    await centered()
    await edit()
    await drag()
    assert.deepEqual(await placement(), [0.5, 0.5])
    await click('#cancelPosition')
    await centered()
    await edit()
    await drag()
    await click('#applyPosition')
    await wait(450)
    const end = await p.locator('.tile').first().boundingBox()
    assert(Math.abs(end.x - x) > 15)
    const dragged = await placement()
    assert(dragged[0] < 0.5 && dragged[1] > 0.5)
    console.log('drag and pointer OK')
    await press('b')
    await p.locator('#upload').setInputFiles([second])
    await p.waitForFunction(() => document.querySelector('#photoCount').textContent === '2 / 2')
    assert.equal(await p.locator('#particleSize').inputValue(), '100')
    assert.deepEqual(await placement(), dragged)
    assert.equal(await p.locator('#positionName').textContent(), '自定义')
    await click('#prevPhoto')
    await p.waitForFunction(
      () =>
        document.querySelector('#photoCount').textContent === '1 / 2' &&
        document.querySelectorAll('#strip button[aria-pressed]').length === 2,
    )
    assert(await p.isVisible('#interval'))
    await click('#autoPhoto')
    assert(!(await p.isVisible('#interval')))
    await click('#photoAdjust summary')
    await click('#focusBox')
    await p.locator('#focusBox').press('ArrowLeft')
    await click('#photoAdjust summary')
    await setMode('air')
    await wait(620)
    assert.match(await p.locator('#engine').textContent(), process.env.CPU ? /Canvas/ : /Three/)
    await setMode('rain')
    await setRange('particleSize', 175)
    await click('#touchWind')
    await click('#weatherEnabled')
    assert(!(await p.isVisible('#weatherOptions')))
    assert.equal(await p.locator('#engine').textContent(), '')
    await click('#close')
    await wait(230)
    await press('ArrowRight')
    await p.waitForFunction(() => document.querySelector('#photoCount').textContent === '2 / 2')
    assert.equal(await p.locator('#engine').textContent(), '')
    await click('#weatherEnabled')
    await setMode('leaf')
    await wait(220)
    await click('#weatherEnabled')
    await p.reload()
    await p.waitForFunction(
      () => document.querySelector('[data-id=leaf]').getAttribute('aria-pressed') === 'true',
    )
    assert(!(await p.locator('#weatherEnabled').isChecked()))
    assert.equal(await p.locator('#engine').textContent(), '')
    await press('ArrowLeft')
    await p.waitForFunction(
      () => document.querySelector('[data-id=rain]').getAttribute('aria-pressed') === 'true',
    )
    assert.equal(await p.locator('#touchWind').isChecked(), false)
    assert.equal(await p.locator('#particleSize').inputValue(), '175')
    assert.deepEqual(await placement(), dragged)
    assert.equal(await p.locator('#positionName').textContent(), '自定义')
    const restored = await p.locator('.tile').first().boundingBox()
    assert(Math.abs(restored.x - end.x) < 2 && Math.abs(restored.y - end.y) < 2)
    console.log('three tabs, centering, switching and restore OK')
    const draws = () => p.evaluate(() => window.weatherDraws)
    async function checkPaused(reason) {
      const start = await draws()
      await wait(280)
      assert.equal(await draws(), start, reason)
    }
    const waitForDraw = async () => p.waitForFunction((n) => window.weatherDraws > n, await draws())
    const hidden = async (value) =>
      p.evaluate((value) => {
        if (value) Object.defineProperty(document, 'hidden', { configurable: true, value: true })
        else delete document.hidden
        document.dispatchEvent(new Event('visibilitychange'))
      }, value)
    await checkPaused('weather disabled after reload and switching photos')
    await plateCheck()
    await click('#weatherEnabled')
    await waitForDraw()
    assert.equal(await p.locator('#particleSize').inputValue(), '175')
    assert.equal(await p.locator('#touchWind').isChecked(), false)
    await hidden(true)
    const glassCount = () => p.evaluate(() => window.glassDraws)
    const baseline = await glassCount()
    await checkPaused('simulated hidden page')
    assert.equal(await glassCount(), baseline)
    await hidden(false)
    await waitForDraw()
    await p.emulateMedia({ reducedMotion: 'reduce' })
    await wait(250)
    assert.equal(await len('.shelf'), 0)
    await p.waitForFunction(() => document.querySelector('#replay').disabled)
    assert.equal(await p.locator('#engine').textContent(), '')
    assert.equal(await len('canvas.outgoing'), 0)
    const quiet = await p.locator('.tile').first().boundingBox()
    await p.mouse.move(quiet.x + quiet.width / 2, quiet.y + quiet.height / 2)
    await checkPaused('reduced motion')
    assert.equal(await p.evaluate(glassIntensity), 0)
    await p.emulateMedia({ reducedMotion: 'no-preference' })
    await waitForDraw()
    await wait(350)
    await p.setViewportSize({ width: 390, height: 844 })
    await wait(400)
    await checkEngine()
    assert.equal(await len('#display.vertical'), 1)
    await plateCheck()
    await setRange('strength', 0)
    assert.equal(await p.locator('#engine').textContent(), '')
    await checkPaused('zero intensity')
    await setRange('strength', 75)
    await waitForDraw()
    await setMode('snow')
    await p.waitForSelector('.shelf', { state: 'attached' })
    await checkEngine()
    await click('#weatherEnabled')
    await checkPaused('global weather switch')
    assert.equal(await len('.shelf, .rimArt, canvas.outgoing'), 0)
    await click('#weatherEnabled')
    await p.waitForSelector('.shelf', { state: 'attached' })
    await setMode('still')
    assert.equal(await len('.shelf'), 0)
    assert.equal(await len('canvas.outgoing'), 0)
    await checkPaused('still mode')
    await plateCheck()
    await wait(820)
    const idle = await glassCount()
    await wait(260)
    assert.equal(await glassCount(), idle, 'still glass must be idle')
    await setRange('tint', 71)
    if (!process.env.CPU) await p.waitForFunction((n) => window.glassDraws > n, idle)
    console.log('weather pause, glass idle and resume OK')
    await setMode('rain')
    await click('#resetScene')
    assert.equal(await p.locator('#particleSize').inputValue(), '100')
    await setMode('rain')
    await wait(450)
    if (!process.env.CPU) {
      const recoverable = await p.evaluate(() => {
        const gl = document.querySelector('#plateGlass').getContext('webgl2')
        window.glassExt = gl.getExtension('WEBGL_lose_context')
        window.glassExt?.loseContext()
        return !!window.glassExt
      })
      if (recoverable) {
        await p.waitForFunction(() => !document.querySelector('.groundGlass'))
        await p.waitForFunction(() =>
          getComputedStyle(document.querySelector('.tile')).backdropFilter.includes('blur'),
        )
        await wait(120)
        await p.evaluate(() => window.glassExt.restoreContext())
        await plateCheck()
        console.log('glass loss, CSS fallback and restoration OK')
      }
      const lost = await p.evaluate(() => {
        const gl = document.querySelector('#nearAir').getContext('webgl2')
        const ext = gl.getExtension('WEBGL_lose_context')
        ext?.loseContext()
        return !!ext
      })
      if (lost)
        await p.waitForFunction(() => document.querySelector('#engine').textContent.includes('Canvas'))
    }
    await press('b')
    await click('#photoAdjust summary')
    await click('#strip [aria-pressed="true"] + .removePhoto')
    await wait(450)
    await click('#strip [aria-pressed="true"] + .removePhoto')
    await p.waitForSelector('body:not(.photo)', { state: 'attached' })
    await wait(300)
    assert.equal(await len('.groundGlass'), 0)
    await press('Escape')
    await wait(320)
    await p.reload()
    await wait(500)
    assert.equal(await len('.wallpaper'), 0)
    assert.deepEqual(errors, [])
    console.log('OK')
  } finally {
    await browser.close()
  }
})()
