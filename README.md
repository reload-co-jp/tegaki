# Tegaki

紙のノートに近い操作感の Web 手書きノートアプリ (PWA)。https://tegaki.reload.co.jp

## 技術スタック

- Next.js 16 (App Router / Static Export) + React 19 + TypeScript
- Canvas 2D + Pointer Events / [perfect-freehand](https://github.com/steveruizok/perfect-freehand) (筆跡生成)
- Zustand (UI 状態) / IndexedDB (保存) / jsPDF (PDF) / fflate (SVG ZIP)
- 手書き Service Worker (`public/sw.js`) によるオフライン対応

## 構成

```
app/                 レイアウト・manifest
components/
  app.tsx            ハッシュルーティング (#/note/<id>)・SW 登録
  note-list.tsx      ノート一覧
  editor.tsx         編集画面 (ツールバー・ページナビ・エクスポート)
lib/
  types.ts           データ型 (座標はページ座標 pt。表示倍率は保存しない)
  geometry.ts        アウトライン生成・消しゴム分割・選択判定
  draw.ts            Canvas / PDF 共通描画
  export.ts          PDF・SVG・ZIP 出力
  engine.ts          描画エンジン (React 非依存、入力処理・rAF 描画)
  store.ts           状態・Undo/Redo・自動保存
  db.ts              IndexedDB (スキーマ変更は VERSION と upgrade に追記)
```

## 操作

- ペン入力を検出すると指はスクロール・ズーム専用 (「指で描く」で切替)。2本指でピンチ/パン
- PC: ホイールでスクロール、Ctrl/⌘+ホイール (トラックパッドのピンチ) でズーム、Space+ドラッグ / 中ボタンでパン
- ⌘/Ctrl+Z, ⌘/Ctrl+Shift+Z (Ctrl+Y), Delete で選択削除

## スクリプト

| コマンド         | 説明                                |
| ---------------- | ----------------------------------- |
| `pnpm dev`       | 開発サーバー (SW は本番ビルドのみ)  |
| `pnpm build`     | 静的サイトをビルド（`/out` に出力） |
| `pnpm test`      | Vitest                              |
| `pnpm lint`      | ESLint                              |
| `pnpm typecheck` | TypeScript の型チェック             |

## デプロイ

main への push で GitHub Pages に自動デプロイ。`public/CNAME` でカスタムドメイン `tegaki.reload.co.jp` を設定済み。

初回のみ:

1. DNS: `tegaki.reload.co.jp` を `reload-co-jp.github.io` への CNAME に設定
2. GitHub Settings → Pages: Source を「GitHub Actions」、Custom domain を確認し「Enforce HTTPS」を有効化
