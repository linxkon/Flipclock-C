// Sliders are shared by a photo. Resolve them against the weather actually
// being drawn, including auto-match and both halves of a sun/rain cycle.
const baselines = {
  air: { strength: 83, particleSize: 170 },
  rain: { strength: 50, particleSize: 110 },
  leaf: { strength: 61, particleSize: 70 },
  fire: { strength: 92, particleSize: 120 },
  fog: { strength: 84, dew: 24 },
  frost: { strength: 32, frostCover: 32 },
}

export const weatherDefaults = Object.freeze({
  preset: 'auto',
  calibrated: true,
  particleSize: 100,
  dew: 50,
  frostCover: 50,
  wipe: true,
  zoom: true,
  parallax: true,
  gust: true,
  touchWind: true,
  evolving: true,
  cycle: false,
})

export const legacyWeatherDefaults = { ...weatherDefaults, calibrated: false, dew: 72, frostCover: 85 }

// An unset strength follows the preset default until the slider is edited.
export function sliderStrength(mode, scene) {
  return scene.strength ?? (mode === 'snow' || mode === 'still' ? 55 : 50)
}

// Preserve both endpoints so even high baselines have room to increase.
function remap(value, from, to, min = 0, max = 100) {
  if (from === to) return value
  return value <= from
    ? min + ((value - min) * (to - min)) / (from - min)
    : to + ((value - from) * (max - to)) / (max - from)
}

export function weatherStrength(mode, scene) {
  const value = sliderStrength(mode, scene)
  const base = baselines[mode]
  return base ? remap(value, 50, base.strength) : value
}

export function weatherParameters(mode, scene) {
  const size = baselines[mode]?.particleSize
  return {
    strength: weatherStrength(mode, scene),
    particleSize: size ? remap(scene.particleSize, 100, size, 50, 200) : scene.particleSize,
    cover:
      mode === 'fog'
        ? remap(scene.dew, 50, baselines.fog.dew)
        : remap(scene.frostCover, 50, baselines.frost.frostCover),
  }
}

// Old albums stored renderer values. Adopt the new defaults for untouched
// controls and find the nearest slider step for custom values.
export function restoreWeather(scene) {
  const defaults = scene.calibrated ? weatherDefaults : legacyWeatherDefaults
  const s = { ...defaults, ...scene }
  for (const key of ['particleSize', 'dew', 'frostCover'])
    if (!Number.isFinite(s[key])) s[key] = defaults[key]
  for (const key of ['evolving', 'cycle', 'wipe'])
    if (typeof s[key] !== 'boolean') s[key] = defaults[key]
  if (!Number.isFinite(s.strength)) delete s.strength
  if (s.calibrated) return s
  s.calibrated = true
  const base = baselines[s.preset]
  if (s.strength === 55) delete s.strength
  else if (base && s.strength != null) s.strength = Math.round(remap(s.strength, base.strength, 50))
  if (base?.particleSize && s.particleSize !== 100)
    s.particleSize = 5 * Math.round(remap(s.particleSize, base.particleSize, 100, 50, 200) / 5)
  for (const [key, baseValue] of [
    ['dew', baselines.fog.dew],
    ['frostCover', baselines.frost.frostCover],
  ])
    s[key] =
      s[key] === legacyWeatherDefaults[key]
        ? weatherDefaults[key]
        : Math.round(remap(s[key], baseValue, 50))
  return s
}
