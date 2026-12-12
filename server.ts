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

// Built-in low-latency SSE real-time relay & WebRTC LAN signaling (zero external signaling server needed)
const ALLOWED_REALTIME_EVENTS = new Set([
  'STATE_SYNC',
  'STATE_DELTA',
  'REQUEST_FULL_STATE',
  'AUCTION_SYNC',
  'CLIENT_ACTION',
  'AUCTION_BID',
  'ACTION_ACK',
  'WEBRTC_SIGNAL',
  'PING',
  'PONG',
  'HEARTBEAT',
  'HOST_HANDOFF',
]);

const realtimeRooms = new Map<string, Map<string, Response>>();

const sanitizeRoomId = (raw: unknown): string => {
  const clean = String(raw ?? '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  return clean.slice(0, 24);
};

const sanitizeClientId = (raw: unknown): string => {
  const clean = String(raw ?? '').trim().replace(/[^A-Za-z0-9_.-]/g, '');
  return clean.slice(0, 64);
};

app.get('/api/realtime/stream', (req: Request, res: Response) => {
  const roomId = sanitizeRoomId(req.query.roomId);
  const clientId = sanitizeClientId(req.query.clientId);
  if (!roomId || !clientId) {
    res.status(400).json({ ok: false, error: 'Missing roomId or clientId' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let roomMap = realtimeRooms.get(roomId);
  if (!roomMap) {
    roomMap = new Map<string, Response>();
    realtimeRooms.set(roomId, roomMap);
  }
  const prev = roomMap.get(clientId);
  if (prev && prev !== res) {
    try {
      prev.end();
    } catch (_) {}
  }
  roomMap.set(clientId, res);

  try {
    res.write(`event: ready\ndata: ${JSON.stringify({ ok: true, roomId, clientId })}\n\n`);
  } catch (_) {}

  const keepAlive = setInterval(() => {
    try {
      res.write(': keepalive\n\n');
    } catch (_) {}
  }, 20000);

  req.on('close', () => {
    clearInterval(keepAlive);
    const curRoom = realtimeRooms.get(roomId);
    if (curRoom && curRoom.get(clientId) === res) {
      curRoom.delete(clientId);
      if (curRoom.size === 0) {
        realtimeRooms.delete(roomId);
      }
    }
  });
});

app.post('/api/realtime/send', (req: Request, res: Response) => {
  const body = req.body || {};
  const roomId = sanitizeRoomId(body.roomId);
  const senderId = sanitizeClientId(body.senderId);
  const targetId = body.targetId ? sanitizeClientId(body.targetId) : '';
  const event = String(body.event ?? '');

  if (!roomId || !senderId || !ALLOWED_REALTIME_EVENTS.has(event)) {
    res.status(400).json({ ok: false, error: 'Invalid realtime payload' });
    return;
  }

  const roomMap = realtimeRooms.get(roomId);
  if (!roomMap || roomMap.size === 0) {
    res.status(200).json({ ok: true, delivered: 0 });
    return;
  }

  const frame = `event: msg\ndata: ${JSON.stringify({
    event,
    senderId,
    payload: body.payload ?? null,
  })}\n\n`;

  let delivered = 0;
  if (targetId) {
    const targetRes = roomMap.get(targetId);
    if (targetRes && targetId !== senderId) {
      try {
        targetRes.write(frame);
        delivered = 1;
      } catch (_) {}
    }
  } else {
    roomMap.forEach((clientRes, cid) => {
      if (cid === senderId) return;
      try {
        clientRes.write(frame);
        delivered += 1;
      } catch (_) {}
    });
  }

  res.status(200).json({ ok: true, delivered });
});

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
