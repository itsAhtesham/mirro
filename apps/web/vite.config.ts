import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '../..', ['API_PORT', 'SYNC_PORT'])
  return {
    plugins: [react()],
    build: {
      rollupOptions: {
        input: { index: 'index.html', offline: 'offline.ts' },
        output: {
          entryFileNames: (chunk) =>
            chunk.name === 'offline' ? 'offline.js' : 'assets/[name]-[hash].js',
        },
      },
    },
    define: {
      'import.meta.env.VITE_EVALUATION': JSON.stringify(process.env.EVAL_ENABLED === 'true'),
      'import.meta.env.VITE_ACCOUNTS': JSON.stringify(
        process.env.MIRRO_AUTH === 'true' || mode === 'production',
      ),
      'import.meta.env.VITE_BOARD_DEMO': JSON.stringify(process.env.MIRRO_DEMO === 'true'),
    },
    server: {
      proxy: {
        '/api': `http://127.0.0.1:${env.API_PORT || 4100}`,
        '/sync': { target: `ws://127.0.0.1:${env.SYNC_PORT || 4101}`, ws: true },
      },
    },
  }
})
