import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {createReadStream, existsSync, readdirSync, readFileSync} from 'fs';
import path from 'path';
import {defineConfig, loadEnv, type Plugin} from 'vite';
import {renderCheckPage} from './src/check/CheckPage';
import {readMeasured} from './src/check/measured';
import {fillEnglishPage, fillPage, renderCheckHead} from './src/seo/pages';

const RECORDING = new URL('./experiment/recording/results.json', import.meta.url);

/** Fills the pages that are generated. Only the German CV is written by hand in `index.html`. */
const generatedPages: Plugin = {
  name: 'generated-pages',
  transformIndexHtml: {
    order: 'pre',
    handler: (html) => {
      const locale = html.includes('<html lang="en">') ? 'en' : 'de';
      if (html.includes('<!--check-page-->')) {
        return fillPage(html, {
          '<!--check-head-->': renderCheckHead(locale),
          '<!--check-page-->': renderCheckPage(locale, readMeasured(RECORDING)),
        });
      }
      return locale === 'en' ? fillEnglishPage(html) : html;
    },
  },
};

const PDFJS = path.resolve(import.meta.dirname, 'node_modules/pdfjs-dist');
const PDFJS_FOLDERS = ['cmaps', 'standard_fonts', 'wasm', 'iccs'];

/** pdf.js loads fonts, character maps and decoders by address when a file needs them, so they are served next to the page. */
const pdfjsAssets: Plugin = {
  name: 'pdfjs-assets',
  configureServer(server) {
    server.middlewares.use('/Lars_Moelleken_CV/pdfjs', (request, response, next) => {
      const [, folder = '', name = ''] = new URL(request.url ?? '/', 'http://localhost').pathname.split('/');
      const file = path.join(PDFJS, folder, path.basename(name));
      if (!PDFJS_FOLDERS.includes(folder) || !name || !existsSync(file)) return next();
      if (name.endsWith('.wasm')) response.setHeader('content-type', 'application/wasm');
      createReadStream(file).pipe(response);
    });
  },
  generateBundle() {
    for (const folder of PDFJS_FOLDERS) {
      for (const name of readdirSync(path.join(PDFJS, folder))) {
        this.emitFile({type: 'asset', fileName: `pdfjs/${folder}/${name}`, source: readFileSync(path.join(PDFJS, folder, name))});
      }
    }
  },
};

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  return {
    base: '/Lars_Moelleken_CV/',
    plugins: [react(), tailwindcss(), generatedPages, pdfjsAssets],
    build: {
      rollupOptions: {
        input: ['index.html', 'en/index.html', 'check/index.html', 'en/check/index.html'].map((page) => path.resolve(import.meta.dirname, page)),
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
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
