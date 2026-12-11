import { createClient } from '@supabase/supabase-js';

const STALE_GAME_TTL_MS = 10 * 60 * 60 * 1000; // 10 hours

function normalizeSupabaseKey(raw) {
  let k = String(raw || '').trim().replace(/^['"]+|['"]+$/g, '');
  if (k.startsWith('EyJ')) k = 'e' + k.slice(1);
  return k;
}

function getSupabase() {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/^['"]+|['"]+$/g, '');
  const serviceKey = normalizeSupabaseKey(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const anonKey = normalizeSupabaseKey(
    process.env.SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  );
  const key = serviceKey || anonKey;
  if (!/^https?:\/\/.+/i.test(url) || !key) return null;
  try {
    return createClient(url, key, { auth: { persistSession: false } });
  } catch {
    return null;
  }
}

async function purgeStaleRooms(supabase, currentRoomId = '') {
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
    // Also clean up any orphaned or stale action rows older than 10 hours
    await supabase.from('monopoly_room_actions').delete().lt('created_at', cutoffIso);
  } catch (_) {}
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const supabase = getSupabase();
  if (!supabase) {
    return res.status(503).json({
      error: 'SUPABASE_NOT_CONFIGURED',
      message: 'Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel Environment Variables'
    });
  }

  try {
    const { roomId, hostToken, initialState, forceNewGame } = req.body || {};
    const cleanRoom = String(roomId || '').trim().toUpperCase();
    if (!cleanRoom || cleanRoom.length > 16) {
      return res.status(400).json({ error: 'Invalid roomId' });
    }
    const cleanHostToken = String(hostToken || '').slice(0, 64);
    if (!cleanHostToken) {
      return res.status(400).json({ error: 'Missing hostToken' });
    }

    // Automatically remove all abandoned/unfinished games older than 10 hours
    await purgeStaleRooms(supabase, cleanRoom);

    const { data: existing } = await supabase
      .from('monopoly_rooms')
      .select('room_id, host_token, status, version, state, updated_at')
      .eq('room_id', cleanRoom)
      .maybeSingle();

    if (existing) {
      const updatedMs = existing.updated_at ? Date.parse(existing.updated_at) : 0;
      const isOlderThan10Hours = updatedMs > 0 && Date.now() - updatedMs >= STALE_GAME_TTL_MS;

      if (existing.host_token === cleanHostToken && !forceNewGame && !isOlderThan10Hours) {
        return res.status(200).json({
          ok: true,
          reclaimed: true,
          room: existing
        });
      }
      if (existing.status !== 'finished' && !isOlderThan10Hours && existing.host_token !== cleanHostToken) {
        return res.status(409).json({
          error: 'ROOM_TAKEN',
          message: 'Room code already active with another host'
        });
      }
      // Clear stale actions for this room before resetting it for the new game
      await supabase.from('monopoly_room_actions').delete().eq('room_id', cleanRoom);
    }

    const status = initialState?.gameOver
      ? 'finished'
      : initialState?.started
      ? 'active'
      : 'lobby';

    const { data, error } = await supabase
      .from('monopoly_rooms')
      .upsert({
        room_id: cleanRoom,
        host_token: cleanHostToken,
        status,
        version: 1,
        state: initialState || {},
        updated_at: new Date().toISOString()
      })
      .select('room_id, status, version, state, updated_at')
      .single();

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
