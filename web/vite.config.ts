import { defineConfig } from 'vite';

export default defineConfig({
  // relative paths, so the same build works under any folder
  base: './',
  // three.js is big on its own and doesn't change often, so it gets its own file the browser can keep
  build: {
    chunkSizeWarningLimit: 900,
    rollupOptions: { output: { manualChunks: (id: string) => (id.includes('node_modules/three') ? 'three' : undefined) } },
  },
});
