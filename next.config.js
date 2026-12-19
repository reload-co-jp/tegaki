/** @type {import('next').NextConfig} */

const nextConfig = {
  output: "export",
  // tegaki.reload.co.jp (カスタムドメイン) 直下で配信するため basePath なし
  trailingSlash: true,
  images: {
    unoptimized: true,
  },
}

export default nextConfig
