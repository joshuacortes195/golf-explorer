import { defineConfig } from 'vite';

// where the site lives. only the link preview needs it, everything else works from any folder
const SITE = process.env.SITE_URL ?? 'https://joshuacortes195.github.io/golf-explorer/';

export default defineConfig({
  plugins: [{ name: 'site-address', transformIndexHtml: (html: string) => html.replaceAll('%SITE%', SITE) }],
  // relative paths, so the same build works under any folder
  base: './',
  // three.js is big on its own and doesn't change often, so it gets its own file the browser can keep
  build: {
    chunkSizeWarningLimit: 900,
    rollupOptions: { output: { manualChunks: (id: string) => (id.includes('node_modules/three') ? 'three' : undefined) } },
  },
});
