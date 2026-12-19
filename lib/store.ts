import { create } from "zustand"
import * as db from "./db"
import type { Note, Op, Page, Stroke, Template, Tool } from "./types"

export const uid = () =>
  // randomUUID は secure context 限定 (LAN の http で実機検証する場合に備えフォールバック)
  crypto.randomUUID?.() ??
  Date.now().toString(36) + Math.random().toString(36).slice(2)

type SaveStatus = "saved" | "saving" | "error"

type State = {
  notes: Note[]
  note: Note | null
  pages: Page[]
  pageIndex: number
  /** ストローク変更カウンタ。エンジンが購読して再描画する */
  rev: number
  tool: Tool
  color: string
  size: number
  selection: string[]
  canUndo: boolean
  canRedo: boolean
  saveStatus: SaveStatus
  /** ペン入力を検出したら指はスクロール・ズーム専用にする */
  penDetected: boolean
  fingerDraw: boolean
  zoom: number
}

export const useStore = create<State>(() => ({
  notes: [],
  note: null,
  pages: [],
  pageIndex: 0,
  rev: 0,
  tool: "pen",
  color: "#1a1a1a",
  size: 2.5,
  selection: [],
  canUndo: false,
  canRedo: false,
  saveStatus: "saved",
  penDetected: false,
  fingerDraw: false,
  zoom: 1,
}))
const set = useStore.setState
const get = useStore.getState

// ストローク本体は React の状態に載せない (描画中の再レンダリング回避)
const strokesByPage = new Map<string, Stroke[]>()
const history = new Map<string, { undo: Op[]; redo: Op[] }>()
const HISTORY_LIMIT = 200

export const currentPage = (): Page | undefined => get().pages[get().pageIndex]
export const pageStrokes = (pageId: string) => strokesByPage.get(pageId) ?? []

const hist = (pageId: string) => {
  let h = history.get(pageId)
  if (!h) history.set(pageId, (h = { undo: [], redo: [] }))
  return h
}

const bump = () => {
  const p = currentPage()
  const h = p && history.get(p.id)
  const ids = new Set(p ? pageStrokes(p.id).map((s) => s.id) : [])
  set((s) => ({
    rev: s.rev + 1,
    canUndo: !!h?.undo.length,
    canRedo: !!h?.redo.length,
    selection: s.selection.filter((id) => ids.has(id)),
  }))
}

const fail = (e: unknown) => {
  console.error(e)
  set({ saveStatus: "error" })
}

// ---- 自動保存 ----

const pending = new Map<string, Stroke | null>()
let noteDirty = false
let timer: ReturnType<typeof setTimeout> | undefined

const scheduleSave = () => {
  noteDirty = true
  set({ saveStatus: "saving" })
  clearTimeout(timer)
  timer = setTimeout(flush, 400)
}

export const flush = async () => {
  clearTimeout(timer)
  if (!pending.size && !noteDirty) return
  const batch = [...pending]
  pending.clear()
  noteDirty = false
  const note = get().note
  const updated = note && { ...note, updatedAt: Date.now() }
  try {
    await db.write(["strokes", "notes"], (s) => {
      for (const [id, stroke] of batch)
        if (stroke) s.strokes.put(stroke)
        else s.strokes.delete(id)
      if (updated) s.notes.put(updated)
    })
    if (updated && get().note?.id === updated.id)
      set({ note: { ...get().note, updatedAt: updated.updatedAt } })
    if (!pending.size) set({ saveStatus: "saved" })
  } catch (e) {
    // 失敗分は次回保存で再試行 (後から来た変更を優先)
    for (const [id, stroke] of batch)
      if (!pending.has(id)) pending.set(id, stroke)
    noteDirty = true
    fail(e)
  }
}

// ---- ストローク操作 / Undo・Redo ----

const applyOp = (op: Op, inverse: boolean) => {
  const removed = inverse ? op.added : op.removed
  const added = inverse ? op.removed : op.added
  const ids = new Set(removed.map((s) => s.id))
  strokesByPage.set(
    op.pageId,
    pageStrokes(op.pageId)
      .filter((s) => !ids.has(s.id))
      .concat(added)
      .sort((a, b) => a.createdAt - b.createdAt)
  )
  for (const s of removed) pending.set(s.id, null)
  for (const s of added) pending.set(s.id, s)
  scheduleSave()
  bump()
}

export const commit = (op: Op) => {
  if (!op.removed.length && !op.added.length) return
  const h = hist(op.pageId)
  h.undo.push(op)
  if (h.undo.length > HISTORY_LIMIT) h.undo.shift()
  h.redo = []
  applyOp(op, false)
}

