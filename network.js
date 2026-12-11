// Server-Authoritative Network Transport (Vercel Serverless + Supabase Realtime WebSockets)
class NetworkManager {
  constructor() {
    this.roomId = this.loadSavedRoomCode() || this.generateCode();
    this.clientId = this.loadOrCreateClientId();
    this.sessionToken = this.loadOrCreateSessionToken(this.roomId);
    this.isHost = true; // True only when running offline/local without Supabase
    this.serverAvailable = false;
    this.supabaseUrl = null;
    this.supabaseAnonKey = null;
    this.sbClient = null;
    this.rtChannel = null;
    this.rtSubscribed = false;
    this.serverVersion = 0;
    this.pollTimer = null;
    this.tickTimer = null;
    this.actionQueue = Promise.resolve();
    this.onStateReceived = null;
    this.onStatusChange = null;
  }

  generateCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  loadSavedRoomCode() {
    try {
      const params = new URLSearchParams(window.location.search);
      const urlRoom = params.get('u') || params.get('room');
      if (urlRoom && urlRoom.trim()) return urlRoom.trim().toUpperCase();
      const saved = localStorage.getItem('monopoly_active_room');
      if (saved && saved.trim()) return saved.trim().toUpperCase();
    } catch (_) {}
    return null;
  }

  saveActiveRoomCode(code) {
    try {
      const clean = String(code || this.roomId || '').trim().toUpperCase();
      if (clean) localStorage.setItem('monopoly_active_room', clean);
    } catch (_) {}
  }

  clearActiveRoomCode() {
    try {
      localStorage.removeItem('monopoly_active_room');
    } catch (_) {}
  }

  loadOrCreateClientId() {
    try {
      let cid = sessionStorage.getItem('monopoly_client_id');
      if (!cid) {
        cid = 'cli-' + Math.random().toString(36).slice(2, 11);
        sessionStorage.setItem('monopoly_client_id', cid);
      }
      return cid;
    } catch (_) {
      return 'cli-' + Math.random().toString(36).slice(2, 11);
    }
  }

  loadOrCreateSessionToken(roomCode) {
    try {
      const clean = String(roomCode || this.roomId || 'DEFAULT').trim().toUpperCase();
      const key = `monopoly_session_${clean}`;
      let tok = localStorage.getItem(key);
      if (!tok) {
        tok = 'tok-' + Math.random().toString(36).slice(2, 14) + Date.now().toString(36);
        localStorage.setItem(key, tok);
      }
      return tok;
    } catch (_) {
      return 'tok-' + Math.random().toString(36).slice(2, 14);
    }
  }

  getClientSenderId() {
    return this.clientId;
  }

  async init() {
    const params = new URLSearchParams(window.location.search);
    const joinRoom = params.get('u') || params.get('room');
    if (joinRoom) {
      this.roomId = joinRoom.trim().toUpperCase();
    }
    this.sessionToken = this.loadOrCreateSessionToken(this.roomId);
    this.saveActiveRoomCode(this.roomId);

    await this.initCloudServer();

    if (!this.serverAvailable) {
      this.isHost = true;
      this.updateStatus(`Local Offline Room (${this.roomId}) — Server unavailable`);
    }
  }

  async initCloudServer() {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const res = await fetch('/health', { cache: 'no-store', signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) return;
      const info = await res.json();
      if (!info || !info.ok || !info.supabaseConfigured) return;

      this.serverAvailable = true;
      this.isHost = false; // Server is authoritative host!
      this.supabaseUrl = info.supabaseUrl || null;
      this.supabaseAnonKey = info.supabaseAnonKey || null;

      this.startServerSyncLoop();
      this.startServerTickLoop();
      this.updateStatus(`Server Room (${this.roomId}) — Ready (Syncing...)`);
      this.initRealtimeChannel();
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

      ch.on('broadcast', { event: 'STATE_SYNC' }, ({ payload }) => {
        if (payload?.state) {
          const ver = Number(payload.version || 0);
          if (!ver || ver > this.serverVersion) {
            if (ver) this.serverVersion = ver;
            if (this.onStateReceived) this.onStateReceived(payload.state);
          }
        }
      });

      ch.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'monopoly_rooms', filter: `room_id=eq.${cleanRoom}` },
        (change) => {
          const row = change?.new;
          if (!row || !row.state) return;
          const ver = Number(row.version || 0);
          if (ver > this.serverVersion) {
            this.serverVersion = ver;
            if (this.onStateReceived) this.onStateReceived(row.state);
          }
        }
      );

