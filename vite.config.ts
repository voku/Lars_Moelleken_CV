import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  return {
    base: '/Lars_Moelleken_CV/',
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      hmr: true,
      proxy: {
        '/api': {
          target: `http://127.0.0.1:${env.API_PORT ?? 3001}`,
          changeOrigin: true,
          // The dev server is open to the local network, but the relay behind this path spends an API key.
          bypass(request, response) {
            if (/^(::1$|(::ffff:)?127\.)/.test(request.socket.remoteAddress ?? '')) return undefined;
            if (response) {
              response.statusCode = 403;
              response.end('Only available from this machine.');
            }
            return false;
          },
        },
      },
    },
  };
});
