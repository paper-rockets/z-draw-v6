import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';
import path from 'path';
import fs from 'fs';
import os from 'os';
import tls from 'tls';
import { defineConfig } from 'vite';
import { deletePresetsFromFiles } from './src/presets/presetRemover.js';

// Owner 2026-11-20: the matcap sandbox (matcap-sandbox.html) saves which matcaps to remove into app-map/matcap-picks.json.
function matcapPicksPlugin() {
  const file = path.resolve(__dirname, 'app-map/matcap-picks.json');
  return {
    name: 'matcap-picks',
    configureServer(server: any) {
      server.middlewares.use('/__matcap-picks', async (req: any, res: any) => {
        const fs = await import('fs');
        res.setHeader('Content-Type', 'application/json');
        if (req.method === 'GET') { res.end(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '{}'); return; }
        if (req.method !== 'POST') { res.statusCode = 405; res.end('{}'); return; }
        let body = '';
        req.on('data', (chunk: any) => { body += chunk; if (body.length > 2_000_000) req.destroy(); });
        req.on('end', () => {
          try {
            const data = JSON.parse(body);
            if (!Array.isArray(data.remove)) throw new Error('remove list missing');
            fs.writeFileSync(file, JSON.stringify({ ...data, savedAt: new Date().toISOString() }, null, 1));
            res.end(JSON.stringify({ saved: true, remove: data.remove.length }));
          } catch (e: any) { res.statusCode = 400; res.end(JSON.stringify({ error: e.message })); }
        });
      });
    },
  };
}

// TEMPORARY: receives device logs from src/utils/devErrorReporter.ts.
function devLogPlugin() {
  return {
    name: 'dev-log',
    configureServer(server: any) {
      server.middlewares.use('/api/save-torture-video', (req: any, res: any, next: any) => {
        if (req.method !== 'POST') return next();
        const chunks: Buffer[] = [];
        req.on('data', (chunk: any) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        req.on('end', async () => {
          try {
            const fs = await import('fs');
            const buf = Buffer.concat(chunks);
            const targetPath = path.resolve(__dirname, 'torture_test_pc.webm');
            fs.writeFileSync(targetPath, buf);
            console.log(`[torture-test] Video saved: ${targetPath} (${buf.length} bytes)`);
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: true, path: targetPath, size: buf.length }));
          } catch (e: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: e.message }));
          }
        });
      });
      server.middlewares.use('/__dev-log', (req: any, res: any, next: any) => {
        if (req.method !== 'POST') return next();
        let body = '';
        req.on('data', (chunk: any) => { body += chunk; });
        req.on('end', () => {
          try {
            const { kind, message } = JSON.parse(body);
            const ua = String(req.headers['user-agent'] || '');
            const device = /Android/.test(ua) ? 'tablet' : 'pc';
            console.log(`[${device}] ${kind}: ${message}`);
            // Also kept in a file, so what the phone really reported can be read back (audit-feedback/device-log.txt).
            import('fs').then((fs) => fs.appendFileSync(path.resolve(__dirname, 'audit-feedback/device-log.txt'),
              `${new Date().toISOString()} [${device}] ${kind}: ${message} | ua ${ua}\n`)).catch(() => {});
          } catch (_) {}
          res.statusCode = 204;
          res.end();
        });
      });
    },
  };
}

// Sends .apk files as Android installers (without this the browser saves them as .zip)
function apkHeadersPlugin() {
  return {
    name: 'apk-headers',
    configureServer(server: any) {
      server.middlewares.use((req: any, res: any, next: any) => {
        if ((req.url || '').split('?')[0].endsWith('.apk')) {
          res.setHeader('Content-Type', 'application/vnd.android.package-archive');
          res.setHeader('Content-Disposition', 'attachment; filename="app-debug.apk"');
        }
        next();
      });
    },
  };
}

function presetApiPlugin() {
  return {
    name: 'preset-api-plugin',
    configureServer(server: any) {
      server.middlewares.use((req: any, res: any, next: any) => {
        if (req.url === '/api/delete-presets' && req.method === 'POST') {
          let body = '';
          req.on('data', (chunk: any) => { body += chunk; });
          req.on('end', () => {
            try {
              const { ids } = JSON.parse(body);
              if (!Array.isArray(ids) || ids.length === 0) {
                res.statusCode = 400;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ error: 'No preset IDs provided.' }));
                return;
              }
              const presetsDir = path.resolve(__dirname, 'src/presets');
              const result = deletePresetsFromFiles(presetsDir, ids);
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: true, ...result }));
            } catch (err: any) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: err.message }));
            }
          });
          return;
        }
        next();
      });
    },
  };
}


