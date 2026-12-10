/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import autoprefixer from 'autoprefixer'
import tailwindcss from 'tailwindcss'
import { defineConfig } from 'vite'

import menubarTailwind from './tailwind.config'

/*
 * The macOS menu bar's web view (Hupomnemata P6). A package of its own: no
 * import from the web app, no PWA plugin, no service worker. The Tauri shell
 * (`src-tauri`) loads `dist`.
 */
export default defineConfig({
  plugins: [react()],
  css: {
    postcss: {
      plugins: [tailwindcss(menubarTailwind), autoprefixer()],
    },
  },
  // Tauri's dev URL (`tauri.conf.json` → build.devUrl) expects this port.
  server: { port: 1421, strictPort: true },
  clearScreen: false,
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // WKWebView on the bundle's minimum macOS (see tauri.conf.json).
    target: 'safari15',
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/setupTests.ts',
    css: true,
    exclude: ['**/node_modules/**', '**/dist/**', 'src-tauri/**'],
  },
})
