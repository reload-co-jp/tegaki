import { getStroke } from "perfect-freehand"
import type { Point, Stroke } from "./types"

export const PAGE_W = 595.28
export const PAGE_H = 841.89

export type Box = { x1: number; y1: number; x2: number; y2: number }

/** moveTo / quadraticCurveTo / closePath を持つもの (Canvas, jsPDF context2d, SVG 文字列ビルダー) */
export type PathSink = {
  moveTo(x: number, y: number): void
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void
  closePath(): void
}

export const strokeOptions = (
  size: number,
  simulatePressure: boolean,
  last = true
) => ({
  size,
  thinning: 0.6,
  smoothing: 0.5,
  streamline: 0.4,
  simulatePressure,
  last,
})

// Stroke は不変として扱う (変更時は新オブジェクト) → 参照キーでキャッシュ可能
const outlineCache = new WeakMap<Stroke, number[][]>()
export const outline = (s: Stroke): number[][] => {
  let o = outlineCache.get(s)
  if (!o) {
    o = getStroke(s.points, strokeOptions(s.size, s.simulatePressure))
    outlineCache.set(s, o)
  }
  return o
}

/** perfect-freehand のアウトラインを2次ベジェで滑らかになぞる */
export const trace = (sink: PathSink, pts: number[][]) => {
  if (pts.length < 2) return
  sink.moveTo(pts[0][0], pts[0][1])
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i]
    const [x1, y1] = pts[(i + 1) % pts.length]
    sink.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2)
  }
  sink.closePath()
}

const f = (n: number) => +n.toFixed(2)
export const svgPath = (pts: number[][]) => {
  let d = ""
  trace(
    {
      moveTo: (x, y) => (d += `M${f(x)} ${f(y)}`),
      quadraticCurveTo: (cx, cy, x, y) =>
        (d += `Q${f(cx)} ${f(cy)} ${f(x)} ${f(y)}`),
      closePath: () => (d += "Z"),
    },
    pts
  )
  return d
}

const boxCache = new WeakMap<Stroke, Box>()
export const strokeBox = (s: Stroke): Box => {
  let b = boxCache.get(s)
  if (!b) {
    const r = s.size
    b = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity }
    for (const [x, y] of s.points) {
      b.x1 = Math.min(b.x1, x - r)
      b.y1 = Math.min(b.y1, y - r)
      b.x2 = Math.max(b.x2, x + r)
      b.y2 = Math.max(b.y2, y + r)
    }
    boxCache.set(s, b)
  }
  return b
}

export const unionBox = (strokes: Stroke[]): Box | null =>
  strokes.length
    ? strokes.map(strokeBox).reduce((a, b) => ({
        x1: Math.min(a.x1, b.x1),
        y1: Math.min(a.y1, b.y1),
        x2: Math.max(a.x2, b.x2),
        y2: Math.max(a.y2, b.y2),
      }))
    : null

export const inBox = (b: Box, x: number, y: number) =>
  x >= b.x1 && x <= b.x2 && y >= b.y1 && y <= b.y2

const boxesOverlap = (a: Box, b: Box) =>
  a.x1 <= b.x2 && a.x2 >= b.x1 && a.y1 <= b.y2 && a.y2 >= b.y1

export const normBox = (x1: number, y1: number, x2: number, y2: number) => ({
  x1: Math.min(x1, x2),
  y1: Math.min(y1, y2),
  x2: Math.max(x1, x2),
  y2: Math.max(y1, y2),
})

/** 矩形内に点を1つでも含むストローク */
export const strokesInBox = (strokes: Stroke[], b: Box) =>
  strokes.filter(
    (s) =>
      boxesOverlap(strokeBox(s), b) && s.points.some(([x, y]) => inBox(b, x, y))
  )

export const translate = (s: Stroke, dx: number, dy: number): Stroke => ({
  ...s,
  points: s.points.map(([x, y, p, t]) => [x + dx, y + dy, p, t]),
})

/** 点間隔を最大 step に補間 (疎な点列でも消しゴム判定を漏らさないため) */
const resample = (pts: Point[], step: number): Point[] => {
  const out: Point[] = [pts[0]]
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)
    for (let k = 1; k <= n; k++) {
      const u = k / n
      out.push([
        a[0] + (b[0] - a[0]) * u,
        a[1] + (b[1] - a[1]) * u,
        a[2] + (b[2] - a[2]) * u,
        a[3] + (b[3] - a[3]) * u,
      ])
    }
  }
  return out
}

/**
 * 円 (cx, cy, r) でストロークを部分消去。
 * 触れていなければ null、触れていれば残った断片 (0個以上) を返す。
 */
export const eraseStroke = (
  s: Stroke,
  cx: number,
  cy: number,
  r: number,
  newId: () => string
): Stroke[] | null => {
  const hitR = r + s.size / 2
  const b = strokeBox(s)
  if (cx < b.x1 - r || cx > b.x2 + r || cy < b.y1 - r || cy > b.y2 + r)
    return null
  const pts = resample(s.points, Math.max(hitR / 2, 0.5))
  const hit = (p: Point) => Math.hypot(p[0] - cx, p[1] - cy) <= hitR
  if (!pts.some(hit)) return null
  const parts: Point[][] = []
  let cur: Point[] = []
  for (const p of pts) {
    if (hit(p)) {
      if (cur.length) parts.push(cur)
      cur = []
    } else cur.push(p)
  }
  if (cur.length) parts.push(cur)
  return parts
    .filter((p) => p.length >= 2)
    .map((points) => ({ ...s, id: newId(), points }))
}
