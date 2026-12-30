import { t } from '../i18n.js'
import { durations, paintTurn, hinge } from './flip.js'
const englishDate = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
export function initClock({ $, clock, tiles, cfg, reduce, onMotionChange, onFlip }) {
  const pageTitle = document.title
  let timer,
    deadline = 0
  const pad = (n) => String(n).padStart(2, '0')
  function createTile() {
    const tile = document.createElement('div')
    tile.className = 'tile'
    tile.setAttribute('aria-hidden', 'true')
    tile.innerHTML = '<div class="half top"></div><div class="half bottom"></div>'
    clock.append(tile)
    return { el: tile, upper: tile.children[0], lower: tile.children[1], value: '', finish: null }
  }
  function face(value) {
    const digits = value.slice(0, 2).trim(),
      period = value.slice(2)
    const numbers = Array.from(digits, (d, i) => {
      let x = digits.length === 1 ? 75.4 : 17.3 + i * 117.6
      if (d === '1') x += 9
      if (period && digits.length === 2 && i === 0) x += 6
      return '<use href="#d' + d + '" x="' + x + '"/>'
    }).join('')
    const label = period
      ? '<g transform="translate(20 239)"><use href="#' +
        period.toLowerCase() +
        '"/><use x="17" href="#m"/></g>'
      : ''
    return (
      '<svg class="face" viewBox="0 0 300 300" fill-rule="evenodd"><g transform="translate(0 34.5) scale(1.133 1.155)">' +
      numbers +
      '</g>' +
      label +
      '</svg>'
    )
  }
  // A single clock drives the flap, the occlusion boundary and reflected light.
  function change(t, value, motion, replay = false, started = performance.now()) {
    if (t.value === value && !replay) {
      if (!motion) t.finish?.()
      return
    }
    t.finish?.()
    const next = face(value),
      prev = motion && t.value ? face(t.value) : ''
    t.value = value
    t.upper.innerHTML = next
    if (!motion || !prev) {
      t.lower.innerHTML = next
      return
    }
    const leaf = document.createElement('div')
    leaf.className = 'half top leaf'
    leaf.innerHTML = prev
    t.el.classList.add('turning')
    t.el.append(leaf)
    let handle = 0,
      back = false
    const duration = durations[cfg.tempo] || durations[1]
    const idx = tiles.indexOf(t)
    const weight = replay ? 1 : idx === 2 ? 0.15 : idx === 0 || new Date().getMinutes() === 0 ? 1.4 : 1
    onFlip(idx, started, duration, weight)
    function done() {
      if (t.finish !== done) return
      cancelAnimationFrame(handle)
      leaf.remove()
      t.el.classList.remove('turning')
      t.lower.innerHTML = next
      for (const half of [t.upper, t.lower]) {
        half.style.clipPath = ''
        half.style.removeProperty('--boundary')
        half.style.removeProperty('--cast')
      }
      t.finish = null
    }
    function draw(now) {
      if (t.finish !== done) return
      const p = Math.max(0, (now - started) / duration)
      if (p >= 1 || document.hidden || reduce.matches) {
        done()
        return
      }
      const pose = hinge(p)
      if (pose.back !== back) {
        back = pose.back
        leaf.className = 'half bottom leaf'
        leaf.innerHTML = next
      }
      paintTurn(t, leaf, pose)
      handle = requestAnimationFrame(draw)
    }
    t.finish = done
    draw(started)
  }
  function replayFlip() {
    if (!cfg.clockVisible || reduce.matches || document.hidden) return
    // Keep the actual time visible during a manual demonstration.
    const started = performance.now()
    for (const t of tiles) change(t, t.value, true, true, started)
  }
  function tick(animate = true) {
    clearTimeout(timer)
    onMotionChange()
    if (!cfg.clockVisible) {
      for (const tile of tiles) tile.finish?.()
      document.title = t(pageTitle)
      return
    }
    const now = new Date(),
      h = now.getHours(),
      m = pad(now.getMinutes()),
      s = pad(now.getSeconds())
    const hour = cfg.h24 ? pad(h) : String(h % 12 || 12).padStart(2, ' ') + (h < 12 ? 'AM' : 'PM')
    const values = [hour, m]
    if (cfg.seconds) values.push(s)
    const motion = animate && !reduce.matches && !document.hidden && Math.abs(+now - deadline) < 700
    // Always aim at the next wall-clock boundary. A late wake snaps to current time.
    const interval = cfg.seconds ? 1000 : 60000
    deadline = +now - (+now % interval) + interval
    const started = performance.now()
    values.forEach((v, i) => change(tiles[i], v, motion, false, started))
    const label =
      [hour.slice(0, 2).trim(), m, ...(cfg.seconds ? [s] : [])].join(':') +
      (cfg.h24 ? '' : ' ' + hour.slice(2))
    if (clock.getAttribute('aria-label') !== label) {
      clock.setAttribute('aria-label', label)
    }
    const title = label + t(' · 折时')
    if (document.title !== title) document.title = title
    if (cfg.date) {
      const text =
        document.documentElement.lang === 'en'
          ? englishDate.format(now)
          : now.getMonth() + 1 + ' 月 ' + now.getDate() + ' 日　星期' + '日一二三四五六'[now.getDay()]
      if ($('calendar').textContent !== text) $('calendar').textContent = text
    }
    if (!document.hidden) timer = setTimeout(tick, Math.max(0, deadline + 8 - Date.now()))
  }
  const tempoButtons = ['swift', 'normal', 'slow']
  function syncTempo() {
    if (![0, 1, 2].includes(cfg.tempo)) cfg.tempo = 1
    tempoButtons.forEach((id, i) => {
      $(id).disabled = reduce.matches
      $(id).setAttribute('aria-pressed', String(cfg.tempo === i))
    })
    $('replay').disabled = !cfg.clockVisible || reduce.matches
    $('speedHint').textContent = reduce.matches
      ? t('系统已开启减少动态效果')
      : durations[cfg.tempo] + t(' 毫秒')
  }
  return { tick, replayFlip, syncTempo, tempoButtons, createTile }
}
