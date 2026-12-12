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
    this.localRealtimeAvailable = false;
    this.supabaseUrl = null;
    this.supabaseAnonKey = null;
    this.sbClient = null;
    this.rtChannel = null;
    this.rtSubscribed = false;
    this.sseSource = null;
    this.sseConnected = false;
    this._sseJoinNotified = false;
    this.serverVersion = 0;
    this.localStateSeq = 0;
    this.lastAppliedSyncSeq = 0;
    this._lastSeenHostId = null;
    this._lastBroadcastState = null;
    this._lastSyncedState = null;
    this._lastFullStateReqAt = 0;
    this._lastSyncFlushAt = 0;
    this._coalesceTimer = null;
    this._coalesceState = null;
    this._coalesceOptions = null;
    this.pendingActions = new Map();
    this.actionRetryTimer = null;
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
    this.lanPeers = new Map();
    this.lanHostPc = null;
    this.lanHostChannel = null;
    this.lanHostPendingIce = [];
    this.lanDirectActive = false;
    this.lanIsLocalWifi = false;
    this._lanOfferStartedAt = 0;
    this._lanRetryTimer = null;
    this._peerReconnectAttempts = 0;
    this._peerReconnectTimer = null;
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

    // Probe built-in real-time signaling relay & cloud backend first; never depend on external PeerJS cloud when server is available
    await this.initCloudServer();

    if (this.serverAvailable || this.localRealtimeAvailable || typeof Peer === 'undefined') {
      if (!this.serverAvailable && !this.localRealtimeAvailable) {
        this.updateStatus('Offline / Local & Multi-Tab mode ready');
      }
      return;
    }

    const desiredId = joinRoom ? undefined : this.roomId;
    this.peer = new Peer(desiredId, { debug: 0 });

    this.peer.on('open', (id) => {
      this._peerReconnectAttempts = 0;
      if (this.onPeerOpen) this.onPeerOpen(id);
      if (!this.pendingJoinRoom) {
        if (!this.serverAvailable && id) {
          this.roomId = id;
          this.initBroadcastChannel();
        }
        this.isHost = true;
        this.updateStatus(`P2P Room Ready (${this.roomId}) — Share link to play online`);
      } else {
        const target = this.pendingJoinRoom;
        this.pendingJoinRoom = null;
        this.connectToHost(target);
      }
    });

    this.peer.on('connection', (conn) => this.setupConnection(conn));

    this.peer.on('disconnected', () => {
      if (!this.peer || this.peer.destroyed) return;
      if (this._peerReconnectAttempts >= 4) return;
      this._peerReconnectAttempts += 1;
      const delayMs = Math.min(8000, 1200 * this._peerReconnectAttempts);
      if (this._peerReconnectTimer) clearTimeout(this._peerReconnectTimer);
      this._peerReconnectTimer = setTimeout(() => {
        try {
          if (this.peer && !this.peer.destroyed && this.peer.disconnected) {
            this.peer.reconnect();
          }
        } catch (_) {}
      }, delayMs);
    });

    this.peer.on('error', () => {
      this.updateStatus(`Room (${this.roomId}) — Local & Multi-Tab ready`);
    });
  }

  async initCloudServer() {
    try {
      const t0 = performance.now();
      const res = await fetch('/health', { cache: 'no-store' });
      this.recordRtt(Math.round(performance.now() - t0));
      if (!res.ok) return;
      const info = await res.json();
      if (!info || !info.ok) return;

      this.localRealtimeAvailable = Boolean(info.localRealtimeAvailable);
      this.lastHostHeardAt = Date.now();

      if (info.supabaseConfigured) {
        this.serverAvailable = true;
        this.supabaseUrl = info.supabaseUrl || null;
        this.supabaseAnonKey = info.supabaseAnonKey || null;
        this.initRealtimeChannel();
        this.startServerSyncLoop();
      }

      if (this.localRealtimeAvailable) {
        this.initLocalRealtimeStream();
      }

      if (this.serverAvailable || this.localRealtimeAvailable) {
        this.startHostFailoverMonitor();
        this.startPingLoop();
        this.updateTransportStatus();
      }
    } catch (_) {
      this.serverAvailable = false;
      this.localRealtimeAvailable = false;
    }
  }

  hasOpenLanPeers() {
    let count = 0;
    this.lanPeers.forEach((entry) => {
      if (entry?.dc && entry.dc.readyState === 'open') count += 1;
    });
    return count;
  }

  hasAllRemotePeersOnLan() {
    if (!this.isHost) {
      return Boolean(this.lanHostChannel && this.lanHostChannel.readyState === 'open');
    }
    const openLan = this.hasOpenLanPeers();
    if (openLan === 0) return false;
    const players = window.game?.state?.players || [];
    const hostId = window.game?.getHostPlayerId?.() || 'host';
    const remoteHumans = players.filter(
      (p) => !p.isBot && !p.bankrupt && p.id !== hostId && !String(p.id).startsWith('local-')
    );
    return remoteHumans.length > 0 && openLan >= remoteHumans.length;
  }

  updateTransportStatus() {
    if (this.isHost) {
      const lanCount = this.hasOpenLanPeers();
      if (lanCount > 0) {
        const tag = this.lanIsLocalWifi ? 'Wi-Fi Direct P2P' : 'Direct P2P';
        this.updateStatus(`Room (${this.roomId}) — ${lanCount} ${tag} Live`);
      } else if (this.rtSubscribed) {
        this.updateStatus(`Cloud Room (${this.roomId}) — Realtime WS + Wi-Fi P2P Ready`);
      } else if (this.sseConnected) {
        this.updateStatus(`Room (${this.roomId}) — Live Relay + Wi-Fi P2P Ready`);
      } else if (this.serverAvailable) {
        this.updateStatus(`Cloud Room (${this.roomId}) — Supabase Live`);
      }
    } else {
      if (this.lanHostChannel && this.lanHostChannel.readyState === 'open') {
        const tag = this.lanIsLocalWifi ? 'Wi-Fi Direct' : 'Direct P2P';
        this.updateStatus(`${tag} (${this.roomId}) — ${this.rttMs}ms Live`);
      } else if (this.rtSubscribed) {
        this.updateStatus(`Connected (${this.roomId}) — Realtime WS Live`);
      } else if (this.sseConnected) {
        this.updateStatus(`Connected (${this.roomId}) — Live Relay`);
      } else if (this.serverAvailable) {
        this.updateStatus(`Connected to Cloud Room (${this.roomId})`);
      }
    }
  }

  hasLiveRealtimeTransport() {
    if (this.isHost) {
      return Boolean(
        this.hasAllRemotePeersOnLan() ||
        this.rtSubscribed ||
        (this.localRealtimeAvailable && this.sseConnected)
      );
    }
    return Boolean(
      (this.lanHostChannel && this.lanHostChannel.readyState === 'open') ||
      this.rtSubscribed ||
      (this.localRealtimeAvailable && this.sseConnected) ||
      (this.hostConn && this.hostConn.open)
    );
  }

  refreshPollingBackoff() {
    if (!this.roomId) return;
    if (this.serverAvailable && this.pollTimer) {
      this.startServerSyncLoop();
    }
    if (this.auctionFastMode) {
      this.auctionFastMode = false;
      this.setAuctionFastMode(true);
    }
  }

  getRtcConfig() {
    return {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' }
      ],
      iceCandidatePoolSize: 4
    };
  }

  async detectLanConnectionType(pc, peerEntry = null) {
    if (!pc || typeof pc.getStats !== 'function') return;
    try {
      const stats = await pc.getStats();
      let selectedPair = null;
      stats.forEach((report) => {
        if (report.type === 'transport' && report.selectedCandidatePairId) {
          selectedPair = stats.get(report.selectedCandidatePairId);
        } else if (report.type === 'candidate-pair' && report.selected) {
          selectedPair = report;
        }
      });
      if (!selectedPair) return;
      const localCand = stats.get(selectedPair.localCandidateId);
      const remoteCand = stats.get(selectedPair.remoteCandidateId);
      const isHostPair = localCand?.candidateType === 'host' && remoteCand?.candidateType === 'host';
      if (isHostPair) {
        this.lanIsLocalWifi = true;
        if (peerEntry) peerEntry.isLan = true;
        this.updateTransportStatus();
      }
      if (typeof selectedPair.currentRoundTripTime === 'number' && selectedPair.currentRoundTripTime > 0) {
        this.recordRtt(Math.max(1, Math.round(selectedPair.currentRoundTripTime * 1000)));
      }
    } catch (_) {}
  }

  sendSseRelay(event, payload, targetId = null) {
    if (!this.localRealtimeAvailable || !this.roomId) return;
    const senderId = this.getClientSenderId();
    fetch('/api/realtime/send', {
      method: 'POST',
      keepalive: true,
      priority: event === 'AUCTION_BID' || event === 'AUCTION_SYNC' ? 'high' : 'auto',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomId: this.roomId,
        senderId,
        targetId: targetId || undefined,
        event,
        payload
      })
    }).catch(() => {});
  }

  sendRealtimeSignal(event, payload, targetId = null) {
    if (!this.roomId) return;
    if (this.rtChannel && this.rtSubscribed) {
      this.rtChannel.send({
        type: 'broadcast',
        event,
        payload
      }).catch(() => {});
    }
    this.sendSseRelay(event, payload, targetId);
  }

  initLocalRealtimeStream() {
    if (!this.localRealtimeAvailable || !this.roomId || typeof EventSource === 'undefined') return;
    if (this.sseSource) {
      try { this.sseSource.close(); } catch (_) {}
      this.sseSource = null;
      this.sseConnected = false;
    }
    const cleanRoom = this.roomId.trim().toUpperCase();
    const clientId = this.getClientSenderId();
    const url = `/api/realtime/stream?roomId=${encodeURIComponent(cleanRoom)}&clientId=${encodeURIComponent(clientId)}`;
    const es = new EventSource(url);
    this.sseSource = es;

    es.addEventListener('ready', () => {
      this.sseConnected = true;
      this.updateTransportStatus();
      this.refreshPollingBackoff();
      if (this.isHost) {
        this.sendRealtimeSignal('WEBRTC_SIGNAL', {
          kind: 'host_ready',
          from: clientId
        });
      } else {
        this.initiateLanWebRtcToHost();
        if (!this._sseJoinNotified) {
          this._sseJoinNotified = true;
          if (this.onPeerConnected) this.onPeerConnected('sse-host');
        }
      }
    });

    es.addEventListener('msg', (ev) => {
      let data = null;
      try { data = JSON.parse(ev.data); } catch (_) { return; }
      if (!data || !data.event) return;
      const { event, senderId, payload } = data;
      if (event === 'STATE_SYNC' && !this.isHost && payload?.state) {
        this.applyIncomingState(payload.state, payload.version);
      } else if (event === 'STATE_DELTA' && !this.isHost && payload) {
        this.applyStateDelta(payload);
      } else if (event === 'REQUEST_FULL_STATE' && this.isHost) {
        this.sendFullStateToPeer(payload?.senderId || senderId);
      } else if (event === 'AUCTION_SYNC' && !this.isHost && payload) {
        this.applyIncomingAuctionSync(payload);
      } else if (event === 'HOST_HANDOFF' && !this.isHost && payload) {
        this.handleMessage({ type: 'HOST_HANDOFF', ...payload }, senderId);
      } else if (event === 'HEARTBEAT' && !this.isHost) {
        this.lastHostHeardAt = Date.now();
      } else if ((event === 'CLIENT_ACTION' || event === 'AUCTION_BID') && this.isHost && payload?.action) {
        const actorSender = payload.senderId || senderId;
        if (actorSender && !this.isReservedId(actorSender)) {
          this.dispatchIncomingAction(payload.action, actorSender);
        }
      } else if (event === 'ACTION_ACK' && !this.isHost && payload?.actionId) {
        this.lastHostHeardAt = Date.now();
        this.acknowledgeAction(payload.actionId);
      } else if (event === 'WEBRTC_SIGNAL' && payload) {
        this.handleWebRtcSignal(payload, senderId);
      } else if (event === 'PING' && this.isHost && payload?.id) {
        this.sendRealtimeSignal(
          'PONG',
          { id: payload.id, senderId: payload.senderId || senderId, hostNow: Date.now() },
          senderId
        );
      } else if (event === 'PONG' && !this.isHost && payload?.id && this._pendingPings.has(payload.id)) {
        const sentAt = this._pendingPings.get(payload.id);
        this._pendingPings.delete(payload.id);
        this.recordRtt(performance.now() - sentAt);
      }
    });

    es.onerror = () => {
      const wasConnected = this.sseConnected;
      this.sseConnected = false;
      if (wasConnected) {
        this.updateTransportStatus();
        this.refreshPollingBackoff();
      }
    };
  }

  closeAllLanConnections() {
    if (this._lanRetryTimer) {
      clearTimeout(this._lanRetryTimer);
      this._lanRetryTimer = null;
    }
    this.lanPeers.forEach((entry) => {
      try { entry?.dc?.close(); } catch (_) {}
      try { entry?.pc?.close(); } catch (_) {}
    });
    this.lanPeers.clear();
    if (this.lanHostChannel) {
      try { this.lanHostChannel.close(); } catch (_) {}
      this.lanHostChannel = null;
    }
    if (this.lanHostPc) {
      try { this.lanHostPc.close(); } catch (_) {}
      this.lanHostPc = null;
    }
    this.lanHostPendingIce = [];
    this.lanDirectActive = false;
    this.lanIsLocalWifi = false;
  }

  async initiateLanWebRtcToHost() {
    if (this.isHost || typeof RTCPeerConnection === 'undefined' || !this.roomId) return;
    if (this.lanHostChannel && this.lanHostChannel.readyState === 'open') return;
    const now = Date.now();
    if (
      this.lanHostPc &&
      (this.lanHostPc.connectionState === 'connecting' || this.lanHostPc.connectionState === 'new') &&
      now - this._lanOfferStartedAt < 4500
    ) {
      return;
    }

    this._lanOfferStartedAt = now;
    if (this.lanHostChannel) {
      try { this.lanHostChannel.close(); } catch (_) {}
      this.lanHostChannel = null;
    }
    if (this.lanHostPc) {
      try { this.lanHostPc.close(); } catch (_) {}
      this.lanHostPc = null;
    }
    this.lanHostPendingIce = [];

    try {
      const myId = this.getClientSenderId();
      const pc = new RTCPeerConnection(this.getRtcConfig());
      this.lanHostPc = pc;

      const dc = pc.createDataChannel('monopoly-lan', { ordered: true });
      this.lanHostChannel = dc;

      dc.onopen = () => {
        if (this.lanHostChannel !== dc) return;
        this.lanDirectActive = true;
        this.lastHostHeardAt = Date.now();
        this.updateTransportStatus();
        this.refreshPollingBackoff();
        setTimeout(() => this.detectLanConnectionType(pc), 250);
        // Immediate LAN ping so HUD ping drops to true 2-10ms Wi-Fi RTT right away
        const pingId = `lan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        this._pendingPings.set(pingId, performance.now());
        try {
          dc.send(JSON.stringify({ type: 'PING', payload: { id: pingId, senderId: myId, clientNow: Date.now() } }));
        } catch (_) {}
        if (!this._sseJoinNotified) {
          this._sseJoinNotified = true;
          if (this.onPeerConnected) this.onPeerConnected('lan-host');
        }
      };

      dc.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          this.handleMessage(msg, 'lan-host');
        } catch (_) {}
      };

      dc.onclose = () => {
        if (this.lanHostChannel === dc) {
          this.lanHostChannel = null;
          this.lanDirectActive = false;
          this.lanIsLocalWifi = false;
          this.updateTransportStatus();
          this.refreshPollingBackoff();
        }
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate && this.lanHostPc === pc) {
          this.sendRealtimeSignal('WEBRTC_SIGNAL', {
            kind: 'ice',
            from: myId,
            to: 'HOST',
            candidate: ev.candidate.toJSON ? ev.candidate.toJSON() : ev.candidate
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (this.lanHostPc !== pc) return;
        if (pc.connectionState === 'connected') {
          this.detectLanConnectionType(pc);
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
          this.lanDirectActive = false;
          this.lanIsLocalWifi = false;
          this.updateTransportStatus();
          if (this._lanRetryTimer) clearTimeout(this._lanRetryTimer);
          this._lanRetryTimer = setTimeout(() => {
            if (!this.isHost && (!this.lanHostChannel || this.lanHostChannel.readyState !== 'open')) {
              this.initiateLanWebRtcToHost();
            }
          }, 3000);
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      this.sendRealtimeSignal('WEBRTC_SIGNAL', {
        kind: 'offer',
        from: myId,
        to: 'HOST',
        sdp: pc.localDescription
      });
    } catch (_) {}
  }

  async handleWebRtcSignal(signal, rawSenderId = null) {
    if (!signal || typeof signal !== 'object' || typeof RTCPeerConnection === 'undefined') return;
    const myId = this.getClientSenderId();

    if (this.isHost) {
      const peerId = signal.from || rawSenderId;
      if (!peerId || peerId === myId || this.isReservedId(peerId)) return;

      if (signal.kind === 'offer' && signal.sdp) {
        const existing = this.lanPeers.get(peerId);
        if (existing) {
          try { existing.dc?.close(); } catch (_) {}
          try { existing.pc?.close(); } catch (_) {}
          this.lanPeers.delete(peerId);
        }

        try {
          const pc = new RTCPeerConnection(this.getRtcConfig());
          const entry = { pc, dc: null, isLan: false, pendingIce: [] };
          this.lanPeers.set(peerId, entry);

          pc.ondatachannel = (ev) => {
            const dc = ev.channel;
            entry.dc = dc;
            dc.onopen = () => {
              this.lanDirectActive = true;
              this.updateTransportStatus();
              this.refreshPollingBackoff();
              setTimeout(() => this.detectLanConnectionType(pc, entry), 250);
              if (this.onPeerConnected) this.onPeerConnected(peerId);
            };
            dc.onmessage = (msgEv) => {
              try {
                const msg = JSON.parse(msgEv.data);
                this.handleMessage(msg, peerId);
              } catch (_) {}
            };
            dc.onclose = () => {
              if (this.lanPeers.get(peerId) === entry) {
                this.lanPeers.delete(peerId);
              }
              this.lanDirectActive = this.hasOpenLanPeers() > 0;
              this.updateTransportStatus();
              this.refreshPollingBackoff();
            };
          };

          pc.onicecandidate = (ev) => {
            if (ev.candidate && this.lanPeers.get(peerId) === entry) {
              this.sendRealtimeSignal(
                'WEBRTC_SIGNAL',
                {
                  kind: 'ice',
                  from: myId,
                  to: peerId,
                  candidate: ev.candidate.toJSON ? ev.candidate.toJSON() : ev.candidate
                },
                peerId
              );
            }
          };

          pc.onconnectionstatechange = () => {
            if (pc.connectionState === 'connected') {
              this.detectLanConnectionType(pc, entry);
            } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
              if (this.lanPeers.get(peerId) === entry) {
                this.lanPeers.delete(peerId);
                this.lanDirectActive = this.hasOpenLanPeers() > 0;
                this.updateTransportStatus();
              }
            }
          };

          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          while (entry.pendingIce.length > 0) {
            const cand = entry.pendingIce.shift();
            try { await pc.addIceCandidate(new RTCIceCandidate(cand)); } catch (_) {}
          }
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          this.sendRealtimeSignal(
            'WEBRTC_SIGNAL',
            {
              kind: 'answer',
              from: myId,
              to: peerId,
              sdp: pc.localDescription
            },
            peerId
          );
        } catch (_) {}
      } else if (signal.kind === 'ice' && signal.candidate) {
        const entry = this.lanPeers.get(peerId);
        if (!entry || !entry.pc) return;
        if (entry.pc.remoteDescription) {
          try { await entry.pc.addIceCandidate(new RTCIceCandidate(signal.candidate)); } catch (_) {}
        } else {
          entry.pendingIce.push(signal.candidate);
        }
      }
      return;
    }

    // Guest side
    if (signal.to && signal.to !== myId) return;

    if (signal.kind === 'host_ready') {
      if (!this.lanHostChannel || this.lanHostChannel.readyState !== 'open') {
        this.initiateLanWebRtcToHost();
      }
    } else if (signal.kind === 'answer' && signal.sdp && this.lanHostPc) {
      try {
        if (this.lanHostPc.signalingState === 'have-local-offer') {
          await this.lanHostPc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          while (this.lanHostPendingIce.length > 0) {
            const cand = this.lanHostPendingIce.shift();
            try { await this.lanHostPc.addIceCandidate(new RTCIceCandidate(cand)); } catch (_) {}
          }
        }
      } catch (_) {}
    } else if (signal.kind === 'ice' && signal.candidate && this.lanHostPc) {
      if (this.lanHostPc.remoteDescription) {
        try { await this.lanHostPc.addIceCandidate(new RTCIceCandidate(signal.candidate)); } catch (_) {}
      } else {
        this.lanHostPendingIce.push(signal.candidate);
      }
    }
  }

  recordRtt(sampleMs) {
    const val = Math.max(1, Math.min(2500, Math.round(Number(sampleMs) || 80)));
    this.rttMs = val <= 15 && this.rttMs > 40 ? val : Math.round(this.rttMs * 0.65 + val * 0.35);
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
      if (this.lanHostChannel && this.lanHostChannel.readyState === 'open') {
        try {
          this.lanHostChannel.send(JSON.stringify({ type: 'PING', payload }));
          return;
        } catch (_) {}
      }
      if (this.rtChannel && this.rtSubscribed) {
        this.rtChannel.send({ type: 'broadcast', event: 'PING', payload }).catch(() => {});
      } else if (this.localRealtimeAvailable && this.sseConnected) {
        this.sendRealtimeSignal('PING', payload);
      } else if (this.hostConn && this.hostConn.open) {
        this.hostConn.send({ type: 'PING', payload });
      }
    }, 3000);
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

    const liveTransport = this.hasLiveRealtimeTransport();
    // Skip aggressive HTTP auction polling whenever live LAN WebRTC, SSE, or Realtime WS is delivering instant frames;
    // keep a lightweight fallback watchdog that only fetches over HTTP if live pushes go quiet.
    const intervalMs = this.isHost
      ? (this.hasAllRemotePeersOnLan() || this.rtSubscribed ? 1600 : liveTransport ? 750 : 200)
      : (liveTransport ? 1200 : 220);

    this.auctionPollTimer = setInterval(async () => {
      if (!this.serverAvailable || !this.roomId || !this.auctionFastMode) return;
      if (this.isHost) {
        if (this.hasAllRemotePeersOnLan()) return;
        await this.pollHostActionsOnce();
      } else {
        // When connected over live LAN / SSE / Realtime WS and recently heard from host, skip redundant HTTP poll
        if (this.hasLiveRealtimeTransport() && Date.now() - this.lastHostHeardAt < 3200) {
          return;
        }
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
    if (Array.isArray(payload.ackedActionIds)) {
      this.acknowledgeActionIds(payload.ackedActionIds);
    }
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

      // Low-latency WebSocket broadcast for instant state, delta, auction & action delivery
      ch.on('broadcast', { event: 'STATE_SYNC' }, ({ payload }) => {
        if (!this.isHost && payload?.state) {
          this.applyIncomingState(payload.state, payload.version);
        }
      });

      ch.on('broadcast', { event: 'STATE_DELTA' }, ({ payload }) => {
        if (!this.isHost && payload) {
          this.applyStateDelta(payload);
        }
      });

      ch.on('broadcast', { event: 'REQUEST_FULL_STATE' }, ({ payload }) => {
        if (this.isHost) {
          this.sendFullStateToPeer(payload?.senderId || null);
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

      ch.on('broadcast', { event: 'ACTION_ACK' }, ({ payload }) => {
        if (
          !this.isHost &&
          payload?.actionId &&
          (!payload.senderId || payload.senderId === this.getClientSenderId())
        ) {
          this.lastHostHeardAt = Date.now();
          this.acknowledgeAction(payload.actionId);
        }
      });

      ch.on('broadcast', { event: 'WEBRTC_SIGNAL' }, ({ payload }) => {
        if (payload) {
          this.handleWebRtcSignal(payload, payload.from || null);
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
          this.updateTransportStatus();
          // Restart sync loop with relaxed fallback interval since WebSockets are live
          this.startServerSyncLoop();
          if (this.auctionFastMode) {
            this.auctionFastMode = false;
            this.setAuctionFastMode(true);
          }
          // Automatically establish direct Same-Wi-Fi WebRTC LAN DataChannels over Supabase signaling!
          if (this.isHost) {
            ch.send({
              type: 'broadcast',
              event: 'WEBRTC_SIGNAL',
              payload: { kind: 'host_ready', from: this.getClientSenderId() }
            }).catch(() => {});
          } else {
            this.initiateLanWebRtcToHost();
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
        this._lastSyncedState = this.cloneState(data.room.state);
      }
      this.lastHostHeardAt = Date.now();
      return data;
    } catch (_) {
      return null;
    }
  }

  cloneState(obj) {
    if (obj === null || typeof obj !== 'object') return obj;
    try {
      if (typeof structuredClone === 'function') return structuredClone(obj);
    } catch (_) {}
    try {
      return JSON.parse(JSON.stringify(obj));
    } catch (_) {
      return obj;
    }
  }

  valuesEqual(a, b) {
    if (Object.is(a, b)) return true;
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
    try {
      return JSON.stringify(a) === JSON.stringify(b);
    } catch (_) {
      return false;
    }
  }

  computeStateDelta(prev, next) {
    if (!prev || !next || typeof prev !== 'object' || typeof next !== 'object') return null;
    if ((prev.hostPlayerId || 'host') !== (next.hostPlayerId || 'host')) return null;

    const patch = {};
    let hasChanges = false;

    // 1. Players: diff per-player fields when IDs & order match; send full array only on join/leave/reorder
    const prevPlayers = Array.isArray(prev.players) ? prev.players : [];
    const nextPlayers = Array.isArray(next.players) ? next.players : [];
    const sameOrder =
      prevPlayers.length === nextPlayers.length &&
      prevPlayers.every((p, idx) => p && nextPlayers[idx] && p.id === nextPlayers[idx].id);

    if (!sameOrder) {
      patch.players = nextPlayers;
      hasChanges = true;
    } else {
      const playersPatch = {};
      let anyPlayerDiff = false;
      for (let i = 0; i < nextPlayers.length; i++) {
        const pp = prevPlayers[i];
        const np = nextPlayers[i];
        const pDiff = {};
        let changed = false;
        const keys = new Set([...Object.keys(pp), ...Object.keys(np)]);
        keys.forEach((k) => {
          if (!this.valuesEqual(pp[k], np[k])) {
            pDiff[k] = np[k] === undefined ? null : np[k];
            changed = true;
          }
        });
        if (changed) {
          playersPatch[np.id] = pDiff;
          anyPlayerDiff = true;
        }
      }
      if (anyPlayerDiff) {
        patch.playersPatch = playersPatch;
        hasChanges = true;
      }
    }

    // 2. Properties: diff per tile ID (changed/added keys in `set`, removed keys in `del`)
    const prevProps = prev.properties && typeof prev.properties === 'object' ? prev.properties : {};
    const nextProps = next.properties && typeof next.properties === 'object' ? next.properties : {};
    const propSet = {};
    const propDel = [];
    const propKeys = new Set([...Object.keys(prevProps), ...Object.keys(nextProps)]);
    propKeys.forEach((tid) => {
      if (!(tid in nextProps)) {
        propDel.push(tid);
      } else if (!this.valuesEqual(prevProps[tid], nextProps[tid])) {
        propSet[tid] = nextProps[tid];
      }
    });
    if (Object.keys(propSet).length > 0 || propDel.length > 0) {
      patch.propertiesPatch = {};
      if (Object.keys(propSet).length > 0) patch.propertiesPatch.set = propSet;
      if (propDel.length > 0) patch.propertiesPatch.del = propDel;
      hasChanges = true;
    }

    // 3. History: detect unshift-prepend deltas instead of resending up to 40 log entries every turn
    const prevHist = Array.isArray(prev.history) ? prev.history : [];
    const nextHist = Array.isArray(next.history) ? next.history : [];
    if (!this.valuesEqual(prevHist, nextHist)) {
      let prependCount = -1;
      if (nextHist.length > 0 && prevHist.length > 0) {
        const maxShift = Math.min(8, nextHist.length);
        for (let k = 1; k <= maxShift; k++) {
          const overlapLen = nextHist.length - k;
          if (overlapLen <= prevHist.length) {
            let match = true;
            for (let j = 0; j < overlapLen; j++) {
              const a = nextHist[k + j];
              const b = prevHist[j];
              if (!a || !b || a.html !== b.html || a.color !== b.color) {
                match = false;
                break;
              }
            }
            if (match) {
              prependCount = k;
              break;
            }
          }
        }
      }
      if (prependCount > 0) {
        patch.historyPrepend = nextHist.slice(0, prependCount);
        patch.historyMaxLen = nextHist.length;
      } else {
        patch.history = nextHist;
      }
      hasChanges = true;
    }

    // 4. Stats: diff nested fields & maps
    if (!this.valuesEqual(prev.stats, next.stats)) {
      if (prev.stats && next.stats && typeof prev.stats === 'object' && typeof next.stats === 'object') {
        const statsPatch = {};
        if (prev.stats.turnsPlayed !== next.stats.turnsPlayed) statsPatch.turnsPlayed = next.stats.turnsPlayed;
        if (!this.valuesEqual(prev.stats.highestRent, next.stats.highestRent)) {
          statsPatch.highestRent = next.stats.highestRent ?? null;
        }
        ['rentCollected', 'propertiesBought'].forEach((mapKey) => {
          const pm = prev.stats[mapKey] || {};
          const nm = next.stats[mapKey] || {};
          const diff = {};
          let mapChanged = false;
          const mKeys = new Set([...Object.keys(pm), ...Object.keys(nm)]);
          mKeys.forEach((mk) => {
            if (pm[mk] !== nm[mk]) {
              diff[mk] = nm[mk] ?? 0;
              mapChanged = true;
            }
          });
          if (mapChanged) statsPatch[mapKey] = diff;
        });
        patch.statsPatch = statsPatch;
      } else {
        patch.stats = next.stats;
      }
      hasChanges = true;
    }

    // 5. All other top-level keys (skipping envelope metadata & custom-diffed keys above)
    const skipKeys = new Set(['players', 'properties', 'history', 'stats', 'syncSeq', 'hostNow']);
    const topSet = {};
    const topDel = [];
    const allTopKeys = new Set([...Object.keys(prev), ...Object.keys(next)]);
    allTopKeys.forEach((k) => {
      if (skipKeys.has(k)) return;
      if (!(k in next)) {
        topDel.push(k);
      } else if (!this.valuesEqual(prev[k], next[k])) {
        topSet[k] = next[k];
      }
    });
    if (Object.keys(topSet).length > 0) {
      patch.set = topSet;
      hasChanges = true;
    }
    if (topDel.length > 0) {
      patch.del = topDel;
      hasChanges = true;
    }

    if (!hasChanges) {
      return { patch: {} };
    }
    return { patch };
  }

  applyStatePatch(baseState, patch) {
    const next = this.cloneState(baseState);
    if (!patch || typeof patch !== 'object') return next;

    if (patch.set && typeof patch.set === 'object') {
      Object.entries(patch.set).forEach(([k, v]) => {
        next[k] = this.cloneState(v);
      });
    }
    if (Array.isArray(patch.del)) {
      patch.del.forEach((k) => {
        delete next[k];
      });
    }

    if (Array.isArray(patch.players)) {
      next.players = this.cloneState(patch.players);
    } else if (patch.playersPatch && typeof patch.playersPatch === 'object' && Array.isArray(next.players)) {
      next.players.forEach((p) => {
        const diff = patch.playersPatch[p.id];
        if (diff && typeof diff === 'object') {
          Object.entries(diff).forEach(([k, v]) => {
            p[k] = this.cloneState(v);
          });
        }
      });
    }

    if (patch.propertiesPatch && typeof patch.propertiesPatch === 'object') {
      if (!next.properties || typeof next.properties !== 'object') next.properties = {};
      if (patch.propertiesPatch.set) {
        Object.entries(patch.propertiesPatch.set).forEach(([tid, val]) => {
          next.properties[tid] = this.cloneState(val);
        });
      }
      if (Array.isArray(patch.propertiesPatch.del)) {
        patch.propertiesPatch.del.forEach((tid) => {
          delete next.properties[tid];
        });
      }
    }

    if (Array.isArray(patch.history)) {
      next.history = this.cloneState(patch.history);
    } else if (Array.isArray(patch.historyPrepend)) {
      const curHist = Array.isArray(next.history) ? next.history : [];
      const merged = [...this.cloneState(patch.historyPrepend), ...curHist];
      const cap = Number(patch.historyMaxLen) > 0 ? Number(patch.historyMaxLen) : 40;
      if (merged.length > cap) merged.length = cap;
      next.history = merged;
    }

    if (patch.stats !== undefined) {
      next.stats = this.cloneState(patch.stats);
    } else if (patch.statsPatch && typeof patch.statsPatch === 'object') {
      if (!next.stats || typeof next.stats !== 'object') {
        next.stats = { turnsPlayed: 0, rentCollected: {}, highestRent: null, propertiesBought: {} };
      }
      if (patch.statsPatch.turnsPlayed !== undefined) next.stats.turnsPlayed = patch.statsPatch.turnsPlayed;
      if (patch.statsPatch.highestRent !== undefined) next.stats.highestRent = this.cloneState(patch.statsPatch.highestRent);
      ['rentCollected', 'propertiesBought'].forEach((mapKey) => {
        if (patch.statsPatch[mapKey] && typeof patch.statsPatch[mapKey] === 'object') {
          if (!next.stats[mapKey] || typeof next.stats[mapKey] !== 'object') next.stats[mapKey] = {};
          Object.assign(next.stats[mapKey], patch.statsPatch[mapKey]);
        }
      });
    }

    return next;
  }

  requestFullStateFromHost() {
    if (this.isHost || !this.roomId) return;
    const now = Date.now();
    if (now - this._lastFullStateReqAt < 750) return;
    this._lastFullStateReqAt = now;

    const payload = { senderId: this.getClientSenderId(), haveSeq: this.lastAppliedSyncSeq };
    let sent = false;
    if (this.lanHostChannel && this.lanHostChannel.readyState === 'open') {
      try {
        this.lanHostChannel.send(JSON.stringify({ type: 'REQUEST_FULL_STATE', payload }));
        sent = true;
      } catch (_) {}
    }
    if (!sent && this.hostConn && this.hostConn.open) {
      this.hostConn.send({ type: 'REQUEST_FULL_STATE', payload });
      sent = true;
    }
    if (!sent) {
      this.sendRealtimeSignal('REQUEST_FULL_STATE', payload);
    }
    if (this.bc) {
      this.bc.postMessage({ type: 'REQUEST_FULL_STATE', payload });
    }
  }

  sendFullStateToPeer(peerId = null, fallbackState = null) {
    if (!this.isHost) return;
    if (this._coalesceState) {
      this.flushCoalescedSync();
    }
    const raw = this._lastBroadcastState || fallbackState || window.game?.state;
    if (!raw) return;

    const snapshot = this.cloneState(raw);
    if (!snapshot.syncSeq) {
      this.localStateSeq = Math.max(this.localStateSeq, 1);
      snapshot.syncSeq = this.localStateSeq;
    }
    snapshot.hostNow = Date.now();
    if (!this._lastBroadcastState) {
      this._lastBroadcastState = this.cloneState(snapshot);
    }

    if (peerId && !this.isReservedId(peerId)) {
      const lanEntry = this.lanPeers.get(peerId);
      if (lanEntry?.dc && lanEntry.dc.readyState === 'open') {
        try {
          lanEntry.dc.send(JSON.stringify({ type: 'STATE_SYNC', payload: snapshot }));
          return;
        } catch (_) {}
      }
      const peerConn = this.connections.get(peerId);
      if (peerConn && peerConn.open) {
        try {
          peerConn.send({ type: 'STATE_SYNC', payload: snapshot });
          return;
        } catch (_) {}
      }
      if (this.localRealtimeAvailable && this.roomId) {
        this.sendSseRelay('STATE_SYNC', { version: this.serverVersion + 1, state: snapshot }, peerId);
      }
      if (this.rtChannel && this.rtSubscribed) {
        this.rtChannel.send({
          type: 'broadcast',
          event: 'STATE_SYNC',
          payload: { version: this.serverVersion + 1, state: snapshot }
        }).catch(() => {});
      }
      if (this.bc) {
        this.bc.postMessage({ type: 'STATE_SYNC', payload: snapshot });
      }
      return;
    }

    this.broadcast({ type: 'STATE_SYNC', payload: snapshot });
  }

  applyStateDelta(delta) {
    if (!delta || typeof delta !== 'object' || this.isHost) return;
    this.lastHostHeardAt = Date.now();
    const ver = Number(delta.version || 0);
    if (ver > this.serverVersion) {
      this.serverVersion = ver;
    }

    const hostId = delta.hostPlayerId || 'host';
    const baseSeq = Number(delta.baseSeq || 0);
    const incomingSeq = Number(delta.syncSeq || 0);
    const hostChanged = Boolean(this._lastSeenHostId && this._lastSeenHostId !== hostId);

    if (!hostChanged && incomingSeq > 0 && incomingSeq <= this.lastAppliedSyncSeq) {
      return;
    }

    // If we missed a frame, just joined, or host migrated, request one targeted full snapshot to re-anchor
    if (hostChanged || !this._lastSyncedState || baseSeq !== this.lastAppliedSyncSeq) {
      this.requestFullStateFromHost();
      return;
    }

    const reconstructed = this.applyStatePatch(this._lastSyncedState, delta.patch);
    reconstructed.syncSeq = incomingSeq;
    reconstructed.hostNow = delta.hostNow || Date.now();
    reconstructed.hostPlayerId = hostId;
    this.applyIncomingState(reconstructed, ver);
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
      this._lastSyncedState = null;
    }
    this._lastSeenHostId = hostId;

    // Never allow a delayed DB CDC / poll snapshot to rewind a newer Realtime WS / LAN state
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
    this._lastSyncedState = this.cloneState(state);
    if (Array.isArray(state.ackedActionIds)) {
      this.acknowledgeActionIds(state.ackedActionIds);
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

  sendActionAck(actionId, senderId) {
    if (!this.isHost || !actionId || !senderId || typeof senderId !== 'string' || this.isReservedId(senderId)) {
      return;
    }
    const ackPayload = { actionId, senderId, hostNow: Date.now() };
    const lanEntry = this.lanPeers.get(senderId);
    if (lanEntry?.dc && lanEntry.dc.readyState === 'open') {
      try {
        lanEntry.dc.send(JSON.stringify({ type: 'ACTION_ACK', payload: ackPayload }));
        return;
      } catch (_) {}
    }
    const peerConn = this.connections.get(senderId);
    if (peerConn && peerConn.open) {
      try {
        peerConn.send({ type: 'ACTION_ACK', payload: ackPayload });
        return;
      } catch (_) {}
    }
    if (this.localRealtimeAvailable && this.roomId) {
      this.sendSseRelay('ACTION_ACK', ackPayload, senderId);
    }
    if (this.rtChannel && this.rtSubscribed) {
      this.rtChannel.send({
        type: 'broadcast',
        event: 'ACTION_ACK',
        payload: ackPayload
      }).catch(() => {});
    }
    if (this.bc) {
      this.bc.postMessage({ type: 'ACTION_ACK', payload: ackPayload });
    }
  }

  acknowledgeAction(actionId) {
    if (!actionId || !this.pendingActions.has(actionId)) return;
    this.pendingActions.delete(actionId);
    if (this.pendingActions.size === 0 && this.actionRetryTimer) {
      clearInterval(this.actionRetryTimer);
      this.actionRetryTimer = null;
    }
  }

  acknowledgeActionIds(ids) {
    if (!Array.isArray(ids) || this.pendingActions.size === 0) return;
    for (let i = 0; i < ids.length; i++) {
      this.pendingActions.delete(ids[i]);
    }
    if (this.pendingActions.size === 0 && this.actionRetryTimer) {
      clearInterval(this.actionRetryTimer);
      this.actionRetryTimer = null;
    }
  }

  clearPendingActions() {
    this.pendingActions.clear();
    if (this.actionRetryTimer) {
      clearInterval(this.actionRetryTimer);
      this.actionRetryTimer = null;
    }
  }

  enqueuePendingAction(stampedAction, kind = 'action') {
    if (this.isHost || !stampedAction?.actionId) return;
    const now = Date.now();
    const isBid = kind === 'bid';
    const initialDelay = isBid ? 350 : 550;
    this.pendingActions.set(stampedAction.actionId, {
      action: stampedAction,
      kind,
      attempts: 1,
      createdAt: now,
      nextRetryAt: now + initialDelay
    });
    if (this.pendingActions.size > 40) {
      const oldestKey = this.pendingActions.keys().next().value;
      if (oldestKey) this.pendingActions.delete(oldestKey);
    }
    this.ensureActionRetryLoop();
  }

  ensureActionRetryLoop() {
    if (this.actionRetryTimer || this.pendingActions.size === 0) return;
    this.actionRetryTimer = setInterval(() => {
      this.processPendingActionRetries();
    }, 180);
  }

  processPendingActionRetries() {
    if (this.isHost || this.pendingActions.size === 0) {
      this.clearPendingActions();
      return;
    }
    const now = Date.now();
    const bidBackoff = [350, 600, 1000, 1500];
    const actionBackoff = [550, 950, 1500, 2200, 3000];

    this.pendingActions.forEach((entry, actionId) => {
      const isBid = entry.kind === 'bid';
      const schedule = isBid ? bidBackoff : actionBackoff;
      const maxAgeMs = isBid ? 5200 : 10500;
      if (entry.attempts > schedule.length || now - entry.createdAt > maxAgeMs) {
        this.pendingActions.delete(actionId);
        return;
      }
      if (now < entry.nextRetryAt) return;
      this.transmitAction(entry.action, { kind: entry.kind, isRetry: true });
      const delayMs = schedule[Math.min(entry.attempts, schedule.length - 1)];
      entry.attempts += 1;
      entry.nextRetryAt = now + delayMs;
    });

    if (this.pendingActions.size === 0 && this.actionRetryTimer) {
      clearInterval(this.actionRetryTimer);
      this.actionRetryTimer = null;
    }
  }

  dispatchIncomingAction(action, senderId) {
    if (!this.isHost || !action || typeof action !== 'object' || !action.type) return;
    const isRemoteSender = typeof senderId === 'string' && !this.isReservedId(senderId);
    if (action.actionId && this.markAndCheckDuplicateAction(action.actionId)) {
      if (isRemoteSender) {
        this.sendActionAck(action.actionId, senderId);
      }
      return;
    }
    if (isRemoteSender && action.actionId) {
      this.sendActionAck(action.actionId, senderId);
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

    const liveTransport = this.hasLiveRealtimeTransport();
    // Skip redundant HTTP polling while live LAN WebRTC / SSE / Realtime WS is active;
    // run only a slow safety watchdog, and automatically restore 350ms HTTP fallback if live links drop.
    const intervalMs = liveTransport ? 6000 : 350;
    this.pollTimer = setInterval(async () => {
      if (!this.serverAvailable || !this.roomId) return;

      if (this.isHost) {
        // Skip DB action polling when all human guests are on direct LAN or Realtime WS CDC is live (check every 15s max as safety net)
        if (this.hasAllRemotePeersOnLan()) return;
        const now = Date.now();
        if (this.rtSubscribed && now - (this._lastHostFallbackPollAt || 0) < 15000) return;
        this._lastHostFallbackPollAt = now;
        await this.pollHostActionsOnce();
      } else {
        // Skip HTTP state polling while live LAN / SSE / Realtime WS is healthy and host heartbeat is fresh
        if (this.hasLiveRealtimeTransport() && Date.now() - this.lastHostHeardAt < 7500) {
          return;
        }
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

    // Lightweight host liveness heartbeat every 4s over live LAN/SSE/WS; avoid redundant DB writes when state is unchanged
    this.heartbeatTimer = setInterval(() => {
      if (!this.isHost || !this.roomId) return;
      const st = window.game?.state;
      if (!st || st.gameOver) return;
      if (!st.started && (!Array.isArray(st.players) || st.players.length <= 1)) return;
      const now = Date.now();
      try {
        localStorage.setItem('monopoly_host_secret_token', this.hostToken);
        localStorage.setItem('monopoly_host_token_lock', String(now));
      } catch (_) {}
      const hbPayload = { ts: now, version: this.serverVersion };
      this.broadcast({ type: 'HEARTBEAT', payload: hbPayload });
      if (this.serverAvailable && !st.isMoving && !this.pushInFlight) {
        const seq = Number(st.syncSeq || 0);
        const stateDirty = seq !== this._lastHeartbeatDbSeq;
        if (stateDirty || !this.hasLiveRealtimeTransport()) {
          this._lastHeartbeatDbSeq = seq;
          this._lastHeartbeatDbPushAt = now;
          this.pushStateToServer(st);
        } else {
          // Lightweight DB liveness touch (<150B, no state upload or version bump) so claim_host never triggers on an idle host
          this._lastHeartbeatDbPushAt = now;
          fetch('/room-state', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              mode: 'heartbeat',
              roomId: this.roomId,
              hostToken: this.hostToken
            })
          }).catch(() => {});
        }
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
      this.closeAllLanConnections();
      this.lastHostHeardAt = Date.now();
      this.localStateSeq = Math.max(this.localStateSeq, this.lastAppliedSyncSeq, Number(serverState?.syncSeq || 0)) + 1;
      this.lastAppliedSyncSeq = 0;
      this._lastBroadcastState = null;
      this._lastSyncedState = null;
      this.cancelCoalescedSync();
      this.clearPendingActions();
      try {
        localStorage.setItem('monopoly_active_host_room', this.roomId);
        localStorage.setItem('monopoly_host_secret_token', this.hostToken);
        localStorage.setItem('monopoly_host_token_lock', String(Date.now()));
      } catch (_) {}

      this.updateStatus(`Host Migrated to You (${this.roomId}) — Live`);
      if (this.serverAvailable) {
        this.startServerSyncLoop();
      }
      if (this.localRealtimeAvailable) {
        this.initLocalRealtimeStream();
      }
      this.sendRealtimeSignal('WEBRTC_SIGNAL', { kind: 'host_ready', from: this.getClientSenderId() });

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
    this.cancelCoalescedSync();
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
    this.lastAppliedSyncSeq = 0;
    this._lastBroadcastState = null;
    this._lastSyncedState = null;
    this._lastFullStateReqAt = 0;
    this.cancelCoalescedSync();
    this.clearPendingActions();
    this.lastHostHeardAt = Date.now();
    this._sseJoinNotified = false;
    this.closeAllLanConnections();
    this.initBroadcastChannel();

    if (this.serverAvailable) {
      this.initRealtimeChannel();
      this.startServerSyncLoop();
      this.startHostFailoverMonitor();
    }

    if (this.localRealtimeAvailable) {
      this.initLocalRealtimeStream();
      this.startHostFailoverMonitor();
    }

    if (this.serverAvailable || this.localRealtimeAvailable) {
      this.startPingLoop();
      this.updateTransportStatus();
    }

    if (!this.peer) return;
    if (!this.peer.open) {
      this.pendingJoinRoom = this.roomId;
      if (!this.serverAvailable && !this.localRealtimeAvailable) {
        this.updateStatus(`Initializing peer to join ${this.roomId}...`);
      }
      return;
    }

    if (!this.serverAvailable && !this.localRealtimeAvailable) {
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
    } else if (msg.type === 'STATE_DELTA' && !this.isHost) {
      this.applyStateDelta(msg.payload);
    } else if (msg.type === 'REQUEST_FULL_STATE' && this.isHost) {
      this.sendFullStateToPeer(msg.payload?.senderId || senderId);
    } else if (msg.type === 'AUCTION_SYNC' && !this.isHost) {
      this.applyIncomingAuctionSync(msg.payload);
    } else if (msg.type === 'HEARTBEAT' && !this.isHost) {
      this.lastHostHeardAt = Date.now();
    } else if (msg.type === 'PING' && this.isHost && msg.payload?.id) {
      const pongMsg = { type: 'PONG', payload: { id: msg.payload.id, hostNow: Date.now() } };
      const lanEntry = senderId ? this.lanPeers.get(senderId) : null;
      if (lanEntry?.dc && lanEntry.dc.readyState === 'open') {
        try { lanEntry.dc.send(JSON.stringify(pongMsg)); } catch (_) {}
      } else {
        const conn = senderId ? this.connections.get(senderId) : null;
        if (conn && conn.open) conn.send(pongMsg);
      }
    } else if (msg.type === 'PONG' && !this.isHost && msg.payload?.id) {
      if (this._pendingPings.has(msg.payload.id)) {
        const sentAt = this._pendingPings.get(msg.payload.id);
        this._pendingPings.delete(msg.payload.id);
        this.recordRtt(performance.now() - sentAt);
      }
    } else if (msg.type === 'ACTION_ACK' && !this.isHost && msg.payload?.actionId) {
      this.lastHostHeardAt = Date.now();
      this.acknowledgeAction(msg.payload.actionId);
    } else if (msg.type === 'CLIENT_ACTION' && this.isHost) {
      if (!senderId) return;
      this.dispatchIncomingAction(msg.payload, senderId);
    }
  }

  broadcast(data, excludePeer = null) {
    // 1. FASTEST PATH: Direct Same-Wi-Fi WebRTC LAN DataChannels (~2-8ms local router hop!)
    if (this.lanPeers.size > 0) {
      let serialized = null;
      try { serialized = JSON.stringify(data); } catch (_) {}
      if (serialized) {
        this.lanPeers.forEach((entry, peerId) => {
          if (peerId !== excludePeer && entry?.dc && entry.dc.readyState === 'open') {
            try { entry.dc.send(serialized); } catch (_) {}
          }
        });
      }
    }

    // 2. PeerJS fallback connections (offline static mode)
    this.connections.forEach((conn, peerId) => {
      if (peerId !== excludePeer && conn.open) conn.send(data);
    });

    // 3. Same-browser multi-tab instant sync
    if (this.bc) this.bc.postMessage(data);

    // 4. Cloud Supabase Realtime WebSocket broadcast
    if (this.rtChannel && this.rtSubscribed) {
      if (data?.type === 'STATE_SYNC') {
        this.rtChannel.send({
          type: 'broadcast',
          event: 'STATE_SYNC',
          payload: { version: this.serverVersion + 1, state: data.payload }
        }).catch(() => {});
      } else if (data?.type === 'STATE_DELTA') {
        this.rtChannel.send({
          type: 'broadcast',
          event: 'STATE_DELTA',
          payload: data.payload
        }).catch(() => {});
      } else if (data?.type === 'AUCTION_SYNC') {
        this.rtChannel.send({
          type: 'broadcast',
          event: 'AUCTION_SYNC',
          payload: data.payload
        }).catch(() => {});
      } else if (data?.type === 'HEARTBEAT') {
        this.rtChannel.send({
          type: 'broadcast',
          event: 'HEARTBEAT',
          payload: data.payload
        }).catch(() => {});
      }
    }

    // 5. Built-in Express SSE real-time relay (for any player still upgrading to LAN P2P or behind strict NAT)
    if (this.localRealtimeAvailable && this.roomId) {
      const allOnLan = this.hasAllRemotePeersOnLan();
      if (!allOnLan || data?.type === 'HOST_HANDOFF') {
        if (data?.type === 'STATE_SYNC') {
          this.sendSseRelay('STATE_SYNC', { version: this.serverVersion + 1, state: data.payload });
        } else if (data?.type === 'STATE_DELTA') {
          this.sendSseRelay('STATE_DELTA', data.payload);
        } else if (data?.type === 'AUCTION_SYNC') {
          this.sendSseRelay('AUCTION_SYNC', data.payload);
        } else if (data?.type === 'HEARTBEAT') {
          this.sendSseRelay('HEARTBEAT', data.payload);
        } else if (data?.type === 'HOST_HANDOFF') {
          this.sendSseRelay('HOST_HANDOFF', {
            targetSessionToken: data.targetSessionToken,
            payload: data.payload
          });
        }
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

  cancelCoalescedSync() {
    if (this._coalesceTimer) {
      clearTimeout(this._coalesceTimer);
      this._coalesceTimer = null;
    }
    this._coalesceState = null;
    this._coalesceOptions = null;
  }

  isUrgentStateTransition(prev, next, options = {}) {
    if (options.forceFull || options.immediate) return true;
    if (!prev || !next) return true;
    if (next.gameOver || Boolean(prev.started) !== Boolean(next.started)) return true;
    if (Boolean(prev.isMoving) !== Boolean(next.isMoving)) return true;
    if (prev.rollEventId !== next.rollEventId) return true;
    if (prev.pendingHostSessionToken !== next.pendingHostSessionToken) return true;
    const prevAuc = prev.auction || null;
    const nextAuc = next.auction || null;
    if (Boolean(prevAuc) !== Boolean(nextAuc)) return true;
    if (prevAuc && nextAuc) {
      if (prevAuc.auctionId !== nextAuc.auctionId) return true;
      if (prevAuc.bidSeq !== nextAuc.bidSeq || prevAuc.phase !== nextAuc.phase) return true;
    }
    return false;
  }

  flushCoalescedSync() {
    if (!this._coalesceState) {
      this.cancelCoalescedSync();
      return;
    }
    const pendingState = this._coalesceState;
    const pendingOptions = this._coalesceOptions || {};
    this.cancelCoalescedSync();
    this.flushStateSync(pendingState, pendingOptions);
  }

  syncState(stateSnapshot, options = {}) {
    if (!this.isHost || !stateSnapshot) return;
    const now = Date.now();
    const coalesceWindowMs = 45;
    const prevRef = this._coalesceState || this._lastBroadcastState;
    const urgent = this.isUrgentStateTransition(prevRef, stateSnapshot, options);
    const elapsedSinceFlush = now - this._lastSyncFlushAt;

    // Leading-edge instant flush for single clicks and urgent transitions (dice, movement, auctions, game start/end)
    if (urgent || (!this._coalesceTimer && elapsedSinceFlush >= coalesceWindowMs)) {
      const mergedOptions = this._coalesceOptions
        ? {
            ...this._coalesceOptions,
            ...options,
            forceFull: Boolean(this._coalesceOptions.forceFull || options.forceFull),
            skipDbPush: Boolean(this._coalesceOptions.skipDbPush && options.skipDbPush)
          }
        : options;
      this.cancelCoalescedSync();
      this.flushStateSync(stateSnapshot, mergedOptions);
      return;
    }

    // Trailing-edge burst coalescing: collapse back-to-back mutations within 45ms into one compact delta
    this._coalesceState = this.cloneState(stateSnapshot);
    if (this._coalesceOptions) {
      this._coalesceOptions = {
        ...this._coalesceOptions,
        ...options,
        forceFull: Boolean(this._coalesceOptions.forceFull || options.forceFull),
        skipDbPush: Boolean(this._coalesceOptions.skipDbPush && options.skipDbPush)
      };
    } else {
      this._coalesceOptions = { ...options };
    }

    if (!this._coalesceTimer) {
      const delayMs = Math.max(12, Math.min(40, coalesceWindowMs - elapsedSinceFlush));
      this._coalesceTimer = setTimeout(() => {
        this.flushCoalescedSync();
      }, delayMs);
    }
  }

  flushStateSync(stateSnapshot, options = {}) {
    if (!this.isHost || !stateSnapshot) return;
    const now = Date.now();
    this._lastSyncFlushAt = now;
    const prevSnapshot = this._lastBroadcastState;
    const prevSeq = Number(prevSnapshot?.syncSeq || 0);

    this.localStateSeq = Math.max(this.localStateSeq, Number(stateSnapshot.syncSeq || 0)) + 1;
    stateSnapshot.syncSeq = this.localStateSeq;
    stateSnapshot.hostNow = now;
    if (window.game?.state && window.game.state !== stateSnapshot) {
      window.game.state.syncSeq = this.localStateSeq;
    }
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

    let sentAsDelta = false;
    if (!options.forceFull && prevSnapshot && prevSeq > 0) {
      const diffResult = this.computeStateDelta(prevSnapshot, stateSnapshot);
      if (diffResult) {
        const deltaPayload = {
          baseSeq: prevSeq,
          syncSeq: this.localStateSeq,
          hostPlayerId: stateSnapshot.hostPlayerId || 'host',
          hostNow: now,
          version: this.serverVersion + 1,
          patch: diffResult.patch
        };
        try {
          const deltaSize = JSON.stringify(deltaPayload).length;
          const fullSize = JSON.stringify(stateSnapshot).length;
          if (deltaSize < fullSize * 0.72) {
            this.broadcast({ type: 'STATE_DELTA', payload: deltaPayload });
            sentAsDelta = true;
          }
        } catch (_) {}
      }
    }

    if (!sentAsDelta) {
      this.broadcast({ type: 'STATE_SYNC', payload: stateSnapshot });
    }
    this._lastBroadcastState = this.cloneState(stateSnapshot);

    if (this.serverAvailable && (!options.skipDbPush || !this.hasLiveRealtimeTransport())) {
      this._lastHeartbeatDbSeq = this.localStateSeq;
      this._lastHeartbeatDbPushAt = now;
      this.pushStateToServer(stateSnapshot);
    }
  }

  transmitAction(stampedAction, { kind = 'action', isRetry = false } = {}) {
    const senderId = this.getClientSenderId();
    const isBid = kind === 'bid';
    let lanSent = false;

    // 1. FASTEST PATH: Direct Same-Wi-Fi WebRTC LAN DataChannel (~2-5ms)
    if (this.lanHostChannel && this.lanHostChannel.readyState === 'open') {
      try {
        this.lanHostChannel.send(JSON.stringify({ type: 'CLIENT_ACTION', payload: stampedAction }));
        lanSent = true;
      } catch (_) {}
    }

    // 2. Real-time path (escalate across all available transports on retry or urgent auction bids)
    const realtimeEvent = isBid ? 'AUCTION_BID' : 'CLIENT_ACTION';
    if (isRetry || isBid || !lanSent) {
      if (this.rtChannel && this.rtSubscribed) {
        this.rtChannel.send({
          type: 'broadcast',
          event: realtimeEvent,
          payload: { action: stampedAction, senderId }
        }).catch(() => {});
      }
      if (this.localRealtimeAvailable && (isRetry || !lanSent)) {
        this.sendSseRelay(realtimeEvent, { action: stampedAction, senderId });
      }
    }

    // 3. PeerJS / BroadcastChannel delivery
    if ((isRetry || !lanSent) && this.hostConn && this.hostConn.open) {
      try { this.hostConn.send({ type: 'CLIENT_ACTION', payload: stampedAction }); } catch (_) {}
    }
    if (this.bc && (isRetry || !lanSent || !(this.hostConn && this.hostConn.open))) {
      this.bc.postMessage({ type: 'CLIENT_ACTION', payload: stampedAction, senderId });
    }

    // 4. Reliable HTTP backup when Supabase is configured (deduplicated by actionId on host)
    if (this.serverAvailable && this.roomId && (isRetry || isBid || !lanSent || stampedAction.type === 'JOIN_PLAYER')) {
      const sessionToken = stampedAction?.sessionToken || window.game?.mySessionToken || null;
      fetch('/room-action', {
        method: 'POST',
        keepalive: true,
        priority: isBid ? 'high' : 'auto',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: this.roomId,
          senderId,
          sessionToken,
          action: stampedAction
        })
      }).catch(() => {});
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

    this.transmitAction(stampedAction, { kind: 'bid', isRetry: false });
    this.enqueuePendingAction(stampedAction, 'bid');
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

    this.transmitAction(stampedAction, { kind: 'action', isRetry: false });
    this.enqueuePendingAction(stampedAction, 'action');
    return stampedAction.actionId;
  }

  updateStatus(txt) {
    if (this.onStatusChange) this.onStatusChange(txt);
  }
}

window.net = new NetworkManager();