const step = (from: "undo" | "redo") => {
  const p = currentPage()
  if (!p) return
  const h = hist(p.id)
  const op = h[from].pop()
  if (!op) return
  h[from === "undo" ? "redo" : "undo"].push(op)
  applyOp(op, from === "undo")
}
export const undo = () => step("undo")
export const redo = () => step("redo")

export const deleteSelection = () => {
  const p = currentPage()
  const sel = new Set(get().selection)
  if (!p || !sel.size) return
  commit({
    pageId: p.id,
    removed: pageStrokes(p.id).filter((s) => sel.has(s.id)),
    added: [],
  })
}

/** 現在ページのストロークを全削除 (Undo 可能) */
export const clearPage = () => {
  const p = currentPage()
  if (!p) return
  commit({ pageId: p.id, removed: pageStrokes(p.id), added: [] })
}

// ---- ノート管理 ----

export const loadNotes = async () => {
  try {
    const notes = await db.getAllNotes()
    set({ notes: notes.sort((a, b) => b.updatedAt - a.updatedAt) })
  } catch (e) {
    fail(e)
  }
}

export const createNote = async () => {
  const now = Date.now()
  const id = uid()
  const page: Page = { id: uid(), noteId: id, template: "lined" }
  const note: Note = {
    id,
    title: `ノート ${new Date(now).toLocaleDateString("ja-JP")}`,
    pageIds: [page.id],
    createdAt: now,
    updatedAt: now,
  }
  await db.write(["notes", "pages"], (s) => {
    s.notes.put(note)
    s.pages.put(page)
  })
  return id
}

export const renameNote = async (note: Note, title: string) => {
  const n = { ...note, title, updatedAt: Date.now() }
  try {
    await db.write(["notes"], (s) => s.notes.put(n))
    set((s) => ({
      notes: s.notes.map((x) => (x.id === n.id ? n : x)),
      note: s.note?.id === n.id ? { ...s.note, title } : s.note,
    }))
  } catch (e) {
    fail(e)
  }
}

export const removeNote = async (id: string) => {
  try {
    await db.deleteNote(id)
    set((s) => ({ notes: s.notes.filter((n) => n.id !== id) }))
  } catch (e) {
    fail(e)
  }
}

export const openNote = async (id: string) => {
  await flush()
  const note = await db.getNote(id)
  if (!note) return false
  const { pages, strokes } = await db.getNoteData(id)
  strokesByPage.clear()
  history.clear()
  for (const s of strokes.sort((a, b) => a.createdAt - b.createdAt))
    strokesByPage.set(s.pageId, [...pageStrokes(s.pageId), s])
  const byId = new Map(pages.map((p) => [p.id, p]))
  set({
    note,
    pages: note.pageIds.map((pid) => byId.get(pid)).filter(Boolean),
    pageIndex: 0,
    selection: [],
    saveStatus: "saved",
  })
  bump()
  return true
}

export const closeNote = async () => {
  await flush()
  set({ note: null, pages: [], selection: [] })
  strokesByPage.clear()
  history.clear()
}

// ---- ページ管理 ----

export const setPage = (i: number) => {
  const n = get().pages.length
  set({ pageIndex: Math.max(0, Math.min(n - 1, i)), selection: [] })
  bump()
}

export const addPage = async () => {
  const { note, pages, pageIndex } = get()
  const page: Page = {
    id: uid(),
    noteId: note.id,
    template: currentPage()?.template ?? "lined",
  }
  const nextPages = [...pages]
  nextPages.splice(pageIndex + 1, 0, page)
  const n = { ...note, pageIds: nextPages.map((p) => p.id) }
  try {
    await db.write(["notes", "pages"], (s) => {
      s.notes.put(n)
      s.pages.put(page)
    })
    set({ note: n, pages: nextPages })
    setPage(pageIndex + 1)
  } catch (e) {
    fail(e)
  }
}

export const removePage = async () => {
  const { note, pages, pageIndex } = get()
  const page = currentPage()
  if (!page || pages.length <= 1) return
  await flush() // 未保存ストロークが削除後に書き戻されないように
  const nextPages = pages.filter((p) => p.id !== page.id)
  const n = { ...note, pageIds: nextPages.map((p) => p.id) }
  try {
    await db.deletePage(n, page.id)
    strokesByPage.delete(page.id)
    history.delete(page.id)
    set({ note: n, pages: nextPages })
    setPage(Math.min(pageIndex, nextPages.length - 1))
  } catch (e) {
    fail(e)
  }
}

export const setTemplate = async (template: Template) => {
  const page = currentPage()
  if (!page) return
  const p = { ...page, template }
  try {
    await db.write(["pages"], (s) => s.pages.put(p))
    set((s) => ({ pages: s.pages.map((x) => (x.id === p.id ? p : x)) }))
    bump()
  } catch (e) {
    fail(e)
  }
}
