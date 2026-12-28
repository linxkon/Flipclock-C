import { t } from '../i18n.js'
import { remember, restoreData } from './storage.js'
import { pack, unpack } from './backup.js'

export function transfers({ $, g, key, cfg, defaults, panel, sceneState, show }) {
  const picker = $('restoreFile'),
    old = $('previousAlbum')
  const prefix = key + '.album.'
  $('backupPanel').ontoggle = () => {
    old.replaceChildren()
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)
        if (!k.startsWith(prefix) || k === g.albumKey || k.endsWith('.scenes4')) continue
        const path = k.slice(prefix.length)
        const prefs = JSON.parse(localStorage.getItem(k))
        if (prefs?.current) old.add(new Option(decodeURIComponent(path.split('/').pop()) || path, path))
      }
    } catch {}
    $('previousRow').hidden = !old.length
  }
  async function fromPrevious(path) {
    const saved = await remember(path, 'get')
    if (!saved?.items?.length) throw Error()
    const prefs = JSON.parse(localStorage.getItem(prefix + path))
    const scenes = JSON.parse(localStorage.getItem(prefix + path + '.scenes4')) || {}
    const photoScale = scenes[prefs.current]?.scale || cfg.photoScale || 52
    return pack({
      items: saved.items,
      prefs,
      scenes,
      quality: sceneState().quality,
      settings: { ...cfg, photoScale },
    })
  }
  function report(text) {
    $('status').textContent = text
    if (!panel.open) show(text)
  }
  async function run(action) {
    await g.ready
    if (g.busy) return
    g.cancelPending()
    g.setBusy(true)
    panel.inert = true
    try {
      await g.flushed()
      await action()
    } catch (err) {
      report(t('操作失败，请检查备份格式、照片和浏览器存储空间。'))
    } finally {
      panel.inert = false
      g.setBusy(false)
      g.planSlide()
    }
  }
  $('exportAlbum').onclick = () =>
    run(async () => {
      report(t('正在打包照片与设置…'))
      const file = await pack({ settings: cfg, items: g.album, prefs: g.prefs, ...sceneState() })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(file)
      a.download = 'FlipClock-' + new Date().toISOString().slice(0, 10) + '.flipclock'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 60000)
      report(t('已请求下载备份，含 {0} 张原图。请妥善保管。', g.album.length))
    })
  function restore(source) {
    return run(async () => {
      report(t('正在校验备份…'))
      const data = await unpack(await source(), defaults)
      const items = []
      for (const { id, blob } of data.items) {
        report(t('正在检查照片 ') + (items.length + 1) + ' / ' + data.items.length)
        const item = await g.preparePhoto(blob, id)
        if (!item) throw Error()
        items.push({ id, blob, thumb: item.thumb })
        URL.revokeObjectURL(item.url)
        URL.revokeObjectURL(item.thumbURL)
      }
      if (
        !confirm(
          t(
            '将用备份中的 {0} 张照片和设置替换当前相册（{1} 张）及全局设置。建议先导出当前备份。继续恢复？',
            items.length,
            g.album.length,
          ),
        )
      ) {
        report(t('已取消恢复。'))
        return
      }
      await restoreData(location.pathname, items, {
        [key]: data.settings,
        [key + '.quality4']: data.quality,
        [g.albumKey]: data.prefs,
        [g.albumKey + '.scenes4']: data.scenes,
      })
      location.reload()
    })
  }
  $('loadPrevious').onclick = () => restore(() => fromPrevious(old.value))
  $('importAlbum').onclick = () => picker.click()
  picker.onchange = () => {
    const [file] = picker.files
    picker.value = ''
    if (file) restore(() => file)
  }
}
