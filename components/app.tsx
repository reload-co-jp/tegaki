"use client"

import { FC, useEffect, useState } from "react"
import { Editor } from "@/components/editor"
import { NoteList } from "@/components/note-list"
import { closeNote, loadNotes, openNote, useStore } from "@/lib/store"

// 静的エクスポートのため、ノート ID はハッシュで扱う (#/note/<id>)
const noteIdFromHash = () => location.hash.match(/^#\/note\/(.+)$/)?.[1] ?? null

export const App: FC = () => {
  const [noteId, setNoteId] = useState<string | null>(null)
  const loaded = useStore((s) => s.note?.id === noteId && noteId !== null)

  useEffect(() => {
    const sync = () => setNoteId(noteIdFromHash())
    sync()
    window.addEventListener("hashchange", sync)
    navigator.storage?.persist?.()
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator)
      navigator.serviceWorker
        .register("/sw.js")
        .then(() => navigator.serviceWorker.ready)
        .then(async () => {
          // 初回表示で SW 登録前に読み込んだアセットと、遅延読込の jsPDF もオフライン用に保存
          await import("jspdf")
          const urls = performance
            .getEntriesByType("resource")
            .map((e) => e.name)
            .filter((u) => u.startsWith(location.origin))
          await (await caches.open("tegaki-v1")).addAll(urls)
        })
        .catch(console.error)
    return () => window.removeEventListener("hashchange", sync)
  }, [])

  useEffect(() => {
    if (!noteId) {
      closeNote().then(loadNotes)
      return
    }
    openNote(noteId)
      .catch((e) => {
        console.error(e)
        return false
      })
      .then((ok) => {
        if (!ok) location.hash = ""
      })
  }, [noteId])

  if (!noteId)
    return <NoteList onOpen={(id) => (location.hash = `/note/${id}`)} />
  if (!loaded) return null
  return <Editor onClose={() => (location.hash = "")} />
}
