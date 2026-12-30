import { t } from '../i18n.js'

const sourceKey = 'flipclock.source'
const optionsKey = 'flipclock.nas'
const hosted = document.documentElement.hasAttribute('data-nas')
let local = false
try {
  local = localStorage.getItem(sourceKey) === 'local'
} catch {}
export const remote = hosted && !local

export function initSources($, blocked) {
  if (!hosted) return
  document.documentElement.toggleAttribute('data-remote', remote)
  $('sources').hidden = false
  $('nasOptions').hidden = !remote
  for (const name of ['nas', 'local']) {
    const button = $(name + 'Source')
    const current = (name === 'nas') === remote
    button.setAttribute('aria-pressed', String(current))
    button.onclick = async () => {
      if (current || (await blocked())) return
      localStorage.setItem(sourceKey, name)
      location.reload()
    }
  }
}

export async function fetchPhoto(item, kind, signal) {
  const size = kind === 'thumb' ? 'thumb' : 'play'
  const response = await fetch('/api/photo/' + item.id + '/' + size, { signal })
  if (!response.ok) throw Error('Photo unavailable')
  return response.blob()
}

function tree(folders) {
  const root = { path: '', children: new Map(), ids: [], count: 0 }
  for (const [path, ids] of folders) {
    let node = root
    node.count += ids.length
    for (const name of path ? path.split('/') : []) {
      if (!node.children.has(name))
        node.children.set(name, {
          name,
          path: node.path ? node.path + '/' + name : name,
          children: new Map(),
          ids: [],
          count: 0,
        })
      node = node.children.get(name)
      node.count += ids.length
      node.cover ??= ids[0]
    }
    node.ids = ids
  }
  return root
}

export function nasLibrary($, replace, hasPhoto) {
  let rules = new Map([['', true]])
  let shuffle = true
  try {
    const saved = JSON.parse(localStorage.getItem(optionsKey))
    if (saved) {
      rules = new Map(saved.rules)
      shuffle = saved.shuffle
    }
  } catch {}
  let draft = new Map(rules)
  const expanded = new Set([''])
  const treeBox = $('folderTree')
  const message = $('nasMessage')
  let root,
    edge,
    revision,
    generation = 0
  const observe = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue
        target.src = '/api/photo/' + target.dataset.id + '/thumb'
        observe.unobserve(target)
      }
    },
    { root: treeBox },
  )

  // Inherited selections also cover future subfolders. More specific choices win.
  function collect(node, choices, ids, inherited = false) {
    const selected = choices.get(node.path) ?? inherited
    let count = selected ? node.ids.length : 0
    if (selected && ids) for (const id of node.ids) ids.push(id)
    for (const child of node.children.values()) count += collect(child, choices, ids, selected)
    node.selected = count
    return count
  }

  function draw() {
    if (!root) return
    const count = collect(root, draft)
    $('nasCount').textContent = t('已选 {0} / {1}', count, root.count)
    $('applyFolders').disabled = !count
    observe.disconnect()
    treeBox.replaceChildren()
    function row(node, level) {
      const line = document.createElement('div')
      const label = document.createElement('label')
      const name = document.createElement('span')
      const amount = document.createElement('small')
      const check = document.createElement('input')
      name.textContent = node.name || t('全部照片')
      name.title = node.path
      amount.textContent = node.count
      check.type = 'checkbox'
      check.checked = !!node.count && node.count === node.selected
      check.indeterminate = !!node.selected && !check.checked
      check.onchange = () => {
        for (const key of draft.keys())
          if (!node.path || key.startsWith(node.path + '/')) draft.delete(key)
        draft.set(node.path, check.checked)
        const top = treeBox.scrollTop
        draw()
        treeBox.scrollTop = top
      }
      label.append(check)
      line.style.paddingLeft = Math.min(5, Math.max(0, level - 1)) * 12 + 'px'
      if (node.cover) {
        const cover = document.createElement('img')
        cover.alt = ''
        cover.dataset.id = node.cover
        observe.observe(cover)
        label.append(cover)
      }
      label.append(name, amount)
      line.append(label)
      if (node.path && node.children.size) {
        const toggle = document.createElement('button')
        const open = expanded.has(node.path)
        toggle.textContent = open ? '⌄' : '›'
        toggle.setAttribute('aria-expanded', String(open))
        toggle.setAttribute('aria-label', t('展开或收起 {0}', node.name))
        toggle.onclick = () => {
          if (open) expanded.delete(node.path)
          else expanded.add(node.path)
          const top = treeBox.scrollTop
          draw()
          treeBox.scrollTop = top
        }
        line.append(toggle)
      }
      treeBox.append(line)
      if (expanded.has(node.path)) for (const child of node.children.values()) row(child, level + 1)
    }
    row(root, 0)
  }

  async function play() {
    if (!root) return
    const ticket = ++generation
    const ids = []
    collect(root, rules, ids)
    if (shuffle) {
      for (let i = ids.length - 1; i > 0; i--) {
        const other = Math.floor(Math.random() * (i + 1))
        ;[ids[i], ids[other]] = [ids[other], ids[i]]
      }
    }
    message.textContent = !root.count
      ? t('没有找到照片，请检查相册目录和权限。')
      : !ids.length
        ? t('所选相册没有照片，请重新选择。')
        : t('正在准备照片…')
    await replace(ids, edge)
    if (ticket !== generation) return
    if (hasPhoto()) message.textContent = ''
    else if (ids.length) message.textContent = t('连接失败，稍后自动重试。')
  }
  function save() {
    try {
      localStorage.setItem(optionsKey, JSON.stringify({ rules: [...rules], shuffle }))
    } catch {}
  }
  $('shuffle').checked = shuffle
  $('shuffle').onchange = (event) => {
    shuffle = event.target.checked
    save()
    play()
  }
  $('applyFolders').onclick = () => {
    rules = new Map(draft)
    save()
    $('nasFolders').open = false
    play()
  }
  $('nasFolders').ontoggle = () => {
    if (!$('nasFolders').open) {
      draft = new Map(rules)
      draw()
    }
  }
  async function refresh() {
    let delay = 60000
    try {
      const state = await (await fetch('/api/status')).json()
      if (state.failed) throw Error()
      if (!state.revision) {
        message.textContent = t('正在扫描照片…')
        delay = 2000
      } else if (state.revision !== revision || (!hasPhoto() && root?.selected)) {
        const response = await fetch('/api/library')
        const library = await response.json()
        root = tree(library.folders)
        edge = library.playback
        revision = response.headers.get('X-Revision')
        draw()
        await play()
      } else if (hasPhoto()) message.textContent = ''
    } catch {
      message.textContent = t('连接失败，稍后自动重试。')
      delay = 10000
    }
    setTimeout(refresh, delay)
  }
  return {
    start() {
      message.textContent = t('正在连接 NAS…')
      return refresh()
    },
    draw,
  }
}
