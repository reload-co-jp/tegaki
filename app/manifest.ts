import type { MetadataRoute } from "next"

export const dynamic = "force-static"

const manifest = (): MetadataRoute.Manifest => ({
  name: "Tegaki",
  short_name: "Tegaki",
  description: "紙のノートのように書ける Web 手書きノート",
  start_url: "/",
  display: "standalone",
  background_color: "#222222",
  theme_color: "#333333",
  icons: [
    { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
    { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
  ],
})
export default manifest
