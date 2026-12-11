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
    this.pollTimer = null;
    this.heartbeatTimer = null;
    this.failoverTimer = null;
    this.lastHostHeardAt = Date.now();
    this.hostEpoch = 1;
    this.hostPingTimer = null;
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
    if (!this.roomId) {
      this.roomId = this.generateCode();
    }
    this.initBroadcastChannel();
    if (!joinRoom) {
      this.isHost = true;
      this.startHostPingLoop();
    }
    this.updateStatus(
      joinRoom
        ? `Joining Room (${this.roomId})...`
        : `Room Ready (${this.roomId}) — Device & Peer Sync`
    );

    // Pure device-to-device sync (WebRTC + BroadcastChannel + localStorage device snapshots; no Supabase required)

    if (typeof Peer === 'undefined') {
      this.updateStatus(`Room Ready (${this.roomId}) — Local & Multi-Tab Sync`);
      return;
    }

    const desiredId = joinRoom ? undefined : this.roomId;
    try {
      this.peer = new Peer(desiredId, { debug: 0 });
    } catch (_) {
      this.peer = null;
      this.updateStatus(`Room Ready (${this.roomId}) — Local & Multi-Tab Sync`);
      return;
    }

    let peerOpened = false;
    const peerOpenTimeout = setTimeout(() => {
      if (peerOpened) return;
      if (this.pendingJoinRoom) {
        const target = this.pendingJoinRoom;
        this.pendingJoinRoom = null;
        this.updateStatus(`Room (${target}) Ready — Broadcast & Local Sync`);
      } else {
        if (!this.roomId) this.roomId = this.generateCode();
        this.isHost = true;
        this.startHostPingLoop();
        this.updateStatus(`Room Ready (${this.roomId}) — Broadcast & Local Sync`);
      }
    }, 1500);

    this.peer.on('open', (id) => {
      peerOpened = true;
      clearTimeout(peerOpenTimeout);
      if (this.onPeerOpen) this.onPeerOpen(id);
      if (!this.pendingJoinRoom) {
        if (!this.serverAvailable && id) {
          this.roomId = String(id).toUpperCase();
          this.initBroadcastChannel();
        }
        this.isHost = true;
        this.startHostPingLoop();
        this.updateStatus(`P2P Room Ready (${this.roomId}) — Share link to play online`);
      } else {
        const target = this.pendingJoinRoom;
        this.pendingJoinRoom = null;
        this.connectToHost(target);
      }
    });

    this.peer.on('connection', (conn) => this.setupConnection(conn));
    this.peer.on('error', (err) => {
      clearTimeout(peerOpenTimeout);
      if (err?.type === 'unavailable-id' && !joinRoom) {
        this.roomId = this.generateCode();
        this.initBroadcastChannel();
      }
      if (this.pendingJoinRoom) {
        const target = this.pendingJoinRoom;
        this.pendingJoinRoom = null;
        this.updateStatus(`Room (${target}) — Broadcast & Local Sync (${err?.type || 'peer fallback'})`);
      } else {
        if (!this.roomId) this.roomId = this.generateCode();
        this.isHost = true;
        this.startHostPingLoop();
        this.updateStatus(`Room Ready (${this.roomId}) — Local & Multi-Tab Sync`);
      }
    });
  }

  async initCloudServer() {
    this.serverAvailable = false;
  }

  initRealtimeChannel() {
    this.rtSubscribed = false;
  }

  async purgeStaleServerRooms() {}

  async ensureServerRoomCreated() {
    return null;
  }

  async resumeFromServer() {
    return null;
  }

  startServerSyncLoop() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        if (!this.isHost && this.hostConn && this.hostConn.open) {
          this.lastHostHeardAt = Date.now();
        } else if (this.isHost) {
          this.startHostPingLoop();
        }
      }
    });

  startHostFailoverMonitor() {
    if (this.failoverTimer) clearInterval(this.failoverTimer);
    this.failoverTimer = setInterval(() => {
      if (this.isHost || !this.roomId || this.failoverInFlight) return;
      const st = window.game?.state;
      if (!st || !st.started || st.gameOver) return;

      const hasOpenHostConn = Boolean(this.hostConn && this.hostConn.open);
      if (hasOpenHostConn) {
        this.lastHostHeardAt = Date.now();
        return;
      }

      const silentMs = Date.now() - this.lastHostHeardAt;
      if (silentMs < 2800) return;

      const myToken = window.game?.mySessionToken;
      if (!myToken) return;

      const eligible = (st.players || []).filter(
        (p) => !p.isBot && !p.bankrupt && p.id !== 'host' && p.sessionToken
      );
      const myRank = eligible.findIndex((p) => p.sessionToken === myToken);
      if (myRank === -1) return;

      const requiredSilence = 2800 + myRank * 1000;
      if (silentMs < requiredSilence) return;

      const deviceSnapshot = window.game?.loadGuestSnapshotState?.(this.roomId) || st;
      this.attemptHostFailover(myToken, deviceSnapshot);
    }, 800);
  }

  async attemptHostFailover(mySessionToken, deviceStateSnapshot = null) {
    if (this.isHost || this.failoverInFlight || !this.roomId) return;
    this.failoverInFlight = true;
    try {
      this.hostEpoch = Number(this.hostEpoch || 1) + 1;
      this.isHost = true;
      this.hostConn = null;
      this.lastHostHeardAt = Date.now();
      try {
        localStorage.setItem('monopoly_active_host_room', this.roomId);
      } catch (_) {}

      this.startHostPingLoop();
      this.updateStatus(`Device Takeover Active (${this.roomId}) — Epoch #${this.hostEpoch}`);

      if (typeof this.onHostMigrated === 'function') {
        this.onHostMigrated(null, deviceStateSnapshot);
      }

      const activeSnap = window.game?.state || deviceStateSnapshot;
      this.broadcast({ type: 'HOST_CLAIMED', epoch: this.hostEpoch });
      if (activeSnap) {
        this.broadcast({ type: 'STATE_SYNC', payload: activeSnap });
      }
    } catch (_) {
    } finally {
      this.failoverInFlight = false;
    }
  }

  scheduleServerRoomCleanup() {}

  async clearServerRoomData() {}

  async pushStateToServer(stateSnapshot) {
    if (window.game?.saveHostSnapshot && this.isHost) {
      window.game.saveHostSnapshot();
    }
    this.broadcast({ type: 'STATE_SYNC', payload: stateSnapshot });
  }
  async connectToHost(targetRoomId) {
    this.isHost = false;
    this.roomId = targetRoomId.trim().toUpperCase();
    this.serverVersion = 0;
    this.lastHostHeardAt = Date.now();
    this.initBroadcastChannel();

    this.startHostFailoverMonitor();
    this.updateStatus(`Connecting to Room (${this.roomId})...`);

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

  startHostPingLoop() {
    if (this.hostPingTimer) clearInterval(this.hostPingTimer);
    this.hostPingTimer = setInterval(() => {
      if (!this.isHost || !this.roomId) return;
      const st = window.game?.state;
      if (!st || !st.started || st.gameOver) return;
      this.broadcast({
        type: 'HOST_PING',
        epoch: this.hostEpoch,
        sentAt: Date.now()
      });
    }, 1000);
  }

  handleMessage(msg, senderId) {
    if (!msg || typeof msg !== 'object' || !msg.type) return;
    if (msg.type === 'HOST_PING' && !this.isHost) {
      const incomingEpoch = Number(msg.epoch || 1);
      if (incomingEpoch >= this.hostEpoch) {
        this.hostEpoch = incomingEpoch;
        this.lastHostHeardAt = Date.now();
      }
      return;
    }
    if (msg.type === 'HOST_CLAIMED' && !this.isHost) {
      const claimedEpoch = Number(msg.epoch || 0);
      if (claimedEpoch > this.hostEpoch) {
        this.hostEpoch = claimedEpoch;
        this.lastHostHeardAt = Date.now();
        this.updateStatus(`Host Switched (${this.roomId}) — Epoch #${this.hostEpoch}`);
      }
      return;
    }
    if (msg.type === 'STATE_SYNC' && !this.isHost) {
      const incomingEpoch = Number(msg.epoch || this.hostEpoch || 1);
      if (incomingEpoch >= this.hostEpoch) {
        this.hostEpoch = incomingEpoch;
        this.lastHostHeardAt = Date.now();
        if (this.onStateReceived) this.onStateReceived(msg.payload);
      }
    } else if (msg.type === 'CLIENT_ACTION' && this.isHost) {
      if (!senderId) return;
      this.dispatchIncomingAction(msg.payload, senderId);
    }
  }

  broadcast(data, excludePeer = null) {
    const outgoing = data?.type === 'STATE_SYNC' ? { ...data, epoch: this.hostEpoch } : data;
    this.connections.forEach((conn, peerId) => {
      if (peerId !== excludePeer && conn.open) conn.send(outgoing);
    });
    const stamped = data?.type === 'STATE_SYNC' ? { ...data, epoch: this.hostEpoch } : data;
    if (this.bc) this.bc.postMessage(stamped);
    if (this.rtChannel && this.rtSubscribed && data?.type === 'STATE_SYNC') {
      this.rtChannel.send({
        type: 'broadcast',
        event: 'STATE_SYNC',
        payload: { version: this.serverVersion + 1, state: data.payload }
      }).catch(() => {});
    }
  }

  syncState(stateSnapshot) {
    if (!this.isHost) return;
    this.broadcast({ type: 'STATE_SYNC', payload: stateSnapshot });
    if (this.serverAvailable) {
      this.pushStateToServer(stateSnapshot);
    }
  }

  sendAction(actionObj) {
    if (!actionObj || typeof actionObj !== 'object') return;
    if (this.isHost) {
      if (this.onActionReceived) this.onActionReceived(actionObj, window.LOCAL_HOST_SENDER);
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
