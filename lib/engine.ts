import { drawPage } from "./draw"
import {
  Box,
  eraseStroke,
  inBox,
  normBox,
  PAGE_H,
  PAGE_W,
  strokeOptions,
  strokesInBox,
  trace,
  translate,
  unionBox,
} from "./geometry"
import { getStroke } from "perfect-freehand"
import { commit, currentPage, pageStrokes, uid, useStore } from "./store"
import type { Point, Stroke } from "./types"

const MIN_Z = 0.2
const MAX_Z = 8
const ERASER_PX = 10
const SELECT_COLOR = "#2f80ed"

type Gesture =
  | { kind: "pen"; stroke: Stroke; start: number }
  | { kind: "erase"; before: Stroke[]; working: Stroke[]; x: number; y: number }
  | { kind: "rect"; x0: number; y0: number; x1: number; y1: number }
  | { kind: "move"; x0: number; y0: number; dx: number; dy: number }
  | { kind: "pan"; sx: number; sy: number; vx: number; vy: number }
  | {
      kind: "pinch"
      d0: number
      mx: number
      my: number
      view: { x: number; y: number; z: number }
    }

/**
 * Canvas 描画エンジン。React から独立し、Pointer Events を直接処理する。
 * base: 確定ストローク (変更時のみ再描画) / live: 描画中ストロークや選択枠 (毎フレーム)
 */
export class Engine {
  private base: CanvasRenderingContext2D
  private live: CanvasRenderingContext2D
  private w = 0
  private h = 0
  private dpr = 1
  view = { x: 0, y: 0, z: 1 }
  private fitted = false
  private pointers = new Map<number, { x: number; y: number; touch: boolean }>()
  private g: Gesture | null = null
  /** 現在のジェスチャーを開始したポインター (ピンチ以外) */
  private owner = -1
  private dirtyBase = true
  private dirtyLive = true
  private raf = 0
  private cursor: { x: number; y: number } | null = null
  private space = false
  private cleanup: (() => void)[] = []

  constructor(
    private container: HTMLElement,
    baseCanvas: HTMLCanvasElement,
    private liveCanvas: HTMLCanvasElement
  ) {
    this.base = baseCanvas.getContext("2d")
    this.live = liveCanvas.getContext("2d")

    const on = <K extends keyof HTMLElementEventMap>(
      el: HTMLElement | Window,
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
      opts?: AddEventListenerOptions
    ) => {
      el.addEventListener(type, fn as EventListener, opts)
      this.cleanup.push(() =>
        el.removeEventListener(type, fn as EventListener, opts)
      )
    }
    const c = liveCanvas
    on(c, "pointerdown", (e) => this.down(e))
    on(c, "pointermove", (e) => this.move(e))
    on(c, "pointerup", (e) => this.up(e))
    on(c, "pointercancel", (e) => this.up(e, true))
    on(c, "pointerleave", () => {
      this.cursor = null
      this.requestLive()
    })
    on(c, "wheel", (e) => this.wheel(e), { passive: false })
    // iOS Safari: ペン長押しの選択・拡大鏡を抑止
    on(c, "touchstart", (e) => e.preventDefault(), { passive: false })
    on(c, "contextmenu", (e) => e.preventDefault())
    on(window, "keydown", (e) => {
      if (e.code === "Space" && !(e.target instanceof HTMLInputElement))
        this.space = true
    })
    on(window, "keyup", (e) => {
      if (e.code === "Space") this.space = false
    })

    const ro = new ResizeObserver(() => this.resize([baseCanvas, liveCanvas]))
    ro.observe(container)
    this.cleanup.push(() => ro.disconnect())

    this.cleanup.push(
      useStore.subscribe((s, prev) => {
        if (
          s.rev !== prev.rev ||
          s.selection !== prev.selection ||
          s.pages !== prev.pages
        )
          this.requestBase()
      })
    )
  }

  destroy() {
    cancelAnimationFrame(this.raf)
    this.cleanup.forEach((f) => f())
  }

  // ---- 表示 ----

  private resize(canvases: HTMLCanvasElement[]) {
    const r = this.container.getBoundingClientRect()
    this.w = r.width
    this.h = r.height
    this.dpr = window.devicePixelRatio || 1
    for (const c of canvases) {
      c.width = Math.round(r.width * this.dpr)
      c.height = Math.round(r.height * this.dpr)
    }
    if (!this.fitted && this.w > 0) {
      this.fitted = true
      this.fit()
    }
    this.requestBase()
  }