      ch.subscribe((status, err) => {
        this.rtSubscribed = status === 'SUBSCRIBED';
        if (this.rtSubscribed) {
          this.updateStatus(`Server Hosted (${this.roomId}) — Realtime Live`);
          this.startServerSyncLoop();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || err) {
          this.rtSubscribed = false;
        }
      });

      this.rtChannel = ch;
    } catch (_) {
      this.rtSubscribed = false;
    }
  }

  broadcastRealtimeState(version, state) {
    if (this.rtChannel && this.rtSubscribed && state) {
      this.rtChannel.send({
        type: 'broadcast',
        event: 'STATE_SYNC',
        payload: { version, state }
      }).catch(() => {});
    }
  }

  startServerSyncLoop() {
    if (this.pollTimer) clearInterval(this.pollTimer);
    const intervalMs = this.rtSubscribed ? 1400 : 500;
    this.pollTimer = setInterval(async () => {
      if (!this.serverAvailable || !this.roomId) return;
      try {
        const url = `/room-state?roomId=${encodeURIComponent(this.roomId)}&sinceVersion=${this.serverVersion}`;
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        if (data?.ok && !data.unchanged && data.room?.state) {
          const ver = Number(data.room.version || 0);
          if (ver > this.serverVersion) {
            this.serverVersion = ver;
            if (this.onStateReceived) this.onStateReceived(data.room.state);
          }
        }
      } catch (_) {}
    }, intervalMs);
  }

  startServerTickLoop() {
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.tickTimer = setInterval(() => {
      if (!this.serverAvailable || !this.roomId) return;
      const st = window.game?.state;
      if (!st || !st.started || st.gameOver) return;

      const active = st.players?.[st.turnIndex];
      const isBotTurn = Boolean(active && active.isBot && !active.bankrupt);
      const hasAuction = Boolean(st.auction);
      const auctionExpired = hasAuction && Date.now() >= Number(st.auction.endsAt || 0);

      if (!isBotTurn && !auctionExpired && !hasAuction) return;

      const hasBots = (st.players || []).some((p) => p.isBot && !p.bankrupt);
      if (hasAuction && !auctionExpired && !hasBots) return;

      this.sendAction({ type: 'TICK' });
    }, 950);
  }

  async createOrJoinRoom({ creatorName = 'Player 1', ringIndex = 0, forceNewGame = false } = {}) {
    if (!this.serverAvailable) return null;
    this.sessionToken = this.loadOrCreateSessionToken(this.roomId);
    try {
      const res = await fetch('/room-create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: this.roomId,
          hostToken: this.sessionToken,
          sessionToken: this.sessionToken,
          creatorName,
          ringIndex,
          forceNewGame
        })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const errMsg = data?.error || `HTTP ${res.status}`;
        this.updateStatus(`Server Room (${this.roomId}) — ${errMsg}`);
        return null;
      }
      if (data?.room?.version) {
        this.serverVersion = Math.max(this.serverVersion, Number(data.room.version));
      }
      if (data?.room?.state && this.onStateReceived) {
        this.onStateReceived(data.room.state);
      }
      this.updateStatus(`Server Hosted (${this.roomId}) — ${this.rtSubscribed ? 'Realtime Live' : 'Connected'}`);
      return data;
    } catch (err) {
      this.updateStatus(`Server Room (${this.roomId}) — Network error`);
      return null;
    }
  }

  async connectToRoom(targetRoomId, { playerName = 'Player', ringIndex = 0 } = {}) {
    const cleanRoom = String(targetRoomId || '').trim().toUpperCase();
    if (!cleanRoom) return null;
    this.roomId = cleanRoom;
    this.serverVersion = 0;
    this.sessionToken = this.loadOrCreateSessionToken(cleanRoom);
    this.saveActiveRoomCode(cleanRoom);

    if (this.serverAvailable) {
      this.initRealtimeChannel();
      this.startServerSyncLoop();
      this.startServerTickLoop();
      this.updateStatus(`Server Hosted (${this.roomId}) — Connected`);
      const joinRes = await this.sendAction({
        type: 'JOIN_PLAYER',
        name: playerName,
        ringIndex,
        sessionToken: this.sessionToken
      });
      if (!joinRes?.room?.state) {
        try {
          const stRes = await fetch(`/room-state?roomId=${encodeURIComponent(cleanRoom)}&sinceVersion=0`, { cache: 'no-store' });
          const stData = await stRes.json().catch(() => null);
          if (stData?.ok && stData?.room?.state) {
            this.serverVersion = Number(stData.room.version || 0);
            if (this.onStateReceived) this.onStateReceived(stData.room.state);
            return stData;
          }
        } catch (_) {}
      }
      return joinRes;
    }
    return null;
  }

  async resumeFromServer({ roomId, sessionToken, playerName } = {}) {
    const cleanRoom = String(roomId || this.roomId || '').trim().toUpperCase();
    if (!cleanRoom || !this.serverAvailable) return null;
    try {
      const res = await fetch('/room-resume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: cleanRoom,
          sessionToken: sessionToken || this.sessionToken,
          playerName
        })
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data?.room?.version) {
        this.serverVersion = Math.max(this.serverVersion, Number(data.room.version));
      }
      return data;
    } catch (_) {
      return null;
    }
  }

  async purgeStaleServerRooms() {
    if (!this.serverAvailable) return;
    try {
      await fetch('/room-state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'purge_stale' })
      });
    } catch (_) {}
  }

  scheduleServerRoomCleanup(roomCode) {
    const targetRoom = String(roomCode || this.roomId || '').trim().toUpperCase();
    if (!this.serverAvailable || !targetRoom) return;
    if (this._cleanupScheduledFor === targetRoom) return;
    this._cleanupScheduledFor = targetRoom;

    const flushCleanup = () => this.clearServerRoomData(targetRoom);
    window.addEventListener('pagehide', flushCleanup, { once: true });

    setTimeout(() => {
      window.removeEventListener('pagehide', flushCleanup);
      this.clearServerRoomData(targetRoom);
    }, 3000);
  }

  async clearServerRoomData(roomCode) {
    const targetRoom = String(roomCode || this.roomId || '').trim().toUpperCase();
    if (!this.serverAvailable || !targetRoom) return;
    try {
      await fetch('/room-state', {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'cleanup',
          roomId: targetRoom,
          sessionToken: this.sessionToken
        })
      });
    } catch (_) {}
  }

  sendAction(actionObj) {
    if (!actionObj || typeof actionObj !== 'object' || !actionObj.type) {
      return Promise.resolve(null);
    }

    if (!this.serverAvailable) {
      if (window.game?.handleLocalOfflineAction) {
        window.game.handleLocalOfflineAction(actionObj);
      }
      return Promise.resolve(null);
    }

    const payload = {
      roomId: this.roomId,
      senderId: this.clientId,
      sessionToken: this.sessionToken,
      action: {
        ...actionObj,
        sessionToken: actionObj.sessionToken || this.sessionToken
      }
    };

    this.actionQueue = this.actionQueue
      .then(async () => {
        const res = await fetch('/room-action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          return data || { ok: false, error: `HTTP ${res.status}` };
        }
        if (data?.ok && data?.room?.state) {
          const ver = Number(data.room.version || 0);
          if (ver >= this.serverVersion) {
            this.serverVersion = ver;
            this.broadcastRealtimeState(ver, data.room.state);
            if (this.onStateReceived) {
              this.onStateReceived(data.room.state);
            }
          }
        }
        return data;
      })
      .catch(() => null);

    return this.actionQueue;
  }

  updateStatus(txt) {
    if (this.onStatusChange) this.onStatusChange(txt);
  }
}

window.net = new NetworkManager();
