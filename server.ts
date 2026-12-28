import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import {
  REQUIRED_FILES,
  clearUploadedFiles,
  getDashboardPayload,
  invalidateCache,
  saveUploadedFile,
} from './server/retention.ts';
import type { DatasetKey } from './server/retention.ts';

const PORT = 3000;
const HOST = '0.0.0.0';
const isProd = process.env.NODE_ENV === 'production';

const VALID_TABLES = new Set<string>(Object.keys(REQUIRED_FILES));

async function createServer() {
  const app = express();

  app.get('/api/dashboard', async (_req, res) => {
    try {
      const payload = await getDashboardPayload();
      res.json(payload);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal mengolah data Olist.';
      res.status(500).json({ error: message });
    }
  });

  app.post(
    '/api/upload/:table',
    express.raw({ type: '*/*', limit: '100mb' }),
    async (req, res) => {
      try {
        const table = req.params.table;
        if (!VALID_TABLES.has(table)) {
          res.status(400).json({ error: `Tabel tidak dikenal: ${table}` });
          return;
        }
        const body = req.body;
        if (!Buffer.isBuffer(body) || body.length === 0) {
          res.status(400).json({ error: 'File CSV kosong atau tidak valid.' });
          return;
        }
        saveUploadedFile(table as DatasetKey, body);
        invalidateCache();
        const payload = await getDashboardPayload();
        res.json(payload);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal menyimpan file CSV.';
        res.status(500).json({ error: message });
      }
    }
  );

  app.post('/api/reset-uploads', async (_req, res) => {
    try {
      clearUploadedFiles();
      invalidateCache();
      const payload = await getDashboardPayload();
      res.json(payload);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal mereset file upload.';
      res.status(500).json({ error: message });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, host: HOST, port: PORT, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('/{*splat}', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, HOST, () => {
    console.log(`Server running at http://${HOST}:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
