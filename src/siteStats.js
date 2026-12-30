import { t } from './i18n.js'

function duration(total) {
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor(total / 60) % 60
  const seconds = total % 60
  if (hours) return t('{0} 小时 {1} 分 {2} 秒', hours, minutes, seconds)
  if (minutes) return t('{0} 分 {1} 秒', minutes, seconds)
  return t('{0} 秒', seconds)
}

export function initSiteStats($) {
  if (location.origin !== 'https://flipclock.chucc.cn') return
  $('siteInfo').hidden = false

  // One id per page load, including across back/forward cache restores.
  const page = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')
  let totals, timer
  let visibleSince = null
  let accumulated = 0
  let latest = 0

  function render() {
    if (!totals) return
    const lang = document.documentElement.lang
    $('siteVisitors').textContent = totals.visitors.toLocaleString(lang)
    $('siteVisits').textContent = totals.visits.toLocaleString(lang)
    $('siteDuration').textContent = duration(totals.seconds)
  }

  async function report() {
    if (document.prerendering) return
    const request = ++latest
    const current = visibleSince === null ? 0 : performance.now() - visibleSince
    const elapsed = Math.floor(accumulated + current)
    try {
      const response = await fetch('/api/diagnostics?stats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ page, elapsed }),
        keepalive: true,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      })
      if (!response.ok) throw Error()
      const data = await response.json()
      if (request !== latest) return
      totals = data
      render()
      $('statsError').hidden = true
    } catch {
      if (request === latest) $('statsError').hidden = false
    }
  }

  function resume() {
    if (document.hidden || visibleSince !== null) return
    visibleSince = performance.now()
    timer = setInterval(report, 60000)
    report()
  }
  function pause() {
    if (visibleSince === null) return
    accumulated += performance.now() - visibleSince
    visibleSince = null
    clearInterval(timer)
    report()
  }
  document.addEventListener('visibilitychange', () => (document.hidden ? pause() : resume()))
  window.addEventListener('pagehide', pause)
  window.addEventListener('pageshow', resume)
  if (document.hidden) report()
  else resume()
  return { render, report }
}
