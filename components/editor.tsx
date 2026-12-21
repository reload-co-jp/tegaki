"use client"

import { CSSProperties, FC, useEffect, useRef, useState } from "react"
import { activeButton, button } from "@/components/styles"
import { Engine } from "@/lib/engine"
import {
  download,
  notePdf,
  pad,
  pageToSvg,
  safeName,
  svgZip,
} from "@/lib/export"
import {
  addPage,
  clearPage,
  currentPage,
  deleteSelection,
  flush,
  pageStrokes,
  redo,
  removePage,
  renameNote,
  setPage,
  setTemplate,
  undo,
  useStore,
} from "@/lib/store"
import type { Template, Tool } from "@/lib/types"

const COLORS = ["#1a1a1a", "#1e5bd8", "#d93025", "#188038", "#e37400"]
const SIZES = [1.2, 2.5, 4, 8]
const TOOLS: [Tool, string][] = [
  ["pen", "ペン"],
  ["eraser", "消しゴム"],
  ["select", "選択"],
]
const TEMPLATES: [Template, string][] = [
  ["blank", "白紙"],
  ["lined", "横罫線"],
  ["grid", "方眼"],
]

const bar: CSSProperties = {
  alignItems: "center",
  background: "#333",
  display: "flex",
  flexWrap: "wrap",
  gap: ".375rem",
  padding: ".375rem .5rem",
}

const canvasStyle: CSSProperties = {
  height: "100%",
  inset: 0,
  position: "absolute",
  touchAction: "none",
  userSelect: "none",
  WebkitTouchCallout: "none",
  WebkitUserSelect: "none",
  width: "100%",
}

const SAVE_LABEL = {
  saved: "保存済み",
  saving: "保存中…",
  error: "⚠ 保存失敗",
}

const ZoomLabel: FC = () => {
  const zoom = useStore((s) => s.zoom)
  // 100% = 実寸 (CSS 96dpi 換算で A4 幅 210mm)
  return (
    <span style={{ fontSize: ".75rem", minWidth: "3em", textAlign: "center" }}>
      {Math.round(((zoom * 72) / 96) * 100)}%
    </span>
  )
}

