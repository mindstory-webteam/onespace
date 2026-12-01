import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// During development the React app runs on http://localhost:5173 and forwards every
// /api request to the Python backend, so cookies stay same-origin.
const backend = process.env.ONESPACE_API_URL || 'http://127.0.0.1:8000';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': { target: backend, changeOrigin: false } },
  },
  preview: {
    port: 4173,
    proxy: { '/api': { target: backend, changeOrigin: false } },
  },
  build: { outDir: 'dist', sourcemap: false },
});
