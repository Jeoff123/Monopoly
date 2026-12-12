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
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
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

    if (req.method === 'POST' && req.body?.mode === 'purge_stale') {
      const cutoffIso = new Date(Date.now() - 10 * 60 * 60 * 1000).toISOString();
      const { data: staleRooms } = await supabase
        .from('monopoly_rooms')
        .select('room_id')
        .lt('updated_at', cutoffIso);

      let purgedCount = 0;
      if (Array.isArray(staleRooms) && staleRooms.length > 0) {
        const staleIds = staleRooms.map((r) => r.room_id).filter(Boolean);
        if (staleIds.length > 0) {
          await supabase.from('monopoly_room_actions').delete().in('room_id', staleIds);
          await supabase.from('monopoly_rooms').delete().in('room_id', staleIds);
          purgedCount = staleIds.length;
        }
      }
      await supabase.from('monopoly_room_actions').delete().lt('created_at', cutoffIso);
      return res.status(200).json({ ok: true, purgedRooms: purgedCount });
    }

    if (req.method === 'POST' && req.body?.mode === 'heartbeat') {
      const cleanRoom = String(req.body?.roomId || '').trim().toUpperCase();
      const cleanHostToken = String(req.body?.hostToken || '').slice(0, 64);
      if (!cleanRoom || !cleanHostToken) {
        return res.status(400).json({ error: 'Missing roomId or hostToken' });
      }

      const { data: updated, error: updErr } = await supabase
        .from('monopoly_rooms')
        .update({ updated_at: new Date().toISOString() })
        .eq('room_id', cleanRoom)
        .eq('host_token', cleanHostToken)
        .select('version, updated_at')
        .maybeSingle();

      if (updErr) return res.status(500).json({ error: updErr.message });
      if (!updated) {
        return res.status(409).json({ error: 'HEARTBEAT_REJECTED' });
      }
      return res.status(200).json({ ok: true, version: updated.version, updatedAt: updated.updated_at });
    }

    if (req.method === 'POST' && req.body?.mode === 'transfer_host') {
      const cleanRoom = String(req.body?.roomId || '').trim().toUpperCase();
      const cleanHostToken = String(req.body?.hostToken || '').slice(0, 64);
      const targetSessionToken = String(req.body?.targetSessionToken || '').slice(0, 64);
      const nextState = req.body?.state;
      if (!cleanRoom || !cleanHostToken || !targetSessionToken || !nextState || typeof nextState !== 'object') {
        return res.status(400).json({ error: 'Invalid transfer_host payload' });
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
      const status = nextState.gameOver ? 'finished' : nextState.started ? 'active' : 'lobby';
      const handoffToken = `HANDOFF:${targetSessionToken}`.slice(0, 64);

      const { data: updated, error: updErr } = await supabase
        .from('monopoly_rooms')
        .update({
          host_token: handoffToken,
          status,
          version: nextVersion,
          state: nextState,
          updated_at: new Date().toISOString()
        })
        .eq('room_id', cleanRoom)
        .eq('host_token', cleanHostToken)
        .select('room_id, status, version, updated_at')
        .maybeSingle();

      if (updErr) return res.status(500).json({ error: updErr.message });
      if (!updated) return res.status(409).json({ error: 'TRANSFER_RACE_LOST' });

      return res.status(200).json({
        ok: true,
        transferred: true,
        version: updated.version,
        status: updated.status
      });
    }

    if (req.method === 'POST' && req.body?.mode === 'claim_host') {
      const cleanRoom = String(req.body?.roomId || '').trim().toUpperCase();
      const newHostToken = String(req.body?.newHostToken || '').slice(0, 64);
      const claimantSessionToken = String(req.body?.claimantSessionToken || '').slice(0, 64);
      if (!cleanRoom || !newHostToken || !claimantSessionToken) {
        return res.status(400).json({ error: 'Missing roomId, newHostToken, or claimantSessionToken' });
      }

      const { data: room, error: fetchErr } = await supabase
        .from('monopoly_rooms')
        .select('room_id, host_token, status, version, state, updated_at')
        .eq('room_id', cleanRoom)
        .maybeSingle();

      if (fetchErr) return res.status(500).json({ error: fetchErr.message });
      if (!room) return res.status(404).json({ error: 'ROOM_NOT_FOUND' });
      if (room.status === 'finished') return res.status(409).json({ error: 'GAME_FINISHED' });

      if (room.host_token === newHostToken) {
        return res.status(200).json({ ok: true, claimed: true, room });
      }

      const lastBeatMs = room.updated_at ? Date.parse(room.updated_at) : 0;
      const silentMs = Date.now() - lastBeatMs;
      const isHandoff = typeof room.host_token === 'string' && room.host_token.startsWith('HANDOFF:');
      const handoffTarget = isHandoff ? room.host_token.slice('HANDOFF:'.length) : '';

      if (isHandoff) {
        if (handoffTarget !== claimantSessionToken && silentMs < 3500) {
          return res.status(409).json({
            error: 'HOST_STILL_ACTIVE',
            silentMs
          });
        }
      } else if (lastBeatMs > 0 && silentMs < 8500) {
        return res.status(409).json({
          error: 'HOST_STILL_ACTIVE',
          silentMs
        });
      }

      const players = Array.isArray(room.state?.players) ? room.state.players : [];
      const claimant = players.find(
        (p) => !p.isBot && !p.bankrupt && p.sessionToken && p.sessionToken === claimantSessionToken
      );
      if (!claimant) {
        return res.status(403).json({ error: 'CLAIMANT_NOT_ACTIVE_PLAYER' });
      }

      const nextVersion = Number(room.version || 0) + 1;
      const { data: updated, error: updErr } = await supabase
        .from('monopoly_rooms')
        .update({
          host_token: newHostToken,
          version: nextVersion,
          updated_at: new Date().toISOString()
        })
        .eq('room_id', cleanRoom)
        .eq('host_token', room.host_token)
        .select('room_id, host_token, status, version, state, updated_at')
        .maybeSingle();

      if (updErr) return res.status(500).json({ error: updErr.message });
      if (!updated) {
        return res.status(409).json({ error: 'CLAIM_RACE_LOST' });
      }

      return res.status(200).json({
        ok: true,
        claimed: true,
        promotedPlayerId: claimant.id,
        room: updated
      });
    }

    if (req.method === 'DELETE' || (req.method === 'POST' && req.body?.mode === 'cleanup')) {
      const src = req.method === 'DELETE' ? req.query : req.body;
      const cleanRoom = String(src?.roomId || '').trim().toUpperCase();
      const cleanHostToken = String(src?.hostToken || '').slice(0, 64);
      if (!cleanRoom || !cleanHostToken) {
        return res.status(400).json({ error: 'Missing roomId or hostToken' });
      }

      const { data: existing, error: fetchErr } = await supabase
        .from('monopoly_rooms')
        .select('host_token')
        .eq('room_id', cleanRoom)
        .maybeSingle();

      if (fetchErr) return res.status(500).json({ error: fetchErr.message });
      if (!existing) {
        // Already deleted — treat cleanup as idempotent success
        return res.status(200).json({ ok: true, deleted: true });
      }
      if (existing.host_token !== cleanHostToken) {
        return res.status(403).json({ error: 'UNAUTHORIZED_HOST' });
      }

      await supabase.from('monopoly_room_actions').delete().eq('room_id', cleanRoom);
      const { error: delErr } = await supabase.from('monopoly_rooms').delete().eq('room_id', cleanRoom);
      if (delErr) return res.status(500).json({ error: delErr.message });

      return res.status(200).json({ ok: true, deleted: true });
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

      if (state.gameOver) {
        // Immediately purge all queued/processed action rows for this finished room
        await supabase.from('monopoly_room_actions').delete().eq('room_id', cleanRoom);
      }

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
