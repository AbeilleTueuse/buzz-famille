import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const serverTarget = process.env['VITE_SERVER_URL'] || 'http://127.0.0.1:3001';

const proxyConfig = {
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
};

export default defineConfig({
  plugins: [react()],
  build: {
    assetsDir: 'static',
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          'vendor-socket': ['socket.io-client'],
          'vendor-tv-fx': ['gsap', 'howler'],
          'vendor-three': ['three'],
        },
      },
    },
  },
  server: {
    host: true,
    port: 5173,
    proxy: proxyConfig,
  },
  preview: {
    host: true,
    port: 4173,
    proxy: proxyConfig,
  },
});
