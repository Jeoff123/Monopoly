// Serverless Multiplayer Engine for GitHub Pages:
// 1. PeerJS WebRTC P2P for devices across the same Wi-Fi/LAN or Internet
// 2. BroadcastChannel for instant multi-tab play on the same computer
class NetworkManager {
  constructor() {
    this.peer = null;
    this.roomId = 'GIDD-' + Math.floor(1000 + Math.random() * 9000);
    this.isHost = true;
    this.connections = new Map(); // peerId -> DataConnection
    this.hostConn = null;
    this.bc = null;
    this.onStateReceived = null;
    this.onActionReceived = null;
    this.onChatReceived = null;
    this.onPeerConnected = null;
    this.onStatusChange = null;
  }

  init() {
    const params = new URLSearchParams(window.location.search);
    const joinRoom = params.get('room');

    // BroadcastChannel for same-browser multi-tab testing/playing
    if ('BroadcastChannel' in window) {
      this.bc = new BroadcastChannel('gidd_poly_sync');
      this.bc.onmessage = (ev) => this.handleMessage(ev.data, 'local-tab');
    }

    if (typeof Peer === 'undefined') {
      this.updateStatus('PeerJS offline — Local / Multi-Tab mode ready');
      return;
    }

    const desiredId = joinRoom ? undefined : this.roomId;
    this.peer = new Peer(desiredId, { debug: 1 });

    this.peer.on('open', (id) => {
      if (!joinRoom) {
        this.roomId = id;
        this.isHost = true;
        this.updateStatus(`Room Ready (${id}) — Share link to connect`);
      } else {
        this.connectToHost(joinRoom);
      }
    });

    this.peer.on('connection', (conn) => {
      this.setupConnection(conn);
    });

    this.peer.on('error', (err) => {
      this.updateStatus(`P2P Notice: ${err.type} (Local & Multi-tab active)`);
    });
  }

  connectToHost(targetRoomId) {
    if (!this.peer) return;
    this.isHost = false;
    this.roomId = targetRoomId;
    this.updateStatus(`Connecting to ${targetRoomId}...`);
    const conn = this.peer.connect(targetRoomId, { reliable: true });
    this.hostConn = conn;
    this.setupConnection(conn);
  }

  setupConnection(conn) {
    conn.on('open', () => {
      this.connections.set(conn.peer, conn);
      this.updateStatus(
        this.isHost
          ? `Connected Peers: ${this.connections.size}`
          : `Connected to Host (${this.roomId})`
      );
      if (this.onPeerConnected) this.onPeerConnected(conn.peer);
    });

    conn.on('data', (data) => {
      this.handleMessage(data, conn.peer);
    });

    conn.on('close', () => {
      this.connections.delete(conn.peer);
      this.updateStatus(`Peer disconnected (${this.connections.size} active)`);
    });
  }

  handleMessage(msg, senderId) {
    if (!msg || !msg.type) return;
    if (msg.type === 'STATE_SYNC' && !this.isHost) {
      if (this.onStateReceived) this.onStateReceived(msg.payload);
    } else if (msg.type === 'CLIENT_ACTION' && this.isHost) {
      if (this.onActionReceived) this.onActionReceived(msg.payload, senderId);
    } else if (msg.type === 'CHAT_MSG') {
      if (this.onChatReceived) this.onChatReceived(msg.payload);
      if (this.isHost) this.broadcast(msg, senderId);
    }
  }

  broadcast(data, excludePeer = null) {
    this.connections.forEach((conn, peerId) => {
      if (peerId !== excludePeer && conn.open) {
        conn.send(data);
      }
    });
    if (this.bc) {
      this.bc.postMessage(data);
    }
  }

  syncState(stateSnapshot) {
    if (!this.isHost) return;
    this.broadcast({ type: 'STATE_SYNC', payload: stateSnapshot });
  }

  sendAction(actionObj) {
    if (this.isHost) {
      if (this.onActionReceived) this.onActionReceived(actionObj, 'host');
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({ type: 'CLIENT_ACTION', payload: actionObj });
    } else if (this.bc) {
      this.bc.postMessage({ type: 'CLIENT_ACTION', payload: actionObj });
    }
  }

  sendChat(chatObj) {
    if (this.onChatReceived) this.onChatReceived(chatObj);
    this.broadcast({ type: 'CHAT_MSG', payload: chatObj });
  }

  updateStatus(txt) {
    if (this.onStatusChange) this.onStatusChange(txt);
  }
}

window.net = new NetworkManager();
