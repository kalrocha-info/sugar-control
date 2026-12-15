import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const apiToken = process.env.SUGAR_CONTROL_API_TOKEN

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
        ...(apiToken ? { headers: { Authorization: `Bearer ${apiToken}` } } : {}),
      },
    },
  },
})