function featherGalleryPlugin() {
  return {
    name: 'feather-gallery-plugin',
    configureServer(server: any) {
      server.middlewares.use('/feather-gallery', async (req: any, res: any, next: any) => {
        try {
          const fs = await import('fs');
          const path = await import('path');
          let reqUrl = (req.url || '/').split('?')[0];
          if (reqUrl === '/' || reqUrl === '') reqUrl = '/index.html';
          reqUrl = decodeURIComponent(reqUrl.replace(/^\//, ''));
          const targetDir = path.resolve(__dirname, 'feather-gallery-extracted');
          const filePath = path.resolve(targetDir, reqUrl);
          if (filePath.startsWith(targetDir) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
            const ext = path.extname(filePath).toLowerCase();
            const mimeTypes: Record<string, string> = {
              '.html': 'text/html; charset=utf-8',
              '.js': 'application/javascript; charset=utf-8',
              '.json': 'application/json; charset=utf-8',
              '.feather': 'application/octet-stream',
              '.png': 'image/png',
              '.css': 'text/css; charset=utf-8',
            };
            res.setHeader('Content-Type', mimeTypes[ext] || 'application/octet-stream');
            fs.createReadStream(filePath).pipe(res);
            return;
          }
        } catch (_) {}
        next();
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const isHttps = process.env.HTTPS === 'true' || process.argv.includes('--https');
  // Owner 2026-11-20: a real certificate from Tailscale (tailscale cert <name>.ts.net, kept outside the project) so browsers and phones
  // trust https with no warning. Open https://<name>.ts.net:5252. Without those files it falls back to the self-signed one.
  const certDir = path.join(os.homedir(), '.tailscale-certs');
  const certName = fs.existsSync(certDir) ? fs.readdirSync(certDir).find((f) => f.endsWith('.ts.net.crt')) : undefined;
  const tsCert = certName
    ? { cert: fs.readFileSync(path.join(certDir, certName)), key: fs.readFileSync(path.join(certDir, certName.replace(/.crt$/, '.key'))) }
    : undefined;
  // Owner 2026-11-21: a second certificate (mkcert, kept in ~/.localhost-certs, trusted on this PC only after "mkcert -install") used only
  // when the browser asks for localhost / 127.0.0.1, so https://localhost:5252 has no "Not secure" badge. The Tailscale name keeps its own certificate.
  const lhDir = path.join(os.homedir(), '.localhost-certs');
  const lhCert = fs.existsSync(path.join(lhDir, 'localhost.crt'))
    ? { cert: fs.readFileSync(path.join(lhDir, 'localhost.crt')), key: fs.readFileSync(path.join(lhDir, 'localhost.key')) }
    : undefined;
  const lhCtx = lhCert ? tls.createSecureContext(lhCert) : undefined;
  const tsHttps = isHttps && tsCert
    ? {
        ...tsCert,
        ...(lhCtx ? { SNICallback: (name: string, cb: (e: Error | null, ctx?: any) => void) => cb(null, name.endsWith('.ts.net') ? undefined : lhCtx) } : {}),
      }
    : undefined;

  return {
    base: './',
    plugins: [
      react(),
      tailwindcss(),
      presetApiPlugin(),
      apkHeadersPlugin(),
      featherGalleryPlugin(),
      devLogPlugin(),
      matcapPicksPlugin(),
      ...(isHttps && !tsHttps ? [basicSsl()] : []),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
        // Keep the debug panel out of release/benchmark web assets entirely.
        '@debug-panel': path.resolve(
          __dirname,
          mode === 'debug'
            ? 'src/components/debug/DebugTestPanel.tsx'
            : 'src/components/debug/DebugTestPanel.release.tsx'
        ),
        // Keep the native debug bridge out of release/benchmark bundles too.
        '@debug-bridge': path.resolve(
          __dirname,
          mode === 'debug'
            ? 'src/core/debugBridge.debug.ts'
            : 'src/core/debugBridge.release.ts'
        ),
      },
    },
    define: {
      __IS_DEBUG_BUILD__: JSON.stringify(mode === 'debug'),
    },
    build: {
      // esbuild minification keeps builds fast; the parse win on mobile comes from
      // splitting, not from squeezing the last few percent out of the bytes.
      target: 'es2020',
      cssCodeSplit: true,
      chunkSizeWarningLimit: 1200,
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          shaders: path.resolve(__dirname, 'shaders.html'),
        },
        output: {
          /**
           * Vendor splitting.
           *
           * Three.js is by far the largest dependency and it changes only when the
           * package is upgraded. Keeping it in its own chunk means an app-code
           * deploy no longer invalidates it in the browser cache - which matters
           * most on a tablet over mobile data, where re-downloading and re-parsing
           * ~1 MB of engine code is the slowest part of a cold start.
           */
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('three-mesh-bvh')) return 'vendor-bvh';
            if (id.includes('/three/')) return 'vendor-three';
            if (id.includes('/react-dom/') || id.includes('/react/') || id.includes('/scheduler/')) {
              return 'vendor-react';
            }
            if (id.includes('lucide-react')) return 'vendor-icons';
            if (id.includes('jszip')) return 'vendor-zip';
            if (id.includes('/motion/') || id.includes('framer-motion')) return 'vendor-motion';
            return undefined;
          },
        },
      },
    },
    clearScreen: false,
    server: {
      ...(tsHttps ? { https: tsHttps } : {}),
      host: '0.0.0.0',
      port: 5000,
      strictPort: true,
      cors: true,
      allowedHosts: true,
      fs: {
        allow: ['..', '.'],
      },
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {
        ignored: ['**/audit-feedback/**', '**/node_modules/**', '**/feather-gallery-extracted/**', '**/android/**', '**/apk-share/**'],
      },
    },
    preview: {
      host: '0.0.0.0',
      port: 5000,
      strictPort: true,
      cors: true,
      allowedHosts: true,
    },
  };
});
