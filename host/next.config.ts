import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  outputFileTracingRoot: process.cwd(), // 親フォルダ（AI総務本体）とは別のアプリとして組み立てる
  experimental: { serverActions: { bodySizeLimit: "9mb" } }, // 配布ファイル（8MBまで）
};
export default nextConfig;
