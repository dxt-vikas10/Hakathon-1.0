import { defineConfig } from 'vite';
const proxy = {
  '/api': {
    target: process.env.SWAPNEXUS_BACKEND_URL || 'http://127.0.0.1:8000',
    changeOrigin: false,
    rewrite: (path: string) => path.replace(/^\/api(?=\/|$)/,''),
  }
};
export default defineConfig({ server:{proxy}, preview:{proxy} });
