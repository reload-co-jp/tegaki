import type { Note, Page, Stroke } from "./types"

const DB_NAME = "tegaki"
// スキーマ変更時は VERSION を上げ、upgrade に oldVersion 別の移行処理を追記する
const VERSION = 1

type StoreName = "notes" | "pages" | "strokes"

const upgrade = (db: IDBDatabase, oldVersion: number) => {
  if (oldVersion < 1) {
    db.createObjectStore("notes", { keyPath: "id" })
    db.createObjectStore("pages", { keyPath: "id" }).createIndex(
      "noteId",
      "noteId"
    )
    const strokes = db.createObjectStore("strokes", { keyPath: "id" })
    strokes.createIndex("noteId", "noteId")
    strokes.createIndex("pageId", "pageId")
  }
}

let dbPromise: Promise<IDBDatabase> | null = null
const open = () =>
  (dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION)
    req.onupgradeneeded = (e) => upgrade(req.result, e.oldVersion)
    req.onsuccess = () => {
      req.result.onclose = () => (dbPromise = null)
      resolve(req.result)
    }
    req.onerror = () => {
      dbPromise = null
      reject(req.error)
    }
  }))

const transaction = async (
  stores: StoreName | StoreName[],
  mode: IDBTransactionMode = "readonly"
) => {
  try {
    return (await open()).transaction(stores, mode)
  } catch (e) {
    // iOS Safari はバックグラウンド復帰後に接続が無言で切れる (InvalidStateError)。開き直して1回だけ再試行
    if ((e as DOMException).name !== "InvalidStateError") throw e
    dbPromise = null
    return (await open()).transaction(stores, mode)
  }
}

const done = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })

/** 複数ストアを1トランザクションで書き込む */
export const write = async (
  stores: StoreName[],
  fn: (s: Record<StoreName, IDBObjectStore>) => void
) => {
  const tx = await transaction(stores, "readwrite")
  const s = Object.fromEntries(stores.map((n) => [n, tx.objectStore(n)]))
  fn(s as Record<StoreName, IDBObjectStore>)
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = tx.onabort = () => reject(tx.error)
  })
}

export const getAllNotes = async () =>
  done<Note[]>((await transaction("notes")).objectStore("notes").getAll())

export const getNote = async (id: string) =>
  done<Note | undefined>(
    (await transaction("notes")).objectStore("notes").get(id)
  )

const byNote = async <T>(store: StoreName, noteId: string) =>
  done<T[]>(
    (await transaction(store)).objectStore(store).index("noteId").getAll(noteId)
  )

export const getNoteData = async (noteId: string) => ({
  pages: await byNote<Page>("pages", noteId),
  strokes: await byNote<Stroke>("strokes", noteId),
})

const deleteByIndex = (store: IDBObjectStore, index: string, key: string) => {
  store.index(index).getAllKeys(key).onsuccess = (e) => {
    for (const k of (e.target as IDBRequest<IDBValidKey[]>).result)
      store.delete(k)
  }
}

export const deleteNote = (noteId: string) =>
  write(["notes", "pages", "strokes"], (s) => {
    s.notes.delete(noteId)
    deleteByIndex(s.pages, "noteId", noteId)
    deleteByIndex(s.strokes, "noteId", noteId)
  })

export const deletePage = (note: Note, pageId: string) =>
  write(["notes", "pages", "strokes"], (s) => {
    s.notes.put(note)
    s.pages.delete(pageId)
    deleteByIndex(s.strokes, "pageId", pageId)
  })