  fit() {
    const m = 16
    const z = Math.min((this.w - m * 2) / PAGE_W, (this.h - m * 2) / PAGE_H)
    this.setView(z, (this.w - PAGE_W * z) / 2, (this.h - PAGE_H * z) / 2)
  }

  /** 幅合わせ (スマートフォン縦向きで読み書きしやすい倍率) */
  fitWidth() {
    const z = (this.w - 16) / PAGE_W
    this.setView(z, 8, 8)
  }

  zoomBy(factor: number, cx = this.w / 2, cy = this.h / 2) {
    const { x, y, z } = this.view
    const nz = Math.max(MIN_Z, Math.min(MAX_Z, z * factor))
    this.setView(nz, cx - ((cx - x) * nz) / z, cy - ((cy - y) * nz) / z)
  }

  private setView(z: number, x: number, y: number) {
    // ページが画面外へ消えないように制限
    const pw = PAGE_W * z
    const ph = PAGE_H * z
    const m = 40
    x = Math.min(this.w - m, Math.max(m - pw, x))
    y = Math.min(this.h - m, Math.max(m - ph, y))
    this.view = { x, y, z }
    useStore.setState({ zoom: z })
    this.requestBase()
  }

  private toPage(e: { clientX: number; clientY: number }) {
    const r = this.liveCanvas.getBoundingClientRect()
    return {
      x: (e.clientX - r.left - this.view.x) / this.view.z,
      y: (e.clientY - r.top - this.view.y) / this.view.z,
    }
  }

  private requestBase() {
    this.dirtyBase = true
    this.requestLive()
  }

  private requestLive() {
    this.dirtyLive = true
    if (!this.raf) this.raf = requestAnimationFrame(() => this.render())
  }

  private applyView(ctx: CanvasRenderingContext2D) {
    const { x, y, z } = this.view
    const d = this.dpr
    ctx.setTransform(d * z, 0, 0, d * z, d * x, d * y)
  }

  private visibleStrokes(): Stroke[] {
    const page = currentPage()
    if (!page) return []
    if (this.g?.kind === "erase") return this.g.working
    if (this.g?.kind === "move") {
      const sel = new Set(useStore.getState().selection)
      const { dx, dy } = this.g
      return pageStrokes(page.id).map((s) =>
        sel.has(s.id) ? translate(s, dx, dy) : s
      )
    }
    return pageStrokes(page.id)
  }

  private selectionBox(): Box | null {
    const page = currentPage()
    const sel = new Set(useStore.getState().selection)
    if (!page || !sel.size) return null
    const b = unionBox(pageStrokes(page.id).filter((s) => sel.has(s.id)))
    if (b && this.g?.kind === "move") {
      const { dx, dy } = this.g
      return { x1: b.x1 + dx, y1: b.y1 + dy, x2: b.x2 + dx, y2: b.y2 + dy }
    }
    return b
  }

  private render() {
    this.raf = 0
    const page = currentPage()
    if (this.dirtyBase) {
      this.dirtyBase = false
      const ctx = this.base
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
      if (page) {
        this.applyView(ctx)
        ctx.shadowColor = "rgba(0,0,0,.4)"
        ctx.shadowBlur = 12
        ctx.fillStyle = "#fff"
        ctx.fillRect(0, 0, PAGE_W, PAGE_H)
        ctx.shadowColor = "transparent"
        // ページ外にはみ出した線は表示しない (PDF/SVG と一致させる)
        ctx.save()
        ctx.beginPath()
        ctx.rect(0, 0, PAGE_W, PAGE_H)
        ctx.clip()
        drawPage(ctx, page.template, this.visibleStrokes())
        ctx.restore()
      }
    }
    if (this.dirtyLive) {
      this.dirtyLive = false
      const ctx = this.live
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
      this.applyView(ctx)
      const z = this.view.z
      const g = this.g
      if (g?.kind === "pen") {
        const s = g.stroke
        ctx.fillStyle = s.color
        ctx.beginPath()
        trace(
          ctx,
          getStroke(s.points, strokeOptions(s.size, s.simulatePressure, false))
        )
        ctx.fill()
      }
      const sb = this.selectionBox()
      if (sb) {
        ctx.strokeStyle = SELECT_COLOR
        ctx.lineWidth = 1.5 / z
        ctx.setLineDash([6 / z, 4 / z])
        ctx.strokeRect(sb.x1, sb.y1, sb.x2 - sb.x1, sb.y2 - sb.y1)
        ctx.setLineDash([])
      }
      if (g?.kind === "rect") {
        ctx.fillStyle = "rgba(47,128,237,.1)"
        ctx.strokeStyle = SELECT_COLOR
        ctx.lineWidth = 1 / z
        const b = normBox(g.x0, g.y0, g.x1, g.y1)
        ctx.fillRect(b.x1, b.y1, b.x2 - b.x1, b.y2 - b.y1)
        ctx.strokeRect(b.x1, b.y1, b.x2 - b.x1, b.y2 - b.y1)
      }
      if (this.cursor && useStore.getState().tool === "eraser") {
        ctx.strokeStyle = "#888"
        ctx.lineWidth = 1 / z
        ctx.beginPath()
        ctx.arc(this.cursor.x, this.cursor.y, ERASER_PX / z, 0, Math.PI * 2)
        ctx.stroke()
      }
    }
  }

