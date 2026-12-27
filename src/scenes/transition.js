// One animation is the time source for the image, glass and weather.
export function progress(fade) {
  return fade?.playState === 'running' ? (fade.effect.getComputedTiming().progress ?? 0) : 1
}
export function follow(fade, node, frames, remove = false) {
  if (!fade || progress(fade) === 1) {
    if (remove) node.remove()
    return
  }
  const { duration, easing } = fade.effect.getTiming()
  const animation = node.animate(frames, { duration, easing })
  if (fade.startTime != null) animation.startTime = fade.startTime
  else animation.currentTime = fade.currentTime
  function finish() {
    animation.cancel()
    if (remove) node.remove()
    fade.removeEventListener('cancel', finish)
  }
  fade.addEventListener('cancel', finish, { once: true })
  animation.onfinish = finish
}
