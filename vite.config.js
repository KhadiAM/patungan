import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Di-host di GitHub Pages: https://khadiam.github.io/patungan/
export default defineConfig({
  base: '/patungan/',
  plugins: [react(), tailwindcss()],
})
