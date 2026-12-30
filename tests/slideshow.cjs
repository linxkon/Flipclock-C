const { chromium } = require('playwright')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')

;(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-webgl'] })
  try {
    const page = await browser.newPage({ offline: true })
    page.setDefaultTimeout(10000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.addInitScript(() => {
      const send = Worker.prototype.postMessage
      let jobs = 0
      Worker.prototype.postMessage = function (input, ...args) {
        if (input.pixels && ++jobs === 2) {
          window.resumeDepth = () => send.call(this, input, ...args)
          return
        }
        send.call(this, input, ...args)
      }
      Object.defineProperty(navigator, 'deviceMemory', { value: 2 })
    })
    await page.goto(pathToFileURL(require('../artifact.cjs')).href)
    await page.keyboard.press('b')
    await page.setInputFiles('#upload', [
      'example/pic/秋叶.jpg',
      'example/pic/落雪.jpg',
      'example/pic/雨滴.jpg',
    ])
    const selected = (i) =>
      page.waitForFunction((i) => document.querySelector('#photoCount').textContent === i + ' / 3', i)
    await selected(1)
    await page.fill('#periodInput', '1')
    await page.locator('#periodInput').blur()
    await page.click('#close')
    await page.waitForFunction(() => !!window.resumeDepth)
    await selected(2)
    assert.equal(await page.locator('#depthPreview').evaluate((el) => el.hidden), true)
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
      window.resumeDepth()
    })
    await page.waitForFunction(() => !document.querySelector('#depthPreview').hidden)
    await page.waitForTimeout(1200)
    assert.equal(await page.textContent('#photoCount'), '2 / 3')
    await page.evaluate(() => {
      delete document.hidden
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await selected(3)
    await selected(1)
    assert.deepEqual(errors, [])
    console.log('Autoplay without waiting for depth, late depth, visibility pause, resume and wrap OK')
  } finally {
    await browser.close()
  }
})()
