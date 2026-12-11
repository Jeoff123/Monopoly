import { createClient } from '@supabase/supabase-js';

function getSupabase() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const supabase = getSupabase();
  if (!supabase) {
    return res.status(503).json({ error: 'SUPABASE_NOT_CONFIGURED' });
  }

  try {
    if (req.method === 'GET') {
      const cleanRoom = String(req.query?.roomId || '').trim().toUpperCase();
      const sinceVersion = Number(req.query?.sinceVersion || 0);
      if (!cleanRoom) return res.status(400).json({ error: 'Missing roomId' });

      const { data: room, error } = await supabase
        .from('monopoly_rooms')
        .select('room_id, status, version, state, updated_at')
        .eq('room_id', cleanRoom)
        .maybeSingle();

      if (error) return res.status(500).json({ error: error.message });
      if (!room) return res.status(404).json({ error: 'ROOM_NOT_FOUND' });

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

    if (req.method === 'POST') {
      const { roomId, hostToken, state } = req.body || {};
      const cleanRoom = String(roomId || '').trim().toUpperCase();
      const cleanHostToken = String(hostToken || '').slice(0, 64);
      if (!cleanRoom || !cleanHostToken || !state || typeof state !== 'object') {
        return res.status(400).json({ error: 'Invalid payload' });
      }

      const { data: existing, error: fetchErr } = await supabase
        .from('monopoly_rooms')
        .select('host_token, version')
        .eq('room_id', cleanRoom)
        .maybeSingle();

      if (fetchErr) return res.status(500).json({ error: fetchErr.message });
      if (!existing) return res.status(404).json({ error: 'ROOM_NOT_FOUND' });
      if (existing.host_token !== cleanHostToken) {
        return res.status(403).json({ error: 'UNAUTHORIZED_HOST' });
      }

      const nextVersion = Number(existing.version || 0) + 1;
      const status = state.gameOver ? 'finished' : state.started ? 'active' : 'lobby';

      const { data: updated, error: updErr } = await supabase
        .from('monopoly_rooms')
        .update({
          status,
          version: nextVersion,
          state,
          updated_at: new Date().toISOString()
        })
        .eq('room_id', cleanRoom)
        .select('room_id, status, version, updated_at')
        .single();

      if (updErr) return res.status(500).json({ error: updErr.message });

      return res.status(200).json({
        ok: true,
        version: updated.version,
        status: updated.status
      });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Internal server error' });
  }
}
