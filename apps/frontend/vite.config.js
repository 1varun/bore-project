import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const threeVendorDir = fileURLToPath(new URL('./vendor/three/', import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      { find: /^three\/addons\/(.*)$/, replacement: `${threeVendorDir}addons/$1` },
      { find: /^three$/, replacement: `${threeVendorDir}three.module.js` },
    ],
  },
  server: {
    host: true,
    port: 5173,
    watch: { usePolling: true },
    proxy: {
      '/api': {
        target: 'http://backend:3000',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://backend:3000',
        ws: true,
      },
    },
  },
});
