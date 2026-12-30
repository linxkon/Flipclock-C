import { diagnostic, slideMetric } from '../diagnostics.js'
import { t } from '../i18n.js'
import { dropDepth } from '../depth/cache.js'
import { remember as readWrite, savePhotos } from './storage.js'
import { createEntry, preparePhoto } from './prepare.js'
import { playback } from './playback.js'
import { photoSwipe } from './swipe.js'
import { initSources, nasLibrary, remote } from './nas.js'
import { filmstrip } from './strip.js'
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
  prepareScene,
  openPanel,
}) {
  const place = location.pathname
  const sourceKey = remote ? key + '.nas' : key
  let depth = null
  let transition = null
  let restored
  let hasPhoto = false,
    focusX = 50,
    focusY = 50,
    paper = null
  let crop
  const focusKey = key + '.focus.' + place,
    albumKey = sourceKey + '.album.' + place

  const clamp = (v) => Math.max(0, Math.min(100, v))
  const album = []
  const player = playback(place, album, (item, img) => {
    const [x, y] = getFocus(item.id)
    prepareScene(img, photoCrop(img, x, y), x, y)
  })
  const strip = filmstrip($('strip'), album, selectPhoto, removePhoto, () => busy)
  const cursorKey = sourceKey + '.cursor.' + place
  let active = -1,
    requested = -1,
    slideTimer = 0,
    deadline = 0,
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
    prefs.current = JSON.parse(localStorage.getItem(cursorKey)) || prefs.current
  } catch {}
  function saveAlbumState(automatic = false) {
    prefs.current = album[active]?.id || ''
    try {
      // Automatic playback should not serialize thousands of focus points.
      if (!automatic) localStorage.setItem(albumKey, JSON.stringify(prefs))
      localStorage.setItem(cursorKey, JSON.stringify(prefs.current))
    } catch {}
  }
  function photoCrop(paper, focusX, focusY) {
    const width = paper.videoWidth || paper.naturalWidth
    const height = paper.videoHeight || paper.naturalHeight
    const scale = Math.max(innerWidth / width, innerHeight / height)
    const align = (focus, view, image) =>
      image - view < 1 ? 50 : clamp((focus * image - 50 * view) / (image - view))
    const px = align(focusX, innerWidth, width * scale)
    const py = align(focusY, innerHeight, height * scale)
    const iw = width * scale,
      ih = height * scale
    const left = ((iw - innerWidth) * px) / 100,
      top = ((ih - innerHeight) * py) / 100
    return {
      position: px + '% ' + py + '%',
      x: left / scale,
      y: top / scale,
      w: innerWidth / scale,
      h: innerHeight / scale,
      fx: clamp((((iw * focusX) / 100 - left) * 100) / innerWidth),
      fy: clamp((((ih * focusY) / 100 - top) * 100) / innerHeight),
    }
  }
  function positionPhoto() {
    const x = focusX + '%',
      y = focusY + '%'
    if (paper?.naturalWidth || paper?.videoWidth) {
      crop = photoCrop(paper, focusX, focusY)
      paper.style.objectPosition = crop.position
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
  function planSlide(continuing = false) {
    pauseSlides()
    if (!panel.open) strip.hide()
    if (
      active < 0 ||
      !prefs.play ||
      album.length < 2 ||
      document.hidden ||
      busy ||
      grabbing ||
      isPositioning() ||
      panel.open ||
      document.activeElement === $('periodInput')
    ) {
      if (requested === active) player.plan(active, false)
      return
    }
    player.plan(active, true)
    const delay = prefs.period * prefs.unit * 1000
    const now = performance.now()
    // Correct up to 40ms of drift. Longer stalls restart the cadence.
    deadline = continuing ? Math.max(deadline, now - 40) + delay : now + delay
    slideTimer = setTimeout(() => stepSlide(1, true), deadline - now)
  }
  function syncGallery() {
    $('photoCount').textContent = active + 1 + ' / ' + album.length
    $('multi').hidden = album.length < 2
    $('autoPhoto').checked = prefs.play
    $('interval').hidden = !prefs.play
    $('periodInput').value = prefs.period
    $('periodInput').max = 86400 / prefs.unit
    $('periodUnit').value = String(prefs.unit)
    strip.sync(active)
  }
  function pauseSlides() {
    clearTimeout(slideTimer)
    player.stop()
  }
  function cancelPending() {
    ++revision
    requested = active
    pauseSlides()
  }
  let spareLayer
  function recycle(layer) {
    if (!layer) return
    layer.remove()
    player.detach(layer.querySelector('img, video'))
    for (const animation of layer.getAnimations?.() || []) animation.cancel()
    layer.replaceChildren()
    layer.removeAttribute('style')
    spareLayer = layer
  }
  function syncVideo() {
    if (!showing?.video) return
    if (document.hidden) paper.pause()
    else if (paper.paused) {
      const video = paper
      video.play().catch((error) => {
        if (paper === video && error.name === 'NotAllowedError')
          show(t('点按屏幕播放视频'))
      })
    }
  }
  document.addEventListener('visibilitychange', syncVideo)
  document.addEventListener('click', syncVideo)
  document.addEventListener('keydown', syncVideo)
  function putOnScreen(img, automatic) {
    stopFade?.()
    const old = paper?.parentElement
    paper = img
    const layer = spareLayer || document.createElement('div')
    spareLayer = null
    layer.className = 'wallpaper'
    layer.append(img)
    if (!showing.video) img.alt = ''
    positionPhoto()
    $('bloom').before(layer)
    syncVideo()
    // Leave the last image fully opaque below the incoming one, avoiding a dark flash.
    if (!old || reduce.matches || !img.animate) {
      recycle(old)
      return
    }
    const ms = automatic ? Math.min(1100, prefs.period * prefs.unit * 450) : 370
    const fade = layer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms, easing: 'ease-in-out' })
    transition = fade
    const done = () => {
      if (stopFade !== done) return
      transition = null
      stopFade = null
      fade.cancel()
      recycle(old)
    }
    stopFade = done
    fade.onfinish = done
  }
  let showing
  async function selectPhoto(index, automatic = false, skips = 0) {
    if (!album.length || busy) return
    const start = performance.now()
    const ticket = ++revision
    pauseSlides()
    requested = (index + album.length) % album.length
    const item = album[requested]
    if (requested === active && item === showing) {
      planSlide()
      return
    }
    if (!automatic) player.trim(new Set([showing, item]))
    const cached = player.ready(item)
    let frame
    try {
      frame = await player.get(item)
      if (!automatic) await frame.depth
    } catch {
      if (ticket !== revision) return
      diagnostic('slide-error', { index: requested + 1, automatic })
      if ((automatic && active >= 0) || (remote && active < 0)) {
        const next = (requested + 1) % album.length
        if (next !== active && (!remote || skips < Math.min(4, album.length - 1)))
          return selectPhoto(next, automatic, skips + 1)
      }
      // Keep the last good frame and continue past a bad batch at the next interval.
      if (!remote || !automatic) requested = active
      sayPhoto(t('无法显示背景，请换一个文件。'))
      planSlide()
      return
    }
    if (ticket !== revision) return
    if (automatic && (!prefs.play || document.hidden || grabbing || isPositioning() || panel.open)) {
      requested = active
      planSlide()
      return
    }
    const ready = performance.now()
    const { img } = frame
    depth = frame.map
    showing = item
    if (!depth && automatic)
      frame.depth.then((map) => {
        if (map && paper === img && !depth) {
          depth = map
          queueSample()
        }
      })
    active = requested
    ;[focusX, focusY] = getFocus(item.id)
    putOnScreen(img, automatic)
    $('thumb').src = frame.preview || img.src
    if (!hasPhoto) {
      hasPhoto = true
      render()
    } else size()
    if (automatic) $('photoCount').textContent = active + 1 + ' / ' + album.length
    else syncGallery()
    saveAlbumState(automatic)
    slideMetric(
      active + 1,
      automatic,
      automatic ? Math.max(0, start - deadline) : 0,
      ready - start,
      performance.now() - ready,
      frame,
      cached,
    )
    planSlide(automatic)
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
  const removedIds = new Set()
  function releaseEntry(item) {
    dropDepth(item)
    removedIds.add(item.id)
    delete prefs.points[item.id]
    forget(item.id)
  }
  let writes = Promise.resolve(),
    writeVersion = 0
  function persistImages() {
    const ticket = ++writeVersion
    const items = album.slice()
    const removed = [...removedIds]
    writes = writes
      .then(async () => {
        await savePhotos(place, items, removed)
        for (const id of removed) removedIds.delete(id)
      })
      .catch(() => {
        diagnostic('album-write-error')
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
    for (const id of ['pick', 'addPhotos', 'replace', 'prevPhoto', 'nextPhoto']) $(id).disabled = busy
    strip.setBusy(busy)
  }
  async function restoreWallpaper() {
    try {
      const saved = await readWrite(place, 'get')
      if (!saved) return
      if (saved.version === 3 && Array.isArray(saved.items)) {
        for (const item of saved.items)
          if (typeof item?.id === 'string' && item.size > 0) album.push(item)
      } else if (saved.version === 2 && Array.isArray(saved.items)) {
        for (const { id, blob, thumb, display } of saved.items) {
          if (typeof id === 'string' && blob?.type?.startsWith('image/'))
            album.push(createEntry(id, blob, thumb, display))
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
      if (saved.version !== 3) persistImages()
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
    if (remote || !files.length || busy) return
    cancelPending()
    setBusy(true)
    const additions = []
    const target = replace && active >= 0 ? active : album.length
    let added = 0
    try {
      for (const [i, file] of files.entries()) {
        if (files.length > 1) $('status').textContent = t('正在读取 ') + (i + 1) + ' / ' + files.length
        const item = await preparePhoto(file, Date.now().toString(36) + '-' + ++itemNo, files.length > 3)
        if (!item) continue
        additions.push(item)
        added++
        // Checkpoint large appends so completed batches can release their files.
        // A replacement stays atomic with the removal of its old record.
        if (!replace && additions.length === 64 && i + 1 < files.length) {
          album.push(...additions.splice(0))
          await persistImages()
        }
      }
    } finally {
      setBusy(false)
    }
    if (!added) {
      sayPhoto(t('无法读取，请选择图片或浏览器能播放的 MP4、WebM 视频。'))
      planSlide()
      return
    }
    const replacing = replace && active >= 0
    const removed = album.splice(replacing ? target : album.length, replacing ? 1 : 0, ...additions)
    await selectPhoto(target)
    removed.forEach(releaseEntry)
    saveAlbumState()
    const skipped = files.length - added
    if (skipped) sayPhoto(t('已添加 {0} 项，跳过 {1} 个无法读取的文件。', added, skipped))
    else {
      $('status').textContent = t('图片和视频仅保存在当前浏览器，不会上传。')
    }
    await persistImages()
  }
  async function removePhoto(idx) {
    if (remote || busy || !album[idx]) return
    cancelPending()
    const [old] = album.splice(idx, 1)
    // Start the local write before decoding the replacement or switching sources.
    releaseEntry(old)
    $('status').textContent = t('图片和视频仅保存在当前浏览器，不会上传。')
    const saved = persistImages()
    const changePhoto = active === idx || active < 0
    active = requested = changePhoto ? -1 : active - Number(idx < active)
    syncGallery()
    if (!changePhoto) planSlide()
    else if (album.length) await selectPhoto(idx % album.length)
    else clearWallpaper()
    saveAlbumState()
    await saved
  }
  function clearWallpaper() {
    stopFade?.()
    player.trim(new Set())
    recycle(paper?.parentElement)
    showing = null
    depth = null
    paper = null
    hasPhoto = false
    $('thumb').removeAttribute('src')
    focusX = focusY = 50
    render()
    planSlide()
  }
  async function replaceLibrary(ids, edge) {
    cancelPending()
    const current = showing?.id || prefs.current
    const start = ids.indexOf(current)
    album.length = 0
    for (const id of ids)
      album.push(id === showing?.id && edge === showing.edge ? showing : { id, nas: true, edge })
    active = requested = showing ? start : -1
    if (active < 0 && showing) clearWallpaper()
    syncGallery()
    if (ids.length) await selectPhoto(Math.max(0, start))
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
    if (remote || isPositioning()) {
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
    if (!remote && !isPositioning() && e.dataTransfer.files.length) {
      if (panel.open) openPanel('bgTab')
      importFiles([...e.dataTransfer.files])
    }
  }

  reduce.addEventListener?.('change', () => {
    if (reduce.matches) stopFade?.()
  })
  const library = remote ? nasLibrary($, replaceLibrary, () => hasPhoto) : null
  function refreshSource() {
    if (!remote) return
    $('status').textContent = t('NAS 原片只读，设置保存在当前浏览器。')
    library.draw()
  }
  function start() {
    initSources($, async () => {
      if (busy) return true
      await writes
      return busy
    })
    refreshSource()
    restored = remote ? library.start() : restoreWallpaper()
  }
  return {
    get frameCount() {
      return player.count
    },
    get ready() {
      return restored
    },
    flushed: () => writes,
    refreshSource,
    preparePhoto,
    setBusy,
    start,
    album,
    albumKey,
    cursorKey,
    prefs,
    pauseSlides,
    positionPhoto,
    planSlide,
    cancelPending,
    syncGallery,
    stepSlide,
    swiping: photoSwipe(
      $('stage'),
      () => album.length > 1 && !busy && !panel.open && !isPositioning(),
      stepSlide,
    ),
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
    get isVideo() {
      return !!showing?.video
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
