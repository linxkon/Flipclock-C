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
    await tap('#wall')
    await p.setInputFiles('#upload', [
      'example/pic/晨雾.jpg',
      'example/pic/落雪.jpg',
      'example/pic/秋叶.jpg',
    ])
    const photo = (n) =>
      p.waitForFunction((n) => document.querySelector('#photoCount').textContent === n + ' / 3', n)
    await photo(1)
    if (await p.isChecked('#autoPhoto')) await tap('#autoPhoto')
    const drag = async (dx, dy = 0, cancel = false) => {
      const send = (type, progress) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints:
            progress == null
              ? []
              : dx.map((x, id) => ({
                  id,
                  x: 150 + 60 * id + x * progress,
                  y: 200 + 50 * id + dy * progress,
                })),
        })
      await send('touchStart', 0)
      await send('touchMove', 0.5)
      await send('touchMove', 1)
      await send(cancel ? 'touchCancel' : 'touchEnd')
    }
    await drag([-110, -110])
    await tap('#close')
    await edit()
    await drag([-110, -110])
    await tap('#cancelPosition')
    await drag([-110])
    await drag([-110, 110])
    await drag([-110, 0])
    await drag([-110, -110], 160)
    await drag([-10, -10])
    await drag([-110, -110, -110])
    await drag([-110, -110], 0, true)
    await p.waitForTimeout(250)
    assert.equal(await p.textContent('#photoCount'), '1 / 3')
    await drag([-110, -110])
    await photo(2)
    await drag([110, 110])
    await photo(1)
    await drag([110, 110])
    await photo(3)
    assert.deepEqual(errors, [])
    console.log(
      'Two-finger navigation, touch lock, interrupted gesture, cancel, commit, hidden page and settings persistence OK',
    )
  } finally {
    await browser.close()
  }
})()
