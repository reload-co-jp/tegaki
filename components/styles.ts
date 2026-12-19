import type { CSSProperties } from "react"

export const button: CSSProperties = {
  background: "#3a3a3a",
  border: "none",
  borderRadius: 6,
  color: "#f0f0f0",
  cursor: "pointer",
  font: "inherit",
  fontSize: ".875rem",
  minHeight: 36,
  minWidth: 36,
  padding: ".375rem .625rem",
  touchAction: "manipulation",
}

export const primaryButton: CSSProperties = {
  ...button,
  background: "#2f80ed",
}

export const activeButton: CSSProperties = {
  ...button,
  background: "#f0f0f0",
  color: "#222",
}
