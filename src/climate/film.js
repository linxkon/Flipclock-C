import { DataTexture, LinearFilter, RedFormat, RGBAFormat } from 'three'
import { seasonal } from './valley.js'
import { Surface, MASK, makeSurface } from './surface.js'
import { clamp } from '../environment/wind.js'
import { progress, follow } from '../scenes/transition.js'

function texture(bytes, n, format) {
  const tex = new DataTexture(bytes, n, n * 3, format)
  tex.minFilter = tex.magFilter = LinearFilter
  tex.needsUpdate = true
  return tex
}
export class GlassFilm {
  overlays = []
  power = 0
  configure(options) {
    const active = options && seasonal(options.mode) && options.cover > 0
    if (!active || options.paper !== this.paper || options.mode !== this.mode) {
      this.clear()
      if (!active) return
      this.paper = options.paper
      this.mode = options.mode
      this.quality = options.quality
      this.surface = new Surface(this.mode, this.quality)
      this.last = 0
    }
    if (this.quality !== options.quality) {
      this.quality = options.quality
      this.releaseTextures()
      const n = (this.surface.n = [160, 256, 384][this.quality])
      this.surface.atlas = makeSurface(n, this.surface.ice)
      this.next = 0
    }
    if (!options.interactive || !options.wipe) this.end()
    this.amount = (options.cover / 100) * Math.min(1, options.strength / 52)
  }
  end = () => {
    this.lastPoint = null
  }
  pointer(e, tiles, begin) {
    if (!this.surface || !e.isPrimary || !(e.buttons & 1)) return
    const p = { x: e.clientX, y: e.clientY, id: e.pointerId }
    if (!begin && this.lastPoint?.id !== p.id) return
    this.surface.wipe(tiles, begin ? p : this.lastPoint, p)
    this.lastPoint = p
  }
  step(world) {
    if (!this.surface || !world) return
    const dt = Math.max(0, Math.min(0.1, world.time - this.last))
    this.last = world.time
    this.surface.advance(dt)
    this.power = this.amount * (world.transition ? progress(world.transition) : clamp(world.time * 2.6))
  }
  bind(u) {
    const s = this.surface
    if (!s) {
      const dirty = u.filmPower.value !== 0
      u.filmPower.value = 0
      u.climateAtlas.value = u.wipeField.value = null
      return dirty
    }
    if (!this.atlas) {
      this.atlas = texture(s.atlas, s.n, RGBAFormat)
      this.wipe = texture(s.mask.bytes, MASK, RedFormat)
    }
    const changed = this.revision !== s.mask.revision
    if (changed) this.wipe.needsUpdate = true
    this.revision = s.mask.revision
    const dirty =
      changed ||
      u.growth.value !== s.growth ||
      u.filmPower.value !== this.power ||
      u.climateAtlas.value !== this.atlas
    u.climateAtlas.value = this.atlas
    u.wipeField.value = this.wipe
    u.growth.value = s.growth
    u.iceMode.value = s.ice ? 1 : 0
    u.filmPower.value = this.power
    return dirty
  }
  // Hold the previous plate until the album animation has faded it.
  // Only the departing climate modes need this extra, temporary surface.
  depart(fade, glass) {
    if (!this.surface || !fade || !this.power) return
    for (const { canvas } of this.overlays) {
      canvas.className = 'filmOverlay retiringFilm'
      follow(fade, canvas, [{ opacity: 1 }, { opacity: 0 }], true)
    }
    this.overlays.length = 0
    if (!glass.renderer || glass.lost || glass.failed || glass.canvas.hidden) return
    const old = document.createElement('canvas')
    old.width = glass.canvas.width
    old.height = glass.canvas.height
    old.className = 'retiringGlass'
    glass.renderer.render(glass.scene, glass.camera)
    old.getContext('2d').drawImage(glass.canvas, 0, 0)
    glass.canvas.after(old)
    follow(fade, old, [{ opacity: 1 }, { opacity: 0 }], true)
  }
  releaseTextures() {
    this.atlas?.dispose()
    this.wipe?.dispose()
    this.atlas = this.wipe = null
  }
  removeOverlays() {
    for (const { canvas } of this.overlays) canvas.remove()
    this.overlays.length = 0
  }
  clear() {
    this.end()
    this.removeOverlays()
    this.releaseTextures()
    this.surface = this.paper = null
    this.power = 0
    this.next = 0
  }
  // When WebGL isn't available, draw the same growth field behind the
  // numeral halves. No extra clock or independent animation loop is needed.
  fallback(tiles) {
    const s = this.surface
    if (!s) return
    if (this.overlays.length !== tiles.length) this.removeOverlays()
    if (
      this.overlays.length &&
      this.revision === s.mask.revision &&
      this.last < this.next &&
      this.oldPower === this.power
    )
      return
    this.revision = s.mask.revision
    this.oldPower = this.power
    this.next = s.growth >= 1 ? Infinity : this.last + 0.12
    const n = s.n,
      dim = Math.min(224, n),
      a = s.atlas
    for (const [card, { el }] of tiles.entries()) {
      if (!this.overlays[card]) {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = dim
        canvas.className = 'filmOverlay'
        el.prepend(canvas)
        const ctx = canvas.getContext('2d')
        this.overlays.push({ canvas, ctx, img: ctx.createImageData(dim, dim) })
      }
      const { ctx, img } = this.overlays[card]
      const out = img.data
      for (let j = 0; j < dim; j++)
        for (let i = 0; i < dim; i++) {
          const x = (i + 0.5) / dim,
            y = (j + 0.5) / dim
          const idx = ((card * n + Math.floor(y * n)) * n + Math.floor(x * n)) * 4
          const heat =
            s.mask.bytes[(card * MASK + Math.floor(y * MASK)) * MASK + Math.floor(x * MASK)] / 255
          const ice =
            (a[idx + 1] / 255) *
            clamp(0.5 + (s.growth - 0.75 * heat - a[idx + 2] / Math.max(1, a[idx + 1])) * 15)
          const drop = clamp((a[idx] / 255 + 0.35 * s.growth - 0.58) * 2) * (s.ice ? 0.3 : 1)
          const light = (drop * ((a[idx - 4 * n] || 0) - (a[idx + 4 * n] || 0))) / 255
          const film = (0.13 + (0.23 * a[idx + 3]) / 255) * (s.ice ? 0.75 : 0.65 + 0.35 * s.growth)
          const k = 4 * (j * dim + i)
          out[k] = (s.ice ? 177 : 197) + light * 135 + ice * 60
          out[k + 1] = 218 + light * 128 + ice * 32
          out[k + 2] = 240 + light * 120 + ice * 20
          out[k + 3] = 255 * this.power * clamp(1 - heat * 1.4) * clamp(film + ice + 0.35 * drop)
        }
      ctx.putImageData(img, 0, 0)
    }
  }
}
