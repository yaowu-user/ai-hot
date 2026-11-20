import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

const root = import.meta.dirname;

export default defineConfig({
  root: path.join(root, 'src/client'),
  plugins: [react(), tailwindcss()],
  build: {
    outDir: path.join(root, 'dist/client'),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // 拆出体积最大的第三方依赖，首屏 HTML/CSS 先到，JS 可并行加载并长期缓存
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          motion: ['motion/react'],
          icons: ['lucide-react']
        }
      }
    }
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8787',
        changeOrigin: false
      }
    }
  }
});
