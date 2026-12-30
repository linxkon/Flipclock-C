const { chromium } = require('playwright')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ['--no-sandbox', '--disable-webgl'],
  })
  try {
    const p = await browser.newPage({ offline: true, viewport: { width: 1000, height: 640 } })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(12000)
    const go = (f) => p.goto(pathToFileURL(path.resolve(f)).href)
    const click = (s) => p.evaluate((s) => document.querySelector(s).click(), s)
    const loaded = () => p.waitForSelector('body.photo', { state: 'attached' })
    await go(process.env.LEGACY)
    await p.setInputFiles('#upload', 'src/assets/herbarium.png')
    await loaded()
    await p.evaluate(() => {
      const input = document.getElementById('scale')
      input.value = '71'
      input.dispatchEvent(new Event('input'))
    })
    await click('[data-id="rain"]')
    await p.waitForTimeout(400)
    await go(require('../artifact.cjs'))
    await click('#wall')
    await p.click('#backupPanel summary')
    await p.waitForSelector('#previousAlbum')
    p.once('dialog', (d) => d.accept())
    await Promise.all([p.waitForEvent('load'), p.click('#loadPrevious')])
    await loaded()
    assert.equal(await p.inputValue('#scale'), '71')
    assert.equal(await p.getAttribute('[data-id="rain"]', 'aria-pressed'), 'true')
    await click('#strip [aria-pressed="true"] + .removePhoto')
    await p.waitForTimeout(600)
    await go(process.env.LEGACY)
    await loaded()
    assert.equal(await p.inputValue('#scale'), '71')
    assert.deepEqual(errors, [])
    console.log('Previous file migrated, retains its own album after deletion in new file')
  } finally {
    await browser.close()
  }
})()
