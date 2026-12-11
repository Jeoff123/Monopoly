import { createClient } from '@supabase/supabase-js';

function normalizeSupabaseKey(raw) {
  let k = String(raw || '').trim().replace(/^['"]+|['"]+$/g, '');
  if (k.startsWith('EyJ')) {
    k = 'e' + k.slice(1);
  }
  return k;
}

function getSupabaseClients() {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/^['"]+|['"]+$/g, '');
  const serviceKey = normalizeSupabaseKey(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const anonKey = normalizeSupabaseKey(
    process.env.SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  );
  if (!url) return [];
  const keys = Array.from(new Set([serviceKey, anonKey].filter(Boolean)));
  return keys.map((k) => createClient(url, k, { auth: { persistSession: false } }));
}

function isInvalidApiKeyError(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  return msg.includes('invalid api key') || msg.includes('jwt') || msg.includes('api key');
}

async function withSupabase(fn) {
  const clients = getSupabaseClients();
  if (clients.length === 0) {
    return { client: null, notConfigured: true };
  }
  let lastRes = null;
  for (let i = 0; i < clients.length; i++) {
    const client = clients[i];
    const res = await fn(client);
    lastRes = res;
    if (res?.error && isInvalidApiKeyError(res.error) && i + 1 < clients.length) {
      continue;
    }
    return { client, ...res };
  }
  return { client: clients[0], ...(lastRes || {}) };
}


export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  if (getSupabaseClients().length === 0) {
    return res.status(503).json({ error: 'SUPABASE_NOT_CONFIGURED' });
  }

  try {
    const { roomId, sessionToken, playerName } = req.body || {};
    const cleanRoom = String(roomId || '').trim().toUpperCase();
    if (!cleanRoom) return res.status(400).json({ error: 'Missing roomId' });

    const { data: room, error } = await withSupabase((supabase) =>
      supabase
        .from('monopoly_rooms')
        .select('room_id, status, version, state, updated_at')
        .eq('room_id', cleanRoom)
        .maybeSingle()
    );

    if (error) return res.status(500).json({ error: error.message });
    if (!room) return res.status(404).json({ error: 'ROOM_NOT_FOUND' });

    const st = room.state || {};
    const players = Array.isArray(st.players) ? st.players : [];
    const cleanToken = sessionToken ? String(sessionToken).slice(0, 64) : '';
    const cleanName = playerName ? String(playerName).trim().toLowerCase() : '';

    const matchedPlayer =
      (cleanToken && players.find((p) => (p.sessionToken === cleanToken || p.controllerToken === cleanToken) && !p.isBot)) ||
      (cleanName && players.find((p) => !p.isBot && String(p.name || '').trim().toLowerCase() === cleanName));

    if (!matchedPlayer) {
      return res.status(200).json({
        ok: true,
        role: 'spectator_or_new',
        canResume: false,
        room
      });
    }

    if (matchedPlayer.bankrupt) {
      return res.status(200).json({
        ok: true,
        role: 'bankrupt',
        canResume: false,
        room
      });
    }

    return res.status(200).json({
      ok: true,
      role: matchedPlayer.isCreator ? 'creator' : 'player',
      canResume: true,
      playerId: matchedPlayer.id,
      playerName: matchedPlayer.name,
      room
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Internal server error' });
  }
}
