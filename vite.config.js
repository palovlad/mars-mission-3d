import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base ensures dist/ works both on GitHub Pages (/tothemars/)
  // and locally via `python3 -m http.server` from dist/
  base: './',
  build: {
    target: 'es2020',
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    minify: 'esbuild',
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three']
        }
      }
    }
  },
  server: {
    host: true,
    port: 5173
  }
});
