// オフライン対応 Service Worker
// ponytail: 単一キャッシュで古いハッシュ付きアセットは蓄積する。容量が問題になったら activate で掃除する
const CACHE = "tegaki-v1"

self.addEventListener("install", (e) => {
  self.skipWaiting()
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(["/", "/manifest.webmanifest", "/icon.svg"]))
  )
})

self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()))

const put = (req, res) => {
  if (res.ok) caches.open(CACHE).then((c) => c.put(req, res))
}

self.addEventListener("fetch", (e) => {
  const req = e.request
  const url = new URL(req.url)
  if (req.method !== "GET" || url.origin !== location.origin) return

  if (req.mode === "navigate") {
    // HTML: ネットワーク優先、オフライン時はキャッシュ
    e.respondWith(
      fetch(req)
        .then((res) => {
          put(req, res.clone())
          return res
        })
        .catch(() =>
          caches
            .match(req, { ignoreSearch: true })
            .then((r) => r || caches.match("/"))
        )
    )
    return
  }

  // アセット: キャッシュ優先 + バックグラウンド更新 (ハッシュ付きは更新不要)
  e.respondWith(
    caches.match(req).then((hit) => {
      if (hit && url.pathname.startsWith("/_next/static/")) return hit
      const net = fetch(req).then((res) => {
        put(req, res.clone())
        return res
      })
      return hit ? (net.catch(() => hit), hit) : net
    })
  )
})
