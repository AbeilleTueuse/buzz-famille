import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const serverTarget = process.env['VITE_SERVER_URL'] || 'http://127.0.0.1:3001';

export default defineConfig({
  plugins: [react()],
  build: {
    assetsDir: 'static',
  },
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api': {
        target: serverTarget,
        changeOrigin: true,
      },
      '/audio': {
        target: serverTarget,
        changeOrigin: true,
      },
      '/assets': {
        target: serverTarget,
        changeOrigin: true,
      },
      '/socket.io': {
        target: serverTarget,
        ws: true,
        changeOrigin: true,
      },
    },
  },
});
