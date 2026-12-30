const { chromium } = require('playwright')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')

;(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-webgl'] })
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 640 }, offline: true })
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(pathToFileURL(require('../artifact.cjs')).href)
    await page.keyboard.press('o')
    await page.click('#date')
    assert.equal(await page.isVisible('#language'), false)
    await page.click('#systemTab')
    assert.equal(await page.textContent('#appVersion'), 'V' + require('../package.json').version)
    assert(await page.isVisible('#releaseNotes li:first-child'))
    await page.click('#language [lang=en]')
    assert.match(await page.textContent('#calendar'), /day, [A-Z][a-z]+ \d+/)
    assert.match(await page.title(), /Zheshi/)
    await page.click('#clockTab')
    const showClock = page.getByRole('switch', { name: 'Show clock' })
    await showClock.uncheck()
    assert.doesNotMatch(await page.title(), /\d:\d/)
    await page.reload()
    assert.equal(await page.getAttribute('html', 'lang'), 'en')
    assert(!(await page.isVisible('#display')))
    await page.keyboard.press('o')
    assert(!(await showClock.isChecked()))
    await showClock.check()
    assert(await page.isVisible('#calendar'))
    await page.click('#close')
    await page.keyboard.press('b')
    await page.setInputFiles('#upload', ['example/pic/落雪.jpg', 'example/pic/晨雾.jpg'])
    await page.waitForSelector('#presets .preset')
    await page.click('[data-id=snow]')
    await page.evaluate(() => document.querySelectorAll('details').forEach((el) => (el.open = true)))
    const overflow = () =>
      page.evaluate(() =>
        Array.from(document.querySelectorAll('#panel *'))
          .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 2)
          .map((e) => [e.id || e.className, e.scrollWidth, e.clientWidth]),
      )
    assert.deepEqual(await overflow(), [])
    await page.click('#systemTab')
    assert.deepEqual(await overflow(), [])
    await page.click('#language [lang=zh-CN]')
    assert.equal(await page.getAttribute('#strip button[aria-pressed]', 'aria-label'), '显示第 1 张')
    await page.click('#language [lang=en]')
    assert.equal(await page.getAttribute('#strip button[aria-pressed]', 'aria-label'), 'Show photo 1')
    const chinese = await page.evaluate(() =>
      Array.from(document.querySelectorAll('body *:not(script,style,button[lang])'))
        .flatMap((el) => [
          ...Array.from(el.childNodes)
            .filter((n) => n.nodeType === 3)
            .map((n) => n.data),
          el.title,
          el.alt,
          el.getAttribute('aria-label'),
        ])
        .filter((s) => /[一-龥]/.test(s)),
    )
    assert.deepEqual(chinese, [])
    await page.click('#clockTab')
    await page.keyboard.press('?')
    assert(await page.isVisible('#systemPage #shortcuts[open] .keys'))
    assert.equal(await page.getAttribute('#systemTab', 'aria-pressed'), 'true')
    await page.click('#clockTab')
    assert.deepEqual(await overflow(), [])
    await page.click('#systemTab')
    await page.click('#language [lang=zh-CN]')
    assert.match(await page.textContent('#calendar'), /星期/)
    assert.equal(await page.textContent('#clockTab'), '时钟')
    await page.click('#bgTab')
    assert.equal(await page.textContent('[data-id=snow]'), '落雪')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
})()
