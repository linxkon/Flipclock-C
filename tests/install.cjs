const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const { createServer } = require('node:http')
const { readFileSync } = require('node:fs')
const { pathToFileURL } = require('node:url')

;(async () => {
  const html = readFileSync(require('../artifact.cjs'))
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: ['--no-sandbox', '--disable-webgl', '--bypass-app-banner-engagement-checks'],
  })
  const server = createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' })
    res.end(html)
  })
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const url = 'http://127.0.0.1:' + server.address().port + '/'
    const page = context.pages()[0]
    page.setDefaultTimeout(8000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const cdp = await context.newCDPSession(page)
    await page.goto(url)
    const { manifest, errors: issues } = await cdp.send('Page.getAppManifest')
    assert.deepEqual(issues, [])
    assert.equal(manifest.display, 'kStandalone')
    assert.equal(manifest.startUrl, url)
    assert.deepEqual((await cdp.send('Page.getInstallabilityErrors')).installabilityErrors, [])
    assert((await cdp.send('Page.getManifestIcons')).primaryIcon)
    await page.waitForSelector('#installApp:not([aria-expanded])', { state: 'attached' })
    await page.keyboard.press('?')
    const button = page.locator('#installApp')
    const hint = page.locator('#installHint')
    // Exercise the click without installing an application on the test machine.
    await page.evaluate(() => {
      const event = new Event('beforeinstallprompt', { cancelable: true })
      event.prompt = () => (window.prompted = true)
      event.userChoice = Promise.resolve({ outcome: 'dismissed' })
      window.dispatchEvent(event)
    })
    await button.click()
    assert(await page.evaluate(() => window.prompted))
    await button.click()
    assert.match(await hint.innerText(), /Chrome/)
    await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')))
    assert(await button.isDisabled())
    await page.addInitScript(() => {
      window.addEventListener('beforeinstallprompt', (event) => event.stopImmediatePropagation())
      Object.defineProperty(navigator, 'platform', { value: 'MacIntel' })
      Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 })
      Object.defineProperty(navigator, 'standalone', { value: location.search === '?app' })
    })
    await page.reload()
    await page.keyboard.press('?')
    await button.click()
    assert.match(await hint.innerText(), /添加到主屏幕/)
    await page.click('#language [lang=en]')
    assert.match(await hint.innerText(), /Add to Home Screen/)
    await page.goto(url + '?app')
    assert(await button.isDisabled())
    assert(await page.isHidden('#full'))
    await page.keyboard.press('f')
    await page.locator('#stage').dblclick()
    assert.equal(await page.evaluate(() => document.fullscreenElement), null)
    await page.goto(pathToFileURL(require('../artifact.cjs')).href)
    await page.keyboard.press('?')
    await button.click()
    assert.match(await hint.innerText(), /HTTPS/)
    assert.deepEqual(errors, [])
    console.log('Manifest, install prompt, manual steps and standalone mode OK')
  } finally {
    server.close()
    await context.close()
  }
})()
