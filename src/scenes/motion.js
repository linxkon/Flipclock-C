import { t } from '../i18n.js'
import { weatherParameters } from './weatherSettings.js'
import { FrameBudget } from './budget.js'
import { releaseHerbarium } from '../environment/herbarium.js'
import { Evolution, ease } from '../climate/evolution.js'
import { Clouds } from '../climate/clouds.js'
import { Compositor } from '../environment/renderer.js'
import { lightProbe } from '../environment/lighting.js'
import { cameraCrop } from '../environment/optics.js'
import { progress } from './transition.js'
import { Relief } from '../depth/relief.js'
import { projectDepth } from '../depth/project.js'
import { Glass } from '../environment/glass.js'
import { WeatherCadence } from './cadence.js'
import { Weather } from '../environment/weather.js'
export const mouseCap = matchMedia('(any-hover:hover) and (any-pointer:fine)')
export function makeMotion({
  $,
  g,
  display,
  tiles,
  cfg,
  panel,
  reduce,
  currentScene,
  refreshStage,
  onMotionChange,
  options,
}) {
  const relief = new Relief()
  const budget = new FrameBudget()
  let terrain,
    tier,
    margin,
    rects,
    profile,
    idleTimer,
    frozen = false
  function report() {
    const layer = weather.renderer?.layers[0]
    $('resolutionHint').textContent = !field
      ? t('天气已休眠，切换到动态天气后恢复。')
      : (cfg.adaptive ? t('随负载调整') : t('使用所选画质')) +
        t('，远景 ') +
        layer.width +
        ' × ' +
        layer.height +
        t('。时钟与玻璃保持原画质。')
  }
  let weather = new Weather($, tiles)
  let sky = new Evolution()
  const clouds = new Clouds($('cloudShade'), $('bloom'))
  let elapsed = 0,
    duration = 1,
    filmFade
  function endBlend() {
    if (!weather.outgoing) return
    const old = weather.outgoing
    weather.outgoing = null
    old.clearCards()
    old.renderer.retire()
    weather.weight = 1
    weather.renderer.resolution(budget.level)
    if (weather.mode !== 'leaf') releaseHerbarium()
    budget.pause()
    weather.renderer.atmosphere(sky, clouds, false)
  }
  // One outgoing simulation at most. Both keep moving, including the drops
  // on the window and the snow on the plates. Never start a second clock.
  function beginBlend(automatic) {
    // A second choice before the midpoint should fade from the dominant
    // layer, not suddenly bring a barely visible intermediate preset to 100%.
    if (weather.outgoing && weather.weight < 0.5) {
      const partial = weather
      weather = partial.outgoing
      weather.renderer.retiring = false
      partial.outgoing = null
      partial.clearCards()
      partial.renderer.retire()
      weather.weight = 1
    } else endBlend()
    const old = weather
    weather = new Weather($, tiles)
    weather.renderer = new Compositor($, old.renderer)
    weather.outgoing = old
    weather.weight = 0
    elapsed = 0
    duration = automatic ? 8 : 1.45
    filmFade?.cancel()
    if (glass.film.surface) {
      filmFade = $('clock').animate([{}, {}], { duration: 440, easing: 'ease-in-out' })
      glass.film.depart(filmFade, glass)
    }
  }
  const glass = new Glass($('clock'), display, tiles)
  let field = ''
  let zoomAnim = null,
    zoomPhoto = null,
    zoomTime = 0,
    zoomAnchor = ''
  let mouseX = 0,
    mouseY = 0,
    aimX = 0,
    aimY = 0
  function moveCamera() {
    relief.update(g, terrain, tier, mouseX, mouseY)
    if (!g.paper) return
    g.layer.style.setProperty('--mx', mouseX * 7 + 'px')
    g.layer.style.setProperty('--my', mouseY * 7 + 'px')
  }
  const cadence = new WeatherCadence((dt, t) => {
    if (!field || document.hidden || reduce.matches) {
      cadence.stop()
      if (reduce.matches) onMotionChange()
      return
    }
    const start = performance.now()
    if (Math.abs(aimX - mouseX) + Math.abs(aimY - mouseY) > 0.001) {
      const f = 1 - Math.exp(-dt * 4.5)
      mouseX += (aimX - mouseX) * f
      mouseY += (aimY - mouseY) * f
      moveCamera()
    }
    const zoom = zoomAnim?.effect?.getComputedTiming()?.progress || 0
    const scene = currentScene()
    if (sky.advance(dt, scene) !== field) syncMotion(true)
    const blending = !!weather.outgoing
    if (!blending && budget.level !== weather.renderer.level) {
      weather.renderer.resolution(budget.level)
      report()
    }
    const plates = cfg.clockVisible && cfg.plates
    if (plates && !rects) rects = tiles.map(({ el }) => el.getBoundingClientRect())
    const crop = cameraCrop(innerWidth, innerHeight, weather.stats, margin, mouseX, mouseY, zoom)
    clouds.draw(
      sky,
      lightProbe(weather.stats),
      terrain,
      relief.shift,
      crop,
      innerWidth,
      innerHeight,
      tier,
      weather.strength,
      progress(g.transition),
    )
    if (weather.outgoing) {
      elapsed += dt
      weather.weight = ease(elapsed / duration)
    }
    if (sky.cycle) {
      const rain = weather.outgoing
        ? field === 'rain'
          ? weather.weight
          : 1 - weather.weight
        : Number(field === 'rain')
      $('bloom').style.filter = 'opacity(' + (clouds.solar * (1 - rain)).toFixed(3) + ')'
    }
    if (weather.outgoing) {
      const old = weather.outgoing
      old.weight = 1 - weather.weight
      if (weather.weight >= 1 || old.renderer.layers[0] !== weather.renderer.layers[0]) endBlend()
      else {
        try {
          old.frame(dt, t, scene, plates, mouseX, mouseY, zoom, rects)
        } catch (error) {
          console.warn('Weather transition ended early', error)
          endBlend()
        }
      }
    }
    weather.frame(dt, t, scene, plates, mouseX, mouseY, zoom, rects)
    glass.paint(weather, mouseX, mouseY, zoom)
    if (!blending && !weather.transition) budget.sample(t, performance.now() - start)
  })
  function trim() {
    clearTimeout(idleTimer)
    idleTimer = null
    weather.renderer?.clear()
    clouds.clear()
    glass.hide()
    glass.releaseTextures()
    relief.clear()
    releaseHerbarium()
  }
  function suspend() {
    cadence.stop()
    budget.pause()
    endBlend()
    filmFade?.cancel()
    zoomAnim?.pause()
    glass.cancelPointer()
    glass.film.end()
    glass.hide()
    weather.release()
    if (idleTimer == null && (weather.renderer?.config || glass.options))
      idleTimer = setTimeout(trim, 20000)
  }
  function freeze() {
    frozen = true
    suspend()
    trim()
  }
  function resume() {
    if (!frozen) return
    frozen = false
    if (!document.hidden) syncMotion()
  }
  window.addEventListener('pagehide', freeze)
  window.addEventListener('pageshow', resume)
  document.addEventListener('freeze', freeze)
  document.addEventListener('resume', resume)
  function syncMotion(automatic = false) {
    if (document.hidden || frozen) {
      suspend()
      return
    }
    clearTimeout(idleTimer)
    idleTimer = null
    rects = null
    budget.pause()
    const { mode, quality, stats, look, enhanceGlass } = options()
    const s = currentScene(),
      enabled = g.hasPhoto && mode !== 'still' && !reduce.matches && s.strength !== 0
    const live = enabled && !document.hidden,
      par = enabled && s.parallax && mouseCap.matches
    if (!par || !live) {
      mouseX = mouseY = aimX = aimY = 0
    }
    terrain =
      enabled && cfg.spatial && g.depth?.confidence >= 0.08
        ? projectDepth(g.depth, stats, g.paper)
        : null
    tier = quality
    margin = par ? 1 + (terrain ? 24 : 16) / Math.max(1, Math.min(innerWidth, innerHeight)) : 1
    moveCamera()
    if (g.paper) g.layer.style.setProperty('--margin', margin)
    const duration =
      enabled && s.zoom && quality > 0
        ? Math.min(90000, Math.max(30000, g.prefs.period * g.prefs.unit * 1000))
        : 0
    const anchor = duration ? [g.crop.fx, g.crop.fy].join(',') : ''
    if (zoomPhoto !== g.layer || duration !== zoomTime || anchor !== zoomAnchor) {
      if (zoomPhoto !== g.layer && zoomPhoto?.isConnected) zoomAnim?.pause()
      else zoomAnim?.cancel()
      zoomAnim = null
      zoomPhoto = g.layer
      zoomTime = duration
      zoomAnchor = anchor
      if (duration && g.layer?.animate) {
        // Translate by the exact counter-offset of the zoom around the visible focal point.
        const to = (50 - g.crop.fx) * 0.035 + '% ' + (50 - g.crop.fy) * 0.035 + '%'
        zoomAnim = g.layer.animate(
          [
            { scale: '1', translate: '0% 0%' },
            { scale: '1.035', translate: to },
          ],
          { duration, direction: 'alternate', iterations: Infinity, easing: 'ease-in-out' },
        )
      }
    }
    if (zoomAnim) {
      if (!live) zoomAnim.pause()
      else if (zoomAnim.playState === 'paused') zoomAnim.play()
    }

    const newPhoto = weather.paper !== g.paper
    if (newPhoto) sky = new Evolution()
    const target = sky.select(mode, s)
    const next = enabled ? target : ''
    const compatible =
      !newPhoto &&
      live &&
      field &&
      weather.renderer &&
      weather.w === innerWidth &&
      weather.h === innerHeight &&
      quality === weather.quality &&
      s.evolving !== false
    const key = [quality, innerWidth, innerHeight, devicePixelRatio, cfg.adaptive].join()
    if (!compatible || profile !== key) endBlend()
    if (!enabled || newPhoto || profile !== key) budget.reset(quality, cfg.adaptive)
    profile = key
    if (!enabled || newPhoto || !live) {
      filmFade?.cancel()
      if (!enabled || newPhoto) clouds.clear(newPhoto && g.transition)
    }
    if (compatible && field !== next) beginBlend(automatic === true)
    field = next
    weather.quality = quality
    weather.sky = sky
    weather.clouds = clouds
    if (sky.cycle)
      $('cycleHint').textContent =
        (field === 'rain' ? t('当前为细雨') : t('当前为晴光')) + t('，约每 90 秒循环一次。')
    else $('cycleHint').textContent = t('约每 90 秒循环一次，从所选天气开始。')
    const { strength, particleSize, cover } = weatherParameters(field, s)
    weather.configure(field, quality, stats, g.paper, live, strength, {
      transition: newPhoto ? g.transition : null,
      terrain,
      shift: relief.shift,
      level: budget.level,
      underFront: !!weather.outgoing && !weather.outgoing.renderer.views[1].parked,
      particleSize,
      shade: look.shade * 100,
      margin,
    })
    if (field !== 'leaf' && weather.outgoing?.mode !== 'leaf') releaseHerbarium()
    report()
    glass.configure(
      g.hasPhoto && cfg.clockVisible && cfg.plates
        ? {
            wipe: s.wipe,
            mode: field,
            cover,
            transition: g.transition,
            paper: g.paper,
            stats,
            quality,
            live,
            interactive: !reduce.matches && !panel.open && !options().positioning,
            shade: look.shade * 100,
            vignette: look.vignette,
            enhanceGlass: enabled && enhanceGlass,
            blur: cfg.blur,
            strength,
            margin,
          }
        : null,
    )
    if (live) cadence.start(quality)
    else cadence.stop()
  }

  const illuminate = (e) => {
    if (panel.open || options().positioning || e.target.closest?.('#tools,dialog')) glass.leave()
    else if (e.isPrimary) glass.point(e)
  }
  for (const event of ['pointercancel', 'lostpointercapture', 'pointerup', 'pointerleave'])
    document.addEventListener(event, glass.film.end)
  window.addEventListener('blur', glass.film.end)
  window.addEventListener('blur', glass.leave)
  document.addEventListener('pointercancel', glass.leave)
  document.addEventListener(
    'pointermove',
    (e) => {
      if (g.swiping()) return
      illuminate(e)
      if (!field || panel.open || options().positioning || e.target.closest?.('#tools,dialog')) {
        weather.release()
        glass.film.end()
        return
      }
      if (glass.film.surface) {
        if (!e.buttons) glass.film.end()
        else if (currentScene().wipe) glass.film.pointer(e, tiles, false)
      }
      if (currentScene().touchWind !== false) weather.pointer(e)
      if (
        !field ||
        !mouseCap.matches ||
        !currentScene().parallax ||
        e.pointerType !== 'mouse' ||
        panel.open
      )
        return
      aimX = (e.clientX / innerWidth) * 2 - 1
      aimY = (e.clientY / innerHeight) * 2 - 1
    },
    { passive: true },
  )
  document.documentElement.addEventListener('pointerleave', () => {
    glass.leave()
    weather.release()
    aimX = aimY = 0
  })
  mouseCap.addEventListener?.('change', refreshStage)

  document.addEventListener('pointerdown', (e) => {
    if (g.swiping()) {
      glass.leave()
      glass.film.end()
      weather.release()
      return
    }
    illuminate(e)
    weather.release()
    if (
      glass.film.surface &&
      field &&
      currentScene().wipe &&
      !panel.open &&
      !options().positioning &&
      !e.target.closest?.('#tools,dialog,#positionBar')
    ) {
      glass.film.pointer(e, tiles, true)
    }
    if (
      field &&
      !panel.open &&
      !options().positioning &&
      currentScene().touchWind !== false &&
      !e.target.closest?.('#tools,dialog')
    )
      weather.pointer(e)
  })
  document.addEventListener('pointerup', () => {
    weather.release()
    glass.leave()
  })
  return {
    solar: () => clouds.solar,
    refreshGlass: () => {
      rects = null
      glass.invalidate()
    },
    syncMotion,
    flip: (...args) => {
      if (field && currentScene().gust) weather.flip(...args)
    },
  }
}
