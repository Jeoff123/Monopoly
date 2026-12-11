import { createClient } from '@supabase/supabase-js';
import { settleTimedEvents } from './server-engine.js';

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
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();

  if (getSupabaseClients().length === 0) {
    return res.status(503).json({ error: 'SUPABASE_NOT_CONFIGURED' });
  }

  try {
    if (req.method === 'GET') {
      const cleanRoom = String(req.query?.roomId || '').trim().toUpperCase();
      const sinceVersion = Number(req.query?.sinceVersion || 0);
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

      const workingState = JSON.parse(JSON.stringify(room.state || {}));
      if (settleTimedEvents(workingState, Date.now())) {
        const nextVersion = Number(room.version || 1) + 1;
        const { data: settled } = await withSupabase((supabase) =>
          supabase
            .from('monopoly_rooms')
            .update({
              version: nextVersion,
              state: workingState,
              updated_at: new Date().toISOString()
            })
            .eq('room_id', cleanRoom)
            .eq('version', room.version)
            .select('room_id, status, version, state, updated_at')
            .maybeSingle()
        );
        if (settled) {
          return res.status(200).json({ ok: true, unchanged: false, room: settled });
        }
      }

      if (sinceVersion && Number(room.version) <= sinceVersion) {
        return res.status(200).json({
          ok: true,
          unchanged: true,
          version: room.version,
          status: room.status
        });
      }

      return res.status(200).json({
        ok: true,
        unchanged: false,
        room
      });
    }

    if (req.method === 'POST' && req.body?.mode === 'purge_stale') {
      const cutoffIso = new Date(Date.now() - 10 * 60 * 60 * 1000).toISOString();
      const { data: staleRooms, error: staleErr } = await withSupabase((supabase) =>
        supabase.from('monopoly_rooms').select('room_id').lt('updated_at', cutoffIso)
      );
      if (staleErr) return res.status(500).json({ error: staleErr.message });

      let purgedCount = 0;
      if (Array.isArray(staleRooms) && staleRooms.length > 0) {
        const staleIds = staleRooms.map((r) => r.room_id).filter(Boolean);
        if (staleIds.length > 0) {
          await withSupabase((supabase) => supabase.from('monopoly_room_actions').delete().in('room_id', staleIds));
          await withSupabase((supabase) => supabase.from('monopoly_rooms').delete().in('room_id', staleIds));
          purgedCount = staleIds.length;
        }
      }
      await withSupabase((supabase) => supabase.from('monopoly_room_actions').delete().lt('created_at', cutoffIso));
      return res.status(200).json({ ok: true, purgedRooms: purgedCount });
    }

    if (req.method === 'DELETE' || (req.method === 'POST' && req.body?.mode === 'cleanup')) {
      const src = req.method === 'DELETE' ? req.query : req.body;
      const cleanRoom = String(src?.roomId || '').trim().toUpperCase();
      const cleanToken = String(src?.sessionToken || src?.hostToken || '').slice(0, 64);
      if (!cleanRoom) {
        return res.status(400).json({ error: 'Missing roomId' });
      }

      const { data: existing, error: fetchErr } = await withSupabase((supabase) =>
        supabase
          .from('monopoly_rooms')
          .select('host_token, status, state')
          .eq('room_id', cleanRoom)
          .maybeSingle()
      );

      if (fetchErr) return res.status(500).json({ error: fetchErr.message });
      if (!existing) {
        return res.status(200).json({ ok: true, deleted: true });
      }

      const isAuthorized =
        existing.status === 'finished' ||
        Boolean(cleanToken && (existing.host_token === cleanToken || existing.state?.creatorToken === cleanToken));

      if (!isAuthorized) {
        return res.status(403).json({ error: 'UNAUTHORIZED_CLEANUP' });
      }

      await withSupabase((supabase) => supabase.from('monopoly_room_actions').delete().eq('room_id', cleanRoom));
      const { error: delErr } = await withSupabase((supabase) => supabase.from('monopoly_rooms').delete().eq('room_id', cleanRoom));
      if (delErr) return res.status(500).json({ error: delErr.message });

      return res.status(200).json({ ok: true, deleted: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Internal server error' });
  }
}
