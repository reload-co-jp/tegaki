// 座標は全てページ座標 (pt, A4縦 = 595.28 x 841.89)。表示倍率・画面座標は保存しない。

export type Template = "blank" | "lined" | "grid"

/** x, y, 筆圧(0-1), ストローク開始からの経過ms */
export type Point = [x: number, y: number, pressure: number, t: number]

export type Stroke = {
  id: string
  noteId: string
  pageId: string
  color: string
  size: number
  points: Point[]
  /** 筆圧非対応入力 (マウス・指) は筆圧をシミュレート */
  simulatePressure: boolean
  /** 入力開始時刻 (epoch ms)。描画順にも使う */
  createdAt: number
}

export type Page = {
  id: string
  noteId: string
  template: Template
}

export type Note = {
  id: string
  title: string
  pageIds: string[]
  createdAt: number
  updatedAt: number
}

/** Undo/Redo 単位。描画・消去・移動・削除すべてこの形で表す */
export type Op = {
  pageId: string
  removed: Stroke[]
  added: Stroke[]
}

export type Tool = "pen" | "eraser" | "select"