const Toolbar: FC<{ engine: React.RefObject<Engine> }> = ({ engine }) => {
  const tool = useStore((s) => s.tool)
  const color = useStore((s) => s.color)
  const size = useStore((s) => s.size)
  const hasSelection = useStore((s) => s.selection.length > 0)
  const canUndo = useStore((s) => s.canUndo)
  const canRedo = useStore((s) => s.canRedo)
  const penDetected = useStore((s) => s.penDetected)
  const fingerDraw = useStore((s) => s.fingerDraw)
  const [open, setOpen] = useState(
    () => typeof window === "undefined" || window.innerWidth >= 768
  )
  const set = useStore.setState

  return (
    <div style={{ ...bar, borderBottom: "1px solid #222" }}>
      {TOOLS.map(([t, label]) => (
        <button
          key={t}
          aria-pressed={tool === t}
          style={tool === t ? activeButton : button}
          onClick={() => set({ tool: t, selection: [] })}
        >
          {label}
        </button>
      ))}
      <button
        style={button}
        disabled={!canUndo}
        onClick={undo}
        aria-label="元に戻す"
      >
        ↶
      </button>
      <button
        style={button}
        disabled={!canRedo}
        onClick={redo}
        aria-label="やり直す"
      >
        ↷
      </button>
      {hasSelection && (
        <button style={button} onClick={deleteSelection}>
          選択を削除
        </button>
      )}
      <button
        style={button}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        aria-label="ペン設定を開閉"
      >
        <span
          aria-hidden
          style={{
            background: color,
            border: "2px solid #fff",
            borderRadius: "50%",
            display: "inline-block",
            height: 8 + size * 1.5,
            verticalAlign: "middle",
            width: 8 + size * 1.5,
          }}
        />{" "}
        {open ? "▴" : "▾"}
      </button>
      {open && (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: ".375rem",
            width: "100%",
          }}
        >
          {COLORS.map((c) => (
            <button
              key={c}
              aria-label={`色 ${c}`}
              aria-pressed={color === c}
              onClick={() => set({ color: c, tool: "pen" })}
              style={{
                ...button,
                background: c,
                outline: color === c ? "3px solid #fff" : "none",
                outlineOffset: -3,
              }}
            />
          ))}
          <input
            type="color"
            aria-label="色を選択"
            value={color}
            onChange={(e) => set({ color: e.target.value, tool: "pen" })}
            style={{ ...button, padding: 2, width: 36 }}
          />
          <span style={{ width: ".5rem" }} />
          {SIZES.map((s) => (
            <button
              key={s}
              aria-label={`太さ ${s}`}
              aria-pressed={size === s}
              onClick={() => set({ size: s, tool: "pen" })}
              style={size === s ? activeButton : button}
            >
              <span
                aria-hidden
                style={{
                  background: "currentColor",
                  borderRadius: "50%",
                  display: "inline-block",
                  height: s * 2,
                  width: s * 2,
                }}
              />
            </button>
          ))}
          <span style={{ width: ".5rem" }} />
          <button
            style={button}
            onClick={() => engine.current?.zoomBy(1 / 1.25)}
            aria-label="縮小"
          >
            －
          </button>
          <ZoomLabel />
          <button
            style={button}
            onClick={() => engine.current?.zoomBy(1.25)}
            aria-label="拡大"
          >
            ＋
          </button>
          <button style={button} onClick={() => engine.current?.fit()}>
            全体
          </button>
          <button style={button} onClick={() => engine.current?.fitWidth()}>
            幅
          </button>
          {penDetected && (
            <label
              style={{
                alignItems: "center",
                display: "flex",
                fontSize: ".75rem",
                gap: 4,
              }}
            >
              <input
                type="checkbox"
                checked={fingerDraw}
                onChange={(e) => set({ fingerDraw: e.target.checked })}
              />
              指で描く
            </label>
          )}
        </div>
      )}
    </div>
  )
}

const ExportMenu: FC = () => {
  const ref = useRef<HTMLDetailsElement>(null)
  const [busy, setBusy] = useState(false)

  const run = async (fn: () => Promise<void> | void) => {
    if (ref.current) ref.current.open = false
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      console.error(e)
      alert("エクスポートに失敗しました")
    } finally {
      setBusy(false)
    }
  }
  const ctx = () => {
    const { note, pages, pageIndex } = useStore.getState()
    return { name: safeName(note.title), pages, pageIndex }
  }
  const item: CSSProperties = {
    ...button,
    display: "block",
    textAlign: "left",
    width: "100%",
  }

  return (
    <details ref={ref} style={{ position: "relative" }}>
      <summary
        style={{
          ...button,
          display: "flex",
          alignItems: "center",
          listStyle: "none",
        }}
      >
        {busy ? "出力中…" : "エクスポート"}
      </summary>
      <div
        style={{
          background: "#2c2c2c",
          borderRadius: 6,
          boxShadow: "0 4px 12px rgba(0,0,0,.5)",
          display: "grid",
          gap: 4,
          padding: 4,
          position: "absolute",
          right: 0,
          top: "110%",
          whiteSpace: "nowrap",
          zIndex: 10,
        }}
      >
        <button
          style={item}
          onClick={() =>
            run(async () => {
              const { name, pages } = ctx()
              download(
                await notePdf(pages, pageStrokes),
                `${name}.pdf`,
                "application/pdf"
              )
            })
          }
        >
          PDF（ノート全体）
        </button>
        <button
          style={item}
          onClick={() =>
            run(() => {
              const { name, pageIndex } = ctx()
              const p = currentPage()
              download(
                pageToSvg(p, pageStrokes(p.id)),
                `${name}-p${pad(pageIndex)}.svg`,
                "image/svg+xml"
              )
            })
          }
        >
          SVG（このページ）
        </button>
        <button
          style={item}
          onClick={() =>
            run(() => {
              const { name, pages } = ctx()
              download(
                svgZip(pages, pageStrokes),
                `${name}-svg.zip`,
                "application/zip"
              )
            })
          }
        >
          SVG一括（ZIP）
        </button>
      </div>
    </details>
  )
}

