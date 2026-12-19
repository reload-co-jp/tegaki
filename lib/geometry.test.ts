import { describe, expect, it } from "vitest"
import { eraseStroke, outline, strokesInBox, svgPath } from "./geometry"
import { pageToSvg } from "./export"
import type { Stroke } from "./types"

const line = (id: string, y: number): Stroke => ({
  id,
  noteId: "n",
  pageId: "p",
  color: "#000",
  size: 2,
  // 端点のみの疎な線分 (消しゴムは補間して判定する必要がある)
  points: [
    [0, y, 0.5, 0],
    [100, y, 0.5, 10],
  ],
  simulatePressure: true,
  createdAt: 0,
})

let n = 0
const newId = () => `new${n++}`

describe("eraseStroke", () => {
  it("splits a stroke into two when erased in the middle", () => {
    const parts = eraseStroke(line("a", 0), 50, 0, 5, newId)
    expect(parts).toHaveLength(2)
    expect(parts[0].points.at(-1)[0]).toBeLessThan(45)
    expect(parts[1].points[0][0]).toBeGreaterThan(55)
    expect(parts.every((p) => p.color === "#000" && p.id !== "a")).toBe(true)
  })

  it("returns null when not touched", () => {
    expect(eraseStroke(line("a", 0), 50, 30, 5, newId)).toBeNull()
  })

  it("removes the stroke entirely when fully covered", () => {
    expect(eraseStroke(line("a", 0), 50, 0, 80, newId)).toEqual([])
  })
})

describe("selection", () => {
  it("selects strokes having a point inside the box", () => {
    const hits = strokesInBox([line("a", 0), line("b", 50)], {
      x1: -1,
      y1: -1,
      x2: 10,
      y2: 10,
    })
    expect(hits.map((s) => s.id)).toEqual(["a"])
  })
})

describe("svg export", () => {
  it("outputs strokes as vector paths, not images", () => {
    const svg = pageToSvg({ id: "p", noteId: "n", template: "grid" }, [
      line("a", 10),
    ])
    expect(svg).not.toContain("<image")
    expect(svg).toContain(svgPath(outline(line("a", 10))))
    expect(svgPath(outline(line("a", 10)))).toMatch(/^M[\d.]+ [\d.]+Q/)
  })
})
