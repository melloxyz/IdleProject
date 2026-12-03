import { defineConfig } from 'vite'
export default defineConfig({
  build: {
    target: 'node24',
    outDir: 'dist/extension-sdk',
    emptyOutDir: true,
    lib: { entry: 'src/sdk/cli.ts', formats: ['es'], fileName: () => 'cli.mjs' },
    rollupOptions: { external: id => id.startsWith('node:') }
  }
})
