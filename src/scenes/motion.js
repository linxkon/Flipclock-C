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
  options,
}) {
  const relief = new Relief()
  let terrain, tier, margin
  const weather = new Weather($, tiles)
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
      return
    }
    if (Math.abs(aimX - mouseX) + Math.abs(aimY - mouseY) > 0.001) {
      const f = 1 - Math.exp(-dt * 4.5)
      mouseX += (aimX - mouseX) * f
      mouseY += (aimY - mouseY) * f
      moveCamera()
    }
    const zoom = zoomAnim?.effect?.getComputedTiming()?.progress || 0
    weather.frame(dt, t, currentScene(), cfg.plates, mouseX, mouseY, zoom)
    glass.paint(weather, mouseX, mouseY, zoom)
  })
  function syncMotion() {
    const { mode, quality, stats } = options()
    const s = currentScene(),
      enabled = g.hasPhoto && mode !== 'still' && !reduce.matches && s.strength > 0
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

    field = enabled ? mode : ''
    weather.configure(field, quality, stats, g.paper, live, s.strength, {
      transition: g.transition,
      terrain,
      shift: relief.shift,
      particleSize: s.particleSize,
      shade: cfg.shade,
      margin,
    })
    glass.configure(
      g.hasPhoto && cfg.plates
        ? {
            wipe: s.wipe,
            mode: field,
            cover: field === 'fog' ? s.dew : s.frostCover,
            transition: g.transition,
            paper: g.paper,
            stats,
            quality,
            live,
            interactive: !reduce.matches && !panel.open && !options().positioning,
            shade: cfg.shade,
            blur: cfg.blur,
            strength: s.strength,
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
    refreshGlass: glass.invalidate,
    syncMotion,
    flip: (...args) => {
      if (field && currentScene().gust) weather.flip(...args)
    },
  }
}
