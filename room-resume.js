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
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const supabase = getSupabase();
  if (!supabase) {
    return res.status(503).json({ error: 'SUPABASE_NOT_CONFIGURED' });
  }

  try {
    const { roomId, hostToken, sessionToken, playerName, newSenderId } = req.body || {};
    const cleanRoom = String(roomId || '').trim().toUpperCase();
    if (!cleanRoom) return res.status(400).json({ error: 'Missing roomId' });

    const { data: room, error } = await supabase
      .from('monopoly_rooms')
      .select('room_id, host_token, status, version, state, updated_at')
      .eq('room_id', cleanRoom)
      .maybeSingle();

    if (error) return res.status(500).json({ error: error.message });
    if (!room) return res.status(404).json({ error: 'ROOM_NOT_FOUND' });

    if (hostToken && room.host_token === String(hostToken)) {
      return res.status(200).json({
        ok: true,
        role: 'host',
        room
      });
    }

    const st = room.state || {};
    const players = Array.isArray(st.players) ? st.players : [];
    const cleanToken = sessionToken ? String(sessionToken).slice(0, 64) : '';
    const cleanName = playerName ? String(playerName).trim().toLowerCase() : '';

    const hostPid = st.hostPlayerId || 'host';
    const matchedPlayer =
      (cleanToken && players.find((p) => p.sessionToken === cleanToken && !p.isBot)) ||
      (cleanName && players.find((p) => !p.isBot && p.id !== hostPid && String(p.name || '').trim().toLowerCase() === cleanName));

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

    if (newSenderId) {
      await supabase.from('monopoly_room_actions').insert({
        room_id: cleanRoom,
        sender_id: String(newSenderId).slice(0, 64),
        session_token: cleanToken || null,
        action: {
          type: 'JOIN_PLAYER',
          name: matchedPlayer.name,
          sessionToken: cleanToken || matchedPlayer.sessionToken
        },
        processed: false
      });
    }

    return res.status(200).json({
      ok: true,
      role: 'guest',
      canResume: true,
      playerId: matchedPlayer.id,
      playerName: matchedPlayer.name,
      room
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Internal server error' });
  }
}
