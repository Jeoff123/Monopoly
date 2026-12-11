import { createClient } from '@supabase/supabase-js';

function getSupabase() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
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
    const { roomId, hostToken, initialState } = req.body || {};
    const cleanRoom = String(roomId || '').trim().toUpperCase();
    if (!cleanRoom || cleanRoom.length > 16) {
      return res.status(400).json({ error: 'Invalid roomId' });
    }
    const cleanHostToken = String(hostToken || '').slice(0, 64);
    if (!cleanHostToken) {
      return res.status(400).json({ error: 'Missing hostToken' });
    }

    const { data: existing } = await supabase
      .from('monopoly_rooms')
      .select('room_id, host_token, status, version, state, updated_at')
      .eq('room_id', cleanRoom)
      .maybeSingle();

    if (existing) {
      if (existing.host_token === cleanHostToken) {
        return res.status(200).json({
          ok: true,
          reclaimed: true,
          room: existing
        });
      }
      if (existing.status !== 'finished') {
        return res.status(409).json({
          error: 'ROOM_TAKEN',
          message: 'Room code already active with another host'
        });
      }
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
