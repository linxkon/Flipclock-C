const { chromium } = require('playwright')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')

;(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-webgl'] })
  try {
    const page = await browser.newPage({ offline: true })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(10000)
    await page.goto(pathToFileURL(require('../artifact.cjs')).href)
    // Seed a version 2 record with a distinctive current image and focal point.
    await page.evaluate(async () => {
      const canvas = document.createElement('canvas')
      const items = []
      for (const width of [300, 340, 380]) {
        canvas.width = width
        const blob = await new Promise((resolve) => canvas.toBlob(resolve))
        items.push({ id: 'p' + width, blob, thumb: blob })
      }
      localStorage.setItem(
        'zheshi.settings.v2.album.' + location.pathname,
        JSON.stringify({
          current: 'p340',
          points: { p340: [21, 32] },
          play: false,
          period: 1,
          unit: 1,
        }),
      )
      await new Promise((resolve, reject) => {
        const db = indexedDB.open('ZheshiPhotos')
        db.onsuccess = () => {
          const tx = db.result.transaction('backgrounds', 'readwrite')
          tx.objectStore('backgrounds').put({ version: 2, items }, location.pathname)
          tx.oncomplete = resolve
          tx.onabort = reject
          db.result.close()
        }
      })
    })
    const check = () =>
      page.waitForFunction(
        () =>
          document.querySelector('#photoCount').textContent === '2 / 3' &&
          document.querySelector('#thumb').naturalWidth === 340 &&
          document.querySelector('#dot').style.left === '21%',
      )
    // Simulate quota failure. The old album must remain readable.
    await page.addInitScript(() => {
      if (sessionStorage.attempted) return
      sessionStorage.attempted = '1'
      const put = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function (value, key) {
        if (key === location.pathname) throw new DOMException('Quota exceeded', 'QuotaExceededError')
        return put.call(this, value, key)
      }
    })
    await page.reload()
    await check()
    await page.waitForFunction(() => document.querySelector('#status').textContent.includes('未能保存'))
    const index = () =>
      page.evaluate(
        () =>
          new Promise((resolve) => {
            const db = indexedDB.open('ZheshiPhotos')
            db.onsuccess = () => {
              const store = db.result.transaction('backgrounds').objectStore('backgrounds')
              const info = store.get(location.pathname)
              const keys = store.getAllKeys()
              keys.onsuccess = () =>
                resolve([info.result.version, keys.result.filter((k) => k[1] === 'photo-3').length])
              db.result.close()
            }
          }),
      )
    assert.deepEqual(await index(), [2, 0])
    await page.reload()
    await check()
    assert.deepEqual(await index(), [3, 6])
    await page.reload()
    await check()
    await page.keyboard.press('ArrowRight')
    await page.waitForFunction(() => document.querySelector('#thumb').naturalWidth === 380)
    await page.keyboard.press('b')
    await page.locator('#strip [aria-pressed=true] + .removePhoto').click()
    await page.waitForFunction(() => document.querySelector('#photoCount').textContent === '1 / 2')
    await page.waitForTimeout(150)
    assert.deepEqual(await index(), [3, 4])
    assert.deepEqual(errors, [])
    console.log('Migration rollback, retry, focus, navigation and individual deletion OK')
  } finally {
    await browser.close()
  }
})()
