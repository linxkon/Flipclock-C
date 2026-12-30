import { fetchPhoto } from './nas.js'

// Keep the original database version so other single-file releases can still
// open their own albums. String keys hold indexes, array keys hold binary data.
function transaction(mode, work) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('ZheshiPhotos', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('backgrounds')
    req.onerror = () => reject(req.error)
    req.onsuccess = () => {
      const db = req.result
      let tx
      try {
        tx = db.transaction('backgrounds', mode)
        tx.onabort = () => reject(tx.error || Error('Storage unavailable'))
        const result = work(tx.objectStore('backgrounds'))
        tx.oncomplete = () => resolve(result?.result)
      } catch (err) {
        tx?.abort()
        reject(err)
      } finally {
        db.close()
      }
    }
  })
}

export function remember(key, action, blob) {
  return transaction(action === 'get' ? 'readonly' : 'readwrite', (store) =>
    action === 'put' ? store.put(blob, key) : action === 'get' ? store.get(key) : store.delete(key),
  )
}

const photoKey = (place, id, kind) => [place, 'photo-3', id, kind]
const range = (...prefix) => IDBKeyRange.bound(prefix, [...prefix, []])

export function readPhoto(place, item, kind, signal) {
  if (item.nas) return fetchPhoto(item, kind, signal)
  if (item.blob) return item[kind] || item.blob
  return remember(photoKey(place, item.id, item[kind + 'Stored'] ? kind : 'blob'), 'get')
}

// Backups are the only normal operation that needs every original.
export async function originals(place, items) {
  const result = []
  for (let i = 0; i < items.length; i += 32) {
    const batch = items.slice(i, i + 32).map(({ id, blob }) => ({ id, blob }))
    if (batch.some((entry) => !entry.blob))
      await transaction('readonly', (store) => {
        for (const entry of batch) {
          if (entry.blob) continue
          const req = store.get(photoKey(place, entry.id, 'blob'))
          req.onsuccess = () => {
            entry.blob = req.result
          }
        }
      })
    result.push(...batch)
  }
  return result
}

function putAlbum(store, place, items) {
  const index = items.map(
    ({ id, size, pixels, video, displayStored, thumbStored, blob, display, thumb }) => {
      if (blob) {
        store.put(blob, photoKey(place, id, 'blob'))
        if (display) store.put(display, photoKey(place, id, 'display'))
        if (thumb) store.put(thumb, photoKey(place, id, 'thumb'))
      }
      return { id, size, pixels, video, displayStored, thumbStored }
    },
  )
  return items.length ? store.put({ version: 3, items: index }, place) : store.delete(place)
}

// Only release session blobs after the index and every new record commit.
export async function savePhotos(place, items, removed) {
  await transaction('readwrite', (store) => {
    for (const id of removed) store.delete(range(place, 'photo-3', id))
    putAlbum(store, place, items)
  })
  for (const item of items) {
    if (!item.blob) continue
    delete item.blob
    delete item.display
    delete item.thumb
  }
}

export async function restoreData(place, items, values) {
  const prior = Object.keys(values).map((k) => [k, localStorage.getItem(k)])
  let written = 0
  try {
    await transaction('readwrite', (store) => {
      store.delete(range(place, 'depth-1'))
      store.delete(range(place, 'photo-3'))
      const put = putAlbum(store, place, items)
      put.onsuccess = () => {
        try {
          for (const [key, value] of Object.entries(values)) {
            localStorage.setItem(key, JSON.stringify(value))
            written++
          }
        } catch {
          store.transaction.abort()
        }
      }
    })
  } catch (error) {
    for (const [k] of prior.slice(0, written)) localStorage.removeItem(k)
    for (const [key, value] of prior.slice(0, written))
      if (value !== null) localStorage.setItem(key, value)
    throw error
  }
}
