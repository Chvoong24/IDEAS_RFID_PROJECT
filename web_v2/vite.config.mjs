import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'development-csp',
      apply: 'serve',
      // Fast Refresh injects an inline preamble and connects to the local HMR socket.
      transformIndexHtml(html) {
        return html
          .replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
          .replace("connect-src 'self'", "connect-src 'self' ws://127.0.0.1:5173 ws://localhost:5173");
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    // Native filesystem events did not detect edits in the development environment.
    watch: { usePolling: true, interval: 300 },
    proxy: {
      '/api': 'http://127.0.0.1:8000',
      '/photos': 'http://127.0.0.1:8000',
      '/msds': 'http://127.0.0.1:8000',
    },
  },
});
