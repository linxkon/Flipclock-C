const { chromium } = require('playwright')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || undefined,
    args: ['--no-sandbox', '--disable-webgl'],
  })
  try {
    const p = await browser.newPage({
      viewport: { width: 390, height: 844 },
      offline: true,
      isMobile: true,
      hasTouch: true,
    })
    const errors = []
    p.on('pageerror', (error) => errors.push(error.message))
    p.setDefaultTimeout(8500)
    const cdp = await p.context().newCDPSession(p)
    const box = () => p.locator('#display').boundingBox()
    const tap = (selector) => p.locator(selector).tap()
    const edit = async () => {
      await tap('#setup')
      await tap('#editPosition')
      await p.waitForSelector('body.positioning:not(.editing)', { state: 'attached' })
    }
    const swipe = async (cancel = false) => {
      const r = await p.locator('.tile').first().boundingBox()
      const touch = (type, i) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints:
            i == null ? [] : [{ x: r.x + r.width * 0.5 + 5 * i, y: r.y + r.height * 0.5 - 13 * i }],
        })
      await touch('touchStart', 0)
      for (let i = 1; i <= 5; i++) await touch('touchMove', i)
      await touch(cancel ? 'touchCancel' : 'touchEnd')
      await p.waitForTimeout(550)
    }
    await p.goto(pathToFileURL(path.resolve(require('../artifact.cjs'))).href)
    // Leave enough travel on both axes on a tall phone.
    await tap('#setup')
    await p.locator('#scale').evaluate((e) => {
      e.value = '55'
      e.dispatchEvent(new Event('input'))
    })
    await tap('#close')
    await p.waitForSelector('body:not(.editing)', { state: 'attached' })
    const start = await box()
    await swipe()
    assert.deepEqual(await box(), start)
    await edit()
    await swipe(true)
    assert.deepEqual(await box(), start)
    await swipe()
    assert((await box()).y < start.y - 25)
    await tap('#cancelPosition')
    assert.deepEqual(await box(), start)
    await edit()
    await swipe()
    const target = await box()
    await tap('#applyPosition')
    await swipe()
    assert.deepEqual(await box(), target)
    await p.reload()
    assert.deepEqual(await box(), target)
    assert(!(await p.isVisible('#positionBar')))
    await edit()
    await tap('#centerPosition')
    assert.deepEqual(await box(), start)
    await p.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    assert(!(await p.isVisible('#positionBar')))
    assert.deepEqual(await box(), target)
    await p.reload()
    await tap('#wall')
    await tap('#weatherEnabled')
    await tap('#clockTab')
    await tap('#reset')
    await tap('#bgTab')
    assert(!(await p.isChecked('#weatherEnabled')))
    await tap('#close')
    await p.reload()
    assert(!(await p.isChecked('#weatherEnabled')))
    assert.deepEqual(errors, [])
    console.log(
      'Touch lock, interrupted gesture, cancel, commit, hidden page and settings persistence OK',
    )
  } finally {
    await browser.close()
  }
})()
