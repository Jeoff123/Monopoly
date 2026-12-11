// Private unforgeable local host sender marker (cannot be sent over WebRTC JSON or HTTP)
window.LOCAL_HOST_SENDER = Symbol('LOCAL_HOST_SENDER');

class NetworkManager {
  constructor() {
    this.peer = null;
    const loadedCode = this.loadSavedHostRoomCode();
    this.roomId = (loadedCode && /^[A-Z0-9]{4,12}$/.test(loadedCode)) ? loadedCode : this.generateCode();
    this.tabClientId = this.loadOrCreateClientId();
    this.hostToken = this.loadOrCreateHostToken();
    this.everyPlayerIsHost = true;
    this.isHost = true;
    this.localStateSeq = 0;
    this.cloudEnabled = this.loadCloudPreference();
    this.serverAvailable = false;
    this.supabaseUrl = null;
    this.supabaseAnonKey = null;
    this.sbClient = null;
    this.rtChannel = null;
    this.rtSubscribed = false;
    this.serverVersion = 0;
    this.pollTimer = null;
    this.heartbeatTimer = null;
    this.failoverTimer = null;
    this.lastHostHeardAt = Date.now();
    this.failoverInFlight = false;
    this.pushInFlight = false;
    this.queuedStatePush = null;
    this.seenActionIds = new Set();
    this.seenActionOrder = [];
    this.inflightDbRowIds = new Set();
    this.connections = new Map();
    this.hostConn = null;
    this.pendingJoinRoom = null;
    this.bc = null;
    this.onStateReceived = null;
    this.onActionReceived = null;
    this.onHostMigrated = null;
    this.onPeerConnected = null;
    this.onPeerOpen = null;
    this.onStatusChange = null;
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
      let tok = localStorage.getItem('monopoly_host_secret_token');
      if (!tok) {
        tok = 'htok-' + Math.random().toString(36).slice(2, 14) + Date.now().toString(36);
        localStorage.setItem('monopoly_host_secret_token', tok);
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
      this.isHost = this.everyPlayerIsHost ? true : false;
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

    // Probe Vercel + Supabase cloud backend & Realtime WebSockets
    await this.initCloudServer();

    if (typeof Peer === 'undefined') {
      if (!this.serverAvailable) {
        this.updateStatus('Offline / Local & Multi-Tab mode ready');
      }
      return;
    }

    const desiredId = joinRoom ? undefined : this.roomId;
    await new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      this.updateStatus(
        joinRoom
          ? `Joining room ${this.roomId} (P2P / Multi-Tab ready)...`
          : `P2P Room Ready (${this.roomId}) — Local & Multi-Tab ready`
      );

      const guardTimer = setTimeout(() => {
        if (!this.peer || !this.peer.open) {
          this.updateStatus(
            this.cloudEnabled && this.serverAvailable
              ? `Cloud Room (${this.roomId}) — Ready`
              : `P2P / Local & Multi-Tab Ready (${this.roomId})`
          );
        }
        done();
      }, 2200);

      try {
        this.peer = new Peer(desiredId, { debug: 1 });
      } catch (_) {
        clearTimeout(guardTimer);
        done();
        return;
      }

      this.peer.on('open', (id) => {
        clearTimeout(guardTimer);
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
        done();
      });

      this.peer.on('connection', (conn) => this.setupConnection(conn));
      this.peer.on('error', (err) => {
        clearTimeout(guardTimer);
        if (err && err.type === 'unavailable-id' && !this.pendingJoinRoom) {
          const freshCode = this.generateCode();
          this.roomId = freshCode;
          this.initBroadcastChannel();
          try {
            if (this.peer && !this.peer.destroyed) this.peer.destroy();
            this.peer = new Peer(freshCode, { debug: 1 });
            this.peer.on('open', (newId) => {
              if (newId) {
                this.roomId = newId;
                this.initBroadcastChannel();
              }
              this.updateStatus(`P2P Room Ready (${this.roomId}) — Share link to play online`);
            });
            this.peer.on('connection', (conn) => this.setupConnection(conn));
          } catch (_) {}
        } else if (this.serverAvailable) {
          this.updateStatus(`Cloud Room (${this.roomId}) — ${this.rtSubscribed ? 'Realtime WS' : 'Supabase'} Connected`);
        } else {
          this.updateStatus(`P2P / Local & Multi-Tab Ready (${this.roomId})`);
        }
        done();
      });
    });
  }

  async fetchWithTimeout(url, options = {}, timeoutMs = 4000) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      return await fetch(url, {
        ...options,
        signal: controller ? controller.signal : undefined
      });
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  loadCloudPreference() {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('cloud') === '1') return true;
      return localStorage.getItem('monopoly_cloud_mode') === '1';
    } catch (_) {
      return false;
    }
  }

  async setCloudEnabled(enabled, initialState = null) {
    const next = Boolean(enabled);
    this.cloudEnabled = next;
    try {
      localStorage.setItem('monopoly_cloud_mode', next ? '1' : '0');
    } catch (_) {}

    if (!next) {
      this.serverAvailable = false;
      this.rtSubscribed = false;
      if (this.pollTimer) { clearInterval(this.pollTimer); this.pollTimer = null; }
      if (this.heartbeatTimer) { clearInterval(this.heartbeatTimer); this.heartbeatTimer = null; }
      if (this.failoverTimer) { clearInterval(this.failoverTimer); this.failoverTimer = null; }
      if (this.rtChannel && this.sbClient) {
        try { this.sbClient.removeChannel(this.rtChannel); } catch (_) {}
        this.rtChannel = null;
      }
      this.updateStatus(
        this.isHost
          ? `P2P Room Ready (${this.roomId}) — Fast Direct Sync`
          : `Connected via P2P (${this.roomId}) — Fast Direct Sync`
      );
      return false;
    }

    const ok = await this.initCloudServer();
    if (ok && this.isHost) {
      await this.ensureServerRoomCreated(initialState || window.game?.state || {});
    }
    return ok;
  }

  async initCloudServer() {
    if (!this.cloudEnabled) {
      this.serverAvailable = false;
      return false;
    }
    try {
      const res = await this.fetchWithTimeout('/health', { cache: 'no-store' }, 3500);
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
      this.updateStatus(
        this.isHost
          ? `Cloud Room (${this.roomId}) — ${this.rtSubscribed ? 'Realtime WS' : 'Supabase'} Live`
          : `Connected to Cloud Room (${this.roomId})`
      );
    } catch (_) {
      this.serverAvailable = false;
    }
  }

  initRealtimeChannel() {
    if (!this.serverAvailable || !this.roomId || !this.supabaseUrl || !this.supabaseAnonKey) return;
    if (typeof window.supabase?.createClient !== 'function') return;

    try {
      if (!this.sbClient) {
        this.sbClient = window.supabase.createClient(this.supabaseUrl, this.supabaseAnonKey, {
          realtime: { params: { eventsPerSecond: 20 } }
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

      // Low-latency WebSocket broadcast for instant state & action delivery
      ch.on('broadcast', { event: 'STATE_SYNC' }, ({ payload }) => {
        if (!this.isHost && payload?.state) {
          this.lastHostHeardAt = Date.now();
          const ver = Number(payload.version || 0);
          if (!ver || ver >= this.serverVersion) {
            if (ver) this.serverVersion = ver;
            if (this.onStateReceived) this.onStateReceived(payload.state);
          }
        }
      });

      ch.on('broadcast', { event: 'CLIENT_ACTION' }, ({ payload }) => {
        if (this.isHost && payload?.action && payload?.senderId) {
          this.dispatchIncomingAction(payload.action, payload.senderId);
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
            const ver = Number(row.version || 0);
            if (ver > this.serverVersion) {
              this.serverVersion = ver;
              if (this.onStateReceived) this.onStateReceived(row.state);
            }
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
          hostToken: this.isHost ? this.hostToken : undefined,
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
      this.lastHostHeardAt = Date.now();
      return data;
    } catch (_) {
      return null;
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
    if (!this.serverAvailable || !this.isHost || !this.roomId) return;
    try {
      const url = `/room-action?roomId=${encodeURIComponent(this.roomId)}&hostToken=${encodeURIComponent(this.hostToken)}`;
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.ok && Array.isArray(data.actions) && data.actions.length > 0) {
        const confirmedRowIds = [];
        for (const row of data.actions) {
          if (!row || !row.id || this.inflightDbRowIds.has(row.id)) continue;
          this.inflightDbRowIds.add(row.id);
          try {
            if (row.action && row.sender_id) {
              this.dispatchIncomingAction(row.action, row.sender_id);
            }
            confirmedRowIds.push(row.id);
          } finally {
            this.inflightDbRowIds.delete(row.id);
          }
        }
        if (confirmedRowIds.length > 0) {
          if (window.game?.state) {
            await this.pushStateToServer(window.game.state);
          }
          await fetch('/room-action', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              mode: 'ack',
              roomId: this.roomId,
              hostToken: this.hostToken,
              actionIds: confirmedRowIds
            })
          }).catch(() => {});
        }
      }
    } catch (_) {}
  }

  startServerSyncLoop() {
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);

    // When Realtime WebSocket is subscribed, poll only every 2200ms as a safety net; otherwise 650ms
    const intervalMs = this.rtSubscribed ? 2200 : 650;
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
          if (data?.ok) {
            if (data.unchanged) {
              // If server hasn't changed, check whether host is still alive via Realtime or state updates
              return;
            }
            if (data.room?.state) {
              this.lastHostHeardAt = Date.now();
              this.serverVersion = Number(data.room.version) || this.serverVersion;
              if (this.onStateReceived) {
                this.onStateReceived(data.room.state);
              }
            }
          }
        } catch (_) {}
      }
    }, intervalMs);

    // Host liveness heartbeat every 4.5s so guests know host is still online even during slow turns
    this.heartbeatTimer = setInterval(() => {
      if (!this.serverAvailable || !this.isHost || !this.roomId) return;
      if (!window.game?.state?.started || window.game?.state?.gameOver) return;
      if (this.rtChannel && this.rtSubscribed) {
        this.rtChannel.send({
          type: 'broadcast',
          event: 'STATE_SYNC',
          payload: { version: this.serverVersion, state: window.game.state }
        }).catch(() => {});
      }
      this.pushStateToServer(window.game.state);
    }, 4500);
  }

  startHostFailoverMonitor() {
    if (this.failoverTimer) clearInterval(this.failoverTimer);
    this.failoverTimer = setInterval(() => {
      if (this.isHost || !this.roomId || this.failoverInFlight) return;
      const st = window.game?.state;
      if (!st || !st.started || st.gameOver) return;

      const silentMs = Date.now() - this.lastHostHeardAt;
      if (silentMs < 6000) return;

      const myToken = window.game?.mySessionToken;
      if (!myToken) return;

      const eligible = (st.players || []).filter(
        (p) => !p.isBot && !p.bankrupt && p.id !== 'host' && p.sessionToken
      );
      const myRank = eligible.findIndex((p) => p.sessionToken === myToken);
      if (myRank === -1) return;

      // Staggered failover after 6s so a brief host page reload doesn't race with host recovery
      const requiredSilence = 6000 + myRank * 1500;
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
          this.lastHostHeardAt = Date.now();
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
      try {
        localStorage.setItem('monopoly_active_host_room', this.roomId);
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
    if (!this.cloudEnabled || !this.serverAvailable || !this.isHost) return;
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
    if (msg.type === 'STATE_SYNC') {
      const incomingSeq = Number(msg.stateSeq || msg.payload?._stateSeq || 0);
      if (incomingSeq && incomingSeq < this.localStateSeq) return;
      if (incomingSeq && incomingSeq === this.localStateSeq && msg.originId === this.getClientSenderId()) return;
      if (incomingSeq) {
        this.localStateSeq = incomingSeq;
      } else {
        this.localStateSeq += 1;
      }
      this.lastHostHeardAt = Date.now();
      if (this.onStateReceived) this.onStateReceived(msg.payload);
    } else if (msg.type === 'CLIENT_ACTION') {
      if (!senderId) return;
      this.dispatchIncomingAction(msg.payload, senderId);
    }
  }

  broadcast(data, excludePeer = null) {
    this.connections.forEach((conn, peerId) => {
      if (peerId !== excludePeer && conn.open) conn.send(data);
    });
    if (this.bc) this.bc.postMessage(data);
    if (this.rtChannel && this.rtSubscribed && data?.type === 'STATE_SYNC') {
      this.rtChannel.send({
        type: 'broadcast',
        event: 'STATE_SYNC',
        payload: { version: this.serverVersion + 1, state: data.payload }
      }).catch(() => {});
    }
  }

  syncState(stateSnapshot) {
    if (!this.isHost && !this.everyPlayerIsHost) return;
    this.localStateSeq = (Number(this.localStateSeq) || 0) + 1;
    const seq = this.localStateSeq;
    const originId = this.getClientSenderId();
    const stamped = stateSnapshot && typeof stateSnapshot === 'object'
      ? { ...stateSnapshot, _stateSeq: seq }
      : stateSnapshot;
    this.broadcast({ type: 'STATE_SYNC', stateSeq: seq, originId, payload: stamped });
    if (this.cloudEnabled && this.serverAvailable) {
      this.pushStateToServer(stamped);
    }
  }

  sendAction(actionObj) {
    if (!actionObj || typeof actionObj !== 'object') return;
    const stampedAction = actionObj.actionId
      ? actionObj
      : { ...actionObj, actionId: this.generateActionId() };

    if (this.everyPlayerIsHost) {
      this.markAndCheckDuplicateAction(stampedAction.actionId);
      if (this.onActionReceived) {
        this.onActionReceived(stampedAction, window.LOCAL_HOST_SENDER);
      }
      const senderId = this.getClientSenderId();
      if (this.hostConn && this.hostConn.open) {
        this.hostConn.send({ type: 'CLIENT_ACTION', payload: stampedAction, senderId });
      }
      this.connections.forEach((conn) => {
        if (conn && conn.open) conn.send({ type: 'CLIENT_ACTION', payload: stampedAction, senderId });
      });
      if (this.bc) {
        this.bc.postMessage({ type: 'CLIENT_ACTION', payload: stampedAction, senderId });
      }
      return;
    }

    if (this.isHost) {
      if (this.onActionReceived) this.onActionReceived(stampedAction, window.LOCAL_HOST_SENDER);
      return;
    }

    const stampedAction = actionObj.actionId
      ? actionObj
      : { ...actionObj, actionId: this.generateActionId() };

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
  }

  updateStatus(txt) {
    if (this.onStatusChange) this.onStatusChange(txt);
  }
}

window.net = new NetworkManager();
