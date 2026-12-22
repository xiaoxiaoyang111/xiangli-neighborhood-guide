import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

const api = process.env.XIANGLI_API_ORIGIN || 'http://127.0.0.1:18082'
const proxy = { '/api': api }
export default defineConfig({
  plugins: [vue()],
  server: { host: '127.0.0.1', port: 5175, strictPort: true, fs: { allow: ['..'] }, proxy },
  preview: { host: '127.0.0.1', port: 4175, strictPort: true, proxy },
})
