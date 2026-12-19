import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const MIME_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.json': 'application/json',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
  '.md': 'text/markdown',
};

function copyDirRecursive(srcDir: string, destDir: string): void {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile() && !entry.name.endsWith('.md')) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function rootAssetsPlugin(dirs: string[]): Plugin {
  const rootDir = path.resolve(import.meta.dirname);
  let outDir = path.join(rootDir, 'dist');

  return {
    name: 'root-assets-plugin',
    configResolved(config) {
      outDir = path.resolve(rootDir, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = (req.url ?? '').split('?')[0] ?? '';
        const matchedDir = dirs.find((d) => rawUrl.startsWith(`/${d}/`));
        if (!matchedDir) return next();

        const rel = rawUrl.slice(1);
        const filePath = path.resolve(rootDir, rel);
        if (!filePath.startsWith(path.resolve(rootDir, matchedDir))) {
          res.statusCode = 403;
          res.end('Forbidden');
          return;
        }
        if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
          const ext = path.extname(filePath).toLowerCase();
          res.setHeader('Content-Type', MIME_TYPES[ext] ?? 'application/octet-stream');
          fs.createReadStream(filePath).pipe(res);
          return;
        }
        next();
      });
    },
    closeBundle() {
      for (const d of dirs) {
        copyDirRecursive(path.join(rootDir, d), path.join(outDir, d));
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [rootAssetsPlugin(['assets', 'maps'])],
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 2000,
  },
  server: {
    port: 4173,
    strictPort: true,
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
});