  // ---- 入力 ----

  private isNavigation(e: PointerEvent) {
    if (this.space || e.button === 1) return true
    if (e.pointerType !== "touch") return false
    const s = useStore.getState()
    return s.penDetected && !s.fingerDraw
  }

  private touchCount() {
    return [...this.pointers.values()].filter((p) => p.touch).length
  }

  private ownerIsTouch() {
    return !!this.pointers.get(this.owner)?.touch
  }

  private startPinch() {
    const [a, b] = [...this.pointers.values()].filter((p) => p.touch)
    this.g = {
      kind: "pinch",
      d0: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      mx: (a.x + b.x) / 2,
      my: (a.y + b.y) / 2,
      view: { ...this.view },
    }
  }

  private down(e: PointerEvent) {
    const touch = e.pointerType === "touch"
    if (e.pointerType === "pen" && !useStore.getState().penDetected)
      useStore.setState({ penDetected: true })
    // ペン/マウス操作中の指 (手のひら) は無視
    if (touch && this.g && this.g.kind !== "pinch" && !this.ownerIsTouch())
      return
    const r = this.liveCanvas.getBoundingClientRect()
    this.pointers.set(e.pointerId, {
      x: e.clientX - r.left,
      y: e.clientY - r.top,
      touch,
    })
    this.liveCanvas.setPointerCapture(e.pointerId)

    if (touch && this.touchCount() === 2) {
      // 2本指: 描きかけのストロークを破棄してピンチへ
      this.cancel()
      this.startPinch()
      return
    }
    // 手のひらでパン中にペンが来たらペンを優先
    if (
      e.pointerType === "pen" &&
      this.g?.kind === "pan" &&
      this.ownerIsTouch()
    )
      this.g = null
    if (this.g || (touch && this.touchCount() > 1)) return
    const page = currentPage()
    if (!page) return
    this.owner = e.pointerId

    if (this.isNavigation(e)) {
      this.g = {
        kind: "pan",
        sx: e.clientX,
        sy: e.clientY,
        vx: this.view.x,
        vy: this.view.y,
      }
      return
    }
    const state = useStore.getState()
    const p = this.toPage(e)
    // ペンのテールスイッチ / 消しゴムボタン
    const tool = e.button === 5 || e.buttons & 32 ? "eraser" : state.tool

    if (tool === "pen") {
      const now = Date.now()
      this.g = {
        kind: "pen",
        start: now,
        stroke: {
          id: uid(),
          noteId: page.noteId,
          pageId: page.id,
          color: state.color,
          size: state.size,
          points: [],
          simulatePressure: e.pointerType !== "pen",
          createdAt: now,
        },
      }
      this.addPoints(e)
    } else if (tool === "eraser") {
      const before = pageStrokes(page.id)
      this.g = { kind: "erase", before, working: before, x: p.x, y: p.y }
      this.eraseAt(p.x, p.y)
    } else {
      const sb = this.selectionBox()
      if (sb && inBox(sb, p.x, p.y)) {
        this.g = { kind: "move", x0: p.x, y0: p.y, dx: 0, dy: 0 }
      } else {
        useStore.setState({ selection: [] })
        this.g = { kind: "rect", x0: p.x, y0: p.y, x1: p.x, y1: p.y }
      }
    }
    this.requestLive()
  }

  private addPoints(e: PointerEvent) {
    if (this.g?.kind !== "pen") return
    const { stroke, start } = this.g
    const events = e.getCoalescedEvents?.() ?? []
    for (const ev of events.length ? events : [e]) {
      const p = this.toPage(ev)
      // 一部端末はペン接地直後に pressure=0 を返す
      const pressure = stroke.simulatePressure ? 0.5 : ev.pressure || 0.5
      stroke.points.push([p.x, p.y, pressure, Date.now() - start] as Point)
    }
  }

