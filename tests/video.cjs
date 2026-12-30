const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')

// Generate two small, moving clips without checking in binary fixtures.
function clip(dir, ext, size, codec) {
  const file = join(dir, 'test.' + ext)
  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=' + size + ':rate=15',
    '-t',
    '1',
    '-c:v',
    codec,
    '-threads',
    '1',
    file,
  ])
  return file
}

;(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] })
  const dir = mkdtempSync(join(tmpdir(), 'flipclock-'))
  try {
    const mp4 = clip(dir, 'mp4', '320x180', 'libx264')
    const webm = clip(dir, 'webm', '180x320', 'libvpx')
    const page = await browser.newPage({ offline: true, viewport: { width: 800, height: 520 } })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(10000)
    await page.goto(pathToFileURL(require('../artifact.cjs')).href)
    const playing = (width) =>
      page.waitForFunction((width) => {
        const video = [...document.querySelectorAll('.wallpaper')].at(-1)?.querySelector('video')
        return video?.videoWidth === width && video.currentTime > 0.05 && !video.paused
      }, width)
    const selected = (n) =>
      page.waitForFunction((n) => document.querySelector('#photoCount').textContent === n + ' / 3', n)
    await page.keyboard.press('b')
    await page.setInputFiles('#upload', {
      name: 'bad.mp4',
      mimeType: 'video/mp4',
      buffer: Buffer.from('not a video'),
    })
    await page.waitForFunction(() => document.querySelector('#status').textContent.includes('无法读取'))
    await page.setInputFiles('#upload', [mp4, 'example/pic/落雪.jpg', webm])
    await selected(1)
    await playing(320)
    assert.equal(await page.locator('#strip .video').count(), 2)
    await page.waitForFunction(() =>
      [...document.querySelectorAll('#strip img, #thumb')].every((img) => img.naturalWidth > 0),
    )
    assert(await page.isVisible('#videoHint'))
    assert(await page.isHidden('#weatherOptions'))
    assert(await page.isVisible('#clock'))
    assert.match(
      await page
        .locator('.tile')
        .first()
        .evaluate((el) => getComputedStyle(el).backdropFilter),
      /blur/,
    )
    const video = page.locator('.wallpaper video')
    assert(await video.evaluate((v) => v.loop && v.muted && v.playsInline && !v.controls))
    await video.evaluate((v) => {
      v.currentTime = 0.92
    })
    await page.waitForFunction(() => document.querySelector('video').currentTime < 0.5)
    await page.setViewportSize({ width: 400, height: 730 })
    assert(
      await video.evaluate(
        (v) =>
          getComputedStyle(v).objectFit === 'cover' &&
          v.clientWidth === innerWidth &&
          v.clientHeight === innerHeight,
      ),
    )
    await page.click('#autoPhoto')
    await page.evaluate(() => {
      const buttons = document.querySelectorAll('#strip [aria-pressed]')
      for (const index of [2, 1, 2, 0, 1, 0]) buttons[index].click()
    })
    await playing(320)
    await page.click('#nextPhoto')
    await selected(2)
    assert(await page.isVisible('#weatherOptions'))
    await page.click('#nextPhoto')
    await selected(3)
    await playing(180)
    await page.reload()
    await selected(3)
    await playing(180)
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    assert(await video.evaluate((v) => v.paused))
    await page.evaluate(() => {
      delete document.hidden
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await playing(180)
    await page.keyboard.press('b')
    await page.click('#autoPhoto')
    await page.fill('#periodInput', '1')
    await page.locator('#periodInput').blur()
    await page.click('#close')
    await selected(1)
    await playing(320)
    await selected(2)
    await page.waitForFunction(() => {
      const layers = document.querySelectorAll('.wallpaper')
      return (
        layers.length === 2 &&
        layers[0].querySelector('video') &&
        layers[1].querySelector('img') &&
        Number(getComputedStyle(layers[1]).opacity) < 1
      )
    })
    await page.waitForSelector('.wallpaper video', { state: 'detached' })
    await selected(3)
    await playing(180)
    await page.keyboard.press('b')
    await page.click('#backupPanel summary')
    const download = page.waitForEvent('download')
    await page.click('#exportAlbum')
    const backup = await (await download).path()
    await page.locator('#strip .removePhoto').last().click()
    await page.waitForFunction(() => document.querySelector('#photoCount').textContent === '1 / 2')
    page.once('dialog', (d) => d.accept())
    await Promise.all([page.waitForEvent('load'), page.setInputFiles('#restoreFile', backup)])
    await selected(3)
    await playing(180)
    assert.deepEqual(errors, [])
    console.log('MP4/WebM, focus preview, loop, resize, mixed fades, reload, pause and backup OK')
  } finally {
    await browser.close()
    rmSync(dir, { recursive: true, force: true })
  }
})()
