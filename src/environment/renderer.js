import { t } from '../i18n.js'
import { pixelRatios } from '../scenes/budget.js'
import { bindClouds } from '../climate/clouds.js'
import { seasonal, CanvasValley } from '../climate/valley.js'
import { valleyMesh } from '../climate/valleyShader.js'
import { depthTexture } from '../depth/relief.js'
import { follow } from '../scenes/transition.js'
import { GLASS_RADIUS } from './plate.js'
import {
  WebGLRenderer,
  PerspectiveCamera,
  Scene,
  PlaneGeometry,
  InstancedBufferGeometry,
  InstancedBufferAttribute,
  DynamicDrawUsage,
  ShaderMaterial,
  DoubleSide,
  Mesh,
  CanvasTexture,
  DataTexture,
  LinearFilter,
  SRGBColorSpace,
  Vector2,
  Vector3,
  Vector4,
} from 'three'
import { drawReceiver } from './receivers.js'
import { traceBridge } from '../weather/bridge.js'
import { lensTexture } from './water.js'
import { scatterMap } from './daylight.js'
import { crystals } from './crystals.js'
import { lightProbe, localLight, surfaceRGB } from './lighting.js'
import { herbarium, cell } from './herbarium.js'
import { leafVertex, leafFragment } from './leafShader.js'
import { vertexShader, fragmentShader } from './material.js'
import { skylight } from './skylight.js'
import { clamp } from './wind.js'