  private eraseAt(x: number, y: number) {
    if (this.g?.kind !== "erase") return
    const g = this.g
    const r = ERASER_PX / this.view.z
    // 前回位置からの軌跡を補間して高速移動でも取りこぼさない
    const n = Math.max(1, Math.ceil(Math.hypot(x - g.x, y - g.y) / (r / 2)))
    for (let k = 1; k <= n; k++) {
      const cx = g.x + ((x - g.x) * k) / n
      const cy = g.y + ((y - g.y) * k) / n
      let changed = false
      const next: Stroke[] = []
      for (const s of g.working) {
        const parts = eraseStroke(s, cx, cy, r, uid)
        if (parts) {
          changed = true
          next.push(...parts)
        } else next.push(s)
      }
      if (changed) g.working = next
    }
    g.x = x
    g.y = y
    this.requestBase()
  }

  private move(e: PointerEvent) {
    const r = this.liveCanvas.getBoundingClientRect()
    if (this.pointers.has(e.pointerId))
      this.pointers.set(e.pointerId, {
        x: e.clientX - r.left,
        y: e.clientY - r.top,
        touch: e.pointerType === "touch",
      })
    const p = this.toPage(e)
    if (e.pointerType !== "touch") {
      this.cursor = p
      if (useStore.getState().tool === "eraser") this.requestLive()
    }
    const g = this.g
    if (!g || !this.pointers.has(e.pointerId)) return
    if (g.kind !== "pinch" && e.pointerId !== this.owner) return

    switch (g.kind) {
      case "pen":
        this.addPoints(e)
        this.requestLive()
        break
      case "erase":
        this.eraseAt(p.x, p.y)
        break
      case "rect":
        g.x1 = p.x
        g.y1 = p.y
        this.requestLive()
        break
      case "move":
        g.dx = p.x - g.x0
        g.dy = p.y - g.y0
        this.requestBase()
        break
      case "pan":
        this.setView(
          this.view.z,
          g.vx + e.clientX - g.sx,
          g.vy + e.clientY - g.sy
        )
        break
      case "pinch": {
        const [a, b] = [...this.pointers.values()].filter((p) => p.touch)
        if (!b) break
        const d = Math.hypot(a.x - b.x, a.y - b.y)
        const mx = (a.x + b.x) / 2
        const my = (a.y + b.y) / 2
        const v = g.view
        const z = Math.max(MIN_Z, Math.min(MAX_Z, (v.z * d) / g.d0))
        // 開始時の指の中点にあったページ上の点を現在の中点に追従させる
        this.setView(
          z,
          mx - ((g.mx - v.x) * z) / v.z,
          my - ((g.my - v.y) * z) / v.z
        )
        break
      }
    }
  }

  private up(e: PointerEvent, cancelled = false) {
    if (!this.pointers.delete(e.pointerId)) return
    const g = this.g
    if (g?.kind === "pinch") {
      if (this.touchCount() < 2) this.g = null
      return
    }
    if (!g || e.pointerId !== this.owner) return
    this.g = null
    const page = currentPage()
    if (cancelled || !page) return this.requestBase()

    switch (g.kind) {
      case "pen":
        if (g.stroke.points.length)
          commit({ pageId: page.id, removed: [], added: [g.stroke] })
        break
      case "erase": {
        const after = new Set(g.working)
        const before = new Set(g.before)
        commit({
          pageId: page.id,
          removed: g.before.filter((s) => !after.has(s)),
          added: g.working.filter((s) => !before.has(s)),
        })
        break
      }
      case "rect": {
        const b = normBox(g.x0, g.y0, g.x1, g.y1)
        useStore.setState({
          selection: strokesInBox(pageStrokes(page.id), b).map((s) => s.id),
        })
        break
      }
      case "move": {
        if (!g.dx && !g.dy) break
        const sel = new Set(useStore.getState().selection)
        const removed = pageStrokes(page.id).filter((s) => sel.has(s.id))
        commit({
          pageId: page.id,
          removed,
          added: removed.map((s) => translate(s, g.dx, g.dy)),
        })
        break
      }
    }
    this.requestBase()
  }

  private cancel() {
    this.g = null
    this.requestBase()
  }

  private wheel(e: WheelEvent) {
    e.preventDefault()
    const r = this.liveCanvas.getBoundingClientRect()
    // トラックパッドのピンチは ctrlKey 付き wheel として届く
    if (e.ctrlKey || e.metaKey)
      this.zoomBy(
        Math.exp(-e.deltaY * 0.01),
        e.clientX - r.left,
        e.clientY - r.top
      )
    else
      this.setView(this.view.z, this.view.x - e.deltaX, this.view.y - e.deltaY)
  }
}
