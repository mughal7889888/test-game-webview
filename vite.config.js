import { defineConfig } from 'vite';

export default defineConfig({
  base: './',                       // works from any sub-path or inside a WebView
  build: { target: 'es2022', chunkSizeWarningLimit: 4000, assetsInlineLimit: 0 },
  server: { port: 5173 },
});
