import { createClient } from '@supabase/supabase-js';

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
    if (req.method === 'POST') {
      const body = req.body || {};

      // Mode 1: Host acknowledges actions AFTER processing them locally and saving state
      if (body.mode === 'ack') {
        const cleanRoom = String(body.roomId || '').trim().toUpperCase();
        const hostToken = String(body.hostToken || '').slice(0, 64);
        const rawIds = Array.isArray(body.actionIds) ? body.actionIds.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
        if (!cleanRoom || !hostToken) {
          return res.status(400).json({ error: 'Missing roomId or hostToken' });
        }
        if (rawIds.length === 0) {
          return res.status(200).json({ ok: true, acknowledged: 0 });
        }

        const { data: room } = await supabase
          .from('monopoly_rooms')
          .select('host_token')
          .eq('room_id', cleanRoom)
          .maybeSingle();

        if (!room) return res.status(404).json({ error: 'ROOM_NOT_FOUND' });
        if (room.host_token !== hostToken) return res.status(403).json({ error: 'UNAUTHORIZED_HOST' });

        const { error: ackErr } = await supabase
          .from('monopoly_room_actions')
          .update({ processed: true })
          .eq('room_id', cleanRoom)
          .in('id', rawIds);

        if (ackErr) return res.status(500).json({ error: ackErr.message });
        return res.status(200).json({ ok: true, acknowledged: rawIds.length });
      }

      // Mode 2: Guest enqueues a new client action
      const { roomId, senderId, sessionToken, action } = body;
      const cleanRoom = String(roomId || '').trim().toUpperCase();
      const cleanSender = String(senderId || '').trim().slice(0, 64);
      if (!cleanRoom || !cleanSender || !action || typeof action !== 'object' || !action.type) {
        return res.status(400).json({ error: 'Invalid action payload' });
      }

      if (cleanSender === 'host' || cleanSender.startsWith('local-') || cleanSender.startsWith('bot-')) {
        return res.status(403).json({ error: 'Reserved senderId' });
      }

      const { data: room } = await supabase
        .from('monopoly_rooms')
        .select('room_id, status')
        .eq('room_id', cleanRoom)
        .maybeSingle();

      if (!room) return res.status(404).json({ error: 'ROOM_NOT_FOUND' });
      if (room.status === 'finished') return res.status(409).json({ error: 'GAME_FINISHED' });

      const { data, error } = await supabase
        .from('monopoly_room_actions')
        .insert({
          room_id: cleanRoom,
          sender_id: cleanSender,
          session_token: sessionToken ? String(sessionToken).slice(0, 64) : null,
          action,
          processed: false
        })
        .select('id, created_at')
        .single();

      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({ ok: true, actionId: data.id });
    }

    // Host polls unprocessed actions WITHOUT marking them processed until host confirms via mode='ack'
    if (req.method === 'GET') {
      const cleanRoom = String(req.query?.roomId || '').trim().toUpperCase();
      const hostToken = String(req.query?.hostToken || '').slice(0, 64);
      if (!cleanRoom || !hostToken) {
        return res.status(400).json({ error: 'Missing roomId or hostToken' });
      }

      const { data: room } = await supabase
        .from('monopoly_rooms')
        .select('host_token')
        .eq('room_id', cleanRoom)
        .maybeSingle();

      if (!room) return res.status(404).json({ error: 'ROOM_NOT_FOUND' });
      if (room.host_token !== hostToken) return res.status(403).json({ error: 'UNAUTHORIZED_HOST' });

      const { data: rows, error } = await supabase
        .from('monopoly_room_actions')
        .select('id, sender_id, session_token, action, created_at')
        .eq('room_id', cleanRoom)
        .eq('processed', false)
        .order('id', { ascending: true })
        .limit(40);

      if (error) return res.status(500).json({ error: error.message });

      return res.status(200).json({
        ok: true,
        actions: rows || []
      });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Internal server error' });
  }
}