export const Editor: FC<{ onClose: () => void }> = ({ onClose }) => {
  const container = useRef<HTMLDivElement>(null)
  const base = useRef<HTMLCanvasElement>(null)
  const live = useRef<HTMLCanvasElement>(null)
  const engine = useRef<Engine>(null)
  const note = useStore((s) => s.note)
  const pages = useStore((s) => s.pages)
  const pageIndex = useStore((s) => s.pageIndex)
  const saveStatus = useStore((s) => s.saveStatus)
  const template = pages[pageIndex]?.template

  useEffect(() => {
    engine.current = new Engine(container.current, base.current, live.current)
    return () => engine.current?.destroy()
  }, [])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault()
        redo()
      } else if (e.key === "Delete" || e.key === "Backspace") {
        deleteSelection()
      }
    }
    // タブを閉じる・バックグラウンド移行時に保留中の変更を書き込む
    const hide = () => document.visibilityState === "hidden" && flush()
    window.addEventListener("keydown", key)
    document.addEventListener("visibilitychange", hide)
    window.addEventListener("pagehide", flush)
    return () => {
      window.removeEventListener("keydown", key)
      document.removeEventListener("visibilitychange", hide)
      window.removeEventListener("pagehide", flush)
    }
  }, [])

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100dvh" }}>
      <div style={{ ...bar, borderBottom: "1px solid #222" }}>
        <button style={button} onClick={onClose} aria-label="ノート一覧へ">
          ←
        </button>
        <button
          style={{
            ...button,
            background: "none",
            flex: 1,
            overflow: "hidden",
            textAlign: "left",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
          onClick={() => {
            const t = prompt("ノート名", note.title)?.trim()
            if (t) renameNote(note, t)
          }}
        >
          {note?.title}
        </button>
        <span
          role="status"
          style={{
            color: saveStatus === "error" ? "#ff8a80" : "#aaa",
            fontSize: ".75rem",
          }}
        >
          {saveStatus === "error" ? (
            <button style={{ ...button, color: "#ff8a80" }} onClick={flush}>
              {SAVE_LABEL.error}・再試行
            </button>
          ) : (
            SAVE_LABEL[saveStatus]
          )}
        </span>
        <ExportMenu />
      </div>
      <Toolbar engine={engine} />
      <div
        ref={container}
        style={{
          background: "#222",
          flex: 1,
          overflow: "hidden",
          position: "relative",
        }}
      >
        <canvas ref={base} style={canvasStyle} />
        <canvas ref={live} style={canvasStyle} />
      </div>
      <div
        style={{
          ...bar,
          borderTop: "1px solid #222",
          justifyContent: "center",
        }}
      >
        <button
          style={button}
          disabled={pageIndex === 0}
          onClick={() => setPage(pageIndex - 1)}
          aria-label="前のページ"
        >
          ◀
        </button>
        <span style={{ fontSize: ".875rem" }}>
          {pageIndex + 1} / {pages.length}
        </span>
        <button
          style={button}
          disabled={pageIndex >= pages.length - 1}
          onClick={() => setPage(pageIndex + 1)}
          aria-label="次のページ"
        >
          ▶
        </button>
        <button style={button} onClick={addPage}>
          ＋ページ
        </button>
        <select
          aria-label="用紙テンプレート"
          value={template}
          onChange={(e) => setTemplate(e.target.value as Template)}
          style={button}
        >
          {TEMPLATES.map(([t, label]) => (
            <option key={t} value={t}>
              {label}
            </option>
          ))}
        </select>
        <button
          style={button}
          onClick={() => {
            if (confirm(`${pageIndex + 1}ページ目の内容を全て消去しますか？`))
              clearPage()
          }}
        >
          全消去
        </button>
        <button
          style={button}
          disabled={pages.length <= 1}
          onClick={() => {
            if (confirm(`${pageIndex + 1}ページ目を削除しますか？`))
              removePage()
          }}
        >
          ページ削除
        </button>
      </div>
    </div>
  )
}
