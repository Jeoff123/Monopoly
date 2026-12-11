import { createClient } from '@supabase/supabase-js';
import { createInitialRoomState } from './server-engine.js';

const STALE_GAME_TTL_MS = 10 * 60 * 60 * 1000; // 10 hours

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


async function purgeStaleRoomsWithClient(supabase, currentRoomId = '') {
  try {
    const cutoffIso = new Date(Date.now() - STALE_GAME_TTL_MS).toISOString();
    const { data: staleRooms } = await supabase
      .from('monopoly_rooms')
      .select('room_id')
      .lt('updated_at', cutoffIso);

    if (Array.isArray(staleRooms) && staleRooms.length > 0) {
      const staleIds = staleRooms
        .map((r) => r.room_id)
        .filter((id) => id && id !== currentRoomId);
      if (staleIds.length > 0) {
        await supabase.from('monopoly_room_actions').delete().in('room_id', staleIds);
        await supabase.from('monopoly_rooms').delete().in('room_id', staleIds);
      }
    }
    await supabase.from('monopoly_room_actions').delete().lt('created_at', cutoffIso);
  } catch (_) {}
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  if (getSupabaseClients().length === 0) {
    return res.status(503).json({
      error: 'SUPABASE_NOT_CONFIGURED',
      message: 'Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_ANON_KEY) in Vercel Environment Variables'
    });
  }

  try {
    const { roomId, hostToken, sessionToken, creatorName, ringIndex, forceNewGame } = req.body || {};
    const cleanRoom = String(roomId || '').trim().toUpperCase();
    if (!cleanRoom || cleanRoom.length > 16) {
      return res.status(400).json({ error: 'Invalid roomId' });
    }
    const cleanHostToken = String(hostToken || sessionToken || '').slice(0, 64);
    const cleanCreatorToken = String(sessionToken || hostToken || '').slice(0, 64);
    if (!cleanHostToken) {
      return res.status(400).json({ error: 'Missing sessionToken' });
    }

    await withSupabase(async (supabase) => { await purgeStaleRoomsWithClient(supabase, cleanRoom); return {}; });

    const { data: existing, error: existingErr } = await withSupabase((supabase) =>
      supabase
        .from('monopoly_rooms')
        .select('room_id, host_token, status, version, state, updated_at')
        .eq('room_id', cleanRoom)
        .maybeSingle()
    );
    if (existingErr) return res.status(500).json({ error: existingErr.message || 'Invalid API key' });

    if (existing) {
      const updatedMs = existing.updated_at ? Date.parse(existing.updated_at) : 0;
      const isOlderThan10Hours = updatedMs > 0 && Date.now() - updatedMs >= STALE_GAME_TTL_MS;

      if (!forceNewGame && !isOlderThan10Hours && existing.status !== 'finished') {
        const st = existing.state || {};
        if (existing.host_token === cleanHostToken && cleanCreatorToken && st.creatorToken !== cleanCreatorToken) {
          st.creatorToken = cleanCreatorToken;
          if (Array.isArray(st.players) && st.players[0]) {
            st.players[0].sessionToken = cleanCreatorToken;
            st.players[0].controllerToken = cleanCreatorToken;
          }
          const { data: syncedRoom } = await withSupabase((supabase) =>
            supabase
              .from('monopoly_rooms')
              .update({ state: st, updated_at: new Date().toISOString() })
              .eq('room_id', cleanRoom)
              .select('room_id, host_token, status, version, state, updated_at')
              .single()
          );
          if (syncedRoom) {
            return res.status(200).json({ ok: true, reclaimed: true, room: syncedRoom });
          }
        }
        return res.status(200).json({
          ok: true,
          reclaimed: true,
          room: existing
        });
      }
      await withSupabase((supabase) => supabase.from('monopoly_room_actions').delete().eq('room_id', cleanRoom));
    }

    const initialState = createInitialRoomState({
      creatorName: creatorName || 'Player 1',
      creatorSessionToken: cleanCreatorToken,
      ringIndex: Number(ringIndex) || 0
    });

    const { data, error } = await withSupabase((supabase) =>
      supabase
        .from('monopoly_rooms')
        .upsert({
          room_id: cleanRoom,
          host_token: cleanHostToken,
          status: 'lobby',
          version: 1,
          state: initialState,
          updated_at: new Date().toISOString()
        })
        .select('room_id, status, version, state, updated_at')
        .single()
    );

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    return res.status(200).json({
      ok: true,
      reclaimed: false,
      room: data
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Internal server error' });
  }
}
