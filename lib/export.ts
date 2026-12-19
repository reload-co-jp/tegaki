import { strToU8, zipSync } from "fflate"
import {
  drawPage,
  DrawContext,
  TEMPLATE_COLOR,
  TEMPLATE_WIDTH,
  templateLines,
} from "./draw"
import { outline, PAGE_H, PAGE_W, svgPath } from "./geometry"
import type { Page, Stroke } from "./types"

const esc = (s: string) =>
  s.replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]
  )

/** 1ページをベクター SVG に変換 (筆圧による線幅変化はアウトライン形状として保持) */
export const pageToSvg = (page: Page, strokes: Stroke[]) => {
  const lines = templateLines(page.template)
    .map(
      ([x1, y1, x2, y2]) =>
        `M${+x1.toFixed(2)} ${+y1.toFixed(2)}L${+x2.toFixed(2)} ${+y2.toFixed(2)}`
    )
    .join("")
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="297mm" viewBox="0 0 ${PAGE_W} ${PAGE_H}">`,
    `<rect width="${PAGE_W}" height="${PAGE_H}" fill="#ffffff"/>`,
    lines &&
      `<path d="${lines}" stroke="${TEMPLATE_COLOR}" stroke-width="${TEMPLATE_WIDTH}" fill="none"/>`,
    ...strokes.map(
      (s) => `<path d="${svgPath(outline(s))}" fill="${esc(s.color)}"/>`
    ),
    `</svg>`,
  ]
    .filter(Boolean)
    .join("\n")
}

export const safeName = (s: string) =>
  s.replace(/[\\/:*?"<>|]/g, "_").trim() || "note"

export const pad = (i: number) => String(i + 1).padStart(2, "0")

export const svgZip = (
  pages: Page[],
  strokesOf: (pageId: string) => Stroke[]
) =>
  zipSync(
    Object.fromEntries(
      pages.map((p, i) => [
        `page-${pad(i)}.svg`,
        strToU8(pageToSvg(p, strokesOf(p.id))),
      ])
    )
  )

export const notePdf = async (
  pages: Page[],
  strokesOf: (pageId: string) => Stroke[]
) => {
  const { jsPDF } = await import("jspdf")
  const doc = new jsPDF({ unit: "pt", format: "a4", orientation: "portrait" })
  pages.forEach((p, i) => {
    if (i > 0) doc.addPage()
    drawPage(
      doc.context2d as unknown as DrawContext,
      p.template,
      strokesOf(p.id)
    )
  })
  return doc.output("blob")
}

export const download = (
  data: Blob | Uint8Array | string,
  name: string,
  type: string
) => {
  const blob =
    data instanceof Blob ? data : new Blob([data as BlobPart], { type })
  const a = document.createElement("a")
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
