import { t } from '../i18n.js'
import { depthFor, dropDepth } from '../depth/cache.js'
import { remember as readWrite } from './storage.js'
export function initGallery({
  $,
  key,
  panel,
  reduce,
  render,
  size,
  show,
  forget,
  isPositioning,
  queueSample,
  openPanel,
}) {
  const place = location.pathname,
    remember = (action, blob) => readWrite(place, action, blob)
  let depth = null
  let transition = null
  let restored
  let hasPhoto = false,
    focusX = 50,
    focusY = 50,
    paper = null
  let crop
  const focusKey = key + '.focus.' + place,
    albumKey = key + '.album.' + place

  const clamp = (v) => Math.max(0, Math.min(100, v))
  const album = []
  let active = -1,
    requested = -1,
    slideTimer = 0,
    revision = 0,
    grabbing = false,
    busy = false,
    stopFade = null
  let prefs = { play: true, period: 30, unit: 1, current: '', points: {} }
  try {
    const saved = JSON.parse(localStorage.getItem(albumKey))
    if (typeof saved?.play === 'boolean') prefs.play = saved.play
    if ([1, 60, 3600].includes(saved?.unit)) prefs.unit = saved.unit
    if (Number.isInteger(saved?.period) && saved.period >= 1 && saved.period <= 86400 / prefs.unit)
      prefs.period = saved.period
    if (typeof saved?.current === 'string') prefs.current = saved.current
    if (saved?.points && typeof saved.points === 'object') prefs.points = saved.points
  } catch {}
  function saveAlbumState() {
    prefs.current = album[active]?.id || ''
    try {
      localStorage.setItem(albumKey, JSON.stringify(prefs))
    } catch {}
  }
  function positionPhoto() {
    const x = focusX + '%',
      y = focusY + '%'
    if (paper?.naturalWidth && paper.naturalHeight) {
      const scale = Math.max(innerWidth / paper.naturalWidth, innerHeight / paper.naturalHeight)
      const align = (focus, view, image) =>
        image - view < 1 ? 50 : clamp((focus * image - 50 * view) / (image - view))
      const px = align(focusX, innerWidth, paper.naturalWidth * scale)
      const py = align(focusY, innerHeight, paper.naturalHeight * scale)
      paper.style.objectPosition = px + '% ' + py + '%'
      const iw = paper.naturalWidth * scale,
        ih = paper.naturalHeight * scale
      const left = ((iw - innerWidth) * px) / 100,
        top = ((ih - innerHeight) * py) / 100
      crop = {
        x: left / scale,
        y: top / scale,
        w: innerWidth / scale,
        h: innerHeight / scale,
        fx: clamp((((iw * focusX) / 100 - left) * 100) / innerWidth),
        fy: clamp((((ih * focusY) / 100 - top) * 100) / innerHeight),
      }
    }
    $('dot').style.left = x
    $('dot').style.top = y
  }
  function storeFocus() {
    if (active < 0) return
    prefs.points[album[active].id] = [focusX, focusY]
    saveAlbumState()
  }
  function getFocus(id) {
    const pair = prefs.points[id]
    return Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite)
      ? pair.map(clamp)
      : [50, 50]
  }
  function planSlide(elapsed = 0) {
    clearTimeout(slideTimer)
    slideTimer = 0
    if (
      !prefs.play ||
      album.length < 2 ||
      document.hidden ||
      busy ||
      grabbing ||
      isPositioning() ||
      panel.open ||
      document.activeElement === $('periodInput')
    )
      return
    const delay = prefs.period * prefs.unit * 1000
    slideTimer = setTimeout(() => stepSlide(1, true), Math.max(delay * 0.5, delay - elapsed))
  }
  function syncGallery() {
    $('photoCount').textContent = active + 1 + ' / ' + album.length
    $('multi').hidden = album.length < 2
    $('autoPhoto').checked = prefs.play
    $('interval').hidden = !prefs.play
    $('periodInput').value = prefs.period
    $('periodInput').max = 86400 / prefs.unit
    $('periodUnit').value = String(prefs.unit)
    const strip = $('strip')
    album.forEach((item, i) => {
      item.button.setAttribute('aria-label', t('显示第 {0} 张', i + 1))
      item.button.setAttribute('aria-pressed', String(active === i))
    })
    const selected = album[active]?.button
    if (selected && strip.clientWidth) {
      const x = selected.getBoundingClientRect().left - strip.getBoundingClientRect().left
      if (x < 0 || x + selected.offsetWidth > strip.clientWidth)
        strip.scrollLeft += x - (strip.clientWidth - selected.offsetWidth) / 2
    }
  }
  function rebuildStrip() {
    const strip = $('strip')
    strip.replaceChildren()
    album.forEach((item, i) => {
      const btn = document.createElement('button'),
        mini = document.createElement('img')
      mini.alt = ''
      mini.draggable = false
      mini.loading = 'lazy'
      mini.src = item.thumbURL
      btn.append(mini)
      btn.onclick = () => selectPhoto(i)
      item.button = btn
      strip.append(btn)
    })
    syncGallery()
  }
  function pauseSlides() {
    clearTimeout(slideTimer)
  }
  function cancelPending() {
    ++revision
    requested = active
    clearTimeout(slideTimer)
  }
  function putOnScreen(img, automatic) {
    stopFade?.()
    const old = paper?.parentElement
    paper = img
    const layer = document.createElement('div')
    layer.className = 'wallpaper'
    layer.append(img)
    img.alt = ''
    positionPhoto()
    $('bloom').before(layer)
    // Leave the last image fully opaque below the incoming one, avoiding a dark flash.
    if (!old || reduce.matches || !img.animate) {
      old?.remove()
      return
    }
    const ms = automatic ? Math.min(1100, prefs.period * prefs.unit * 450) : 370
    const fade = layer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms, easing: 'ease-in-out' })
    transition = fade
    const done = () => {
      if (stopFade !== done) return
      transition = null
      stopFade = null
      old.remove()
      fade.cancel()
    }
    stopFade = done
    fade.onfinish = done
  }
  async function selectPhoto(index, automatic = false) {
    if (!album.length || busy) return
    const ticket = ++revision,
      started = performance.now()
    clearTimeout(slideTimer)
    requested = (index + album.length) % album.length
    const item = album[requested]
    if (requested === active && item.url === paper?.src) {
      planSlide()
      return
    }
    const img = new Image()
    try {
      img.src = item.url
      await img.decode()
      if (!img.naturalWidth) throw Error()
    } catch {
      if (ticket !== revision) return
      if (automatic && active >= 0) {
        const next = (requested + 1) % album.length
        if (next !== active) return selectPhoto(next, true)
      }
      requested = active
      sayPhoto(t('图片无法显示，请换一张可读取的图片。'))
      planSlide()
      return
    }
    if (ticket !== revision) return
    const map = await depthFor(item, img)
    if (ticket !== revision) return
    if (automatic && (!prefs.play || document.hidden || grabbing || isPositioning() || panel.open)) {
      requested = active
      planSlide()
      return
    }
    depth = map
    active = requested
    ;[focusX, focusY] = getFocus(item.id)
    putOnScreen(img, automatic)
    $('thumb').src = item.url
    if (!hasPhoto) {
      hasPhoto = true
      render()
    } else size()
    syncGallery()
    saveAlbumState()
    planSlide(automatic ? performance.now() - started : 0)
  }
  function stepSlide(direction, automatic = false) {
    if (album.length > 1) return selectPhoto(requested + direction, automatic)
  }
  $('prevPhoto').onclick = () => stepSlide(-1)
  $('nextPhoto').onclick = () => stepSlide(1)
  $('autoPhoto').onchange = (e) => {
    prefs.play = e.target.checked
    $('interval').hidden = !prefs.play
    cancelPending()
    saveAlbumState()
    planSlide()
  }
  function changePeriod() {
    const unit = Number($('periodUnit').value)
    const input = $('periodInput'),
      value = Number(input.value)
    prefs.unit = [1, 60, 3600].includes(unit) ? unit : 1
    const limit = 86400 / prefs.unit
    prefs.period = Math.min(limit, Math.max(1, Math.round(value || prefs.period)))
    input.max = limit
    input.value = prefs.period
    saveAlbumState()
    planSlide()
  }
  $('periodInput').onfocus = () => cancelPending()
  $('periodInput').onblur = () => planSlide()
  $('periodInput').onchange = changePeriod
  $('periodInput').onkeydown = (e) => {
    if (e.key === 'Enter') e.target.blur()
  }
  $('periodUnit').onchange = changePeriod
  function sayPhoto(msg) {
    $('status').textContent = msg
    if (!panel.open) show(msg)
  }
  function createEntry(id, blob, thumb) {
    const url = URL.createObjectURL(blob)
    return { id, blob, thumb, url, thumbURL: thumb ? URL.createObjectURL(thumb) : url }
  }
  function releaseEntry(item) {
    dropDepth(item)
    if (item.thumbURL !== item.url) URL.revokeObjectURL(item.thumbURL)
    URL.revokeObjectURL(item.url)
    delete prefs.points[item.id]
    forget(item.id)
  }
  async function preparePhoto(blob, id) {
    if (!/^image\/(jpeg|png|webp|avif|heic|heif)$/i.test(blob.type)) return null
    const url = URL.createObjectURL(blob)
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      if (!img.naturalWidth || !img.naturalHeight) return null
      // Only a small preview is needed in the strip. Preserve the original for display.
      let thumb = null
      try {
        const canvas = document.createElement('canvas'),
          edge = 128
        canvas.width = canvas.height = edge
        const side = Math.min(img.naturalWidth, img.naturalHeight)
        canvas
          .getContext('2d')
          .drawImage(
            img,
            (img.naturalWidth - side) / 2,
            (img.naturalHeight - side) / 2,
            side,
            side,
            0,
            0,
            edge,
            edge,
          )
        thumb = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8))
      } catch {}
      return createEntry(id, blob, thumb)
    } catch {
      return null
    } finally {
      URL.revokeObjectURL(url)
    }
  }
  let writes = Promise.resolve(),
    writeVersion = 0
  function persistImages() {
    const ticket = ++writeVersion
    const items = album.map(({ id, blob, thumb }) => ({ id, blob, thumb }))
    writes = writes
      .then(() => (items.length ? remember('put', { version: 2, items }) : remember('delete')))
      .catch(() => {
        if (ticket === writeVersion)
          sayPhoto(
            items.length
              ? t('浏览器未能保存图库，当前页面仍可播放。')
              : t('背景已移除，未能清除浏览器里的副本。'),
          )
      })
    return writes
  }
  function setBusy(value) {
    busy = value
    for (const id of ['pick', 'addPhotos', 'replace', 'remove', 'prevPhoto', 'nextPhoto'])
      $(id).disabled = busy
  }
  async function restoreWallpaper() {
    try {
      const saved = await remember('get')
      if (!saved) return
      if (saved.version === 2 && Array.isArray(saved.items)) {
        for (const { id, blob, thumb } of saved.items) {
          if (typeof id === 'string' && blob?.type?.startsWith('image/'))
            album.push(createEntry(id, blob, thumb))
        }
      } else if (saved.type) {
        const item = await preparePhoto(saved, 'legacy')
        if (!item) return
        album.push(item)
        if (!prefs.points.legacy)
          try {
            prefs.points.legacy = JSON.parse(localStorage.getItem(focusKey))
          } catch {}
      }
      if (!album.length) return
      rebuildStrip()
      const start = Math.max(
        0,
        album.findIndex((item) => item.id === prefs.current),
      )
      for (let i = 0; i < album.length && !hasPhoto; i++) await selectPhoto(start + i)
    } catch {}
  }
  let itemNo = 0
  async function importFiles(files, replace = false) {
    await restored
    if (!files.length || busy) return
    cancelPending()
    setBusy(true)
    const additions = []
    try {
      for (const [i, file] of files.entries()) {
        if (files.length > 1) $('status').textContent = t('正在读取 ') + (i + 1) + ' / ' + files.length
        const item = await preparePhoto(file, Date.now().toString(36) + '-' + ++itemNo)
        if (item) additions.push(item)
      }
    } finally {
      setBusy(false)
    }
    if (!additions.length) {
      sayPhoto(t('无法读取图片，请选择 JPG、PNG、WebP 或 AVIF。'))
      planSlide()
      return
    }
    const replacing = replace && active >= 0
    const target = replacing ? active : album.length
    const removed = album.splice(target, replacing ? 1 : 0, ...additions)
    rebuildStrip()
    await selectPhoto(target)
    removed.forEach(releaseEntry)
    saveAlbumState()
    const skipped = files.length - additions.length
    if (skipped) sayPhoto(t('已添加 {0} 张，跳过 {1} 个无法读取的文件。', additions.length, skipped))
    else {
      $('status').textContent = t('照片仅保存在当前浏览器，不会上传。')
    }
    await persistImages()
  }
  $('remove').onclick = async () => {
    if (busy || active < 0) return
    cancelPending()
    const idx = active,
      old = album.splice(idx, 1)[0]
    active = requested = -1
    rebuildStrip()
    if (album.length) await selectPhoto(idx % album.length)
    else {
      stopFade?.()
      paper?.parentElement?.remove()
      depth = null
      paper = null
      hasPhoto = false
      $('thumb').removeAttribute('src')
      focusX = focusY = 50
      render()
      planSlide()
    }
    releaseEntry(old)
    saveAlbumState()
    $('status').textContent = t('照片仅保存在当前浏览器，不会上传。')
    await persistImages()
  }
  function pickFiles(replace) {
    const field = $('upload')
    field.multiple = !replace
    field.click()
  }
  $('pick').onclick = $('addPhotos').onclick = () => pickFiles(false)
  $('replace').onclick = () => pickFiles(true)
  $('upload').onchange = (e) => {
    const files = [...e.target.files],
      replace = !e.target.multiple
    e.target.value = ''
    return importFiles(files, replace)
  }
  const box = $('focusBox')
  function choosePoint(e) {
    const rect = box.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    focusX = clamp(((e.clientX - rect.left) * 100) / rect.width)
    focusY = clamp(((e.clientY - rect.top) * 100) / rect.height)
    positionPhoto()
    storeFocus()
    queueSample()
  }
  box.onpointerdown = (e) => {
    grabbing = true
    cancelPending()
    box.setPointerCapture(e.pointerId)
    choosePoint(e)
  }
  box.onlostpointercapture = () => {
    grabbing = false
    planSlide()
  }
  box.onpointermove = (e) => {
    if (box.hasPointerCapture(e.pointerId)) choosePoint(e)
  }
  box.onkeydown = (e) => {
    if (!e.key.startsWith('Arrow')) return
    planSlide()
    e.preventDefault()
    focusX = clamp(focusX + (e.key === 'ArrowLeft' ? -5 : e.key === 'ArrowRight' ? 5 : 0))
    focusY = clamp(focusY + (e.key === 'ArrowUp' ? -5 : e.key === 'ArrowDown' ? 5 : 0))
    positionPhoto()
    storeFocus()
    queueSample()
  }
  document.ondragover = (e) => {
    if (!Array.from(e.dataTransfer.types).includes('Files')) return
    e.preventDefault()
    if (isPositioning()) {
      e.dataTransfer.dropEffect = 'none'
      return
    }
    e.dataTransfer.dropEffect = 'copy'
    document.body.classList.add('drag')
  }
  document.ondragleave = (e) => {
    if (!e.relatedTarget) document.body.classList.remove('drag')
  }
  document.ondrop = (e) => {
    e.preventDefault()
    document.body.classList.remove('drag')
    if (!isPositioning() && e.dataTransfer.files.length) {
      if (panel.open) openPanel(true)
      importFiles([...e.dataTransfer.files])
    }
  }

  reduce.addEventListener?.('change', () => {
    if (reduce.matches) stopFade?.()
  })
  function start() {
    restored = restoreWallpaper()
  }
  return {
    get ready() {
      return restored
    },
    flushed: () => writes,
    preparePhoto,
    setBusy,
    start,
    album,
    albumKey,
    prefs,
    pauseSlides,
    positionPhoto,
    planSlide,
    cancelPending,
    syncGallery,
    stepSlide,
    get transition() {
      return transition
    },
    get depth() {
      return depth
    },
    get layer() {
      return paper?.parentElement
    },
    get paper() {
      return paper
    },
    get crop() {
      return crop
    },
    get active() {
      return active
    },
    get hasPhoto() {
      return hasPhoto
    },
    get focusX() {
      return focusX
    },
    get focusY() {
      return focusY
    },
    get busy() {
      return busy
    },
  }
}
