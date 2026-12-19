import type { Metadata, Viewport } from "next"
import Script from "next/script"
import "./reset.css"

export const metadata: Metadata = {
  title: "Tegaki",
  description: "紙のノートのように書ける Web 手書きノート",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/icon-180.png" },
  appleWebApp: { capable: true, title: "Tegaki", statusBarStyle: "black" },
}

export const viewport: Viewport = {
  themeColor: "#333333",
  width: "device-width",
  initialScale: 1,
  // ページのピンチズームはキャンバス側で処理する
  maximumScale: 1,
  userScalable: false,
}

const RootLayout = ({ children }: { children: React.ReactNode }) => {
  return (
    <html lang="ja">
      <body>
        {children}
        <Script
          src="https://www.googletagmanager.com/gtag/js?id=G-C3DSYFRTRF"
          strategy="afterInteractive"
        />
        <Script id="gtag" strategy="afterInteractive">
          {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag("js",new Date());gtag("config","G-C3DSYFRTRF")`}
        </Script>
      </body>
    </html>
  )
}
export default RootLayout
