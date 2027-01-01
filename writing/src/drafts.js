let database
function openDatabase() {
  if (!database) database = new Promise((resolve, reject) => {
    const request = indexedDB.open('levia-writing-drafts', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('drafts', { keyPath: 'key' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  }).catch((error) => {
    database = null
    throw error
  })
  return database
}
async function transact(mode, action) {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('drafts', mode)
    const request = action(tx.objectStore('drafts'))
    tx.oncomplete = () => resolve(request?.result)
    tx.onabort = tx.onerror = () => reject(tx.error || request?.error)
  })
}
export const writeDraft = (draft) => transact('readwrite', (store) => store.put(draft))

export async function findDraft(userId, path) {
  const prefix = `blog-writing:${userId}:${path || 'new'}:`
  const drafts = await transact('readonly', (store) => store.getAll())
  return drafts
    .filter((draft) => draft.key?.startsWith(prefix) && !draft.submittedAt)
    .sort((a, b) => b.updatedAt - a.updatedAt)[0]
}

export async function markDraftsSubmitted(userId, path, through, target) {
  const prefix = `blog-writing:${userId}:${path || 'new'}:`
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('drafts', 'readwrite')
    const store = tx.objectStore('drafts')
    const request = store.getAll()
    request.onsuccess = () => {
      for (const draft of request.result) {
        if (
          draft.key?.startsWith(prefix) &&
          !draft.submittedAt &&
          draft.updatedAt <= through
        ) {
          store.put({ ...draft, submittedAt: Date.now(), submittedTo: target })
        }
      }
    }
    tx.oncomplete = () => resolve()
    tx.onabort = tx.onerror = () => reject(tx.error || request.error)
  })
}

function replace(value, replacements) {
  if (typeof value === 'string') {
    for (const [from, to] of replacements) value = value.split(from).join(to)
    return value
  }
  if (Array.isArray(value)) return value.map((item) => replace(item, replacements))
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replace(item, replacements)]))
  return value
}
export function packDraft(key, baseSha, data, body, pending) {
  const files = []
  const replacements = []
  for (const [url, item] of pending) {
    const marker = '__LEVIA_PENDING_MEDIA_' + files.length + '__'
    files.push({ ...item })
    replacements.push([url, marker])
  }
  return {
    key,
    baseSha: baseSha || null,
    data: replace(data, replacements),
    body: replace(body, replacements),
    files,
    updatedAt: Date.now(),
  }
}
export function unpackDraft(draft) {
  const files = draft.files.map((item, index) => ({
    ...item,
    url: URL.createObjectURL(item.file),
    marker: '__LEVIA_PENDING_MEDIA_' + index + '__',
  }))
  const replacements = files.map((item) => [item.marker, item.url])
  return {
    data: replace(draft.data, replacements),
    body: replace(draft.body, replacements),
    files,
  }
}

export const readCover = key => transact('readonly', store=>store.get(key))
export const dropCover = key => transact('readwrite', store=>store.delete(key))
