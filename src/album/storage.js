export function remember(place, action, blob) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('ZheshiPhotos', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('backgrounds')
    req.onerror = () => reject(req.error)
    req.onsuccess = () => {
      const db = req.result
      try {
        const tr = db.transaction('backgrounds', action === 'get' ? 'readonly' : 'readwrite')
        const st = tr.objectStore('backgrounds')
        const result =
          action === 'put' ? st.put(blob, place) : action === 'get' ? st.get(place) : st.delete(place)
        tr.oncomplete = () => resolve(result.result)
        tr.onabort = () => reject(tr.error)
      } catch (err) {
        reject(err)
      } finally {
        db.close()
      }
    }
  })
}

// Write preferences only once the image request succeeds. Restore the old
// keys on a quota error or aborted transaction, before reporting failure.
export function restoreData(place, items, values) {
  const prior = Object.keys(values).map((k) => [k, localStorage.getItem(k)])
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('ZheshiPhotos', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('backgrounds')
    req.onerror = () => reject(req.error)
    req.onsuccess = () => {
      const db = req.result
      const tx = db.transaction('backgrounds', 'readwrite')
      const store = tx.objectStore('backgrounds')
      let written = 0
      tx.oncomplete = () => resolve()
      tx.onabort = () => {
        try {
          for (const [k] of prior.slice(0, written)) localStorage.removeItem(k)
          for (const [k, value] of prior.slice(0, written))
            if (value !== null) localStorage.setItem(k, value)
        } finally {
          reject(tx.error || Error('Storage unavailable'))
        }
      }
      try {
        // Cache entries are keyed by this album's path and previous IDs.
        store.delete(IDBKeyRange.bound([place, 'depth-1'], [place, 'depth-1', []]))
        const put = items.length ? store.put({ version: 2, items }, place) : store.delete(place)
        put.onsuccess = () => {
          try {
            for (const [key, value] of Object.entries(values)) {
              localStorage.setItem(key, JSON.stringify(value))
              written++
            }
          } catch {
            tx.abort()
          }
        }
      } catch {
        tx.abort()
      }
      db.close()
    }
  })
}
