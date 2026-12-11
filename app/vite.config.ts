import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { nodePolyfills } from 'vite-plugin-node-polyfills';

export default defineConfig({
  // Mesh (Cardano) expects Node built-ins. The plugin aliases them; globals
  // (Buffer, process) are installed by src/live/shim.ts before Mesh loads,
  // because Vite 8's bundler ignores the plugin's `inject` step. Only the
  // Live mode chunk loads any of this, so practice mode stays small.
  plugins: [react(), nodePolyfills({ include: ['buffer', 'process', 'util', 'stream', 'events', 'crypto', 'vm'], globals: { Buffer: false, global: false, process: false } })],
  define: { global: 'globalThis' },
  build: { target: 'es2022', outDir: 'dist', chunkSizeWarningLimit: 8000 },
});
