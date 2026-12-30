const { chromium } = require('playwright')
const { pathToFileURL } = require('node:url')
const path = require('node:path')
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
  })
  try {
    for (let round = 1; round <= 3; round++) {
      const p = await b.newPage({ offline: true, viewport: { width: 1280, height: 720 } })
      await p.addInitScript(() => {
        const raf = requestAnimationFrame,
          gl = WebGL2RenderingContext.prototype
        const draw = gl.drawElementsInstanced
        let submit = false
        window.framesLog = []
        gl.drawElementsInstanced = function (...args) {
          if (this.canvas.id === 'air') submit = true
          return draw.apply(this, args)
        }
        window.requestAnimationFrame = (fn) =>
          raf((t) => {
            const start = performance.now()
            submit = false
            fn(t)
            if (submit)
              framesLog.push([start, performance.now() - start, document.getElementById('air').width])
          })
        let seed = 5028
        Math.random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
      })
      const start = Date.now()
      await p.goto(pathToFileURL(path.resolve(process.env.BENCH || require('../artifact.cjs'))).href)
      const cold = Date.now() - start
      p.once('dialog', (d) => d.accept())
      await Promise.all([
        p.waitForEvent('load'),
        p.setInputFiles('#restoreFile', process.env.ALBUM || 'example/FlipClock-2026-12-28.flipclock'),
      ])
      await p.waitForSelector('body.photo', { state: 'attached' })
      const change = Date.now()
      await p.evaluate(() => {
        document.getElementById('autoPhoto').click()
        document.querySelector('#strip button[aria-pressed]').click()
      })
      await p.waitForFunction(
        () => document.getElementById('photoCount').textContent === '1 / 5' && framesLog.length,
      )
      const switchMs = Date.now() - change
      await p.waitForTimeout(10000)
      const marker = await p.evaluate(() => framesLog.length)
      await p.waitForTimeout(60000)
      const frames = await p.evaluate(() => framesLog)
      const sample = frames.slice(marker)
      const stats = (arr) => {
        arr.sort((a, b) => a - b)
        return [0.5, 0.95].map((q) => +arr[Math.floor(arr.length * q)].toFixed(2))
      }
      console.log(
        JSON.stringify({
          round,
          cold,
          switchMs,
          n: sample.length,
          interval: stats(sample.slice(1).map(([t], i) => t - sample[i][0])),
          submit: stats(sample.map((f) => f[1])),
          drops: frames.filter((f, i) => i && f[2] < frames[i - 1][2]).length,
          widths: [...new Set(sample.map((f) => f[2]))],
        }),
      )
      await p.close()
    }
  } finally {
    await b.close()
  }
})()
