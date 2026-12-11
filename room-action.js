import { createClient } from '@supabase/supabase-js';
import { applyServerAction } from './server-engine.js';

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
      if (!cleanRoom) return res.status(400).json({ error: 'Missing roomId' });

      const { data: room, error } = await supabase
        .from('monopoly_rooms')
        .select('room_id, status, version, state, updated_at')
        .eq('room_id', cleanRoom)
        .maybeSingle();

      if (error) return res.status(500).json({ error: error.message });
      if (!room) return res.status(404).json({ error: 'ROOM_NOT_FOUND' });

      return res.status(200).json({ ok: true, room });
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method not allowed' });
    }

    const { roomId, senderId, sessionToken, action } = req.body || {};
    const cleanRoom = String(roomId || '').trim().toUpperCase();
    const cleanSender = String(senderId || '').trim().slice(0, 64);
    const cleanToken = sessionToken ? String(sessionToken).trim().slice(0, 64) : '';

    if (!cleanRoom || !action || typeof action !== 'object' || !action.type) {
      return res.status(400).json({ error: 'Invalid action payload' });
    }

    for (let attempt = 0; attempt < 4; attempt++) {
      const { data: room, error: fetchErr } = await supabase
        .from('monopoly_rooms')
        .select('room_id, status, version, state, updated_at')
        .eq('room_id', cleanRoom)
        .maybeSingle();

      if (fetchErr) return res.status(500).json({ error: fetchErr.message });
      if (!room) return res.status(404).json({ error: 'ROOM_NOT_FOUND' });

      const currentVersion = Number(room.version || 1);
      const now = Date.now();
      const { state: nextState, changed } = applyServerAction(room.state, {
        action,
        senderId: cleanSender,
        sessionToken: cleanToken,
        now
      });

      if (!changed) {
        return res.status(200).json({
          ok: true,
          changed: false,
          version: currentVersion,
          status: room.status,
          room
        });
      }

      const nextVersion = currentVersion + 1;
      const nextStatus = nextState.gameOver ? 'finished' : nextState.started ? 'active' : 'lobby';

      const { data: updated, error: updErr } = await supabase
        .from('monopoly_rooms')
        .update({
          status: nextStatus,
          version: nextVersion,
          state: nextState,
          updated_at: new Date().toISOString()
        })
        .eq('room_id', cleanRoom)
        .eq('version', currentVersion)
        .select('room_id, status, version, state, updated_at')
        .maybeSingle();

      if (updErr) return res.status(500).json({ error: updErr.message });
      if (updated) {
        if (nextState.gameOver) {
          await supabase.from('monopoly_room_actions').delete().eq('room_id', cleanRoom);
        }
        return res.status(200).json({
          ok: true,
          changed: true,
          version: updated.version,
          status: updated.status,
          room: updated
        });
      }
    }

    return res.status(409).json({ error: 'CONCURRENT_UPDATE_RETRY' });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Internal server error' });
  }
}
