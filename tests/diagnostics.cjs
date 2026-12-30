const { chromium } = require('playwright')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')
const fs = require('node:fs')
;(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-webgl'] })
  try {
    const page = await browser.newPage({ viewport: { width: 360, height: 700 } })
    const errors = [],
      sent = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(10000)
    if (!process.env.LIVE)
      await page.route('https://flipclock.chucc.cn/api/diagnostics', (route) => {
        sent.push(route.request().postDataJSON())
        return route.fulfill({
          status: sent.length === 1 ? 503 : 201,
          json: { id: '1234567890abcdef' },
          headers: { 'Access-Control-Allow-Origin': '*' },
        })
      })
    await page.goto(process.env.SITE || pathToFileURL(require('../artifact.cjs')).href)
    await page.keyboard.press('o')
    await page.click('#systemTab')
    assert.equal(await page.isChecked('#debugLogging'), false)
    assert.equal(await page.isVisible('#logActions'), false)
    await page.click('#debugLogging')
    await page.keyboard.press('Escape')
    await page.setInputFiles('#upload', ['example/pic/秋叶.jpg', 'example/pic/晨雾.jpg'])
    await page.waitForSelector('body.photo', { state: 'attached' })
    await page.evaluate(() =>
      window.dispatchEvent(
        new ErrorEvent('error', { error: new TypeError('private path'), filename: 'private.jpg' }),
      ),
    )
    await page.keyboard.press('o')
    await page.click('#systemTab')
    const download = page.waitForEvent('download')
    await page.click('#exportLogs')
    const text = fs.readFileSync(await (await download).path(), 'utf8')
    assert(!/jpg|private|file:|blob:|秋叶|晨雾/.test(text))
    const { events } = JSON.parse(text)
    assert(events.some((e) => e.kind === 'TypeError'))
    assert(events.some((e) => e.slides && e.photos === 2))
    await page.reload()
    await page.keyboard.press('o')
    await page.click('#systemTab')
    assert(await page.isChecked('#debugLogging'))
    page.once('dialog', (d) => d.dismiss())
    await page.click('#uploadLogs')
    assert.equal(sent.length, 0)
    async function send(match) {
      page.once('dialog', (d) => d.accept())
      await page.click('#uploadLogs')
      await page.waitForFunction(
        (m) => document.querySelector('#logStatus').textContent.includes(m),
        match,
      )
    }
    if (!process.env.LIVE) await send('失败')
    await send('成功')
    console.log(await page.textContent('#logStatus'))
    if (!process.env.LIVE) assert.equal(sent.length, 2)
    page.once('dialog', (d) => d.accept())
    await page.click('#clearLogs')
    assert.match(await page.textContent('#logCount'), / 0 /)
    await page.click('#debugLogging')
    await page.reload()
    assert.equal(await page.isChecked('#debugLogging'), false)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
})()
