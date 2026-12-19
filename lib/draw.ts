import { outline, PAGE_H, PAGE_W, PathSink, trace } from "./geometry"
import type { Stroke, Template } from "./types"

// Canvas 2D と jsPDF context2d の共通部分
export type DrawContext = PathSink & {
  fillStyle: unknown
  strokeStyle: unknown
  lineWidth: number
  beginPath(): void
  lineTo(x: number, y: number): void
  fill(): void
  stroke(): void
  fillRect(x: number, y: number, w: number, h: number): void
}

const MM = 72 / 25.4
export const TEMPLATE_COLOR = "#c5d3e8"
export const TEMPLATE_WIDTH = 0.5

/** 用紙テンプレートの線分 [x1, y1, x2, y2] */
export const templateLines = (t: Template): number[][] => {
  const lines: number[][] = []
  if (t === "lined") {
    for (let y = 25 * MM; y < PAGE_H - 15 * MM; y += 7 * MM)
      lines.push([12 * MM, y, PAGE_W - 12 * MM, y])
  } else if (t === "grid") {
    const s = 5 * MM
    for (let x = s; x < PAGE_W; x += s) lines.push([x, 0, x, PAGE_H])
    for (let y = s; y < PAGE_H; y += s) lines.push([0, y, PAGE_W, y])
  }
  return lines
}

export const drawStroke = (ctx: DrawContext, s: Stroke) => {
  ctx.fillStyle = s.color
  ctx.beginPath()
  trace(ctx, outline(s))
  ctx.fill()
}

/** ページ座標系で1ページ分を描画。Canvas 表示・PDF 出力共通 */
export const drawPage = (
  ctx: DrawContext,
  template: Template,
  strokes: Stroke[]
) => {
  ctx.fillStyle = "#ffffff"
  ctx.fillRect(0, 0, PAGE_W, PAGE_H)
  const lines = templateLines(template)
  if (lines.length) {
    ctx.strokeStyle = TEMPLATE_COLOR
    ctx.lineWidth = TEMPLATE_WIDTH
    ctx.beginPath()
    for (const [x1, y1, x2, y2] of lines) {
      ctx.moveTo(x1, y1)
      ctx.lineTo(x2, y2)
    }
    ctx.stroke()
  }
  for (const s of strokes) drawStroke(ctx, s)
}
