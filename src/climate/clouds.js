import { DataTexture, LinearFilter } from 'three'
import { clamp } from '../environment/wind.js'
import { localLight } from '../environment/lighting.js'
import { sampleSurface } from '../depth/project.js'
import { vapor } from './valley.js'
import { follow } from '../scenes/transition.js'
import { ease } from './evolution.js'

// Advect two banks of different scale. Project the shadows across the
// estimated relief, keeping a diffuse low-contrast result on uncertain photos.
export function bank(x, y, sky) {
  const a = vapor(0.46 * x - sky.drift, 0.62 * y + 0.14 * sky.phase + 0.002 * sky.time)
  const b = vapor(0.91 * x - 1.38 * sky.drift + 0.08 * a, 1.3 * y - 0.003 * sky.time)
  return ease((0.72 * a + 0.28 * b - 0.52 + 0.53 * sky.cover) / 0.48)
}
export function shadowAt(x, y, sky, depth, trust, access) {
  const d = (depth - 0.36) * trust
  const amount = bank(x + 0.23 * d, y - 0.32 * d, sky)
  return amount * (0.63 + trust * (0.14 + 0.23 * depth)) * (0.54 + 0.46 * access)
}
export class Clouds {
  revision = 0
  solar = 1
  constructor(canvas, bloom) {
    this.canvas = canvas
    this.bloom = bloom
    this.ctx = canvas.getContext('2d')
  }
  clear(transition) {
    if (!this.bytes) return
    if (transition) {
      const old = this.canvas.cloneNode(false)
      old.removeAttribute('id')
      old.className = 'outgoing'
      old.getContext('2d').drawImage(this.canvas, 0, 0)
      this.canvas.before(old)
      follow(transition, old, [{ opacity: 1 }, { opacity: 0 }], true)
    }
    this.bytes = this.img = this.probe = this.terrain = this.surface = this.anchor = null
    this.canvas.width = this.canvas.height = 1
    this.canvas.hidden = true
    this.bloom.style.filter = ''
    this.solar = 1
    this.revision++
  }
  draw(sky, probe, terrain, shift, crop, w, h, q, strength, fade) {
    const gain = sky.amount * clamp(strength / 65) * fade
    if (!gain) {
      this.clear()
      return
    }
    const ratio = [80, 128, 176][q] / Math.max(w, h)
    const width = Math.max(1, Math.round(w * ratio)),
      height = Math.max(1, Math.round(h * ratio))
    if (!this.img || width !== this.img.width || height !== this.img.height) {
      this.clear()
      this.canvas.width = width
      this.canvas.height = height
      this.img = this.ctx.createImageData(width, height)
      this.bytes = new Uint8Array(this.img.data.buffer)
      this.surface = new Float32Array(this.bytes.length)
      this.canvas.hidden = false
      this.last = -1
    }
    if (
      this.last >= 0 &&
      sky.time >= this.last &&
      sky.time - this.last < 1 / [8, 12, 16][q] &&
      this.terrain === terrain &&
      this.probe === probe
    )
      return
    // Only the base photo and relief are cached. Keep the advection and
    // projection continuous. Compare with the cached anchor, never the last
    // frame, so subpixel zoom steps cannot accumulate into drift.
    const a = this.anchor
    const refresh =
      !a ||
      this.terrain !== terrain ||
      this.probe !== probe ||
      a.sx !== shift?.x ||
      a.sy !== shift?.y ||
      (Math.abs(a.x - crop.x) + Math.abs(a.y - crop.y) + 0.5 * Math.abs(1 / a.z - 1 / crop.z)) *
        Math.max(width, height) >
        0.04
    if (refresh) this.anchor = { ...crop, sx: shift?.x, sy: shift?.y }
    const surface = this.surface
    this.last = sky.time
    this.terrain = terrain
    this.probe = probe
    const [sunX, sunY] = probe.direction
    const light = gain * clamp((probe.exposure - 0.29) * 1.25, 0.1, 1)
    const cover = bank((sunX * w) / h, sunY, sky)
    this.solar = 1 - light * (0.62 * cover + 0.18 * sky.cover)
    this.bloom.style.filter = 'opacity(' + this.solar.toFixed(3) + ')'
    const bytes = this.img.data,
      field = [0.36, 0],
      env = []
    for (let j = 0, k = 0; j < height; j++) {
      const v = ((j + 0.5) / height - 0.5) / crop.z + 0.5 - crop.y
      for (let i = 0; i < width; i++, k += 4) {
        const u = ((i + 0.5) / width - 0.5) / crop.z + 0.5 - crop.x
        if (refresh) {
          if (terrain) sampleSurface(terrain, u, v, field, shift)
          localLight(probe, u, v, env)
          const luminance = Math.sqrt(0.2126 * env[0] + 0.7152 * env[1] + 0.0722 * env[2])
          surface[k] = field[0]
          surface[k + 1] = field[1]
          surface[k + 2] = env[3]
          surface[k + 3] =
            255 *
            clamp(0.25 + 1.55 * luminance) *
            (probe.enhanced
              ? (0.78 + 0.22 * probe.confidence) * (1 - 0.43 * clamp((luminance - 0.46) * 2))
              : 1)
          bytes[k] = 9
          bytes[k + 1] = 17
          bytes[k + 2] = 31
        }
        const ambient = shadowAt((u * w) / h, v, sky, surface[k], surface[k + 1], surface[k + 2])
        bytes[k + 3] = light * surface[k + 3] * (0.215 * ambient + 0.028 * cover)
      }
    }
    this.ctx.putImageData(this.img, 0, 0)
    this.revision++
  }
  at(x, y) {
    if (!this.img) return 0
    const { width, height, data } = this.img
    return (
      data[
        4 *
          (Math.floor(clamp(y, 0, 0.9999) * height) * width + Math.floor(clamp(x, 0, 0.9999) * width)) +
          3
      ] / 255
    )
  }
}
// A texture belongs to one renderer. Only the immutable layout and the
// backing bytes are shared so a lost context cannot delete a restored map.
export function bindClouds(u, clouds) {
  const slot = u.cloudField
  let changed = false
  if (slot.value?.image.data !== clouds?.bytes && (slot.value || clouds?.bytes)) {
    slot.value?.dispose()
    slot.value = null
    if (clouds?.bytes) {
      slot.value = new DataTexture(clouds.bytes, clouds.img.width, clouds.img.height)
      slot.value.magFilter = slot.value.minFilter = LinearFilter
    }
    changed = true
  }
  if (slot.value && (changed || slot.revision !== clouds.revision)) {
    slot.value.needsUpdate = true
    slot.revision = clouds.revision
    changed = true
  }
  u.solar.value = clouds?.solar ?? 1
  u.cloudActive.value = slot.value ? 1 : 0
  return changed
}
