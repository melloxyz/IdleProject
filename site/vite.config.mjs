import { fileURLToPath } from 'node:url'
import mdx from '@mdx-js/rollup'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url))

export default defineConfig({
  base: '/IdleProject/',
  appType: 'mpa',
  plugins: [mdx(), react(), tailwindcss()],
  resolve: { alias: { '@': path('./src') } },
  build: {
    rollupOptions: {
      input: ['index.html', 'docs/index.html', 'pt-br/index.html', 'pt-br/docs/index.html'].map(path),
    },
  },
})
