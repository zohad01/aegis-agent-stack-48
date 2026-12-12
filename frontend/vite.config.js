import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'

// `vite build --mode demo` produces one self-contained index.html (mock API,
// fonts inlined) that can be hosted anywhere as a static page.
export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(mode === 'demo' ? [viteSingleFile()] : [])],
  build: mode === 'demo' ? { outDir: 'dist-demo', assetsInlineLimit: 100000000 } : { outDir: 'dist' },
  server: {
    port: 5173,
    // Backend routes have no /api prefix; the proxy strips it.
    proxy: { '/api': { target: 'http://localhost:8000', changeOrigin: true, rewrite: (p) => p.replace(/^\/api/, '') } },
  },
  test: { environment: 'jsdom', include: ['src/**/*.test.{js,jsx}'] },
}))
