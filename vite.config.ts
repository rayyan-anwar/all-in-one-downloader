import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  // GitHub Pages serves this project from a subpath; Capacitor serves it from app root.
  base: mode === 'android' ? './' : '/all-in-one-downloader/',
  plugins: [react()],
}));