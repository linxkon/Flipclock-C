const { chromium } = require('playwright')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')

;(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-webgl'] })
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 500 }, deviceScaleFactor: 2 })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(12000)
    await page.goto(process.argv[2] || pathToFileURL(require('../artifact.cjs')).href, { timeout: 60000 })
    assert.equal(await page.locator('#startup').count(), 0)
    const count = () => page.locator('.tile').count()
    const before = await count()
    assert(before >= 2)
    await page.keyboard.press('s')
    const after = await count()
    assert.equal(Math.abs(after - before), 1)
    await page.keyboard.press('b')
    await page.waitForSelector('#photoPage')
    const files = await page.evaluate(() =>
      [3200, 400, 2400].map((width) => {
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = (width * 5) / 8
        canvas.getContext('2d').fillRect(0, 0, width, canvas.height)
        return canvas.toDataURL().split(',')[1]
      }),
    )
    await page.setInputFiles(
      '#upload',
      files.map((data, i) => ({
        name: i + '.png',
        mimeType: 'image/png',
        buffer: Buffer.from(data, 'base64'),
      })),
    )
    const selected = async (position, width) =>
      page.waitForFunction(
        ([position, width]) =>
          document.querySelector('#photoCount').textContent === position &&
          document.querySelector('#thumb').naturalWidth === width,
        [position, width],
      )
    await selected('1 / 3', 1600)
    await page.click('#autoPhoto')
    await page.locator('#strip [aria-pressed]').nth(1).click()
    await selected('2 / 3', 400)
    const remove = page.locator('.removePhoto').first()
    await remove.click()
    await selected('1 / 2', 400)
    await remove.click()
    await selected('1 / 1', 1600)
    await page.reload()
    await selected('1 / 1', 1600)
    assert.equal(await count(), after)
    await page.keyboard.press('b')
    await remove.click()
    assert.equal(await page.locator('.wallpaper').count(), 0)
    assert.deepEqual(errors, [])
    console.log('Clock, shortcuts, screen scaling, deletion and reload OK')
  } finally {
    await browser.close()
  }
})()
