const { chromium } = require('playwright')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')

;(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-webgl'] })
  const count = Number(process.env.PHOTOS || 1000)
  const slides = Number(process.env.SLIDES || 8)
  const real = !!process.env.REAL
  assert(slides >= 8 && count > slides + 3)
  try {
    const page = await browser.newPage({ offline: true, viewport: { width: 1000, height: 640 } })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(60000)
    await page.addInitScript(() => {
      const decode = Image.prototype.decode,
        get = IDBObjectStore.prototype.get
      const create = URL.createObjectURL,
        revoke = URL.revokeObjectURL
      window.metrics = { decoded: {}, reads: [], live: new Set(), switches: [] }
      Image.prototype.decode = async function () {
        await decode.call(this)
        metrics.decoded[this.src] = performance.now()
      }
      IDBObjectStore.prototype.get = function (key) {
        if (Array.isArray(key)) metrics.reads.push(key)
        return get.call(this, key)
      }
      URL.createObjectURL = function (blob) {
        const url = create(blob)
        if (blob.type.startsWith('image/')) metrics.live.add(url)
        return url
      }
      URL.revokeObjectURL = function (url) {
        metrics.live.delete(url)
        revoke(url)
      }
      document.addEventListener('DOMContentLoaded', () => {
        new MutationObserver(() => {
          const img = [...document.querySelectorAll('.wallpaper img')].at(-1)
          if (!img) return
          const now = performance.now()
          metrics.switches.push({
            now,
            lead: now - metrics.decoded[img.src],
            live: metrics.live.size,
            layers: document.querySelectorAll('.wallpaper').length,
          })
        }).observe(document.getElementById('photoCount'), { childList: true })
      })
    })
    await page.goto(pathToFileURL(require('../artifact.cjs')).href)
    const selected = (i, n = count) =>
      page.waitForFunction(
        ([i, n]) => document.getElementById('photoCount').textContent === i + ' / ' + n,
        [i, n],
      )
    await page.keyboard.press('b')
    if (real) {
      const directory = 'example/pic/'
      const files = require('node:fs')
        .readdirSync(directory)
        .filter((f) => f.endsWith('.jpg'))
      await page.setInputFiles(
        '#upload',
        Array.from({ length: count }, (_, i) => directory + files[i % files.length]),
      )
      await selected(1)
      await page.waitForFunction(() => !document.getElementById('addPhotos').disabled)
    } else
      await page.evaluate(async (n) => {
        const canvas = document.createElement('canvas')
        canvas.width = 320
        canvas.height = 200
        const ctx = canvas.getContext('2d')
        const list = new DataTransfer()
        for (let i = 0; i < n; i++) {
          ctx.fillStyle = 'hsl(' + i + ' 60% 65%)'
          ctx.fillRect(0, 0, 320, 200)
          ctx.fillStyle = '#fff'
          ctx.fillText(String(i), 30, 50)
          const data = atob(canvas.toDataURL().split(',')[1])
          list.items.add(
            new File([Uint8Array.from(data, (c) => c.charCodeAt(0))], i + '.png', { type: 'image/png' }),
          )
        }
        const input = document.getElementById('upload')
        input.multiple = true
        input.files = list.files
        await input.onchange({ target: input })
      }, count)
    await selected(1)
    await page.waitForFunction(
      () =>
        new Promise((resolve) => {
          const db = indexedDB.open('ZheshiPhotos')
          db.onsuccess = () => {
            const req = db.result
              .transaction('backgrounds')
              .objectStore('backgrounds')
              .get(location.pathname)
            req.onsuccess = () =>
              resolve(
                req.result?.items.length ===
                  Number(document.getElementById('photoCount').textContent.split('/')[1]),
              )
            db.result.close()
          }
        }),
    )
    const info = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const db = indexedDB.open('ZheshiPhotos')
          db.onsuccess = () => {
            const store = db.result.transaction('backgrounds').objectStore('backgrounds')
            const req = store.get(location.pathname)
            req.onsuccess = () =>
              resolve([
                req.result.version,
                req.result.items.length,
                req.result.items.some((i) => i.blob || i.thumb || i.display),
              ])
            db.result.close()
          }
        }),
    )
    assert.deepEqual(info, [3, count, false])
    const buttons = page.locator('#strip [aria-pressed]')
    assert((await buttons.count()) < 40)
    await page.locator('#strip').evaluate((el) => (el.scrollLeft = el.scrollWidth))
    await page.locator('#strip [aria-label="显示第 ' + count + ' 张"]').click()
    await selected(count)
    await page.fill('#periodInput', '1')
    await page.locator('#periodInput').blur()
    await page.click('#close')
    await selected(1)
    await selected(2)
    await page.reload()
    await selected(2)
    const startup = await page.evaluate(() => metrics.reads.length)
    assert(startup <= 8)
    assert.equal(await buttons.count(), 0)
    await selected(2 + slides)
    const switches = await page.evaluate(() => metrics.switches.slice(1))
    const intervals = switches.slice(1).map((s, i) => s.now - switches[i].now)
    console.log({
      count,
      real,
      startup,
      slides: switches.length,
      minInterval: Math.min(...intervals),
      maxInterval: Math.max(...intervals),
      minLead: Math.min(...switches.map((s) => s.lead)),
      maxLive: Math.max(...switches.map((s) => s.live)),
    })
    assert(switches.length >= 8)
    assert(Math.min(...intervals) >= 940, 'a slow frame should not cut the next interval short')
    assert(switches.every((s) => s.lead > 100 && s.layers <= 2 && s.live <= 6))
    await page.keyboard.press('b')
    await page.locator('#strip [aria-pressed=true] + .removePhoto').click()
    await selected(2 + slides, count - 1)
    await page.waitForTimeout(1200)
    await selected(2 + slides, count - 1)
    await page.reload()
    await selected(2 + slides, count - 1)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
})()
