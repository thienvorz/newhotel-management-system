import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// 127.0.0.1, not localhost: on Windows with WSL, localhost:8080 may be a different listener.
const proxy = { '/api': { target: process.env.API_URL ?? 'http://127.0.0.1:8080' } }

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // 5173, Vite's default, is taken by the hre-web container.
  server: { port: 5174, strictPort: true, proxy },
  preview: { proxy },
  build: { manifest: true },
})
