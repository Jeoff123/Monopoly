import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';

import healthHandler from './health.js';
import roomActionHandler from './room-action.js';
import roomCreateHandler from './room-create.js';
import roomResumeHandler from './room-resume.js';
import roomStateHandler from './room-state.js';

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const ROOT_DIR = process.cwd();

app.set('trust proxy', 1);
app.use(express.json({ limit: '5mb' }));

const noStore = (
  handler: (req: Request, res: Response) => Promise<unknown> | unknown
) => {
  return async (req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      return await handler(req, res);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Internal server error';
      if (!res.headersSent) {
        return res.status(500).json({ error: message });
      }
    }
  };
};

// API & serverless-compatible routes matching vercel.json
app.all('/health', noStore(healthHandler));
app.all('/api/health', noStore(healthHandler));

app.all('/room-create', noStore(roomCreateHandler));
app.all('/api/room/create', noStore(roomCreateHandler));

app.all('/room-state', noStore(roomStateHandler));
app.all('/api/room/state', noStore(roomStateHandler));

app.all('/room-action', noStore(roomActionHandler));
app.all('/api/room/action', noStore(roomActionHandler));

app.all('/room-resume', noStore(roomResumeHandler));
app.all('/api/room/resume', noStore(roomResumeHandler));

// Serve only the public game assets from the repository root
const STATIC_FILES = new Map<string, string>([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/style.css', 'style.css'],
  ['/board-data.js', 'board-data.js'],
  ['/sound.js', 'sound.js'],
  ['/network.js', 'network.js'],
  ['/graphics3d.js', 'graphics3d.js'],
  ['/game.js', 'game.js'],
]);

for (const [routePath, fileName] of STATIC_FILES) {
  app.get(routePath, (_req: Request, res: Response) => {
    res.sendFile(path.join(ROOT_DIR, fileName));
  });
}

app.get('/favicon.ico', (_req: Request, res: Response) => {
  res.status(204).end();
});

app.listen(PORT, HOST, () => {
  console.log(`Monopoly 3D server listening on http://${HOST}:${PORT}`);
});
