/** @type {import('next').NextConfig} */
const isTauri = process.env.BUILD_TARGET === 'tauri';

const nextConfig = isTauri
  ? {
      output: 'export',
      trailingSlash: true,
      images: { unoptimized: true },
      transpilePackages: ['lunar-javascript'],
    }
  : {
      transpilePackages: ['lunar-javascript'],
    };

module.exports = nextConfig;