const CAP = 3600
// A pair of transparent views brackets the real DOM clock, so the far
// particles are included in CSS backdrop blur. Each particle layer shares one instanced draw.
class View {
  constructor(canvas, gl, shared) {
    this.canvas = canvas
    this.renderer = shared ?? new WebGLRenderer({ canvas, context: gl, alpha: true, antialias: false })
    this.renderer.setClearColor(0, 0)
    const u = (this.uniforms = {
      cloudField: { value: null },
      cloudActive: { value: 0 },
      solar: { value: 1 },
      enhanced: { value: 0 },
      sourceTrust: { value: 0 },
      rainRate: { value: 1 },
      clockTime: { value: 0 },
      valleyTime: { value: 0 },
      cold: { value: 0 },
      plateRadius: { value: GLASS_RADIUS },
      screen: { value: new Vector2() },
      focal: { value: 1 },
      parallax: { value: new Vector2() },
      leaves: { value: null },
      lens: { value: null },
      lensPixels: { value: 1 },
      scatter: { value: null },
      confidence: { value: 0 },
      ice: { value: null },
      sky: { value: new Vector3() },
      ground: { value: new Vector3() },
      sunlight: { value: new Vector3() },
      powerKey: { value: 0 },
      exposure: { value: 1 },
      shoulder: { value: 0.7 },
      filterSamples: { value: 8 },
      shadeAmount: { value: 0 },
      renderScale: { value: 1 },
      lightAt: { value: new Vector2() },
      depthField: { value: null },
      photoRect: { value: new Vector4() },
      displacement: { value: new Vector2() },
      photo: { value: null },
      fade: { value: 1 },
      crop: { value: new Vector3(0, 0, 1) },
    })
    this.materials = new Map()
    this.camera = new PerspectiveCamera(50, 1, 1, 100000)
    this.scene = new Scene()
    this.sun = skylight(u)
    this.scene.add(this.sun)
    this.front = canvas.id === 'nearAir'
    this.renderer.debug.onShaderError = (gl, program, vs, fs) => {
      console.warn(gl.getShaderInfoLog(vs), gl.getShaderInfoLog(fs), gl.getProgramInfoLog(program))
      this.failed = true
    }
  }
  select(mode, stats, options, q, field) {
    const u = this.uniforms
    if (mode !== this.mode) {
      if (mode !== 'leaf' && this.atlas) {
        u.leaves.value?.dispose()
        u.leaves.value = this.atlas = null
        this.uploaded = false
      }
      if (mode !== 'snow' && u.ice.value) {
        u.ice.value.dispose()
        u.ice.value = null
      }
      if (!seasonal(mode) && this.valley) {
        this.scene.remove(this.valley)
        this.valley.geometry.dispose()
        this.valley.material.uniforms.vaporMap.value.dispose()
        this.valley.material.dispose()
        this.valley = null
      }
      for (const [key, material] of this.materials)
        if (key !== mode) {
          material.dispose()
          this.materials.delete(key)
          this.mesh.material = null
        }
    }
    const terrain = !this.front && options.terrain
    if (this.map !== terrain?.map) {
      u.depthField.value?.dispose()
      this.map = terrain?.map
      u.depthField.value = this.map ? depthTexture(this.map) : null
    }
    if (this.map) u.photoRect.value.fromArray(terrain.rect)
    else u.photoRect.value.set(0, 0, 0, 0)
    u.displacement.value = options.shift
    if (mode === 'leaf' && !this.atlas) {
      this.atlas = herbarium()
      u.leaves.value = new CanvasTexture(this.atlas.canvas)
      u.leaves.value.premultiplyAlpha = true
      u.leaves.value.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy())
    }
    if (mode === 'snow' && !u.ice.value) u.ice.value = new CanvasTexture(crystals())
    const climate = seasonal(mode)
    this.mesh.visible = !climate
    if (climate && !this.front && !this.valley) {
      this.valley = valleyMesh(u)
      this.scene.add(this.valley)
    }
    if (this.valley) this.valley.visible = climate
    u.cold.value = mode === 'frost' ? 1 : 0
    if (!climate && !this.materials.has(mode)) {
      const mat = new ShaderMaterial({
        uniforms: u,
        vertexShader: mode === 'leaf' ? leafVertex : vertexShader,
        fragmentShader: mode === 'leaf' ? leafFragment : fragmentShader(mode),
        transparent: true,
        side: DoubleSide,
        depthWrite: false,
        depthTest: false,
      })
      mat.forceSinglePass = true
      this.materials.set(mode, mat)
    }
    if (!climate) this.mesh.material = this.materials.get(mode)
    u.filterSamples.value = [4, 7, 10][q]
    if (this.field !== field) {
      u.scatter.value?.dispose()
      this.field = field
      u.scatter.value = null
      if (field) {
        const tex = new DataTexture(field.data, field.width, field.height)
        tex.magFilter = tex.minFilter = LinearFilter
        tex.needsUpdate = true
        u.scatter.value = tex
      }
    }
    u.confidence.value = mode === 'rain' ? -1 : field ? stats.sun.confidence : 0
    this.sun.visible =
      !climate &&
      !this.front &&
      ((q > 0 && (mode === 'rain' || (this.map && mode !== 'fire'))) || !!field)
    const needLens = (mode === 'rain' && this.front) || (mode === 'fire' && !!this.map)
    if (mode !== this.mode || stats !== this.stats || q !== this.q || needLens !== this.needLens) {
      this.needLens = needLens
      u.lens.value?.dispose()
      u.lens.value = needLens ? lensTexture(options.paper, stats, q) : null
      u.lensPixels.value = u.lens.value?.image.height || 1
    }
    this.mode = mode
    this.q = q
  }
  resize(w, h, dpr, leaves) {
    const u = this.uniforms
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    u.screen.value.set(w, h)
    u.renderScale.value = dpr
    u.focal.value = (0.5 * h) / Math.tan((Math.PI * 25) / 180)
    if (
      this.canvas.width !== Math.max(1, Math.round(w * dpr)) ||
      this.canvas.height !== Math.max(1, Math.round(h * dpr))
    )
      this.renderer.setSize(Math.max(1, Math.round(w * dpr)), Math.max(1, Math.round(h * dpr)), false)
    if (!this.geometry || leaves !== this.leaves) {
      this.leaves = leaves
      this.geometry?.dispose()
      const geom = (this.geometry = new InstancedBufferGeometry())
      const plane = new PlaneGeometry(1, 1, leaves ? 16 : 1, leaves ? 20 : 1)
      geom.setIndex(plane.index)
      geom.setAttribute('uv', plane.attributes.uv)
      geom.setAttribute('position', plane.attributes.position)
      for (const name of [
        'centerSize',
        'shape',
        'look',
        ...(leaves ? ['motion', 'contact'] : ['clipBox']),
      ])
        geom.setAttribute(
          name,
          new InstancedBufferAttribute(new Float32Array(CAP * 4), 4).setUsage(DynamicDrawUsage),
        )
      if (!this.mesh) {
        this.mesh = new Mesh(geom, null)
        this.mesh.frustumCulled = false
        this.scene.add(this.mesh)
      } else this.mesh.geometry = geom
    }
  }
  lighting(stats) {
    const u = this.uniforms
    const probe = lightProbe(stats)
    u.sky.value.fromArray(probe.sky)
    u.ground.value.fromArray(probe.ground)
    u.sunlight.value.fromArray(probe.sun)
    u.enhanced.value = Number(probe.enhanced)
    u.sourceTrust.value = probe.confidence
    u.exposure.value = probe.exposure
    u.shoulder.value = probe.knee
    u.powerKey.value = probe.key
    this.probe = probe
    this.stats = stats
    u.photo.value?.dispose()
    const tex = new DataTexture(probe.field, probe.w, probe.h)
    tex.colorSpace = SRGBColorSpace
    tex.magFilter = tex.minFilter = LinearFilter
    tex.needsUpdate = true
    u.photo.value = tex
    u.lightAt.value.fromArray(probe.direction)
  }
  draw(batch, fade, mx, my, crop, cards = [], time = 0) {
    const u = this.uniforms
    bindClouds(u, this.clouds)
    u.rainRate.value = this.sky?.rain ?? 1
    u.valleyTime.value = time
    // Skylight frequencies are integer multiples of 0.001 rad/s.
    u.clockTime.value = (performance.now() * 0.001) % (2000 * Math.PI)
    u.fade.value = fade
    u.parallax.value.set(mx * 11, -my * 11)
    u.crop.value.set(crop.x, crop.y, crop.z)
    u.shadeAmount.value = this.shadeAmount
    if (this.leaves) {
      if (!this.atlas.ready) {
        if (!this.overlay) this.clear()
        return
      }
      if (!this.uploaded) {
        u.leaves.value.needsUpdate = true
        this.uploaded = true
      }
    }
    let i = 0
    const { centerSize, shape, look, motion, contact, clipBox } = this.geometry.attributes
    const emit = (p, pass, card, opacity = 1) => {
      if (i >= CAP || p.opacity < 0.009 || !Number.isFinite(p.opacity)) return
      const z = 1 / p.depth
      centerSize.setXYZW(i, p.x, p.y, u.focal.value * z, (p.drawSize ?? p.size) * z)
      shape.setXYZW(i, p.angle, p.drawAspect ?? p.aspect, p.roll, p.hold || p.fixed ? 0 : 1 - p.depth)
      look.setXYZW(
        i,
        this.leaves ? p.index : p.kind,
        p.opacity * opacity * (p.coverage ?? 1),
        p.kind === 9 ? p.neck : p.blur,
        p.seed,
      )
      if (this.leaves) {
        motion.setXYZW(i, p.pitch, p.twist, p.dx + p.u, p.dy + p.v)
        contact.setXYZW(i, card?.x || 0, card?.y || 0, card?.w || 0, pass)
      }
      if (p.kind === 9) clipBox.setXYZW(i, p.ax, p.bx, p.ar, p.br)
      if (!this.leaves && p.clip) clipBox.setXYZW(i, p.clip.x, p.clip.y, p.clip.w, 0)
      i++
    }
    if (this.leaves && this.front) {
      for (const p of batch) {
        if (p.hold) {
          emit(p, 1, p.hold.card)
          emit(p, 2, p.hold.card)
        } else
          for (const card of cards) {
            if (p.x < card.x - p.size * 0.4 || p.x > card.x + card.w + p.size * 0.4) continue
            const height = card.y - p.y
            if (height > p.size * 0.86 || height < -card.w) continue
            const weight = Math.exp(-Math.abs(p.depth - 1) * 7 - (Math.max(0, height) * 2) / p.size)
            if (weight > 0.06) emit(p, 1, card, weight * 0.62)
          }
      }
    }
    for (const p of batch) emit(p, p.receiver ? 3 : 0, p.hold?.card)
    if (i)
      for (const attr of [centerSize, shape, look, ...(this.leaves ? [motion, contact] : [clipBox])]) {
        attr.clearUpdateRanges()
        attr.addUpdateRange(0, i * 4)
        attr.needsUpdate = true
      }
    this.geometry.instanceCount = i
    this.mesh.visible = i > 0 && !seasonal(this.mode)
    this.renderer.autoClear = !this.overlay
    try {
      this.renderer.render(this.scene, this.camera)
    } finally {
      this.renderer.autoClear = true
    }
    if (this.failed || this.renderer.getContext().isContextLost()) throw Error('WebGL unavailable')
  }
  clear() {
    this.renderer.clear()
  }
}
class CanvasView {
  constructor(canvas) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')
    this.local = [0, 0, 0, 0]
  }
  select(mode, stats, options) {
    this.mode = mode
    this.terrain = options.terrain
    this.shift = options.shift
    this.valley = seasonal(mode) && this.canvas.id === 'air' ? new CanvasValley() : null
    this.atlas = mode === 'leaf' ? herbarium() : null
    this.ice = mode === 'snow' ? crystals() : null
    this.paper = mode === 'rain' ? options.paper : null
  }
  resize(w, h, dpr) {
    if (this.canvas.width !== Math.max(1, Math.round(w * dpr)))
      this.canvas.width = Math.max(1, Math.round(w * dpr))
    if (this.canvas.height !== Math.max(1, Math.round(h * dpr)))
      this.canvas.height = Math.max(1, Math.round(h * dpr))
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    this.w = w
    this.h = h
  }
  lighting(stats) {
    this.stats = stats
    this.probe = lightProbe(stats)
    this.palette = new Map()
  }
  clear() {
    this.ctx.clearRect(0, 0, this.w, this.h)
  }
  draw(batch, fade, mx, my, crop, cards, time = 0) {
    if (!this.overlay) this.clear()
    if (this.valley) return this.valley.draw(this, fade, crop, time)
    const g = this.ctx,
      s = this.stats
    // Bound the fallback palette to thirteen solar levels per sample cell.
    const solarBin = this.probe.enhanced ? Math.round((this.clouds?.solar ?? 1) * 12) : 12
    const solar = solarBin / 12
    for (const p of batch) {
      if (p.receiver) {
        drawReceiver(this, p, crop, fade, cell)
        continue
      }
      const r = (p.drawSize ?? p.size) * 0.5,
        k = p.kind
      if (r <= 0 || p.opacity < 0.01) continue
      const par = p.hold || p.fixed ? 0 : 1 - p.depth
      const u = ((p.x + mx * 11 * par) / this.w - 0.5) / crop.z + 0.5 - crop.x
      const v = ((p.y + my * 11 * par) / this.h - 0.5) / crop.z + 0.5 - crop.y
      const probe = this.probe
      const local = localLight(probe, u, v, this.local)
      const light = Math.sqrt(0.2126 * local[0] + 0.7152 * local[1] + 0.0722 * local[2])
      const key = 21 * 15 * solarBin + Math.floor(clamp(u) * 20) + 21 * Math.floor(clamp(v) * 14)
      let tint = this.palette.get(key)
      if (!tint) {
        tint = surfaceRGB(probe, local, [0.94, 0.98, 1], this.shadeAmount, 0.8, solar).join(',')
        this.palette.set(key, tint)
      }
      g.save()
      if (p.clip) {
        const c = p.clip
        g.beginPath()
        if (g.roundRect) g.roundRect(c.x, c.y, c.w, c.w, c.w * GLASS_RADIUS)
        else g.rect(c.x, c.y, c.w, c.w)
        g.clip()
      }
      g.translate(p.x + mx * 11 * par, p.y + my * 11 * par)
      g.rotate(p.angle)
      g.scale(1, p.drawAspect ?? p.aspect)
      g.globalAlpha = clamp(p.opacity * fade * (p.coverage ?? 1) * (p.visibility ?? 1))
      if (this.clouds?.bytes && k !== 3 && k !== 8)
        g.globalAlpha *= 1 - (probe.enhanced ? 0.46 : 1) * this.clouds.at(p.x / this.w, p.y / this.h)
      if (k === 2) {
        if (this.atlas.ready) {
          const brightness = clamp(
            (0.4 + probe.exposure * 0.37 + light * 0.4) *
              (1 - 0.25 * probe.key * (1 - solar)) *
              (1 - this.shadeAmount * 0.48),
            0.26,
            1.12,
          )
          const k = Math.abs(Math.cos(p.roll))
          const mip = clamp(Math.round(Math.log2(cell / (Math.max(1, r) * 2))), 0, 4)
          const span = cell >> mip
          if (p.hold) {
            g.save()
            g.rotate(-p.angle)
            g.translate(0, p.hold.card.y - p.y)
            g.fillStyle = 'rgba(15,9,6,.46)'
            g.filter = 'blur(2px)'
            g.beginPath()
            g.ellipse(0, 1, 0.55 * r, 0.087 * r, 0, 0, Math.PI * 2)
            g.fill()
            g.restore()
          }
          g.scale(0.16 + 0.84 * k, Math.max(0.37, Math.abs(Math.cos(p.pitch))))
          g.filter =
            'brightness(' + brightness + ') saturate(.71) blur(' + Math.round(p.blur * 0.89) + 'px)'
          g.drawImage(
            this.atlas.mips[mip],
            (p.index % 4) * span,
            Math.floor(p.index / 4) * span,
            span,
            span,
            -r,
            -r,
            2 * r,
            2 * r,
          )
        }
      } else if (k === 0 && r >= 3 && p.blur < 0.46) {
        const n = Math.floor(p.seed * 8)
        g.drawImage(this.ice, (n % 4) * 128, Math.floor(n / 4) * 128, 128, 128, -r, -r, r * 2, r * 2)
      } else if (k === 5 || k === 9) {
        if (k === 9) traceBridge(g, p, r)
        else {
          g.beginPath()
          g.ellipse(0, 0, r, r * 0.97, 0, 0, 2 * Math.PI)
        }
        g.clip()
        if (this.paper && s?.sourceRect && r > 1.1) {
          const [x, y, w, h] = s.sourceRect
          const side = 0.55 * Math.min(w, h)
          g.save()
          g.scale(-1, -1)
          g.globalAlpha *= 0.76 * (1 - this.shadeAmount * 0.65)
          g.drawImage(
            this.paper,
            x + w * u - side / 2,
            y + h * v - side / 2,
            side,
            side,
            -r,
            -r,
            2 * r,
            2 * r,
          )
          g.restore()
        }
        const extent = k === 9 ? r * Math.max(p.ar, p.br) : r
        const cap = g.createLinearGradient(0, -extent, 0, extent)
        cap.addColorStop(0, '#101621dc')
        cap.addColorStop(0.45, '#18213546')
        cap.addColorStop(0.86, 'rgba(' + tint + ',.61)')
        cap.addColorStop(1, '#142234bd')
        g.fillStyle = cap
        g.fill()
        g.fillStyle = probe.enhanced
          ? 'rgba(' + tint + ',' + (0.42 + 0.43 * solar * probe.confidence) + ')'
          : '#ffffffd9'
        if (probe.enhanced)
          g.translate((probe.direction[0] - u) * r * 0.4, (probe.direction[1] - v) * r * 0.24)
        g.beginPath()
        if (k === 9) {
          for (const [x, radius] of [
            [p.ax, p.ar],
            [p.bx, p.br],
          ]) {
            const s = r * radius
            g.moveTo(x * r - s * 0.14, -s * 0.54)
            g.ellipse(x * r - s * 0.32, -s * 0.54, s * 0.19, s * 0.11, -0.38, 0, 6.29)
          }
        } else g.ellipse(-r * 0.32, -r * 0.54, r * 0.19, r * 0.11, -0.38, 0, 6.29)
        g.fill()
      } else if (k === 7 || k === 1) {
        const band = g.createLinearGradient(-r, 0, r, 0)
        band.addColorStop(0, 'transparent')
        band.addColorStop(0.5, k === 1 ? 'rgba(' + tint + ',.62)' : '#93afc154')
        band.addColorStop(1, 'transparent')
        g.fillStyle = band
        g.fillRect(-r, -r, 2 * r, 2 * r)
      } else {
        g.fillStyle = 'rgb(' + tint + ')'
        if (k === 3 || k === 4 || k === 8 || p.blur > 0.29) {
          const grad = g.createRadialGradient(0, 0, 0, 0, 0, r)
          grad.addColorStop(0, k === 8 ? '#ffe7a680' : k === 3 ? '#ffffcf' : 'rgb(' + tint + ')')
          grad.addColorStop(
            0.21,
            k === 3 || k === 8
              ? p.seed > 0.5
                ? '#ffc75875'
                : '#d3fa8375'
              : k === 4
                ? 'rgba(' + tint + ',.64)'
                : 'rgba(' + tint + ',.79)',
          )
          grad.addColorStop(1, 'transparent')
          g.fillStyle = grad
        }
        g.beginPath()
        g.arc(0, 0, r, 0, 6.29)
        g.fill()
      }
      g.restore()
    }
  }
}
export class Compositor {
  constructor($, previous) {
    this.$ = $

    this.layers = [$('air'), $('nearAir')]
    // Both simulations draw into the original pair of contexts. Only the
    // first pass clears. The outgoing simulation owns no renderer lifetime.
    if (previous) {
      this.views = previous.views.map((v) =>
        v.renderer ? new View(v.canvas, null, v.renderer) : new CanvasView(v.canvas),
      )
      previous.retiring = true
      return
    }
    try {
      const gls = this.layers.map((canvas) =>
        canvas.getContext('webgl2', {
          alpha: true,
          antialias: false,
          depth: false,
          powerPreference: 'low-power',
        }),
      )
      if (!gls.every(Boolean)) throw Error('WebGL2 unavailable')
      this.views = this.layers.map((canvas, i) => new View(canvas, gls[i]))
      $('engine').textContent = 'Three.js · WebGL 2'
    } catch {
      this.fallback()
    }
  }
  retire() {
    for (const v of this.views) this.disposeView(v)
  }
  disposeView(v) {
    if (!v.renderer) return
    v.geometry?.dispose()
    for (const m of v.materials.values()) m.dispose()
    for (const mesh of [v.valley, v.sun]) {
      if (!mesh) continue
      mesh.geometry.dispose()
      mesh.material.uniforms.vaporMap?.value?.dispose()
      mesh.material.dispose()
    }
    for (const key of ['lens', 'photo', 'leaves', 'ice', 'scatter', 'depthField', 'cloudField'])
      v.uniforms[key].value?.dispose()
  }
  atmosphere(sky, clouds, overlay) {
    for (const v of this.views) {
      v.sky = sky
      v.clouds = clouds
      v.overlay = overlay && (v.canvas.id !== 'nearAir' || this.underFront)
    }
  }
  fallback() {
    if (this.views) this.retire()
    for (const v of this.views || []) v.renderer?.dispose()
    this.layers = this.layers.map((old) => {
      const layer = old.cloneNode(false)
      old.replaceWith(layer)
      return layer
    })
    this.views = this.layers.map((c) => new CanvasView(c))
    this.$('engine').textContent = t('Canvas 2D 兼容模式')
  }
  // Retain the context for reuse. Dispose resources owned by this view
  // only. During a blend the outgoing pass still owns the shared canvas.
  park(i, shared = false) {
    let v = this.views[i]
    if (!v.parked) {
      if (v.renderer) {
        this.disposeView(v)
        v.renderer.renderLists.dispose()
        v = new View(v.canvas, null, v.renderer)
      } else v = new CanvasView(v.canvas)
      v.parked = true
      this.views[i] = v
    }
    if (shared || (v.canvas.width === 1 && v.canvas.height === 1)) return
    if (v.renderer) v.renderer.setSize(1, 1, false)
    else v.canvas.width = v.canvas.height = 1
  }
  resolution(level, underFront = false) {
    if (!this.config) return
    const [w, h, q, mode] = this.config
    this.underFront = underFront
    this.level = level
    const ratios = pixelRatios(w, h, q, devicePixelRatio, level)
    for (let i = 0; i < 2; i++) {
      if (i === 1 && seasonal(mode)) {
        this.park(i, underFront)
        continue
      }
      const v = this.views[i]
      const key = [w, h, ratios[i], mode === 'leaf'].join()
      if (v.layout !== key) {
        v.resize(w, h, ratios[i], mode === 'leaf')
        v.layout = key
      }
      v.parked = false
    }
  }
  configure(w, h, q, mode, stats, options = {}) {
    this.config = [w, h, q, mode, stats, options]
    this.resolution(options.level ?? 0, options.underFront)
    const shafts = mode === 'air' && q > 0 && stats?.sun && this.views[0].renderer
    if (!shafts) this.field = null
    else if (!this.field || stats !== this.stats) this.field = scatterMap(stats)
    for (const v of this.views) {
      if (v.parked) continue
      if (v.shadeAmount !== options.shade / 100) v.palette?.clear()
      v.shadeAmount = (options.shade || 0) / 100
      v.select(mode, stats, options, q, this.field)
      if (stats !== v.stats || !v.probe) v.lighting(stats)
    }
    this.stats = stats
  }
  fadeOut(transition) {
    for (const v of this.views) {
      if (v.parked) continue
      const c = v.canvas
      if (v.renderer && this.previous)
        v.draw(this.previous[v === this.views[0] ? 0 : 1], ...this.previousArgs)
      const still = document.createElement('canvas')
      still.width = Math.min(c.width, 1200)
      still.height = Math.round((still.width * c.height) / c.width)
      still.getContext('2d').drawImage(c, 0, 0, still.width, still.height)
      still.className = 'outgoing'
      c.before(still)
      if (transition) {
        follow(transition, still, [{ opacity: 1 }, { opacity: 0 }], true)
        continue
      }
      const fade = still.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 380, fill: 'forwards' })
      fade.onfinish = fade.oncancel = () => still.remove()
    }
  }
  clear(keepFade = false) {
    if (!keepFade) for (const old of document.querySelectorAll('canvas.outgoing')) old.remove()
    if (!this.config) return
    this.park(0)
    this.park(1)
    this.stats = this.field = null
    this.config = null
    this.previous = this.previousArgs = null
  }
  draw(batches, ...args) {
    this.previous = batches
    this.previousArgs = args
    try {
      for (let i = 0; i < 2; i++) {
        const view = this.views[i]
        if (!view.parked) view.draw(batches[i], ...args)
      }
    } catch (e) {
      if (this.retiring || !this.views[0].renderer) throw e
      this.fallback()
      this.config[5] = { ...this.config[5], level: this.level, underFront: false }
      this.configure(...this.config)
      this.draw(batches, ...args)
    }
  }
}
