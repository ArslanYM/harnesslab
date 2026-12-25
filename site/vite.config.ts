import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset URLs so the static build works from any path (GitHub Pages, a subfolder, file server).
  base: './',
  build: {
    target: 'es2020',
    cssCodeSplit: false,
    chunkSizeWarningLimit: 700,
  },
});
