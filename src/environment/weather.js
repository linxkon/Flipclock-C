import { t } from '../i18n.js'
import { projectReceivers } from './receivers.js'
import { seasonal } from '../climate/valley.js'
import { sampleDepth } from '../depth/project.js'
import { progress, follow } from '../scenes/transition.js'
import { insetAt } from './plate.js'
import { cameraCrop, cameraAperture, focusParticle } from './optics.js'
import { lightProbe } from './lighting.js'
import { seedAutumn, resizeLeaf } from '../weather/autumn.js'
import { Wind, clamp, rand } from './wind.js'
import { Compositor } from './renderer.js'
import { Snow } from '../weather/snow.js'
import { Rain } from '../weather/rain.js'
import { WindowRain } from '../weather/windowRain.js'
import { flock, reflectFire } from '../weather/fireflies.js'
import { types, rescaleParticle, spawn, animateParticle, lift } from '../weather/particles.js'

export class Weather {
  cards = []
  back = []
  front = []
  beadPool = []
  receiverPool = []
  particles = []
  debris = []
  wind = new Wind()
  time = 0
  weight = 1
  mode = ''
  constructor($, tiles) {
    this.$ = $
    this.tiles = tiles
  }
  configure(mode, q, stats, paper, live, strength, options) {
    const w = innerWidth,
      h = innerHeight
    const reset = mode !== this.mode || this.paper !== paper
    if (reset) {
      this.transition = this.paper !== paper ? options.transition : null
      if (this.mode && (this.transition || (q && live)) && w === this.w && h === this.h)
        try {
          this.renderer.fadeOut(this.transition)
          if (this.transition)
            for (const { el } of this.cards) {
              const source = el.querySelector('.shelf')
              if (!source) continue
              const old = source.cloneNode(false)
              old.className = 'shelfCopy'
              old.getContext('2d').drawImage(source, 0, 0)
              el.append(old)
              follow(this.transition, old, [{ opacity: 1 }, { opacity: 0 }], true)
            }
        } catch {}
      this.clearCards()
      this.wind = new Wind()
      this.particles = []
      this.debris = []
      this.time = 0
      this.fogTime = 0
      this.nextFlock = 0
      if (mode !== 'rain') this.beadPool.length = 0
      this.front.length = this.back.length = 0
      this.pane = mode === 'rain' ? new WindowRain() : null
      this.receiverPool.length = 0
    } else if (w !== this.w || h !== this.h) {
      const sizeRatio =
        clamp(Math.sqrt((w * h) / 1e6), 0.74, 1.44) /
        clamp(Math.sqrt((this.w * this.h) / 1e6), 0.74, 1.44)
      for (const p of this.particles) {
        if (mode === 'leaf') resizeLeaf(p, w, h)
        else {
          p.size *= sizeRatio
          p.speed *= sizeRatio
        }
        p.x *= w / this.w
        p.y *= h / this.h
        p.homeX *= w / this.w
        p.homeY *= h / this.h
      }
    }
    this.w = w
    this.h = h
    this.mode = mode
    this.strength = strength
    this.scale = clamp((options.particleSize ?? 100) / 100, 0.5, 2)
    this.pane?.configure(w, h, q, strength, this.scale)
    this.terrain = options.terrain
    this.shift = options.shift
    this.stats = stats
    this.aperture = cameraAperture(w, h)
    this.margin = options.margin || 1
    this.shade = (options.shade || 0) / 100
    this.paper = paper
    if (!live) this.wind = new Wind()
    if (!mode) {
      this.renderer?.clear(!!options.transition && !!this.transition)
      this.transition = null
      this.$('engine').textContent = ''
      return
    }
    this.renderer ??= new Compositor(this.$)
    this.$('engine').textContent = this.renderer.views[0].renderer
      ? 'Three.js · WebGL 2'
      : t('Canvas 2D 兼容模式')
    this.renderer.configure(w, h, q, mode, stats, { ...options, paper })
    if (seasonal(mode)) return
    const count = clamp(
      Math.round(
        types[mode].density *
          clamp(((w * h) / 1e6) ** 0.64, 0.59, 2.15) *
          [0.66, 1, 1.26][q] *
          (0.23 + strength * 0.013),
      ),
      6,
      1860,
    )
    while (this.particles.length < count) this.particles.push(spawn(mode, w, h, true))
    this.particles.length = count
    for (const p of this.particles) rescaleParticle(p, this.scale)
  }
  clearCards() {
    for (const c of this.cards) {
      c.snow?.dispose()
      c.el.style.removeProperty('--glow')
    }
    this.cards = []
  }
  measure(plates, dt, rects) {
    const tiles = this.tiles
    if (!plates) {
      if (this.cards.length) this.clearCards()
      return
    }
    if (this.cards.length > tiles.length)
      for (const c of this.cards.splice(tiles.length)) c.snow?.dispose()
    for (let i = 0; i < tiles.length; i++) {
      const el = tiles[i].el,
        rect = rects?.[i] ?? el.getBoundingClientRect()
      const c = (this.cards[i] ??= {
        el,
        snow: this.mode === 'snow' ? new Snow() : null,
        rain: this.mode === 'rain' ? new Rain() : null,
        glow: 0,
      })
      if (c.rain) c.rain.scale = this.scale
      c.x = rect.left
      c.y = rect.top
      c.w = rect.width
      c.glow *= Math.pow(0.84, 30 * dt)
    }
  }
  release() {
    this.outgoing?.release()
    this.wind.last = null
  }
  pointer(e) {
    this.outgoing?.pointer(e)
    if (seasonal(this.mode)) return
    this.wind.pointer(e.clientX, e.clientY, performance.now(), e.pointerId)
  }
  flip(...args) {
    this.outgoing?.flip(...args)
    if (seasonal(this.mode)) return
    this.wind.flip(...args)
  }
  fragment(x, y, kind, u, v, size, life) {
    if (this.debris.length >= 300) return
    this.debris.push({
      x,
      y,
      kind,
      u,
      v,
      size: size * this.scale,
      life,
      ttl: life,
      depth: 1.15,
      aspect: 1,
      blur: 0.08,
      angle: 0,
      roll: 0,
      seed: Math.random(),
      opacity: 0.9,
      fixed: true,
    })
  }
  powder = (x, y, dir) => {
    for (let i = 0; i < 2; i++)
      this.fragment(
        x,
        y,
        6,
        Math.sign(dir) * rand(22, 130) + rand(-28, 28),
        rand(-144, -32),
        rand(1.65, 5.6),
        rand(0.42, 1.12),
      )
  }
  splash(x, y) {
    for (let i = 0; i < 3; i++)
      this.fragment(x, y, 5, rand(-86, 86), rand(-104, -28), rand(1.3, 3.6), rand(0.21, 0.54))
  }
  fall = (x, y, d) => this.fragment(x, y, 5, rand(-12, 12), d.speed, d.r * 1.85, rand(0.55, 1.16))
  bead = (
    x,
    y,
    r,
    aspect,
    seed = 0,
    kind = 5,
    opacity = 1,
    angle = 0,
    ax = 0,
    bx = 0,
    ar = 0,
    br = 0,
    neck = 0,
  ) => {
    const p = (this.beadPool[this.beadCount++] ??= { roll: 0, blur: 0, fixed: true })
    p.x = x
    p.y = y
    p.kind = kind
    p.ax = ax
    p.bx = bx
    p.ar = ar
    p.br = br
    p.neck = neck
    p.size = r * 2
    p.opacity = opacity
    p.depth = kind === 7 ? 0.88 : 1
    p.aspect = aspect
    p.angle = angle
    p.seed = seed
    this.front.push(p)
  }
  impact = (c, power) => {
    if (c.snow) {
      const k = power < 0.3 ? 1 : 3
      for (let i = 0; i < k; i++)
        c.snow.shed(
          c,
          (i + rand(0.22, 0.78)) / k,
          power < 0.3 ? 0.055 : rand(0.105, 0.22),
          Math.min(1, 0.95 * power),
          this.powder,
        )
    }
    if (c.rain) {
      this.pane?.shake(c, power)
      c.rain.shake(power)
      if (power > 0.3) for (let j = 0; j < 3; j++) this.splash(c.x + c.w * rand(0.12, 0.88), c.y)
    }
    for (const p of this.particles) {
      if (p.hold?.card === c && power > 0.3) lift(p, power, p.hold.u < 0.5 ? -1 : 1)
      if (
        this.mode === 'fire' &&
        Math.hypot(p.x - c.x - c.w / 2, p.y - c.y) < c.w * 0.69 &&
        p.layer > 0
      ) {
        p.u += Math.sign(p.x - c.x - c.w / 2) * 140 * power
        p.v -= rand(65, 185) * power
      }
    }
  }
  sweep = (s) => {
    this.pane?.sweep(s)
    for (const c of this.cards) {
      const u = (s.x - c.x) / c.w
      if (u < -0.06 || u > 1.06 || Math.abs(s.y - c.y) > clamp(0.07 * c.w, 16, 34)) continue
      c.snow?.shed(c, u, clamp(33 / c.w, 0.06, 0.35), 0.9, this.powder)
      c.rain?.shake(0.48, u, clamp(37 / c.w, 0.08, 0.4))
      for (const p of this.particles)
        if (p.hold?.card === c && Math.abs(u - p.hold.u) < 0.14) lift(p, 1, Math.sign(s.u) || 1)
    }
  }
  frame(dt, t, scene, plates, mx, my, zoom, rects) {
    this.measure(plates, dt, rects)
    this.renderer.atmosphere(this.sky, this.clouds, !!this.outgoing)
    const crop = cameraCrop(this.w, this.h, this.stats, this.margin, mx, my, zoom)
    if (seasonal(this.mode)) {
      this.time += dt
      // All vapor offsets are integral repeats after 1000 seconds.
      this.fogTime = (this.fogTime + dt * (this.sky?.streamSpeed ?? 1)) % 1000
      const mix = this.transition ? progress(this.transition) : clamp(this.time * 1.8)
      if (mix === 1) this.transition = null
      this.renderer.draw(
        [this.back, this.front],
        this.weight * mix * clamp(this.strength / 100),
        mx,
        my,
        crop,
        this.cards,
        this.fogTime,
      )
      return
    }
    if (!scene.gust) this.wind.flips.length = 0
    if (scene.touchWind === false) this.wind.strokes.length = 0
    this.wind.advance(t, this.cards, this.sweep, this.impact)
    if (this.mode === 'leaf' && !this.time) {
      const starters = this.particles.slice(0, 3)
      for (const p of starters) rescaleParticle(p, 1)
      seedAutumn(this)
      for (const p of starters) rescaleParticle(p, this.scale)
    }
    if (this.mode === 'fire' && this.time >= this.nextFlock) {
      flock(this.particles)
      this.nextFlock = this.time + 0.16
    }
    const { back, front } = this
    back.length = front.length = this.beadCount = 0
    // Substep at low weather FPS, independently of the DOM flap animation.
    const steps = Math.max(1, Math.ceil(dt * 50)),
      step = dt / steps
    for (let n = 0; n < steps; n++) {
      this.time += step
      this.breeze =
        this.sky?.breeze(this.time) ??
        9 + 15 * Math.sin(this.time * 0.39) + 6 * Math.sin(this.time * 0.71)
      for (let i = 0; i < this.particles.length; i++) {
        const p = this.particles[i]
        if (!animateParticle(this, p, step))
          this.particles[i] = rescaleParticle(spawn(this.mode, this.w, this.h), this.scale)
      }
    }
    if (this.pane) {
      const paneSteps = Math.max(1, Math.ceil(dt / 0.034))
      for (let i = 0; i < paneSteps; i++) this.pane.step(dt / paneSteps, this.sky?.rain)
      this.pane.draw(this.bead, this.cards)
    }
    for (const p of this.particles) {
      focusParticle(p, this.aperture)
      // Glass contacts and the Canvas fallback use the particle centre.
      // The WebGL back layer additionally resolves partial silhouettes per pixel.
      p.visibility = 1
      if (this.terrain && !p.front && !p.hold && !p.fixed && p.depth < 0.94) {
        const par = 11 * (1 - p.depth)
        const u = ((p.x + mx * par) / this.w - 0.5) / crop.z + 0.5 - crop.x
        const v = ((p.y + my * par) / this.h - 0.5) / crop.z + 0.5 - crop.y
        p.visibility = sampleDepth(this.terrain, u, v, p.depth, this.shift)
      }
      if (this.mode === 'fire') for (const c of this.cards) reflectFire(p, c, front)
      if (p.front && !p.hold)
        for (const c of this.cards) {
          if (p.x > c.x && p.x < c.x + c.w && p.y > c.y && p.y < c.y + c.w) {
            const edge = insetAt(c, p.x, p.y)
            if (edge < 0) continue
            if (this.mode !== 'leaf')
              p.opacity *= 1 - 0.36 * clamp(edge / Math.max(6, p.drawSize * 0.57))
            else {
              p.opacity *=
                1 - clamp(edge / (p.size * 0.65)) * clamp((p.size / c.w - 0.29) * 0.48, 0.012, 0.31)
            }
            break
          }
        }
      ;(p.front ? front : back).push(p)
    }
    for (const c of this.cards) {
      if (c.snow) {
        c.snow.step(dt, c, this.powder)
        c.snow.paint(c, lightProbe(this.stats), crop, this.shade, this.clouds)
        c.snow.canvas.style.opacity = String(this.weight)
      }
      c.rain?.step(dt, c, this.bead, this.fall)
      if (c.glow > 0.005) {
        if (!this.renderer.views[0].renderer) c.el.style.setProperty('--glow', c.glow.toFixed(2))
      } else if (c.glow) {
        c.glow = 0
        c.el.style.removeProperty('--glow')
      }
    }
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const p = this.debris[i]
      p.life -= dt
      if (p.life <= 0) {
        this.debris.splice(i, 1)
        continue
      }
      p.v += dt * (p.kind === 5 ? 557 : 264)
      p.u *= Math.exp(-dt * 1.35)
      p.y += dt * p.v
      p.x += dt * p.u
      p.opacity = clamp((p.life / p.ttl) * 1.6)
      if (p.kind === 5) p.aspect = 1 + Math.abs(p.v) * 0.002
      front.push(p)
    }
    const blend = progress(this.transition)
    if (this.time > 0.42 && blend === 1) this.transition = null
    const depthSort = (a, b) => a.depth - b.depth
    back.sort(depthSort)
    if (this.terrain && (this.mode === 'leaf' || this.mode === 'fire')) {
      const n = projectReceivers(
        this.receiverPool,
        this.particles,
        this.terrain,
        lightProbe(this.stats),
        crop,
        this.w,
        this.h,
        mx,
        my,
        this.shift,
      )
      // Under the particles, behind the clock. Keep the original depth ordering.
      if (n) {
        back.length += n
        back.copyWithin(n, 0, back.length - n)
        for (let i = 0; i < n; i++) back[i] = this.receiverPool[i]
      }
    }
    this.renderer.draw(
      [back, front.sort(depthSort)],
      this.weight *
        (this.transition ? progress(this.transition) : clamp(this.time * 2.45)) *
        (this.mode === 'leaf'
          ? clamp(this.strength / 24)
          : clamp(this.strength / 20) * clamp(0.24 + this.strength * 0.011)),
      mx,
      my,
      crop,
      this.cards,
    )
  }
}
