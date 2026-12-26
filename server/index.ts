import path from 'node:path';
import express from 'express';
import { createApp } from './app.ts';
import { openDb } from './db.ts';

const production = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT) || 3000;
const db = await openDb();
const app = await createApp(db, { adminPassword: process.env.ADMIN_PASSWORD ?? '', production });

if (production) {
  const dist = path.resolve(import.meta.dirname, '../dist');
  app.use(express.static(dist));
  app.get(['/', '/admin'], (_req, res) => res.sendFile(path.join(dist, 'index.html')));
} else {
  const { createServer } = await import('vite');
  app.use((await createServer({ server: { middlewareMode: true }, appType: 'spa' })).middlewares);
}
app.listen(port, '0.0.0.0', () => console.log(`HYLEX running on port ${port}`));
