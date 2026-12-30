import test from 'node:test'
import assert from 'node:assert/strict'
import {
  restoreWeather,
  sliderStrength,
  weatherDefaults,
  weatherParameters,
} from '../src/scenes/weatherSettings.js'

const references = [
  ['air', 83, 'particleSize', 170],
  ['rain', 50, 'particleSize', 110],
  ['leaf', 61, 'particleSize', 70],
  ['fire', 92, 'particleSize', 120],
  ['fog', 84, 'dew', 24],
  ['frost', 32, 'frostCover', 32],
]

test('new and migrated photos render the reference weather at the same slider defaults', () => {
  for (const [mode, strength, key, amount] of references) {
    const particles = key === 'particleSize'
    const saved = restoreWeather({ preset: mode, strength, [key]: amount })
    const oldDefaults = restoreWeather({
      preset: mode,
      strength: 55,
      particleSize: 100,
      dew: 72,
      frostCover: 85,
    })
    for (const scene of [weatherDefaults, saved, oldDefaults]) {
      assert.equal(sliderStrength(mode, scene), 50)
      assert.equal(scene[key], particles ? 100 : 50)
      const params = weatherParameters(mode, scene)
      assert.equal(params.strength, strength)
      assert.equal(particles ? params.particleSize : params.cover, amount)
      assert.deepEqual(restoreWeather(scene), scene)
    }
  }
})

test('every slider step increases the effect and both original endpoints remain reachable', () => {
  for (const [mode, , key] of references) {
    for (const field of ['strength', key]) {
      const size = field === 'particleSize'
      const output = size || field === 'strength' ? field : 'cover'
      const min = size ? 50 : 0
      const max = size ? 200 : 100
      let last = -1
      for (let v = min; v <= max; v += size ? 5 : 1) {
        const value = weatherParameters(mode, { ...weatherDefaults, [field]: v })[output]
        assert(value > last, mode + ' ' + field + ' at ' + v)
        if (v === min || v === max) assert.equal(value, v)
        last = value
      }
    }
  }
})

test('snow keeps its strength and scale and manual zero always stops weather', () => {
  assert.equal(sliderStrength('snow', weatherDefaults), 55)
  const snow = weatherParameters('snow', { ...weatherDefaults, strength: 68, particleSize: 130 })
  assert.equal(snow.strength, 68)
  assert.equal(snow.particleSize, 130)
  for (const [mode] of references)
    assert.equal(weatherParameters(mode, { ...weatherDefaults, strength: 0 }).strength, 0)
})
