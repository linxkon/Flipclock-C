const { chromium } = require('playwright')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
  })
  try {
    const p = await browser.newPage({ offline: true, viewport: { width: 900, height: 540 } })
    const errors = []
    let workers = 0
    p.on('worker', () => workers++)
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (m) => {
      if (
        m.type() === 'error' ||
        /shader is not compiled|ERROR: [0-9]|INVALID_OPERATION|WebGLProgram/.test(m.text())
      )
        errors.push(m.text().slice(0, 300))
    })
    p.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push(r.url())
    })
    p.setDefaultTimeout(15000)
    await p.goto(pathToFileURL(path.resolve(require('../artifact.cjs'))).href)
    const files = await p.evaluate(() =>
      [true, false].map((scene) => {
        const c = document.createElement('canvas')
        c.width = 1400
        c.height = 720
        const g = c.getContext('2d')
        g.fillStyle = '#c0d8e4'
        g.fillRect(0, 0, c.width, c.height)
        if (scene) {
          for (let i = 0; i < 3; i++) {
            g.fillStyle = ['#91abb5', '#587484', '#1b3a39'][i]
            for (let x = 0; x < c.width; x++) {
              const t = x / 1400
              const y =
                170 +
                i * 150 +
                Math.cos(t * 12 + 2 * i) * 55 +
                Math.cos(33 * t + 2 * i) * 22 +
                Math.sin(t * 183) * 6
              g.fillRect(x, y, 1, 720)
            }
          }
          g.fillStyle = '#102d31'
          for (let i = 0; i < 9; i++) {
            const x = 1000 + 38 * i
            const y = 55 + 97 * (i % 3)
            g.fillRect(x, y, 14, 720)
            for (let j = 0; j < 21; j++) g.fillRect(x - 20 + Math.sin(j) * 25, y + j * 18, 65, 8)
          }
        }
        return c.toDataURL().split(',')[1]
      }),
    )
    await p.setInputFiles(
      '#upload',
      files.map((f, i) => ({
        name: i + '.png',
        mimeType: 'image/png',
        buffer: Buffer.from(f, 'base64'),
      })),
    )
    const waitIndex = (i) =>
      p.waitForFunction((i) => document.querySelector('#photoCount').textContent === i + ' / 2', i)
    const click = (s) => p.evaluate((s) => document.querySelector(s).click(), s)
    await waitIndex(1)
    await click('#autoPhoto')
    await click('[data-id="snow"]')
    assert.equal(await p.textContent('#depthHint'), '自动遮挡')
    assert.equal(workers, 1)
    const read = () =>
      p.evaluate(() => {
        const gl = document.getElementById('air').getContext('webgl2')
        const program = gl.getParameter(gl.CURRENT_PROGRAM)
        const loc = gl.getUniformLocation(program, 'photoRect')
        return Array.from(gl.getUniform(program, loc))
      })
    await p.mouse.move(807, 230)
    await p.waitForSelector('canvas.relief')
    await p.waitForTimeout(490)
    const rect = await read()
    assert(rect[0] > 0 && rect[2] < 1 && rect[2] > 0.5)
    await click('#wall')
    await click('#depthSettings summary')
    await p.locator('#depthPreview').scrollIntoViewIfNeeded()
    if (process.env.CHECK_IMAGE) await p.screenshot({ path: process.env.CHECK_IMAGE })
    await click('#spatial')
    await p.waitForTimeout(420)
    assert.equal((await read())[2], 0)
    assert.equal(await p.locator('.relief').count(), 0)
    await click('#spatial')
    await click('#close')
    await p.setViewportSize({ width: 410, height: 670 })
    await p.waitForTimeout(510)
    assert((await read())[2] < rect[2])
    assert.equal(workers, 1)
    await click('#nextPhoto')
    await waitIndex(2)
    await click('[data-id="rain"]')
    assert.equal(await p.textContent('#depthHint'), '遮挡已暂停')
    await click('#prevPhoto')
    await waitIndex(1)
    await p.waitForTimeout(740)
    assert.equal(await p.locator('.outgoing').count(), 0)
    assert.equal(workers, 1, 'reuse the depth worker across photos')
    await p.reload()
    await waitIndex(1)
    await click('#nextPhoto')
    await waitIndex(2)
    assert.equal(workers, 1, 'persistent maps should survive reload')
    await click('#strip [aria-pressed="true"] + .removePhoto')
    await p.waitForFunction(() => document.querySelector('#photoCount').textContent === '1 / 1')
    await p.waitForTimeout(320)
    const count = await p.evaluate(
      () =>
        new Promise((resolve) => {
          const db = indexedDB.open('ZheshiPhotos')
          db.onsuccess = () => {
            const req = db.result.transaction('backgrounds').objectStore('backgrounds').getAllKeys()
            req.onsuccess = () =>
              resolve(req.result.filter((k) => Array.isArray(k) && k[1] === 'depth-1').length)
          }
        }),
    )
    assert.equal(count, 1)
    assert.deepEqual(errors, [])
    console.log('Depth worker, crop, parallax, toggle, confidence, persistent cache and eviction OK')
  } finally {
    await browser.close()
  }
})()
