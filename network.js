// Private unforgeable local host sender marker (cannot be sent over WebRTC JSON or HTTP)
window.LOCAL_HOST_SENDER = Symbol('LOCAL_HOST_SENDER');

class NetworkManager {
  constructor() {
    this.peer = null;
    this.roomId = this.loadSavedHostRoomCode() || this.generateCode();
    this.tabClientId = this.loadOrCreateClientId();
    this.hostToken = this.loadOrCreateHostToken();
    this.isHost = true;
    this.serverAvailable = false;
    this.supabaseUrl = null;
    this.supabaseAnonKey = null;
    this.sbClient = null;
    this.rtChannel = null;
    this.rtSubscribed = false;
    this.serverVersion = 0;
    this.localStateSeq = 0;
    this.lastAppliedSyncSeq = 0;
    this._lastSeenHostId = null;
    this.pollTimer = null;
    this.heartbeatTimer = null;
    this.failoverTimer = null;
    this.lastHostHeardAt = Date.now();
    this.failoverInFlight = false;
    this.actionPollInFlight = false;
    this.pushInFlight = false;
    this.queuedStatePush = null;
    this.seenActionIds = new Set();
    this.seenActionOrder = [];
    this.inflightDbRowIds = new Set();
    this.connections = new Map();
    this.hostConn = null;
    this.pendingJoinRoom = null;
    this.bc = null;
    this.rttMs = 80;
    this.auctionFastMode = false;
    this.auctionPollTimer = null;
    this.pingTimer = null;
    this._pendingPings = new Map();
    this._lastAuctionId = null;
    this._lastAuctionBidSeq = -1;
    this.onStateReceived = null;
    this.onAuctionSync = null;
    this.onActionReceived = null;
    this.onHostMigrated = null;
    this.onPeerConnected = null;
    this.onPeerOpen = null;
    this.onStatusChange = null;
    this.onPingUpdate = null;
  }

