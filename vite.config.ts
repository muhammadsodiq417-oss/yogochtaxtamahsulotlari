import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(process.env.npm_package_version || '1.0.0'), __BUILD_TIME__: String(Date.now()) },
  plugins: [preact()],
  build: {
    target: 'es2019',
    cssCodeSplit: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) return 'firebase';
          if (id.includes('node_modules/xlsx')) return 'xlsx';
        }
      }
    }
  },
  test: { environment: 'node' }
} as any);
