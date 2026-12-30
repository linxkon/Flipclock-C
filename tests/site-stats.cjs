const { chromium } = require('playwright')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')
const artifact = require('../artifact.cjs')
const site = 'https://flipclock.chucc.cn/'
const api = site + 'api/diagnostics?stats'

;(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-webgl'] })
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 640 } })
    page.setDefaultTimeout(5000)
    const reports = []
    let fail = false
    await page.route(site, (route) => route.fulfill({ path: artifact }))
    await page.route(api, (route) => {
      reports.push(route.request().postDataJSON())
      if (fail) return route.fulfill({ status: 503 })
      return route.fulfill({ json: { visitors: 1234, visits: 2345, seconds: 90061 } })
    })
    await page.goto(pathToFileURL(artifact).href)
    await page.keyboard.press('o')
    await page.click('#systemTab')
    assert(await page.isHidden('#siteInfo'))
    assert.equal(reports.length, 0)

    await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
    await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'))
    await page.goto(site)
    await page.waitForSelector('#siteVisitors:text("1,234")', { state: 'attached' })
    const id = reports[0].page
    assert.match(id, /^[a-f0-9]{32}$/)
    await page.keyboard.press('o')
    await page.click('#systemTab')
    assert(await page.isVisible('#releaseNotes + #siteInfo:last-child summary'))
    assert(await page.isHidden('#siteInfo dl'))
    await page.click('#siteInfo summary')
    assert(await page.isVisible('#siteInfo dl'))
    assert.doesNotMatch(await page.innerText('#siteInfo'), /按 IP 去重/)
    assert.equal(await page.innerText('#siteVisits'), '2,345')
    assert.equal(await page.innerText('#siteDuration'), '25 小时 1 分 1 秒')
    await page.click('#language [lang=en]')
    assert.equal(await page.innerText('#siteDuration'), '25h 1m 1s')
    assert(await page.locator('#panel').evaluate((p) => p.scrollWidth <= p.clientWidth))

    const visibility = (hidden) =>
      page.evaluate((hidden) => {
        Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
        document.dispatchEvent(new Event('visibilitychange'))
        window.dispatchEvent(new Event(hidden ? 'pagehide' : 'pageshow'))
      }, hidden)
    async function check(action, elapsed) {
      const sent = page.waitForResponse(api)
      await action()
      assert.deepEqual((await sent).request().postDataJSON(), { page: id, elapsed })
    }
    await check(() => page.clock.fastForward(60000), 60000)
    await page.clock.fastForward(3456)
    await check(() => visibility(true), 63456)
    const count = reports.length
    await page.clock.fastForward(180000)
    assert.equal(reports.length, count)
    await check(() => visibility(false), 63456)
    fail = true
    await check(() => page.clock.fastForward(60000), 123456)
    await page.waitForSelector('#statsError')
    fail = false
    await check(() => page.clock.fastForward(60000), 183456)
    await page.waitForSelector('#statsError', { state: 'hidden' })
    const reload = page.waitForRequest(api)
    await page.reload()
    assert.notEqual((await reload).postDataJSON().page, id)
    console.log('Site stats, language, visibility, retry, reload and offline mode OK')
  } finally {
    await browser.close()
  }
})()