  loadSavedHostRoomCode() {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('u') || params.get('room')) return null;
      const direct = localStorage.getItem('monopoly_active_host_room');
      if (direct && direct.trim()) return direct.trim().toUpperCase();
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('monopoly_host_state_')) {
          const candidate = k.replace('monopoly_host_state_', '').trim().toUpperCase();
          const raw = localStorage.getItem(k);
          if (raw && candidate) {
            const parsed = JSON.parse(raw);
            const st = parsed?.state || parsed;
            if (st && st.started && !st.gameOver) {
              localStorage.setItem('monopoly_active_host_room', candidate);
              return candidate;
            }
          }
        }
      }
    } catch (_) {}
    return null;
  }

  generateCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  loadOrCreateClientId() {
    try {
      let cid = sessionStorage.getItem('monopoly_client_id');
      if (!cid) {
        cid = 'srv-' + Math.random().toString(36).slice(2, 11);
        sessionStorage.setItem('monopoly_client_id', cid);
      }
      return cid;
    } catch (_) {
      return 'srv-' + Math.random().toString(36).slice(2, 11);
    }
  }

  loadOrCreateHostToken() {
    try {
      const params = new URLSearchParams(window.location.search);
      const isJoining = Boolean(params.get('u') || params.get('room'));
      let tok = sessionStorage.getItem('monopoly_host_secret_token');
      if (!tok && !isJoining) {
        const saved = localStorage.getItem('monopoly_host_secret_token');
        const lockTs = Number(localStorage.getItem('monopoly_host_token_lock') || 0);
        if (saved && Date.now() - lockTs > 5000) {
          tok = saved;
        }
      }
      if (!tok) {
        tok = 'htok-' + Math.random().toString(36).slice(2, 14) + Date.now().toString(36);
      }
      sessionStorage.setItem('monopoly_host_secret_token', tok);
      if (!isJoining) {
        localStorage.setItem('monopoly_host_secret_token', tok);
        localStorage.setItem('monopoly_host_token_lock', String(Date.now()));
      }
      return tok;
    } catch (_) {
      return 'htok-' + Math.random().toString(36).slice(2, 14);
    }
  }

  isReservedId(id) {
    if (typeof id !== 'string') return true;
    return id === 'host' || id.startsWith('local-') || id.startsWith('bot-');
  }

  getClientSenderId() {
    if (this.peer && typeof this.peer.id === 'string' && !this.isReservedId(this.peer.id)) {
      return this.peer.id;
    }
    return this.tabClientId;
  }

  initBroadcastChannel() {
    if (!('BroadcastChannel' in window)) return;
    if (this.bc) {
      this.bc.close();
      this.bc = null;
    }
    this.bc = new BroadcastChannel(`monopoly_io_sync_${this.roomId}`);
    this.bc.onmessage = (ev) => {
      const data = ev.data;
      if (!data || typeof data !== 'object') return;
      const tabSender =
        typeof data.senderId === 'string' && !this.isReservedId(data.senderId)
          ? data.senderId
          : null;
      this.handleMessage(data, tabSender);
    };
  }

  async init() {
    const params = new URLSearchParams(window.location.search);
    const joinRoom = params.get('u') || params.get('room');

    if (joinRoom) {
      this.isHost = false;
      this.roomId = joinRoom.trim().toUpperCase();
      this.pendingJoinRoom = this.roomId;
    } else {
      try {
        let savedHostRoom = localStorage.getItem('monopoly_active_host_room');
        if (!savedHostRoom) {
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith('monopoly_host_state_')) {
              const candidate = k.replace('monopoly_host_state_', '').trim().toUpperCase();
              const raw = localStorage.getItem(k);
              if (raw && candidate) {
                const parsed = JSON.parse(raw);
                const st = parsed?.state || parsed;
                if (st && st.started && !st.gameOver) {
                  savedHostRoom = candidate;
                  localStorage.setItem('monopoly_active_host_room', candidate);
                  break;
                }
              }
            }
          }
        }
        if (savedHostRoom) {
          this.roomId = savedHostRoom.trim().toUpperCase();
        }
      } catch (_) {}
    }
    this.initBroadcastChannel();

    // Probe cloud backend & Realtime WebSockets first; only fall back to PeerJS P2P if cloud server is unavailable
    await this.initCloudServer();

    if (this.serverAvailable || typeof Peer === 'undefined') {
      if (!this.serverAvailable) {
        this.updateStatus('Offline / Local & Multi-Tab mode ready');
      }
      return;
    }

    const desiredId = joinRoom ? undefined : this.roomId;
    this.peer = new Peer(desiredId, { debug: 1 });

    this.peer.on('open', (id) => {
      if (this.onPeerOpen) this.onPeerOpen(id);
      if (!this.pendingJoinRoom) {
        if (!this.serverAvailable && id) {
          this.roomId = id;
          this.initBroadcastChannel();
        }
        this.isHost = true;
        this.updateStatus(
          this.serverAvailable
            ? `Cloud Room (${this.roomId}) — ${this.rtSubscribed ? 'Realtime WS' : 'Supabase'} Live`
            : `P2P Room Ready (${this.roomId}) — Share link to play online`
        );
      } else {
        const target = this.pendingJoinRoom;
        this.pendingJoinRoom = null;
        this.connectToHost(target);
      }
    });

    this.peer.on('connection', (conn) => this.setupConnection(conn));
    this.peer.on('error', (err) => {
      if (this.serverAvailable) {
        this.updateStatus(`Cloud Room (${this.roomId}) — ${this.rtSubscribed ? 'Realtime WS' : 'Supabase'} Connected`);
      } else {
        this.updateStatus(`P2P Notice: ${err.type} (Local & Multi-Tab ready)`);
      }
    });
  }

  async initCloudServer() {
    try {
      const t0 = performance.now();
      const res = await fetch('/health', { cache: 'no-store' });
      this.recordRtt(Math.round(performance.now() - t0));
      if (!res.ok) return;
      const info = await res.json();
      if (!info || !info.ok || !info.supabaseConfigured) return;

      this.serverAvailable = true;
      this.supabaseUrl = info.supabaseUrl || null;
      this.supabaseAnonKey = info.supabaseAnonKey || null;
      this.lastHostHeardAt = Date.now();

      this.initRealtimeChannel();
      this.startServerSyncLoop();
      this.startHostFailoverMonitor();
      this.startPingLoop();
      this.updateStatus(
        this.isHost
          ? `Cloud Room (${this.roomId}) — ${this.rtSubscribed ? 'Realtime WS' : 'Supabase'} Live`
          : `Connected to Cloud Room (${this.roomId})`
      );
    } catch (_) {
      this.serverAvailable = false;
    }
  }

  recordRtt(sampleMs) {
    const val = Math.max(12, Math.min(2500, Math.round(Number(sampleMs) || 80)));
    this.rttMs = Math.round(this.rttMs * 0.65 + val * 0.35);
    const el = typeof document !== 'undefined' ? document.getElementById('ping-ms') : null;
    if (el) el.textContent = String(this.rttMs);
    if (this.onPingUpdate) this.onPingUpdate(this.rttMs);
  }

  startPingLoop() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => {
      if (this.isHost || !this.roomId) return;
      const pingId = `p-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const sentAt = performance.now();
      this._pendingPings.set(pingId, sentAt);
      if (this._pendingPings.size > 16) {
        const firstKey = this._pendingPings.keys().next().value;
        if (firstKey) this._pendingPings.delete(firstKey);
      }
      const payload = { id: pingId, senderId: this.getClientSenderId(), clientNow: Date.now() };
      if (this.rtChannel && this.rtSubscribed) {
        this.rtChannel.send({ type: 'broadcast', event: 'PING', payload }).catch(() => {});
      } else if (this.hostConn && this.hostConn.open) {
        this.hostConn.send({ type: 'PING', payload });
      }
    }, 3500);
  }

  setAuctionFastMode(enabled) {
    const next = Boolean(enabled);
    if (this.auctionFastMode === next) return;
    this.auctionFastMode = next;
    if (this.auctionPollTimer) {
      clearInterval(this.auctionPollTimer);
      this.auctionPollTimer = null;
    }
    if (!next || !this.serverAvailable) return;

    const intervalMs = this.isHost ? 180 : this.rtSubscribed ? 450 : 220;
    this.auctionPollTimer = setInterval(async () => {
      if (!this.serverAvailable || !this.roomId || !this.auctionFastMode) return;
      if (this.isHost) {
        await this.pollHostActionsOnce();
      } else {
        try {
          const t0 = performance.now();
          const url = `/room-state?roomId=${encodeURIComponent(this.roomId)}&sinceVersion=${this.serverVersion}`;
          const res = await fetch(url, { cache: 'no-store' });
          this.recordRtt(performance.now() - t0);
          if (!res.ok) return;
          const data = await res.json();
          if (data?.ok && !data.unchanged && data.room?.state) {
            this.applyIncomingState(data.room.state, data.room.version);
          }
        } catch (_) {}
      }
    }, intervalMs);
  }

  applyIncomingAuctionSync(payload) {
    if (!payload || typeof payload !== 'object' || this.isHost) return;
    this.lastHostHeardAt = Date.now();
    const auc = payload.auction;
    if (auc && auc.auctionId) {
      const sameAuc = this._lastAuctionId === auc.auctionId;
      const incomingSeq = Number(auc.bidSeq || 0);
      if (sameAuc && incomingSeq < this._lastAuctionBidSeq && auc.phase !== 'closing') {
        return;
      }
      this._lastAuctionId = auc.auctionId;
      this._lastAuctionBidSeq = incomingSeq;
    }
    if (this.onAuctionSync) {
      this.onAuctionSync(payload);
    }
  }

  initRealtimeChannel() {
    if (!this.serverAvailable || !this.roomId || !this.supabaseUrl || !this.supabaseAnonKey) return;
    if (typeof window.supabase?.createClient !== 'function') return;

    try {
      if (!this.sbClient) {
        this.sbClient = window.supabase.createClient(this.supabaseUrl, this.supabaseAnonKey, {
          realtime: { params: { eventsPerSecond: 40 } }
        });
      }
      if (this.rtChannel) {
        this.sbClient.removeChannel(this.rtChannel);
        this.rtChannel = null;
        this.rtSubscribed = false;
      }

      const cleanRoom = this.roomId.trim().toUpperCase();
      const ch = this.sbClient.channel(`monopoly-room-${cleanRoom}`, {
        config: { broadcast: { self: false } }
      });

      // Low-latency WebSocket broadcast for instant state, auction & action delivery
      ch.on('broadcast', { event: 'STATE_SYNC' }, ({ payload }) => {
        if (!this.isHost && payload?.state) {
          this.applyIncomingState(payload.state, payload.version);
        }
      });

      ch.on('broadcast', { event: 'AUCTION_SYNC' }, ({ payload }) => {
        if (!this.isHost && payload) {
          this.applyIncomingAuctionSync(payload);
        }
      });

      ch.on('broadcast', { event: 'HEARTBEAT' }, () => {
        if (!this.isHost) {
          this.lastHostHeardAt = Date.now();
        }
      });

      ch.on('broadcast', { event: 'CLIENT_ACTION' }, ({ payload }) => {
        if (this.isHost && payload?.action && payload?.senderId) {
          this.dispatchIncomingAction(payload.action, payload.senderId);
        }
      });

      ch.on('broadcast', { event: 'AUCTION_BID' }, ({ payload }) => {
        if (this.isHost && payload?.action && payload?.senderId) {
          this.dispatchIncomingAction(payload.action, payload.senderId);
        }
      });

      ch.on('broadcast', { event: 'PING' }, ({ payload }) => {
        if (this.isHost && payload?.id) {
          ch.send({
            type: 'broadcast',
            event: 'PONG',
            payload: { id: payload.id, senderId: payload.senderId, hostNow: Date.now() }
          }).catch(() => {});
        }
      });

      ch.on('broadcast', { event: 'PONG' }, ({ payload }) => {
        if (!this.isHost && payload?.id && this._pendingPings.has(payload.id)) {
          const sentAt = this._pendingPings.get(payload.id);
          this._pendingPings.delete(payload.id);
          this.recordRtt(performance.now() - sentAt);
        }
      });

      // Postgres CDC backup notifications on `monopoly_rooms` and `monopoly_room_actions`
      ch.on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'monopoly_rooms', filter: `room_id=eq.${cleanRoom}` },
        (change) => {
          const row = change?.new;
          if (!row) return;
          this.lastHostHeardAt = Date.now();
          if (!this.isHost && row.state) {
            this.applyIncomingState(row.state, row.version);
          }
        }
      );

      ch.on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'monopoly_room_actions', filter: `room_id=eq.${cleanRoom}` },
        () => {
          if (this.isHost) {
            this.pollHostActionsOnce();
          }
        }
      );

      ch.subscribe((status) => {
        this.rtSubscribed = status === 'SUBSCRIBED';
        if (this.rtSubscribed) {
          this.updateStatus(
            this.isHost
              ? `Cloud Room (${this.roomId}) — Realtime WebSocket Live`
              : `Connected (${this.roomId}) — Realtime WebSocket Live`
          );
          // Restart sync loop with relaxed fallback interval since WebSockets are live
          this.startServerSyncLoop();
          if (this.auctionFastMode) {
            this.auctionFastMode = false;
            this.setAuctionFastMode(true);
          }
        }
      });

      this.rtChannel = ch;
    } catch (_) {
      this.rtSubscribed = false;
    }
  }

  async purgeStaleServerRooms() {
    if (!this.serverAvailable || !this.isHost) return;
    try {
      await fetch('/room-state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'purge_stale' })
      });
    } catch (_) {}
  }

  async ensureServerRoomCreated(initialState, { forceNewGame = false } = {}) {
    if (!this.serverAvailable || !this.isHost) return null;
    try {
      const res = await fetch('/room-create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: this.roomId,
          hostToken: this.hostToken,
          initialState,
          forceNewGame
        })
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data?.room?.version) {
        this.serverVersion = Number(data.room.version) || this.serverVersion;
      }
      return data;
    } catch (_) {
      return null;
    }
  }

  async resumeFromServer({ roomId, sessionToken, playerName } = {}) {
    const cleanRoom = String(roomId || this.roomId || '').trim().toUpperCase();
    if (!cleanRoom) return null;
    try {
      const res = await fetch('/room-resume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: cleanRoom,
          hostToken: this.hostToken || undefined,
          sessionToken,
          playerName,
          newSenderId: this.getClientSenderId()
        })
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data?.room?.version) {
        this.serverVersion = Number(data.room.version) || this.serverVersion;
      }
      if (data?.room?.state) {
        const seq = Number(data.room.state.syncSeq || 0);
        if (seq > this.lastAppliedSyncSeq) this.lastAppliedSyncSeq = seq;
        this._lastSeenHostId = data.room.state.hostPlayerId || 'host';
      }
      this.lastHostHeardAt = Date.now();
      return data;
    } catch (_) {
      return null;
    }
  }

  applyIncomingState(state, version = 0) {
    if (!state || typeof state !== 'object') return;
    this.lastHostHeardAt = Date.now();
    const ver = Number(version || 0);
    if (ver > this.serverVersion) {
      this.serverVersion = ver;
    }

    const hostId = state.hostPlayerId || 'host';
    const seq = Number(state.syncSeq || 0);
    const hostChanged = Boolean(this._lastSeenHostId && this._lastSeenHostId !== hostId);
    if (hostChanged) {
      this.lastAppliedSyncSeq = 0;
    }
    this._lastSeenHostId = hostId;

    // Never allow a delayed DB CDC / poll snapshot to rewind a newer Realtime WS state
    if (seq > 0 && seq <= this.lastAppliedSyncSeq && !hostChanged) {
      if (
        state.pendingHostSessionToken &&
        state.pendingHostSessionToken === window.game?.mySessionToken
      ) {
        this.attemptHostFailover(window.game.mySessionToken);
      }
      return;
    }
    if (seq > this.lastAppliedSyncSeq) {
      this.lastAppliedSyncSeq = seq;
    }

    if (this.onStateReceived) {
      this.onStateReceived(state);
    }
    if (
      state.pendingHostSessionToken &&
      state.pendingHostSessionToken === window.game?.mySessionToken
    ) {
      this.attemptHostFailover(window.game.mySessionToken);
    }
  }

  generateActionId() {
    return `act-${this.getClientSenderId()}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  markAndCheckDuplicateAction(actionId) {
    if (!actionId || typeof actionId !== 'string') return false;
    if (this.seenActionIds.has(actionId)) return true;
    this.seenActionIds.add(actionId);
    this.seenActionOrder.push(actionId);
    if (this.seenActionOrder.length > 600) {
      const oldest = this.seenActionOrder.shift();
      if (oldest) this.seenActionIds.delete(oldest);
    }
    return false;
  }

  dispatchIncomingAction(action, senderId) {
    if (!this.isHost || !action || typeof action !== 'object' || !action.type) return;
    if (action.actionId && this.markAndCheckDuplicateAction(action.actionId)) {
      return;
    }
    if (this.onActionReceived) {
      this.onActionReceived(action, senderId);
    }
  }

  async pollHostActionsOnce() {
    if (!this.serverAvailable || !this.isHost || !this.roomId || this.actionPollInFlight) return false;
    this.actionPollInFlight = true;
    let dispatchedAny = false;
    try {
      const url = `/room-action?roomId=${encodeURIComponent(this.roomId)}&hostToken=${encodeURIComponent(this.hostToken)}`;
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) return false;
      const data = await res.json();
      if (data?.ok && Array.isArray(data.actions) && data.actions.length > 0) {
        const confirmedRowIds = [];
        for (const row of data.actions) {
          if (!row || !row.id || this.inflightDbRowIds.has(row.id)) continue;
          this.inflightDbRowIds.add(row.id);
          if (row.action && row.sender_id) {
            this.dispatchIncomingAction(row.action, row.sender_id);
            dispatchedAny = true;
          }
          confirmedRowIds.push(row.id);
        }
        if (confirmedRowIds.length > 0) {
          // Non-blocking ack so next poll never stalls waiting for Postgres UPDATE round-trip
          fetch('/room-action', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              mode: 'ack',
              roomId: this.roomId,
              hostToken: this.hostToken,
              actionIds: confirmedRowIds
            })
          })
            .catch(() => {})
            .finally(() => {
              confirmedRowIds.forEach((id) => this.inflightDbRowIds.delete(id));
            });
        }
      }
      return dispatchedAny;
    } catch (_) {
      return false;
    } finally {
      this.actionPollInFlight = false;
    }
  }

  startServerSyncLoop() {
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);

    // Responsive fallback polling: 900ms (host) / 1200ms (guest) when Realtime WS is live; 350ms without WS
    const intervalMs = this.rtSubscribed ? (this.isHost ? 900 : 1200) : 350;
    this.pollTimer = setInterval(async () => {
      if (!this.serverAvailable || !this.roomId) return;

      if (this.isHost) {
        await this.pollHostActionsOnce();
      } else {
        try {
          const url = `/room-state?roomId=${encodeURIComponent(this.roomId)}&sinceVersion=${this.serverVersion}`;
          const res = await fetch(url, { cache: 'no-store' });
          if (!res.ok) return;
          const data = await res.json();
          if (data?.ok && !data.unchanged && data.room?.state) {
            this.applyIncomingState(data.room.state, data.room.version);
          }
        } catch (_) {}
      }
    }, intervalMs);

    // Host liveness heartbeat every 4s without forcing full DOM/3D re-renders on guests
    this.heartbeatTimer = setInterval(() => {
      if (!this.serverAvailable || !this.isHost || !this.roomId) return;
      const st = window.game?.state;
      if (!st || st.gameOver) return;
      if (!st.started && (!Array.isArray(st.players) || st.players.length <= 1)) return;
      try {
        localStorage.setItem('monopoly_host_secret_token', this.hostToken);
        localStorage.setItem('monopoly_host_token_lock', String(Date.now()));
      } catch (_) {}
      if (this.rtChannel && this.rtSubscribed) {
        this.rtChannel.send({
          type: 'broadcast',
          event: 'HEARTBEAT',
          payload: { ts: Date.now(), version: this.serverVersion }
        }).catch(() => {});
      }
      if (!st.isMoving && !this.pushInFlight) {
        this.pushStateToServer(st);
      }
    }, 4000);
  }

  startHostFailoverMonitor() {
    if (this.failoverTimer) clearInterval(this.failoverTimer);
    this.failoverTimer = setInterval(() => {
      if (this.isHost || !this.roomId || this.failoverInFlight) return;
      const st = window.game?.state;
      if (!st || st.gameOver) return;
      if (!st.started && !st.pendingHostSessionToken && (!Array.isArray(st.players) || st.players.length <= 1)) return;

      const myToken = window.game?.mySessionToken;
      if (!myToken) return;

      if (st.pendingHostSessionToken && st.pendingHostSessionToken === myToken) {
        this.attemptHostFailover(myToken);
        return;
      }

      const silentMs = Date.now() - this.lastHostHeardAt;
      if (!st.pendingHostSessionToken && silentMs < 8800) return;

      const hostId = st.hostPlayerId || 'host';
      const eligible = (st.players || []).filter(
        (p) => !p.isBot && !p.bankrupt && p.id !== hostId && p.sessionToken
      );
      const myRank = eligible.findIndex((p) => p.sessionToken === myToken);
      if (myRank === -1) return;

      const requiredSilence = st.pendingHostSessionToken
        ? 3800 + myRank * 1000
        : 8800 + myRank * 1100;
      if (silentMs < requiredSilence) return;

      this.attemptHostFailover(myToken);
    }, 900);
  }

  async attemptHostFailover(mySessionToken) {
    if (this.isHost || this.failoverInFlight || !this.roomId) return;
    this.failoverInFlight = true;
    try {
      let promotedPlayerId = null;
      let serverState = null;

      if (this.serverAvailable) {
        const res = await fetch('/room-state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'claim_host',
            roomId: this.roomId,
            newHostToken: this.hostToken,
            claimantSessionToken: mySessionToken
          })
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => null);
          if (res.status === 409 && typeof errData?.silentMs === 'number') {
            this.lastHostHeardAt = Date.now() - errData.silentMs;
          }
          return;
        }
        const data = await res.json();
        if (!data?.ok || !data?.claimed) return;
        promotedPlayerId = data.promotedPlayerId || null;
        serverState = data.room?.state || null;
        if (data.room?.version) {
          this.serverVersion = Number(data.room.version) || this.serverVersion;
        }
      }

      this.isHost = true;
      this.hostConn = null;
      this.lastHostHeardAt = Date.now();
      this.localStateSeq = Math.max(this.localStateSeq, this.lastAppliedSyncSeq, Number(serverState?.syncSeq || 0)) + 1;
      this.lastAppliedSyncSeq = 0;
      try {
        localStorage.setItem('monopoly_active_host_room', this.roomId);
        localStorage.setItem('monopoly_host_secret_token', this.hostToken);
        localStorage.setItem('monopoly_host_token_lock', String(Date.now()));
      } catch (_) {}

      this.updateStatus(`Host Migrated to You (${this.roomId}) — Live`);
      if (this.serverAvailable) {
        this.startServerSyncLoop();
      }

      if (typeof this.onHostMigrated === 'function') {
        this.onHostMigrated(promotedPlayerId, serverState);
      }
    } catch (_) {
    } finally {
      this.failoverInFlight = false;
    }
  }

  async handoffHostTo(targetSessionToken, stateSnapshot) {
    if (!this.isHost || !this.roomId || !targetSessionToken) return false;
    this.broadcast({
      type: 'HOST_HANDOFF',
      targetSessionToken,
      payload: stateSnapshot
    });
    if (this.rtChannel && this.rtSubscribed) {
      this.rtChannel.send({
        type: 'broadcast',
        event: 'STATE_SYNC',
        payload: { version: this.serverVersion + 1, state: stateSnapshot }
      }).catch(() => {});
    }
    if (!this.serverAvailable) return true;
    try {
      const res = await fetch('/room-state', {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'transfer_host',
          roomId: this.roomId,
          hostToken: this.hostToken,
          targetSessionToken,
          state: stateSnapshot
        })
      });
      return res.ok;
    } catch (_) {
      return false;
    }
  }

  scheduleServerRoomCleanup(roomCode) {
    const targetRoom = String(roomCode || this.roomId || '').trim().toUpperCase();
    if (!this.serverAvailable || !this.isHost || !targetRoom) return;
    if (this._cleanupScheduledFor === targetRoom) return;
    this._cleanupScheduledFor = targetRoom;

    const flushCleanup = () => {
      this.clearServerRoomData(targetRoom);
    };
    window.addEventListener('pagehide', flushCleanup, { once: true });

    setTimeout(() => {
      window.removeEventListener('pagehide', flushCleanup);
      this.clearServerRoomData(targetRoom);
    }, 2500);
  }

  async clearServerRoomData(roomCode) {
    const targetRoom = String(roomCode || this.roomId || '').trim().toUpperCase();
    if (!this.serverAvailable || !this.isHost || !targetRoom) return;
    try {
      await fetch('/room-state', {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'cleanup',
          roomId: targetRoom,
          hostToken: this.hostToken
        })
      });
    } catch (_) {}
  }

  async pushStateToServer(stateSnapshot) {
    if (!this.serverAvailable || !this.isHost) return;
    if (this.pushInFlight) {
      this.queuedStatePush = stateSnapshot;
      return;
    }
    this.pushInFlight = true;
    try {
      const res = await fetch('/room-state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: this.roomId,
          hostToken: this.hostToken,
          state: stateSnapshot
        })
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.version) {
          this.serverVersion = Number(data.version);
        }
      } else if (res.status === 404 && !stateSnapshot?.gameOver) {
        await this.ensureServerRoomCreated(stateSnapshot);
      }
      if (stateSnapshot?.gameOver) {
        this.scheduleServerRoomCleanup(this.roomId);
      }
    } catch (_) {
    } finally {
      this.pushInFlight = false;
      if (this.queuedStatePush) {
        const next = this.queuedStatePush;
        this.queuedStatePush = null;
        this.pushStateToServer(next);
      }
    }
  }

  async connectToHost(targetRoomId) {
    this.isHost = false;
    this.roomId = targetRoomId.trim().toUpperCase();
    this.serverVersion = 0;
    this.lastHostHeardAt = Date.now();
    this.initBroadcastChannel();

    if (this.serverAvailable) {
      this.initRealtimeChannel();
      this.startServerSyncLoop();
      this.startHostFailoverMonitor();
      this.updateStatus(`Connected to Cloud Room (${this.roomId})`);
    }

    if (!this.peer) return;
    if (!this.peer.open) {
      this.pendingJoinRoom = this.roomId;
      if (!this.serverAvailable) {
        this.updateStatus(`Initializing peer to join ${this.roomId}...`);
      }
      return;
    }

    if (!this.serverAvailable) {
      this.updateStatus(`Connecting to ${this.roomId}...`);
    }
    const conn = this.peer.connect(this.roomId, { reliable: true });
    this.hostConn = conn;
    this.setupConnection(conn);
  }

  setupConnection(conn) {
    if (this.isReservedId(conn.peer)) {
      conn.close();
      return;
    }

    conn.on('open', () => {
      if (this.isReservedId(conn.peer)) {
        conn.close();
        return;
      }
      this.connections.set(conn.peer, conn);
      this.updateStatus(
        this.serverAvailable
          ? `Cloud Room (${this.roomId}) + ${this.connections.size} P2P`
          : this.isHost
          ? `Connected Peers: ${this.connections.size}`
          : `Connected to Room (${this.roomId})`
      );
      if (this.onPeerConnected) this.onPeerConnected(conn.peer);
    });

    conn.on('data', (data) => {
      if (this.isReservedId(conn.peer)) return;
      this.handleMessage(data, conn.peer);
    });

    conn.on('close', () => {
      this.connections.delete(conn.peer);
      if (!this.isHost && conn === this.hostConn) {
        this.hostConn = null;
        this.lastHostHeardAt = Math.min(this.lastHostHeardAt, Date.now() - 3500);
      }
      this.updateStatus(
        this.serverAvailable
          ? `Cloud Room (${this.roomId}) — Live`
          : `Peers active: ${this.connections.size}`
      );
    });
  }

  handleMessage(msg, senderId) {
    if (!msg || typeof msg !== 'object' || !msg.type) return;
    if (msg.type === 'HOST_HANDOFF' && !this.isHost) {
      this.lastHostHeardAt = Date.now();
      if (msg.payload) this.applyIncomingState(msg.payload, this.serverVersion);
      if (msg.targetSessionToken && msg.targetSessionToken === window.game?.mySessionToken) {
        this.attemptHostFailover(window.game.mySessionToken);
      }
    } else if (msg.type === 'STATE_SYNC' && !this.isHost) {
      this.applyIncomingState(msg.payload, this.serverVersion);
    } else if (msg.type === 'AUCTION_SYNC' && !this.isHost) {
      this.applyIncomingAuctionSync(msg.payload);
    } else if (msg.type === 'HEARTBEAT' && !this.isHost) {
      this.lastHostHeardAt = Date.now();
    } else if (msg.type === 'PING' && this.isHost && msg.payload?.id) {
      const conn = senderId ? this.connections.get(senderId) : null;
      if (conn && conn.open) {
        conn.send({ type: 'PONG', payload: { id: msg.payload.id, hostNow: Date.now() } });
      }
    } else if (msg.type === 'PONG' && !this.isHost && msg.payload?.id) {
      if (this._pendingPings.has(msg.payload.id)) {
        const sentAt = this._pendingPings.get(msg.payload.id);
        this._pendingPings.delete(msg.payload.id);
        this.recordRtt(performance.now() - sentAt);
      }
    } else if (msg.type === 'CLIENT_ACTION' && this.isHost) {
      if (!senderId) return;
      this.dispatchIncomingAction(msg.payload, senderId);
    }
  }

  broadcast(data, excludePeer = null) {
    this.connections.forEach((conn, peerId) => {
      if (peerId !== excludePeer && conn.open) conn.send(data);
    });
    if (this.bc) this.bc.postMessage(data);
    if (this.rtChannel && this.rtSubscribed) {
      if (data?.type === 'STATE_SYNC') {
        this.rtChannel.send({
          type: 'broadcast',
          event: 'STATE_SYNC',
          payload: { version: this.serverVersion + 1, state: data.payload }
        }).catch(() => {});
      } else if (data?.type === 'AUCTION_SYNC') {
        this.rtChannel.send({
          type: 'broadcast',
          event: 'AUCTION_SYNC',
          payload: data.payload
        }).catch(() => {});
      }
    }
  }

  broadcastAuctionSync(auctionPayload) {
    if (!this.isHost || !auctionPayload) return;
    const now = Date.now();
    const auc = auctionPayload.auction;
    const stampedAuction = auc
      ? {
          ...auc,
          hostNow: now,
          remainingMs:
            auc.phase === 'closing'
              ? 0
              : auc.startsAt && now < auc.startsAt
              ? (auc.resetTime || 6) * 1000
              : Math.max(0, Number(auc.endsAt || now) - now),
          warmupMs: auc.startsAt && now < auc.startsAt ? Math.max(0, auc.startsAt - now) : 0
        }
      : null;
    this.broadcast({
      type: 'AUCTION_SYNC',
      payload: {
        ...auctionPayload,
        auction: stampedAuction,
        hostNow: now
      }
    });
  }

  syncState(stateSnapshot, options = {}) {
    if (!this.isHost || !stateSnapshot) return;
    const now = Date.now();
    this.localStateSeq = Math.max(this.localStateSeq, Number(stateSnapshot.syncSeq || 0)) + 1;
    stateSnapshot.syncSeq = this.localStateSeq;
    stateSnapshot.hostNow = now;
    if (stateSnapshot.auction) {
      const auc = stateSnapshot.auction;
      auc.hostNow = now;
      auc.remainingMs =
        auc.phase === 'closing'
          ? 0
          : auc.startsAt && now < auc.startsAt
          ? (auc.resetTime || 6) * 1000
          : Math.max(0, Number(auc.endsAt || now) - now);
      auc.warmupMs = auc.startsAt && now < auc.startsAt ? Math.max(0, auc.startsAt - now) : 0;
    }
    this.broadcast({ type: 'STATE_SYNC', payload: stateSnapshot });
    if (this.serverAvailable && (!options.skipDbPush || !this.rtSubscribed)) {
      this.pushStateToServer(stateSnapshot);
    }
  }

  sendAuctionBid(actionObj) {
    if (!actionObj || typeof actionObj !== 'object') return null;
    const stampedAction = actionObj.actionId
      ? { ...actionObj, clientSentAt: actionObj.clientSentAt || Date.now() }
      : { ...actionObj, actionId: this.generateActionId(), clientSentAt: Date.now() };

    if (this.isHost) {
      if (this.onActionReceived) this.onActionReceived(stampedAction, window.LOCAL_HOST_SENDER);
      return stampedAction.actionId;
    }

    const senderId = this.getClientSenderId();
    // 1. Fastest path: dedicated low-latency Realtime WebSocket broadcast
    if (this.rtChannel && this.rtSubscribed) {
      this.rtChannel.send({
        type: 'broadcast',
        event: 'AUCTION_BID',
        payload: { action: stampedAction, senderId }
      }).catch(() => {});
    }

    // 2. PeerJS / BroadcastChannel direct delivery if available
    if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({ type: 'CLIENT_ACTION', payload: stampedAction });
    } else if (this.bc) {
      this.bc.postMessage({ type: 'CLIENT_ACTION', payload: stampedAction, senderId });
    }

    // 3. Reliable HTTP backup (deduplicated by actionId on host)
    if (this.serverAvailable && this.roomId) {
      const sessionToken = stampedAction?.sessionToken || window.game?.mySessionToken || null;
      fetch('/room-action', {
        method: 'POST',
        keepalive: true,
        priority: 'high',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: this.roomId,
          senderId,
          sessionToken,
          action: stampedAction
        })
      }).catch(() => {});
    }

    return stampedAction.actionId;
  }

  sendAction(actionObj) {
    if (!actionObj || typeof actionObj !== 'object') return null;
    const stampedAction = actionObj.actionId
      ? actionObj
      : { ...actionObj, actionId: this.generateActionId() };

    if (this.isHost) {
      if (this.onActionReceived) this.onActionReceived(stampedAction, window.LOCAL_HOST_SENDER);
      return stampedAction.actionId;
    }

    const senderId = this.getClientSenderId();
    if (this.rtChannel && this.rtSubscribed) {
      this.rtChannel.send({
        type: 'broadcast',
        event: 'CLIENT_ACTION',
        payload: { action: stampedAction, senderId }
      }).catch(() => {});
    }

    if (this.serverAvailable && this.roomId) {
      const sessionToken = stampedAction?.sessionToken || window.game?.mySessionToken || null;
      fetch('/room-action', {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: this.roomId,
          senderId,
          sessionToken,
          action: stampedAction
        })
      }).catch(() => {});
    }

    if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({ type: 'CLIENT_ACTION', payload: stampedAction });
    } else if (this.bc) {
      this.bc.postMessage({ type: 'CLIENT_ACTION', payload: stampedAction, senderId });
    }

    return stampedAction.actionId;
  }

  updateStatus(txt) {
    if (this.onStatusChange) this.onStatusChange(txt);
  }
}

window.net = new NetworkManager();
