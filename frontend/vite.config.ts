import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  server: {
    // The browser calls /api on this origin, so the API needs no CORS setup.
    // `vite preview` reuses this proxy. 127.0.0.1 avoids resolving to IPv6.
    proxy: { '/api': 'http://127.0.0.1:8080' },
  },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    coverage: {
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**', 'src/main.tsx'],
      // skipFull: false keeps fully covered files in the printed table.
      reporter: [['text', { skipFull: false }], 'html'],
    },
  },
})
