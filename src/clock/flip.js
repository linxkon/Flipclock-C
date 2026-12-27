export const depth = 9
export const durations = [315, 445, 645]
export function hinge(progress) {
  const u = Math.min(1, Math.max(0, progress / 0.86))
  // A short push, increasing angular velocity and a damped stop at the latch.
  const settle = progress > 0.86 && progress < 1 ? Math.sin((Math.PI * (progress - 0.86)) / 0.14) : 0
  const fraction = u * (0.29 + u * (1.58 - 0.87 * u)) - 0.021 * settle
  const back = fraction >= 0.5
  const angle = (back ? 1 - fraction : fraction) * Math.PI
  const lift = Math.max(0, Math.sin(angle))
  const covered = Math.min(1, Math.max(0, Math.cos(angle) / (1 - lift / (2 * depth))))
  return { back, angle: back ? angle : -angle, lift, covered, settle }
}
export function paintTurn(t, leaf, pose) {
  const { back, angle, lift, covered, settle } = pose
  const edge = (covered * 100).toFixed(3) + '%'
  const upper = t.upper.style,
    lower = t.lower.style
  // Do not let digits behind a translucent leaf show through it.
  upper.clipPath = back ? '' : 'inset(0 0 ' + edge + ' 0)'
  lower.clipPath = back ? 'inset(' + edge + ' 0 0 0)' : ''
  upper.setProperty('--boundary', back ? '0%' : '-' + edge)
  lower.setProperty('--boundary', back ? edge : '0%')
  upper.setProperty('--cast', lift * (back ? 0.19 : 0.69))
  lower.setProperty('--cast', lift * (back ? 0.86 : 0.48) + settle * 0.1)
  const style = leaf.style
  style.transform = 'perspective(calc(var(--h) * ' + depth + ')) rotateX(' + angle.toFixed(6) + 'rad)'
  style.setProperty('--rim', lift * 0.36)
  style.setProperty('--glint', back ? 0.13 * lift + settle * 0.13 : 1.65 * lift * (1 - lift))
  style.setProperty('--dim', back ? 0.87 * lift : 0.59 * lift * lift * lift)
  style.setProperty('--letter', 1 - 0.23 * lift)
}
