// Private unforgeable local host sender marker
window.LOCAL_HOST_SENDER = Symbol('LOCAL_HOST_SENDER');

class NetworkManager {
  constructor() {
    this.peer = null;
    this.roomId = this.generateCode();
    this.tabClientId = 'tab-' + Math.random().toString(36).slice(2, 10);
    this.isHost = true;
    this.connections = new Map();
    this.hostConn = null;
    this.pendingJoinRoom = null;
    this.bc = null;
    this.manualPC = null;
    this.onStateReceived = null;
    this.onActionReceived = null;
    this.onPeerConnected = null;
    this.onPeerOpen = null;
    this.onStatusChange = null;
  }

  generateCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  toPeerBrokerId(roomCode) {
    return `giddpoly-${String(roomCode).trim().toUpperCase()}`;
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
    this.bc = new BroadcastChannel(`gidd_io_sync_${this.roomId}`);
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

  loadPeerLibrary(cb) {
    if (window.Peer) {
      cb(true);
      return;
    }
    const cdns = [
      'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js',
      'https://cdnjs.cloudflare.com/ajax/libs/peerjs/1.5.4/peerjs.min.js',
      'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js'
    ];
    let i = 0;
    const tryNext = () => {
      if (i >= cdns.length) {
        cb(false);
        return;
      }
      const s = document.createElement('script');
      s.src = cdns[i++];
      s.async = true;
      s.onload = () => cb(Boolean(window.Peer));
      s.onerror = tryNext;
      document.head.appendChild(s);
    };
    tryNext();
  }

  init() {
    const params = new URLSearchParams(window.location.search);
    const joinRoom = params.get('u') || params.get('room');

    if (joinRoom) {
      this.isHost = false;
      this.roomId = joinRoom.trim().toUpperCase();
      this.pendingJoinRoom = this.roomId;
      // Immediately populate UI room code without waiting for network
      this.updateStatus(`Joining Room (${this.roomId})...`);
    } else {
      this.isHost = true;
      // Immediately populate Room Code in UI on page load!
      this.updateStatus(`Room Created (${this.roomId}) — Connecting P2P...`);
    }
    this.initBroadcastChannel();

    // Load PeerJS asynchronously so UI & Start Game never block
    this.loadPeerLibrary((ok) => {
      if (!ok || typeof Peer === 'undefined') {
        this.updateStatus(`Room ${this.roomId} Ready (Local / Same-Browser / Direct LAN P2P)`);
        return;
      }

      const brokerId = joinRoom ? undefined : this.toPeerBrokerId(this.roomId);
      try {
        this.peer = new Peer(brokerId, {
          debug: 0,
          config: {
            iceServers: [
              { urls: 'stun:stun.l.google.com:19302' },
              { urls: 'stun:stun1.l.google.com:19302' }
            ]
          }
        });
      } catch (_) {
        this.updateStatus(`Room ${this.roomId} Ready (Local / Same-Browser / Direct LAN P2P)`);
        return;
      }

      this.peer.on('open', (id) => {
        if (this.onPeerOpen) this.onPeerOpen(id);
        if (!this.pendingJoinRoom) {
          this.isHost = true;
          this.initBroadcastChannel();
          this.updateStatus(`Room Ready (${this.roomId}) — Share Invite Link`);
        } else {
          const target = this.pendingJoinRoom;
          this.pendingJoinRoom = null;
          this.connectToHost(target);
        }
      });

      this.peer.on('connection', (conn) => this.setupConnection(conn));

      this.peer.on('disconnected', () => {
        if (this.peer && !this.peer.destroyed) {
          try { this.peer.reconnect(); } catch (_) {}
        }
      });

      this.peer.on('error', (err) => {
        if (err.type === 'unavailable-id' && this.isHost) {
          this.roomId = this.generateCode();
          this.initBroadcastChannel();
        }
        this.updateStatus(`Room ${this.roomId} Ready (Broker ${err.type} — Direct LAN P2P available)`);
      });
    });
  }

  resetToHost() {
    if (this.hostConn) {
      try { this.hostConn.close(); } catch (_) {}
      this.hostConn = null;
    }
    this.pendingJoinRoom = null;
    this.isHost = true;
    this.roomId = this.generateCode();
    this.initBroadcastChannel();
    this.updateStatus(`Hosting Room (${this.roomId})`);
  }

  connectToHost(targetRoomId) {
    this.isHost = false;
    this.roomId = targetRoomId.trim().toUpperCase();
    this.initBroadcastChannel();

    if (!this.peer || !this.peer.open) {
      this.pendingJoinRoom = this.roomId;
      this.updateStatus(`Connecting to ${this.roomId}...`);
      return;
    }

    this.updateStatus(`Connecting to ${this.roomId}...`);
    const conn = this.peer.connect(this.toPeerBrokerId(this.roomId), { reliable: true });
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
        this.isHost ? `Connected Peers: ${this.connections.size}` : `Connected to Room (${this.roomId})`
      );
      if (this.onPeerConnected) this.onPeerConnected(conn.peer);
    });

    conn.on('data', (data) => {
      if (this.isReservedId(conn.peer)) return;
      this.handleMessage(data, conn.peer);
    });

    conn.on('close', () => {
      this.connections.delete(conn.peer);
      this.updateStatus(`Peers active: ${this.connections.size}`);
    });
  }

  // Zero-Broker Direct WebRTC Offer/Answer (works on any Wi-Fi/LAN or internet even if PeerJS broker is blocked)
  async createManualOffer() {
    this.isHost = true;
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    this.manualPC = pc;
    const dc = pc.createDataChannel('giddpoly');
    const peerId = 'rtc-' + Math.random().toString(36).slice(2, 9);
    this.bindManualChannel(dc, peerId, true);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await this.waitForIceComplete(pc);
    return btoa(JSON.stringify(pc.localDescription));
  }

  async acceptManualOffer(offerB64) {
    this.isHost = false;
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    this.manualPC = pc;
    pc.ondatachannel = (ev) => {
      this.bindManualChannel(ev.channel, this.tabClientId, false);
    };
    const desc = JSON.parse(atob(offerB64.trim()));
    await pc.setRemoteDescription(desc);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await this.waitForIceComplete(pc);
    return btoa(JSON.stringify(pc.localDescription));
  }

  async completeManualAnswer(answerB64) {
    if (!this.manualPC) return;
    const desc = JSON.parse(atob(answerB64.trim()));
    await this.manualPC.setRemoteDescription(desc);
  }

  waitForIceComplete(pc) {
    return new Promise((resolve) => {
      if (pc.iceGatheringState === 'complete') {
        resolve();
        return;
      }
      const check = () => {
        if (pc.iceGatheringState === 'complete') {
          pc.removeEventListener('icegatheringstatechange', check);
          resolve();
        }
      };
      pc.addEventListener('icegatheringstatechange', check);
      setTimeout(resolve, 2500);
    });
  }

  bindManualChannel(dc, peerId, asHost) {
    const wrapper = {
      open: false,
      send: (obj) => { if (dc.readyState === 'open') dc.send(JSON.stringify(obj)); },
      close: () => dc.close()
    };
    dc.onopen = () => {
      wrapper.open = true;
      if (asHost) {
        this.connections.set(peerId, wrapper);
        this.updateStatus(`Direct P2P Connected (${this.connections.size})`);
        if (this.onPeerConnected) this.onPeerConnected(peerId);
      } else {
        this.hostConn = wrapper;
        this.updateStatus('Direct P2P Connected to Host!');
        if (this.onPeerConnected) this.onPeerConnected('host');
      }
    };
    dc.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        this.handleMessage(msg, asHost ? peerId : 'host');
      } catch (_) {}
    };
    dc.onclose = () => {
      wrapper.open = false;
      this.connections.delete(peerId);
    };
  }

  handleMessage(msg, senderId) {
    if (!msg || typeof msg !== 'object' || !msg.type) return;
    if (msg.type === 'STATE_SYNC' && !this.isHost) {
      if (this.onStateReceived) this.onStateReceived(msg.payload);
    } else if (msg.type === 'CLIENT_ACTION' && this.isHost) {
      if (!senderId) return;
      if (this.onActionReceived) this.onActionReceived(msg.payload, senderId);
    }
  }

  broadcast(data, excludePeer = null) {
    this.connections.forEach((conn, peerId) => {
      if (peerId !== excludePeer && conn.open) conn.send(data);
    });
    if (this.bc) this.bc.postMessage(data);
  }

  syncState(stateSnapshot) {
    if (!this.isHost) return;
    this.broadcast({ type: 'STATE_SYNC', payload: stateSnapshot });
  }

  sendAction(actionObj) {
    if (this.isHost) {
      if (this.onActionReceived) this.onActionReceived(actionObj, window.LOCAL_HOST_SENDER);
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({ type: 'CLIENT_ACTION', payload: actionObj });
    } else if (this.bc) {
      const senderId = this.getClientSenderId();
      this.bc.postMessage({ type: 'CLIENT_ACTION', payload: actionObj, senderId });
    }
  }

  updateStatus(txt) {
    if (this.onStatusChange) this.onStatusChange(txt);
  }
}

window.net = new NetworkManager();
