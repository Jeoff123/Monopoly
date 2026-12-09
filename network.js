// Private unforgeable local host sender marker (cannot be sent over WebRTC JSON)
window.LOCAL_HOST_SENDER = Symbol('LOCAL_HOST_SENDER');

class NetworkManager {
  constructor() {
    this.peer = null;
    this.roomId = this.generateCode();
    this.isHost = true;
    this.connections = new Map();
    this.hostConn = null;
    this.bc = null;
    this.onStateReceived = null;
    this.onActionReceived = null;
    this.onPeerConnected = null;
    this.onStatusChange = null;
  }

  generateCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  isReservedId(id) {
    if (typeof id !== 'string') return true;
    return id === 'host' || id.startsWith('local-') || id.startsWith('bot-');
  }

  initBroadcastChannel() {
    if (!('BroadcastChannel' in window)) return;
    if (this.bc) {
      this.bc.close();
      this.bc = null;
    }
    // Room-scoped BroadcastChannel prevents cross-contamination between separate rooms in open tabs
    this.bc = new BroadcastChannel(`gidd_io_sync_${this.roomId}`);
    this.bc.onmessage = (ev) => {
      const data = ev.data;
      if (!data || typeof data !== 'object') return;
      const tabSender = typeof data.senderId === 'string' && !this.isReservedId(data.senderId)
        ? data.senderId
        : null;
      this.handleMessage(data, tabSender);
    };
  }

  init() {
    const params = new URLSearchParams(window.location.search);
    const joinRoom = params.get('u') || params.get('room');

    if (joinRoom) {
      this.isHost = false;
      this.roomId = joinRoom.trim().toUpperCase();
    }
    this.initBroadcastChannel();

    if (typeof Peer === 'undefined') {
      this.updateStatus('Offline / Local & Multi-Tab mode ready');
      return;
    }

    const desiredId = joinRoom ? undefined : this.roomId;
    this.peer = new Peer(desiredId, { debug: 1 });

    this.peer.on('open', (id) => {
      if (!joinRoom) {
        this.roomId = id;
        this.isHost = true;
        this.initBroadcastChannel();
        this.updateStatus(`Room Ready (${id}) — Share link to play online`);
      } else {
        this.connectToHost(joinRoom);
      }
    });

    this.peer.on('connection', (conn) => this.setupConnection(conn));
    this.peer.on('error', (err) => {
      this.updateStatus(`P2P Notice: ${err.type} (Local & Multi-Tab ready)`);
    });
  }

  connectToHost(targetRoomId) {
    this.isHost = false;
    this.roomId = targetRoomId.trim().toUpperCase();
    this.initBroadcastChannel();
    if (!this.peer) return;
    this.updateStatus(`Connecting to ${this.roomId}...`);
    const conn = this.peer.connect(this.roomId, { reliable: true });
    this.hostConn = conn;
    this.setupConnection(conn);
  }

  setupConnection(conn) {
    // Reject any remote peer attempting to spoof reserved host/local/bot IDs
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
      // Pass private unforgeable Symbol for local host actions
      if (this.onActionReceived) this.onActionReceived(actionObj, window.LOCAL_HOST_SENDER);
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({ type: 'CLIENT_ACTION', payload: actionObj });
    } else if (this.bc) {
      const localTabSender = actionObj?.playerId;
      if (typeof localTabSender === 'string' && !this.isReservedId(localTabSender)) {
        this.bc.postMessage({ type: 'CLIENT_ACTION', payload: actionObj, senderId: localTabSender });
      }
    }
  }

  updateStatus(txt) {
    if (this.onStatusChange) this.onStatusChange(txt);
  }
}

window.net = new NetworkManager();
