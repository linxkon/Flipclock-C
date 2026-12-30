const { chromium } = require('playwright')
const { pathToFileURL } = require('node:url')
const path = require('node:path')
const assert = require('node:assert/strict')
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ['--no-sandbox', '--disable-webgl'],
  })
  try {
    const page = await browser.newPage({ offline: true, viewport: { width: 820, height: 520 } })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(10000)
    const file = path.resolve(require('../artifact.cjs'))
    await page.goto(pathToFileURL(process.env.PREVIOUS || file).href)
    const images = await page.evaluate(() =>
      [false, true].map((reverse) => {
        const c = document.createElement('canvas')
        c.width = 800
        c.height = 500
        const ctx = c.getContext('2d')
        ctx.fillStyle = '#fff'
        ctx.fillRect(reverse ? 400 : 0, 0, 400, 500)
        ctx.fillStyle = '#111'
        ctx.fillRect(reverse ? 0 : 400, 0, 400, 500)
        return c.toDataURL().split(',')[1]
      }),
    )
    const click = (id) => page.evaluate((id) => document.getElementById(id).click(), id)
    const visible = () => page.waitForSelector('body.photo', { state: 'attached' })
    await page.setInputFiles(
      '#upload',
      images.map((s, i) => ({
        name: i + '.png',
        mimeType: 'image/png',
        buffer: Buffer.from(s, 'base64'),
      })),
    )
    await visible()
    await click('autoPhoto')
    if (!process.env.PREVIOUS) await click('adaptive')
    await page.evaluate(() => {
      const input = document.getElementById('scale')
      input.value = '67'
      input.dispatchEvent(new Event('input'))
      document.querySelector('[data-id="rain"]').click()
    })
    const tints = await page
      .locator('.tile')
      .evaluateAll((els) => els.map((el) => Number(el.style.getPropertyValue('--tint'))))
    assert(tints[0] > tints[1])
    await click('nextPhoto')
    await page.waitForFunction(() => document.getElementById('photoCount').textContent === '2 / 2')
    assert.equal(await page.inputValue('#scale'), '67')
    await page.waitForTimeout(600)
    assert.equal(await page.locator('.outgoing,.wallpaper').count(), 1)
    await click('wall')
    await page.click('#backupPanel summary')
    const download = page.waitForEvent('download')
    await page.click('#exportAlbum')
    const backup = await (await download).path()
    if (process.env.PREVIOUS) await page.goto(pathToFileURL(file).href)
    else await page.evaluate(() => document.querySelector('#strip [aria-pressed=true] + .removePhoto').click())
    await page.waitForFunction(() => document.querySelectorAll('#strip button[aria-pressed]').length < 2)
    await page.setInputFiles('#restoreFile', {
      name: 'bad.flipclock',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from('invalid'),
    })
    await page.waitForFunction(() => document.getElementById('status').textContent.includes('失败'))
    const previous = await page.locator('#strip button[aria-pressed]').count()
    page.once('dialog', (d) => d.dismiss())
    await page.setInputFiles('#restoreFile', backup)
    await page.waitForFunction(() => document.getElementById('status').textContent.includes('取消'))
    assert.equal(await page.locator('#strip button[aria-pressed]').count(), previous)
    page.once('dialog', (d) => d.accept())
    await Promise.all([page.waitForEvent('load'), page.setInputFiles('#restoreFile', backup)])
    await visible()
    assert.equal(await page.textContent('#photoCount'), '2 / 2')
    assert.equal(await page.inputValue('#scale'), '67')
    assert.equal(await page.isChecked('#autoPhoto'), false)
    assert.equal(await page.isChecked('#adaptive'), !!process.env.PREVIOUS)
    await click('prevPhoto')
    await page.waitForFunction(() => document.getElementById('photoCount').textContent === '1 / 2')
    assert.equal(await page.getAttribute('[data-id="rain"]', 'aria-pressed'), 'true')
    assert.deepEqual(errors, [])
    console.log('Offline export, cancel, corruption, restore, local contrast and album scale OK')
  } finally {
    await browser.close()
  }
})()
