import { bindClouds } from '../climate/clouds.js'
import { GlassFilm } from '../climate/film.js'
import { progress } from '../scenes/transition.js'
import { GLASS_RADIUS, PlatePointer } from './plate.js'
import {
  WebGLRenderer,
  Scene,
  Camera,
  Mesh,
  PlaneGeometry,
  InstancedBufferGeometry,
  ShaderMaterial,
  Vector2,
  Vector3,
  DataTexture,
  LinearFilter,
} from 'three'
import { lightProbe } from './lighting.js'
import { lensTexture } from './water.js'
import { glassVertex, glassFragment } from './glassShader.js'
import { ContactField, glassLayout } from './glassField.js'
import { cameraCrop } from './optics.js'
import { clamp } from './wind.js'

// The canvas is a child of #clock. Only the bounding rectangle of the plates
// is rasterised. All DOM numerals, hinge masks and shadows stay above it.
export class Glass {
  film = new GlassFilm()
  constructor(clock, display, tiles) {
    this.clock = clock
    this.display = display
    this.tiles = tiles
    display.style.setProperty('--plate-radius', 100 * GLASS_RADIUS + '%')
    display.style.setProperty('--half-radius', 200 * GLASS_RADIUS + '%')
    this.cursor = new PlatePointer()
    this.canvas = document.createElement('canvas')
    this.canvas.id = 'plateGlass'
    this.canvas.setAttribute('aria-hidden', 'true')
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault()
      this.lost = true
      // Retire textures while their old context is lost. Three installs a
      // fresh texture manager on restoration, so it must get new handles.
      this.hide()
      this.releaseTextures()
    })
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false
      this.invalidate()
    })
  }
  init() {
    const canvas = this.canvas
    const context = canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      depth: false,
      powerPreference: 'low-power',
    })
    if (!context) {
      this.failed = true
      return
    }
    const renderer = (this.renderer = new WebGLRenderer({
      canvas,
      context,
      alpha: true,
      antialias: false,
    }))
    renderer.setClearColor(0, 0)
    renderer.debug.onShaderError = (gl, program, vs, fs) => {
      this.failed = true
      console.error(
        'Glass shader',
        gl.getShaderInfoLog(vs),
        gl.getShaderInfoLog(fs),
        gl.getProgramInfoLog(program),
      )
    }
    const values = {
      atlas: new Vector2(),
      screen: new Vector2(),
      origin: new Vector2(),
      pointerView: new Vector2(),
      cursor: new Vector3(),
      plates: [new Vector3(), new Vector3(), new Vector3()],
      lightAt: new Vector2(),
      sky: new Vector3(),
      ground: new Vector3(),
      sunlight: new Vector3(),
      enhanced: 0,
      sourceTrust: 0,
      glassEnhance: 0,
      edgeShade: 0,
      exposure: 1,
      powerKey: 0,
      shoulder: 0.7,
      renderScale: 1,
      crop: new Vector3(),
      tint: 0,
      tintBoost: new Vector3(),
      backgroundBlur: 0,
      sceneImage: null,
      oldImage: null,
      dissolve: 1,
      oldCrop: new Vector3(0, 0, 1),
      cloudField: null,
      solar: 1,
      cloudActive: 0,
      contactGain: 1,
      fireLight: 0,
      contacts: null,
      climateAtlas: null,
      wipeField: null,
      filmPower: 0,
      iceMode: 0,
      growth: 0,
      density: 1,
      shadeAmount: 0,
      tier: 1,
      emission: new Vector3(),
    }
    const uniforms = (this.uniforms = {})
    for (const name in values) uniforms[name] = { value: values[name] }
    const plane = new PlaneGeometry(1, 1)
    const geo = (this.geo = new InstancedBufferGeometry())
    geo.setIndex(plane.index)
    geo.setAttribute('position', plane.attributes.position)
    geo.setAttribute('uv', plane.attributes.uv)
    const mesh = new Mesh(
      geo,
      new ShaderMaterial({
        uniforms,
        vertexShader: glassVertex,
        fragmentShader: glassFragment,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    )
    mesh.frustumCulled = false
    this.scene = new Scene()
    this.scene.add(mesh)
    this.camera = new Camera()
    this.clock.prepend(canvas)
  }
  hide() {
    this.display.classList.remove('groundGlass')
    this.canvas.hidden = true
    cancelAnimationFrame(this.frame)
    this.frame = 0
  }
  releaseTextures() {
    this.film.releaseTextures()
    if (this.uniforms) {
      this.uniforms.climateAtlas.value = this.uniforms.wipeField.value = null
      for (const k of ['contacts', 'sceneImage', 'oldImage', 'cloudField']) {
        this.uniforms[k].value?.dispose()
        this.uniforms[k].value = null
      }
      if (!this.lost) this.renderer.setSize(1, 1, false)
    }
    this.stats = this.field = this.outField = this.emptyMap = this.probe = null
    this.lastPaper = this.fade = null
  }
  release() {
    this.film.clear()
    this.cancelPointer()
    this.hide()
    this.releaseTextures()
    this.options = null
  }
  configure(options) {
    if (!options?.stats?.sourceRect) {
      if (this.options) this.release()
      return
    }
    if (options.transition && options.paper !== this.options?.paper) {
      try {
        this.film.depart(options.transition, this)
      } catch {}
    }
    this.options = options
    this.film.configure(options)
    if (!options.interactive || document.hidden) this.cancelPointer()
    this.dirty = true
    if (document.hidden || this.lost) {
      cancelAnimationFrame(this.frame)
      this.frame = 0
      return
    }
    if (options.live) {
      cancelAnimationFrame(this.frame)
      this.frame = 0
    } else this.invalidate()
  }
  cancelPointer() {
    clearTimeout(this.rest)
    this.cursor.reset()
    for (const t of this.tiles) t.el.style.removeProperty('--hover-light')
  }
  point(e) {
    if (!this.options?.interactive || document.hidden) return
    clearTimeout(this.rest)
    // Ignore distant motion. The threshold lies outside the optical falloff.
    const r = this.clock.getBoundingClientRect()
    const range = 0.69 * Math.min(r.width, r.height)
    if (
      e.clientX < r.left - range ||
      e.clientX > r.right + range ||
      e.clientY < r.top - range ||
      e.clientY > r.bottom + range
    ) {
      this.leave()
      return
    }
    this.cursor.move(e.clientX, e.clientY, e.buttons ? 1.16 : 1)
    if (this.cursor.moving) this.schedule()
    this.rest = setTimeout(this.leave, 1550)
  }
  leave = () => {
    clearTimeout(this.rest)
    this.cursor.leave()
    if (this.cursor.moving) this.schedule()
  }
  invalidate = () => {
    this.dirty = true
    this.schedule()
  }
  // Use the weather tick when available. A static photograph wakes only for
  // explicit edits and finite gesture/transition work.
  schedule() {
    if (this.frame || !this.options || this.options.live || document.hidden) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      this.paint()
      if (this.fade || this.cursor.moving) this.schedule()
    })
  }
  paint(world, mx = 0, my = 0, zoom = 0) {
    if (!this.options || document.hidden) return
    const c = this.cursor
    this.film.step(world)
    const change = c.advance(performance.now())
    if (!this.failed && !this.lost) {
      try {
        if (!this.renderer) this.init()
        if (!this.failed) this.draw(world, mx, my, zoom)
      } catch (err) {
        console.warn('Glass unavailable', err)
        this.failed = true
      }
      if (this.failed) {
        this.hide()
        this.releaseTextures()
      }
    }
    if (this.failed || this.lost) this.film.fallback(this.tiles)
    else if (this.film.overlays.length) this.film.removeOverlays()
    if ((this.failed || this.lost) && (change || this.dirty || c.intensity)) {
      this.dirty = false
      for (const [i, { el }] of this.tiles.entries()) {
        const card = world?.cards[i]
        const r = card ? { left: card.x, top: card.y } : el.getBoundingClientRect()
        el.style.setProperty('--hover-x', c.x - r.left + 'px')
        el.style.setProperty('--hover-y', c.y - r.top + 'px')
        el.style.setProperty('--hover-light', (c.intensity * 0.26).toFixed(4))
      }
    }
  }
  prepare() {
    const { stats, quality: q, paper, blur } = this.options
    const u = this.uniforms
    if (this.stats !== stats || q !== u.tier.value) {
      const probe = lightProbe(stats)
      // Crossfade only when the album itself is animating, never on a focus edit.
      if (this.lastPaper !== paper) {
        u.oldImage.value?.dispose()
        this.fade = u.sceneImage.value && this.options.transition
        if (this.fade) {
          this.previousLight = {}
          for (const name of [
            'lightAt',
            'sky',
            'ground',
            'sunlight',
            'tintBoost',
            'powerKey',
            'enhanced',
            'glassEnhance',
            'exposure',
            'sourceTrust',
            'edgeShade',
            'shadeAmount',
            'shoulder',
            'tint',
          ]) {
            const value = u[name].value
            this.previousLight[name] = value.clone?.() ?? value
          }
        }
        u.oldImage.value = this.fade ? u.sceneImage.value : null
        u.oldCrop.value.copy(u.crop.value)
        this.lastPaper = paper
      }
      if (u.sceneImage.value !== u.oldImage.value) u.sceneImage.value?.dispose()
      u.sceneImage.value = lensTexture(paper, stats, q)
      this.probe = probe
      this.stats = stats
    }
    const n = [64, 96, 144][q]
    if (this.field?.n !== n) {
      this.field = new ContactField(n)
      u.contacts.value?.dispose()
      const tex = new DataTexture(new Uint8Array(this.field.data.buffer), n, n * 3)
      tex.magFilter = tex.minFilter = LinearFilter
      tex.needsUpdate = true
      u.contacts.value = tex
    }
    const width = this.clock.offsetWidth,
      height = this.clock.offsetHeight
    const [w, h] = glassLayout(width, height, q, devicePixelRatio)
    if (this.canvas.width !== w || this.canvas.height !== h) this.renderer.setSize(w, h, false)
    u.atlas.value.set(width, height)
    u.screen.value.set(innerWidth, innerHeight)
    u.renderScale.value = w / width
    u.tier.value = q
    u.backgroundBlur.value = blur
    u.density.value = u.sceneImage.value.image.height / innerHeight
    this.geo.instanceCount = this.tiles.length
    this.tiles.forEach(({ el }, i) => u.plates.value[i].set(el.offsetLeft, el.offsetTop, el.offsetWidth))
  }
  draw(world, mx, my, zoom) {
    const { stats, margin } = this.options
    if (this.dirty) this.prepare()
    const u = this.uniforms,
      first = world?.cards[0]
    const box = first || this.clock.getBoundingClientRect()
    const x = box.x,
      y = box.y
    const crop = cameraCrop(innerWidth, innerHeight, stats, margin, mx, my, zoom)
    const tint = clamp(parseFloat(this.display.style.getPropertyValue('--tint')) || 0.45)
    const wasFading = !!this.fade
    if (this.fade && this.fade.playState === 'running') {
      u.dissolve.value = progress(this.fade)
    } else {
      this.fade = null
      u.dissolve.value = 1
      if (u.oldImage.value) {
        u.oldImage.value.dispose()
        u.oldImage.value = null
      }
    }
    const mix = u.dissolve.value
    const probe = this.probe
    const blend = (key, value) => (mix < 1 ? this.previousLight[key] * (1 - mix) + value * mix : value)
    if (this.dirty || wasFading) {
      u.lightAt.value.fromArray(probe.direction)
      u.sky.value.fromArray(probe.sky)
      u.ground.value.fromArray(probe.ground)
      u.sunlight.value.fromArray(probe.sun)
      u.tintBoost.value.set(0, 0, 0)
      this.tiles.forEach(({ el }, i) => u.tintBoost.value.setComponent(i, el.tintBoost || 0))
      if (mix < 1)
        for (const name of ['lightAt', 'sky', 'ground', 'sunlight', 'tintBoost'])
          u[name].value.lerp(this.previousLight[name], 1 - mix)
      u.shadeAmount.value = blend('shadeAmount', this.options.shade / 100)
      u.enhanced.value = blend('enhanced', Number(probe.enhanced))
      u.glassEnhance.value = blend('glassEnhance', Number(this.options.enhanceGlass))
      u.edgeShade.value = blend('edgeShade', this.options.vignette)
      u.sourceTrust.value = blend('sourceTrust', probe.confidence)
      u.exposure.value = blend('exposure', probe.exposure)
      u.powerKey.value = blend('powerKey', probe.key)
      u.shoulder.value = blend('shoulder', probe.knee)
    }
    const cloudChanged = bindClouds(u, world?.clouds)
    const gain = u.contactGain.value
    const emission = u.emission.value
    // Empty contact maps (fog, frost, still) need only a single reset.
    const empty = !world || (!world.outgoing && !world.particles.length)
    const skipMap = empty && this.emptyMap === this.field
    if (empty && !skipMap) this.field.data.fill(0)
    this.emptyMap = empty ? this.field : null
    u.fireLight.value = world?.mode === 'fire' ? 1 : 0
    if (world) {
      if (!empty) this.field.fill(world, mx, my)
      if (world.outgoing) {
        if (this.outField?.n !== this.field.n) this.outField = new ContactField(this.field.n)
        const old = this.outField.fill(world.outgoing, mx, my)
        const data = this.field.data
        const mix = world.weight
        for (let i = 0; i < data.length; i++) data[i] = old[i] + mix * (data[i] - old[i])
        u.fireLight.value = world.mode === 'fire' ? mix : world.outgoing.mode === 'fire' ? 1 - mix : 0
      }
      if (world.mode === 'fire') emission.set(1, 0.51, 0.04)
      else if (world.mode === 'leaf') emission.set(0.97, 0.27, 0.04)
      else emission.copy(u.sunlight.value)
      if (world.outgoing) {
        const old = (this.oldEmission ??= new Vector3())
        if (world.outgoing.mode === 'fire') old.set(1, 0.51, 0.04)
        else if (world.outgoing.mode === 'leaf') old.set(0.97, 0.27, 0.04)
        else old.copy(u.sunlight.value)
        emission.lerp(old, 1 - world.weight)
      }
      u.contactGain.value =
        (world.outgoing ? 1 : world.transition ? progress(world.transition) : clamp(world.time * 2.45)) *
        clamp(this.options.strength / 35)
    }
    const filmChanged = this.film.bind(u)
    const fieldChanged = !skipMap && this.field.changed()
    if (fieldChanged) u.contacts.value.needsUpdate = true
    // Hold the last composited surface while the camera, layout and incident
    // light are unchanged. Moving digits remain entirely independent.
    const last = u.crop.value
    if (
      u.cursor.value.x === this.cursor.x &&
      u.cursor.value.y === this.cursor.y &&
      u.cursor.value.z === this.cursor.intensity &&
      !cloudChanged &&
      !filmChanged &&
      !fieldChanged &&
      !this.dirty &&
      !wasFading &&
      gain === u.contactGain.value &&
      tint === u.tint.value &&
      u.origin.value.x === x &&
      u.origin.value.y === y &&
      Math.abs(mx - u.pointerView.value.x) + Math.abs(my - u.pointerView.value.y) < 0.002 &&
      (Math.abs(crop.x - last.x) + Math.abs(crop.y - last.y) + Math.abs(crop.z - last.z)) *
        Math.max(innerWidth, innerHeight) <
        0.09
    )
      return
    u.cursor.value.set(this.cursor.x, this.cursor.y, this.cursor.intensity)
    u.origin.value.set(x, y)
    u.pointerView.value.set(mx, my)
    u.crop.value.set(crop.x, crop.y, crop.z)
    u.tint.value = blend('tint', tint)
    this.renderer.render(this.scene, this.camera)
    if (this.failed || this.lost) return
    if (!this.display.classList.contains('groundGlass')) {
      this.display.classList.add('groundGlass')
      this.canvas.hidden = false
    }
    this.dirty = false
  }
}
