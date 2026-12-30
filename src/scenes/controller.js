import { t } from '../i18n.js'
import { canCycle } from '../climate/evolution.js'
import { seasonal } from '../climate/valley.js'
import { follow } from './transition.js'
import { positionEditor } from './position.js'
import { GLASS_RADIUS } from '../environment/plate.js'
import { lightProbe, displayRGB } from '../environment/lighting.js'
import { backdrop, cardLight } from './compensation.js'
import { analyse, region, withLighting } from './analyze.js'
import { restoreWeather, sliderStrength, weatherDefaults, weatherStrength } from './weatherSettings.js'
import { makeMotion, mouseCap } from './motion.js'
export function initScenes({
  $,
  g,
  clock,
  tiles,
  cfg,
  key,
  display,
  reduce,
  panel,
  show,
  size,
  replayFlip,
  onMotionChange,
  save,
}) {
  const modes = {
    still: [
      '原片',
      '#444752',
      '#dedfe6',
      '<rect x="2" y="4" width="20" height="16" rx="4"/><circle cx="8" cy="9" r="1.6"/><path d="m3 17 5-5 3 3 5-6 6 7"/>',
    ],
    air: [
      '晴光',
      '#564739',
      '#ffdc95',
      '<circle cx="12" cy="12" r="4"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2"/>',
    ],
    rain: [
      '细雨',
      '#344e62',
      '#9bd4ff',
      '<path d="M6 14a4 4 0 0 1-.4-8A6 6 0 0 1 17 7a3.6 3.6 0 1 1 1 7M9 13l-2 5m7-5-3 8m7-4-1 3"/>',
    ],
    snow: [
      '落雪',
      '#3d5364',
      '#d2f2ff',
      '<path d="M12 1v22M2.5 6.5l19 11M2.5 17.5l19-11M9 3l3 3 3-3M9 21l3-3 3 3M3 10l4-1-1-4M18 19l-1-4 4-1M6 19l1-4-4-1M21 10l-4-1 1-4"/>',
    ],
    leaf: [
      '秋叶',
      '#5c4035',
      '#f5b28d',
      '<path d="M5 17C-1 4 15 8 20 2c2 14-5 21-15 15Zm-3 5L16 9M9 15l-.3-4m3 1h4"/>',
    ],
    fire: [
      '流萤',
      '#394d38',
      '#d5ef9b',
      '<path d="M15 3q0 6-5 6 5 0 5 6 0-6 5-6-5 0-5-6ZM6 12q0 4-4 4 4 0 4 5 0-5 4-5-4 0-4-4Z"/><circle cx="18" cy="19" r="1.5"/><circle cx="5" cy="5" r=".8"/>',
    ],
    fog: [
      '晨雾',
      '#49616b',
      '#d2f1ee',
      '<path d="M5 10a7 7 0 0 1 14 0M12 1v1M4 4l1 1m15-1-1 1M2 12h14m3 0h3M4 16h4m3 0h10M2 20h15"/>',
    ],
    frost: [
      '寒霜',
      '#3f5673',
      '#c5e3ff',
      '<path d="M4 20 19 5M6 18l1-9m-1 9 9-1M10 14l1-9m-1 9 9-1M14 10l1-7m-1 7 7-1M3 13l1 7 7 1"/>',
    ],
  }
  const sceneKey = g.albumKey + '.scenes4',
    qualityKey = key + '.quality4'
  let scenes = Object.create(null),
    quality = 1,
    stats,
    mode = 'still',
    sceneTimer
  const samples = new Map()
  const test = globalThis.__flipLightingTest
  const enabled = (name) => !test?.off?.includes(name)
  let look = backdrop(cfg.shade),
    compensate = false
  let previewMap
  let lastPaper
  let frameBox,
    lastLayout = ''
  const limit = (v, max = 1) => Math.min(max, Math.max(0, v))
  try {
    const data = JSON.parse(localStorage.getItem(sceneKey))
    if (data && typeof data === 'object')
      for (const [id, scene] of Object.entries(data))
        if (scene && typeof scene === 'object') scenes[id] = restoreWeather(scene)
    const q = localStorage.getItem(qualityKey)
    if (['0', '1', '2'].includes(q)) quality = Number(q)
  } catch {}
  // Browsing a large album should only store scenes the user has edited.
  function editableScene() {
    const id = g.album[g.active]?.id
    return id ? (scenes[id] ??= { ...weatherDefaults }) : { ...weatherDefaults }
  }
  function currentScene() {
    return scenes[g.album[g.active]?.id] ?? weatherDefaults
  }
  function saveScenes() {
    try {
      localStorage.setItem(sceneKey, JSON.stringify(scenes))
      localStorage.setItem(qualityKey, String(quality))
    } catch {
      show(t('照片设置仅在本次打开期间有效'))
    }
  }
  function queueSample() {
    clearTimeout(sceneTimer)
    sceneTimer = setTimeout(refreshStage, 100)
  }
  function placeClock(pos) {
    if (!cfg.clockVisible) return
    const { W, H, w, h, marginX, marginY } = frameBox
    const x = marginX + pos[0] * Math.max(0, W - w - 2 * marginX),
      y = marginY + pos[1] * Math.max(0, H - h - 2 * marginY)
    display.style.setProperty('--dx', Math.round(x - (W - w) / 2) + 'px')
    display.style.setProperty('--dy', Math.round(y - (H - h) / 2) + 'px')

    // Sample each digit pair independently. Never modify the saved slider.
    if (!g.hasPhoto) {
      for (const { el } of tiles) el.style.color = ''
      return
    }
    const origin = display.getBoundingClientRect()
    for (const { el } of tiles) {
      const r = el.getBoundingClientRect()
      const { light, busy } = region(
        stats,
        (x + r.x - origin.x + r.width * 0.1) / innerWidth,
        (y + r.y - origin.y + r.height * 0.12) / innerHeight,
        (r.width * 0.8) / innerWidth,
        (r.height * 0.76) / innerHeight,
      )
      const { tint, shadow, ink } = cardLight(
        { light, busy },
        look.shade,
        cfg.tint,
        compensate,
        cfg.plates,
        stats?.mean,
      )
      const shade = shadow.toFixed(3)
      const color = 'hsl(0 0% ' + 0.98 * cfg.light * ink + '%)'
      const before = el.style.getPropertyValue('--digitShade')
      if (before && lastPaper !== g.paper && g.transition) {
        follow(g.transition, el, [
          {
            color: el.style.color || getComputedStyle(el).color,
            '--digitShade': before,
            '--tint': el.style.getPropertyValue('--tint'),
          },
          { color, '--digitShade': shade, '--tint': String(tint) },
        ])
      }
      el.style.color = compensate ? color : ''
      el.style.setProperty('--digitShade', shade)
      el.style.setProperty('--tint', tint)
      el.tintBoost = tint - cfg.tint / 100
    }
  }
  function samplePhoto(image, crop, x, y) {
    const key = [image.src, innerWidth, innerHeight, x, y, cfg.blur].join('|')
    if (samples.has(key)) return samples.get(key)
    try {
      const result = analyse(image, crop, cfg)
      if (samples.size >= 5) samples.delete(samples.keys().next().value)
      samples.set(key, result)
      return result
    } catch {
      return { preset: 'still', reason: '保留原色' }
    }
  }
  function refreshStage() {
    const W = $('stage').clientWidth,
      H = $('stage').clientHeight,
      w = display.offsetWidth,
      h = display.offsetHeight
    frameBox = {
      W,
      H,
      w,
      h,
      marginX: limit(W * 0.036, Math.max(0, (W - w) / 4)),
      marginY: limit(H * 0.05, Math.max(0, (H - h) / 4)),
    }
    const placement = editor.sync()
    if (!g.hasPhoto) {
      samples.clear()
      compensate = false
      previewMap = null
      $('depthPreview').width = 1
      stats = null
      mode = 'still'
      placeClock(placement)
      paintLight()
      syncMotion()
      return
    }
    // Without a static sourceRect, the clock uses live CSS backdrop blur.
    stats = g.isVideo
      ? { preset: 'still', reason: '保留原色' }
      : samplePhoto(g.paper, g.crop, g.focusX, g.focusY)
    const s = currentScene()
    mode = g.isVideo || !cfg.weatherEnabled
      ? 'still'
      : s.preset === 'auto' || !Object.prototype.hasOwnProperty.call(modes, s.preset)
        ? stats.preset
        : s.preset
    const active = !!stats.data && mode !== 'still' && s.strength !== 0 && !reduce.matches
    if (active && enabled('lighting')) stats = withLighting(stats)
    compensate = active && enabled('background')
    look = backdrop(cfg.shade, compensate ? lightProbe(stats) : null)
    placeClock(placement)
    paintLight()
    syncSceneControls()
    syncMotion()
  }
  function updateScene(fields) {
    Object.assign(editableScene(), fields)
    saveScenes()
    size()
  }
  function syncSceneControls() {
    const s = currentScene(),
      strength = sliderStrength(mode, s),
      still = mode === 'still',
      locked = reduce.matches
    const map = g.depth
    $('depthHint').textContent = !cfg.spatial
      ? t('已关闭')
      : !map
        ? t('已回退')
        : still || locked || !strength
          ? t('已暂停')
          : map.confidence < 0.08
            ? t('遮挡已暂停')
            : map.confidence < 0.55
              ? t('弱遮挡')
              : t('自动遮挡')
    const canvas = $('depthPreview')
    canvas.hidden = !map
    if (map && previewMap !== map) {
      previewMap = map
      canvas.width = map.width
      canvas.height = map.height
      const ctx = canvas.getContext('2d')
      const img = ctx.createImageData(map.width, map.height)
      for (let i = 0; i < map.data.length; i += 4) {
        const c = map.data[i + 1] / 255
        const shade = 92 + (map.data[i] - 92) * c
        img.data[i] = shade * 0.93
        img.data[i + 1] = shade
        img.data[i + 2] = shade + 8
        img.data[i + 3] = 255
      }
      ctx.putImageData(img, 0, 0)
    }
    const climate = seasonal(mode)
    $('particleRow').hidden = climate
    $('climateControls').hidden = !climate || !cfg.clockVisible
    for (const id of ['gustRow', 'windRow', 'windHint']) $(id).hidden = climate
    $('motionLabel').textContent = climate ? t('自然演变、推拉与视差') : t('自然演变、气流与视差')
    if (climate) {
      const ice = mode === 'frost'
      const cover = ice ? s.frostCover : s.dew
      $('coverLabel').textContent = ice ? t('冰晶强度') : t('玻璃凝露')
      $('cover').value = cover
      $('coverText').value = cover + '%'
      $('cover').disabled = locked || !cfg.plates || !strength
      $('wipe').checked = s.wipe
      $('wipe').disabled = $('cover').disabled || !cover
      $('enableGlass').hidden = cfg.plates
      $('climateHint').textContent = locked
        ? t('系统已开启减少动态效果。')
        : !cfg.plates
          ? t('纯数字模式只显示背景。开启磨砂底板后可体验擦拭。')
          : !strength
            ? t('提高天气强度可恢复效果。')
            : !cover
              ? t('玻璃效果已关闭，保留背景雾气。')
              : (ice ? t('冰晶从边缘向内生长。') : t('雾气沿山谷流动，玻璃上逐渐凝露。')) +
                (s.wipe ? t('在卡片上用手指滑动或按住鼠标拖动，擦痕会逐渐消退。') : '')
    }
    $('windHint').textContent = {
      fog: '',
      frost: '',
      snow: t('沿卡片顶边轻扫可拨落积雪。'),
      rain: t('划过玻璃可推开水珠、擦淡水痕。翻页会震落挂水。'),
      leaf: t('轻扫停在卡片上的叶子，可以把它重新扬起。'),
      fire: t('划过萤火虫，它们会散开再回到附近。'),
      air: t('划过画面可带动光里的微尘。'),
      still: t('选择动态天气后可使用指尖气流。'),
    }[mode]
    $('reading').textContent =
      t(stats.reason) +
      ' · ' +
      t(modes[stats.preset][0]) +
      (stats.point && stats.preset !== 'still' ? t(' · 已采样高光') : '')
    $('autoScene').setAttribute('aria-pressed', String(s.preset === 'auto'))
    for (const btn of $('presets').children)
      btn.setAttribute('aria-pressed', String(btn.dataset.id === s.preset))
    for (const k of ['zoom', 'parallax', 'gust', 'touchWind']) {
      $(k).checked = s[k] !== false
      $(k).disabled =
        locked || still || (k === 'zoom' && quality === 0) || (k === 'parallax' && !mouseCap.matches)
    }
    $('evolving').checked = s.evolving
    $('evolving').disabled = locked || still || !strength
    $('cycleRow').hidden = !canCycle(mode)
    $('cycle').checked = s.cycle
    $('cycle').disabled = $('evolving').disabled || !s.evolving
    $('cycleHint').hidden = !canCycle(mode) || !s.cycle || !s.evolving
    $('evolutionHint').textContent = still
      ? t('原片模式下暂停自然演变。')
      : !s.evolving
        ? t('保留原来的天气节奏。')
        : climate
          ? t('风速影响雾带流动，云影随光线变化。')
          : mode === 'rain'
            ? t('风速、雨势和云影随时间起伏。')
            : t('风力与云影随时间变化。')
    $('particleSize').value = s.particleSize
    $('particleText').value = s.particleSize + '%'
    $('particleSize').disabled = still
    $('strength').value = strength
    $('strength').disabled = still
    $('strengthText').value = strength + '%'
    $('previewAir').disabled = locked || !cfg.clockVisible
    ;[...document.querySelectorAll('.quality button')].forEach((b, i) =>
      b.setAttribute('aria-pressed', String(quality === i)),
    )
    $('qualityHint').textContent = !cfg.weatherEnabled
      ? t('天气已关闭，画质仍适用于磨砂底板。')
      : locked
        ? t('系统已开启减少动态效果，动画已暂停。')
        : still
          ? t('原片模式下暂停天气动画。')
          : t('天气目标 ') +
            [15, 30, 60][quality] +
            t(' 帧/秒，') +
            (quality ? t('翻页速度独立。') : t('暂停推拉，翻页速度独立。'))
  }
  for (const [id, [title, sky, tone, drawing]] of Object.entries(modes)) {
    const btn = document.createElement('button')
    btn.className = 'preset'
    btn.dataset.id = id
    btn.style.setProperty('--sky', sky)
    btn.style.setProperty('--tone', tone)
    btn.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24">' + drawing + '</svg>' + title
    btn.onclick = () => updateScene({ preset: id })
    $('presets').append(btn)
  }
  const editor = positionEditor({
    $,
    cfg,
    clock,
    g,
    save,
    size,
    bounds: () => frameBox,
    preview(pos) {
      placeClock(pos)
      refreshGlass()
    },
  })
  $('autoScene').onclick = () => updateScene({ preset: 'auto' })
  $('resetScene').onclick = () => updateScene({ ...weatherDefaults, strength: undefined })
  $('previewAir').onclick = replayFlip
  $('particleSize').oninput = (e) => {
    editableScene().particleSize = +e.target.value
    $('particleText').value = e.target.value + '%'
    syncMotion()
    saveScenes()
  }
  $('cover').oninput = (e) => updateScene({ [mode === 'frost' ? 'frostCover' : 'dew']: +e.target.value })
  $('wipe').onchange = (e) => updateScene({ wipe: e.target.checked })
  $('strength').oninput = (e) => updateScene({ strength: +e.target.value })
  for (const k of ['gust', 'zoom', 'parallax', 'touchWind', 'evolving', 'cycle'])
    $(k).onchange = (e) => updateScene({ [k]: e.target.checked })
  document.querySelectorAll('.quality button').forEach(
    (b, i) =>
      (b.onclick = () => {
        quality = i
        saveScenes()
        refreshStage()
      }),
  )
  function paintLight() {
    const scene = currentScene()
    const sun = mode === 'air' || (mode === 'rain' && scene.evolving && scene.cycle)
    const source = sun ? stats?.sun : stats?.point,
      b = $('bloom'),
      amount = weatherStrength(sun ? 'air' : mode, scene) / 100
    const on = g.hasPhoto && mode !== 'still' && amount > 0 && !reduce.matches
    const probe = on ? lightProbe(stats) : null
    const p =
      probe && source && probe.key > 0
        ? {
            x: probe.direction[0],
            y: probe.direction[1],
            color: displayRGB(
              probe.sun.map((c) => 0.18 + c * 1.2),
              probe.knee,
              probe.enhanced,
            ).join(','),
          }
        : null
    const fade = lastPaper !== g.paper && g.transition
    const veil = $('veil')
    const target = { '--sceneShade': String(look.shade), '--sceneEdge': String(look.vignette) }
    if (fade && lastPaper)
      follow(fade, veil, [
        Object.fromEntries(Object.keys(target).map((k) => [k, veil.style.getPropertyValue(k)])),
        target,
      ])
    for (const [k, v] of Object.entries(target)) veil.style.setProperty(k, v)
    document.body.classList.toggle('compensated', compensate)
    lastPaper = g.paper
    if (fade && +b.style.opacity > 0) {
      const old = b.cloneNode(false)
      old.removeAttribute('id')
      old.className = 'outgoing bloomCopy'
      b.before(old)
      follow(fade, old, [{ opacity: b.style.opacity }, { opacity: 0 }], true)
    }
    if (on && p && mode !== 'fire' && (sun || mode !== 'rain')) {
      b.style.background =
        'radial-gradient(ellipse 37% 49% at ' +
        p.x * 100 +
        '% ' +
        p.y * 100 +
        '%,rgba(' +
        p.color +
        ',.51),rgba(' +
        p.color +
        ',.13) 38%,transparent 100%)'
      b.style.opacity = amount * probe.key * (1 - look.shade) * (sun ? 0.24 * source.confidence : 0.3)
    } else b.style.opacity = 0
    if (fade && +b.style.opacity > 0) follow(fade, b, [{ opacity: 0 }, { opacity: b.style.opacity }])
    document.body.classList.toggle('autumn', on && mode === 'leaf')
    const radius = GLASS_RADIUS
    const key =
      on && cfg.clockVisible && cfg.plates && mode !== 'leaf' && mode !== 'fire'
        ? [mode, radius, tiles.length, tiles[0].el.offsetWidth, p?.x, p?.color, probe.sky.join()].join(
            ':',
          )
        : 'off'
    display.style.setProperty('--rimOpacity', Math.min(1, amount * (mode === 'leaf' ? 1.38 : 0.64)))
    if (lastLayout === key) return
    lastLayout = key
    tiles.forEach((tile, i) => {
      const old = tile.el.querySelector('.rimArt:not(.retiring)')
      if (old && fade) {
        old.classList.add('retiring')
        follow(fade, old, [{ opacity: getComputedStyle(old).opacity }, { opacity: 0 }], true)
      } else old?.remove()
      if (key === 'off') return
      const art = document.createElement('canvas')
      art.className = 'rimArt'
      const w = (art.width = Math.max(220, Math.min(1100, Math.round(tile.el.offsetWidth * 1.5)))),
        h = (art.height = Math.round(w * 0.14))
      const c = art.getContext('2d'),
        y = h * 0.107,
        ix = (p?.x ?? 0.35) * 0.8 + 0.1
      if (!c) return
      const glow = c.createLinearGradient(radius * w, 0, (1 - radius) * w, 0)
      const col =
        p?.color ||
        displayRGB(
          probe.sky.map((c) => c + 0.23),
          probe.knee,
          probe.enhanced,
        ).join(',')
      glow.addColorStop(0, 'transparent')
      glow.addColorStop(ix, 'rgba(' + col + ',.88)')
      glow.addColorStop(1, 'transparent')
      c.fillStyle = glow
      c.fillRect(w * radius, y, w * (1 - 2 * radius), Math.max(1, w * 0.0035))
      tile.el.append(art)
      if (fade) follow(fade, art, [{ opacity: 0 }, { opacity: getComputedStyle(art).opacity }])
    })
  }

  const { syncMotion, flip, refreshGlass, solar } = makeMotion({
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
    options: () => ({
      mode,
      quality,
      stats,
      look,
      enhanceGlass: enabled('glass'),
      positioning: editor.active,
    }),
  })
  if (test)
    test.snapshot = () => {
      const { direction, confidence, exposure, key, median, white, peak, knee } = lightProbe(stats)
      return {
        mode,
        crop: stats?.sourceRect,
        preset: stats?.preset,
        point: stats?.point,
        sun: stats?.sun,
        direction,
        confidence,
        exposure,
        key,
        median,
        white,
        peak,
        knee,
        ...look,
        solar: solar(),
        cards: tiles.map(({ el }) => ({
          boost: el.tintBoost,
          shadow: el.style.getPropertyValue('--digitShade'),
          color: getComputedStyle(el).color,
          rect: el.getBoundingClientRect().toJSON(),
        })),
      }
    }
  return {
    syncMotion,
    flip,
    currentScene,
    sceneState: () => ({ scenes, quality }),
    refreshStage,
    queueSample,
    prepareScene(image, crop, x, y) {
      const sample = samplePhoto(image, crop, x, y)
      if (cfg.weatherEnabled && !reduce.matches && enabled('lighting')) withLighting(sample)
    },
    editor,
    forget(id) {
      samples.clear()
      delete scenes[id]
      saveScenes()
    },
  }
}
