"use client"

import { FC } from "react"
import { Footer, Header, Main, Title } from "@/components/elements/layout"
import { button, primaryButton } from "@/components/styles"
import { createNote, removeNote, renameNote, useStore } from "@/lib/store"

const fmt = new Intl.DateTimeFormat("ja-JP", {
  dateStyle: "medium",
  timeStyle: "short",
})

export const NoteList: FC<{ onOpen: (id: string) => void }> = ({ onOpen }) => {
  const notes = useStore((s) => s.notes)
  const saveStatus = useStore((s) => s.saveStatus)

  const create = async () => {
    try {
      onOpen(await createNote())
    } catch (e) {
      console.error(e)
      alert("ノートを作成できませんでした")
    }
  }

  return (
    <>
      <Header>
        <div style={{ alignItems: "center", display: "flex", gap: "1rem" }}>
          <Title style={{ flex: 1 }}>Tegaki</Title>
          <button style={primaryButton} onClick={create}>
            ＋ 新規ノート
          </button>
        </div>
      </Header>
      <Main>
        {saveStatus === "error" && (
          <p role="alert" style={{ color: "#ff8a80", marginBottom: "1rem" }}>
            保存領域にアクセスできません。プライベートブラウズではデータが保存されない場合があります。
          </p>
        )}
        {notes.length === 0 && (
          <p style={{ color: "#aaa" }}>ノートがありません。</p>
        )}
        <ul
          style={{
            display: "grid",
            gap: ".75rem",
            gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))",
            listStyle: "none",
            padding: 0,
          }}
        >
          {notes.map((n) => (
            <li
              key={n.id}
              style={{
                background: "#2c2c2c",
                borderRadius: 8,
                display: "flex",
                flexDirection: "column",
                gap: ".5rem",
                padding: "1rem",
              }}
            >
              <button
                onClick={() => onOpen(n.id)}
                style={{
                  ...button,
                  background: "none",
                  fontSize: "1rem",
                  padding: 0,
                  textAlign: "left",
                }}
              >
                {n.title}
              </button>
              <span style={{ color: "#999", fontSize: ".75rem" }}>
                {n.pageIds.length}ページ・更新 {fmt.format(n.updatedAt)}
              </span>
              <div style={{ display: "flex", gap: ".5rem" }}>
                <button
                  style={button}
                  onClick={() => {
                    const t = prompt("ノート名", n.title)?.trim()
                    if (t) renameNote(n, t)
                  }}
                >
                  名前変更
                </button>
                <button
                  style={button}
                  onClick={() => {
                    if (confirm(`「${n.title}」を削除しますか？`))
                      removeNote(n.id)
                  }}
                >
                  削除
                </button>
              </div>
            </li>
          ))}
        </ul>
      </Main>
      <Footer>
        <p>ノートはこの端末のブラウザ内 (IndexedDB) に保存されます。</p>
      </Footer>
    </>
  )
}
