// Server-Authoritative Monopoly 3D Client
// All game rules, dice rolls, cards, auctions, trades, and AI bots execute on the server.
// This client renders the 3D WebGL board, animates dice/pawn steps smoothly, and dispatches actions.
class MonopolyGame {
  constructor() {
    this.renderer3d = new window.BoardRenderer3D(document.getElementById('canvas-container'));
    this.localPeerId = 'p-local';
    this.selectedRing = 0;
    this.clientAuctionTicker = null;
    this._animatingRoll = false;
    this._displayPosOverrides = new Map();
    this._stepAnimTimer = null;

    this.ownAuctionDraft = {
      selectedTileIds: [],
      resetTime: 6,
      startPrice: 0
    };

    this.tradeDraft = {
      mode: 'create',
      tradeId: null,
      leftId: null,
      rightId: null,
      leftCash: 0,
      rightCash: 0,
      leftPardons: 0,
      rightPardons: 0,
      leftProps: new Set(),
      rightProps: new Set()
    };

    this.state = {
      serverAuthoritative: true,
      started: false,
      gameOver: false,
      endedByHost: false,
      winnerName: null,
      creatorToken: null,
      players: [
        {
          id: 'p-local',
          name: 'Player 1',
          color: '#22c55e',
          cash: 1500,
          pos: 0,
          inJail: false,
          jailTurns: 0,
          pardonCards: 0,
          bankrupt: false,
          isBot: false,
          level: 0,
          owedTo: null
        }
      ],
      properties: {},
      turnIndex: 0,
      isMoving: false,
      hasRolled: false,
      doublesCount: 0,
      lastDice: [4, 5],
      rollEventId: 0,
      rollEvent: null,
      cardEvent: null,
      fxEvent: null,
      bailoutPool: 75,
      pendingBuyTile: null,
      auction: null,
      auctionQueue: [],
      trades: [],
      history: [],
      stats: {
        turnsPlayed: 0,
        rentCollected: {},
        highestRent: null,
        propertiesBought: {}
      }
    };

    this.bindUI();
    this.setupNetwork();
    this.renderLobby();
    this.renderAll();
  }

  get mySessionToken() {
    return window.net?.sessionToken || null;
  }

  isRoomCreator() {
    const tok = this.mySessionToken;
    if (!window.net?.serverAvailable) return true;
    if (!tok) return false;
    if (this.state.creatorToken && this.state.creatorToken === tok) return true;
    if (this.state.players.some((p) => p.isCreator && p.sessionToken === tok)) return true;
    // If no creator is currently seated or creatorToken is unset, allow the first seated human to act as creator
    const hasSeatedCreator = this.state.players.some(
      (p) => !p.isBot && (p.isCreator || (this.state.creatorToken && p.sessionToken === this.state.creatorToken))
    );
    if (!hasSeatedCreator) {
      const firstHuman = this.state.players.find((p) => !p.isBot);
      if (firstHuman && firstHuman.sessionToken === tok) return true;
    }
    return false;
  }

  esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  sanitizeName(raw, fallback = 'Player') {
    const cleaned = String(raw ?? '')
      .replace(/[\u0000-\u001F\u007F<>]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 16);
    return cleaned || fallback;
  }

  fmtCash(num) {
    const n = Math.round(Number(num) || 0);
    const sign = n < 0 ? '-' : '';
    return `${sign}$ ${Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
  }

  formatPropBadge(tile) {
    if (!tile) return '';
    const c = tile.color || '#94a3b8';
    return `<span style="color:${c};font-weight:700;">■ ${this.esc(tile.name)}</span>`;
  }

  getAvailableRingColor(preferredIdx = 0, excludePlayerId = null) {
    const used = new Set(
      (this.state.players || [])
        .filter((p) => p.id !== excludePlayerId)
        .map((p) => String(p.color || '').toLowerCase())
    );
    const total = window.RING_COLORS.length;
    for (let offset = 0; offset < total; offset++) {
      const candidate = window.RING_COLORS[(preferredIdx + offset) % total];
      if (!used.has(candidate.toLowerCase())) return candidate;
    }
    return window.RING_COLORS[preferredIdx % total];
  }

  ensureUniquePlayerColors() {
    const seen = new Set();
    (this.state.players || []).forEach((p, idx) => {
      const lower = String(p.color || '').toLowerCase();
      if (!lower || seen.has(lower)) {
        const nextCol = this.getAvailableRingColor(idx, p.id);
        p.color = nextCol;
        seen.add(nextCol.toLowerCase());
      } else {
        seen.add(lower);
      }
    });
  }

  isCameraFollowEnabled() {
    if (typeof this.cameraFollowEnabled === 'boolean') return this.cameraFollowEnabled;
    try {
      const saved = localStorage.getItem('monopoly_cam_follow');
      this.cameraFollowEnabled = saved === null ? true : saved === '1';
    } catch (_) {
      this.cameraFollowEnabled = true;
    }
    return this.cameraFollowEnabled;
  }

  setCameraFollowEnabled(enabled) {
    this.cameraFollowEnabled = Boolean(enabled);
    try {
      localStorage.setItem('monopoly_cam_follow', this.cameraFollowEnabled ? '1' : '0');
    } catch (_) {}
    const btn = document.getElementById('btn-cam-follow');
    const lbl = document.getElementById('lbl-cam-follow');
    if (lbl) lbl.textContent = this.cameraFollowEnabled ? 'Follow: ON' : 'Follow: OFF';
    if (btn) btn.classList.toggle('mode-active', this.cameraFollowEnabled);
    if (!this.cameraFollowEnabled) {
      this.renderer3d?.stopFollowPawn?.(0);
    }
  }

  shouldFollowPawn(playerId) {
    if (!playerId || !this.isCameraFollowEnabled()) return false;
    const ctrl = this.getControlledPlayer();
    return Boolean(ctrl && ctrl.id === playerId);
  }

  getActivePlayer() {
    return this.state.players[this.state.turnIndex] || this.state.players[0] || null;
  }

  getControlledPlayer() {
    const tok = this.mySessionToken;
    const active = this.getActivePlayer();

    if (
      active &&
      !active.isBot &&
      String(active.id).startsWith('local-') &&
      (!active.controllerToken || active.controllerToken === tok)
    ) {
      return active;
    }

    if (tok) {
      const myPlayer = this.state.players.find((p) => !p.isBot && p.sessionToken === tok);
      if (myPlayer) {
        this.localPeerId = myPlayer.id;
        return myPlayer;
      }
    }

    return this.state.players.find((p) => p.id === this.localPeerId) || active;
  }

  setupNetwork() {
    window.net.onStatusChange = (txt) => {
      const stEl = document.getElementById('peer-status-text');
      const roomInp = document.getElementById('host-room-id');
      const hudRoom = document.getElementById('hud-room-code');
      if (stEl) stEl.textContent = txt;
      if (roomInp) roomInp.value = window.net.roomId;
      if (hudRoom) hudRoom.textContent = window.net.roomId;
    };

    window.net.onStateReceived = (newState) => {
      this.applyIncomingServerState(newState);
    };

    let savedName = 'Player 1';
    try {
      const stored = localStorage.getItem('monopoly_player_name');
      const nameInput = document.getElementById('input-player-name');
      if (stored) {
        savedName = this.sanitizeName(stored, 'Player 1');
        if (nameInput && !nameInput.value) nameInput.value = savedName;
      }
    } catch (_) {}

    const params = new URLSearchParams(window.location.search);
    const urlRoom = params.get('u') || params.get('room');
    if (urlRoom) {
      document.getElementById('modal-lobby')?.classList.add('hidden');
    }

    window.net.init().then(async () => {
      document.getElementById('host-room-id').value = window.net.roomId;
      document.getElementById('hud-room-code').textContent = window.net.roomId;

      if (!window.net.serverAvailable) {
        this.initOfflineFallbackState(savedName);
        this.renderLobby();
        this.renderAll();
        return;
      }

      if (urlRoom) {
        const cleanUrlRoom = urlRoom.trim().toUpperCase();
        window.net.roomId = cleanUrlRoom;
        window.net.sessionToken = window.net.loadOrCreateSessionToken(cleanUrlRoom);
        window.net.saveActiveRoomCode(cleanUrlRoom);
        document.getElementById('host-room-id').value = cleanUrlRoom;
        document.getElementById('hud-room-code').textContent = cleanUrlRoom;

        const srv = await window.net.resumeFromServer({
          roomId: cleanUrlRoom,
          sessionToken: this.mySessionToken,
          playerName: savedName
        });
        if (srv?.room?.state) {
          this.applyIncomingServerState(srv.room.state, { isInitialSync: true });
        }
        const joinRes = await window.net.connectToRoom(cleanUrlRoom, {
          playerName: savedName,
          ringIndex: this.selectedRing
        });
        if (joinRes?.room?.state) {
          this.applyIncomingServerState(joinRes.room.state, { isInitialSync: true });
        }
      } else {
        const existingSrv = await window.net.resumeFromServer({
          roomId: window.net.roomId,
          sessionToken: this.mySessionToken,
          playerName: savedName
        });
        if (existingSrv?.room?.state && !existingSrv.room.state.gameOver) {
          this.applyIncomingServerState(existingSrv.room.state, { isInitialSync: true });
          if (!existingSrv.canResume && !existingSrv.room.state.started) {
            await window.net.sendAction({
              type: 'JOIN_PLAYER',
              name: savedName,
              ringIndex: this.selectedRing,
              sessionToken: this.mySessionToken
            });
          }
        } else {
          const created = await window.net.createOrJoinRoom({
            creatorName: savedName,
            ringIndex: this.selectedRing,
            forceNewGame: Boolean(existingSrv?.room?.state?.gameOver)
          });
          if (!created) {
            window.net.serverAvailable = false;
            window.net.isHost = true;
            this.initOfflineFallbackState(savedName);
            this.renderLobby();
            this.renderAll();
          }
        }
      }
    });
  }

  applyIncomingServerState(newState, { isInitialSync = false } = {}) {
    if (!newState || typeof newState !== 'object') return;
    this.state = newState;
    this.ensureUniquePlayerColors();

    const myPlayer = this.state.players.find((p) => !p.isBot && p.sessionToken === this.mySessionToken);
    if (myPlayer) {
      this._wasSeatedInRoom = true;
      this.localPeerId = myPlayer.id;
    } else if (!isInitialSync && this._wasSeatedInRoom && this.mySessionToken) {
      this._wasSeatedInRoom = false;
      window.net.clearActiveRoomCode();
      window.location.href = `${window.location.origin}${window.location.pathname}`;
      return;
    }

    if (this.state.started) {
      document.getElementById('modal-lobby')?.classList.add('hidden');
    }
    if (this.state.gameOver) {
      window.net.clearActiveRoomCode();
      window.net.scheduleServerRoomCleanup(window.net.roomId);
    }

    if (this.state.rollEventId && this.state.rollEventId !== this._lastSeenRollEventId) {
      this._lastSeenRollEventId = this.state.rollEventId;
      const rev = this.state.rollEvent;
      if (!isInitialSync && rev) {
        const [d1, d2] = rev.dice || this.state.lastDice || [1, 1];
        window.sfx.diceRoll();
        this.renderer3d.rollDiceVisual(d1, d2);
        this.animateServerPawnPath(rev);
      }
    }

    if (this.state.cardEvent && this.state.cardEvent.id !== this._lastSeenCardEventId) {
      this._lastSeenCardEventId = this.state.cardEvent.id;
      if (!isInitialSync) {
        const delayMs = this._animatingRoll ? 650 : 0;
        setTimeout(() => {
          this.presentCardFlip(
            this.state.cardEvent.deckType,
            { title: this.state.cardEvent.title, text: this.state.cardEvent.text },
            this.state.cardEvent.targetPlayerId || null
          );
        }, delayMs);
      }
    }

    if (this.state.fxEvent && this.state.fxEvent.id !== this._lastSeenFxEventId) {
      this._lastSeenFxEventId = this.state.fxEvent.id;
      if (!isInitialSync) {
        const { tileIndex, glowColor, cashDelta } = this.state.fxEvent;
        if (glowColor) this.renderer3d.highlightLandingTile(tileIndex, glowColor);
        if (cashDelta) {
          window.sfx.cash();
          this.renderer3d.spawnFloatingCash(tileIndex, cashDelta);
        }
      }
    }

    this.ensureClientAuctionTicker();

    if (this.tradeDraft.mode === 'review') {
      const liveTrade = this.state.trades.find((t) => t.id === this.tradeDraft.tradeId);
      if (!liveTrade) {
        document.getElementById('modal-trade')?.classList.add('hidden');
      } else if (!document.getElementById('modal-trade')?.classList.contains('hidden')) {
        this.openReviewTradeModal(liveTrade);
      }
    }

    this.renderLobby();
    this.renderAll();
  }

  animateServerPawnPath(rev) {
    if (!rev || !rev.playerId || !rev.steps || rev.steps <= 0) return;
    if (this._stepAnimTimer) {
      clearInterval(this._stepAnimTimer);
      this._stepAnimTimer = null;
    }

    const totalTiles = window.BOARD_TILES.length;
    let curPos = Number(rev.fromPos) || 0;
    let remaining = Number(rev.steps) || 0;
    this._animatingRoll = true;
    this._displayPosOverrides.set(rev.playerId, curPos);
    this.renderAll();

    setTimeout(() => {
      if (this.shouldFollowPawn(rev.playerId)) {
        this.renderer3d.startFollowPawn(rev.playerId);
      }
      this._stepAnimTimer = setInterval(() => {
        if (remaining <= 0) {
          clearInterval(this._stepAnimTimer);
          this._stepAnimTimer = null;
          this._animatingRoll = false;
          this._displayPosOverrides.delete(rev.playerId);
          if (this.shouldFollowPawn(rev.playerId)) {
            this.renderer3d.stopFollowPawn(750);
          }
          this.renderAll();
          return;
        }
        remaining -= 1;
        curPos = (curPos + 1) % totalTiles;
        this._displayPosOverrides.set(rev.playerId, curPos);
        window.sfx.step();
        this.syncTokensWithOverrides();
      }, 330);
    }, 500);
  }

  syncTokensWithOverrides() {
    const displayPlayers = this.state.players.map((p) =>
      this._displayPosOverrides.has(p.id)
        ? { ...p, pos: this._displayPosOverrides.get(p.id) }
        : p
    );
    this.renderer3d.syncTokens(displayPlayers);
  }

  async startGame() {
    if (!this.isRoomCreator()) return;
    const fastMode = Boolean(document.getElementById('opt-fast-mode')?.checked);
    const startBtn = document.getElementById('btn-start-game');
    if (startBtn) {
      startBtn.disabled = true;
      startBtn.textContent = 'Starting...';
    }
    window.net.purgeStaleServerRooms();
    const res = await window.net.sendAction({
      type: 'START_GAME',
      fastMode,
      sessionToken: this.mySessionToken
    });
    if (res?.room?.state?.started) {
      document.getElementById('modal-lobby')?.classList.add('hidden');
      this.applyIncomingServerState(res.room.state, { isInitialSync: false });
    } else if (!window.net.serverAvailable) {
      document.getElementById('modal-lobby')?.classList.add('hidden');
    } else {
      if (startBtn) {
        startBtn.disabled = false;
        startBtn.textContent = 'Start Game';
      }
      const errTxt = res?.error || 'Could not start game on server — check Supabase connection';
      window.net.updateStatus(`Server Room (${window.net.roomId}) — ${errTxt}`);
    }
  }

  addBotPlayer(customName = null) {
    if (!this.isRoomCreator()) return;
    window.net.sendAction({ type: 'ADD_BOT', name: customName });
  }

  addLocalHuman() {
    if (!this.isRoomCreator()) return;
    const inputEl = document.getElementById('local-human-name');
    const name = this.sanitizeName(inputEl?.value, `Player ${this.state.players.length + 1}`);
    if (inputEl) inputEl.value = '';
    window.net.sendAction({ type: 'ADD_LOCAL_HUMAN', name });
  }

  removePlayerByHost(targetPlayerId) {
    if (!this.isRoomCreator() || !targetPlayerId) return;
    window.net.sendAction({
      type: 'KICK_PLAYER',
      targetPlayerId,
      sessionToken: this.mySessionToken || null
    });
  }

  updateLocalProfile() {
    const name = this.sanitizeName(document.getElementById('input-player-name')?.value, 'Player 1');
    try { localStorage.setItem('monopoly_player_name', name); } catch (_) {}
    const me = this.getControlledPlayer();
    if (me && !this.state.started) {
      me.name = name;
      me.color = this.getAvailableRingColor(this.selectedRing, me.id);
      this.renderLobby();
      this.renderPlayersHUD();
    }
    window.net.sendAction({
      type: 'UPDATE_PROFILE',
      playerId: me?.id || this.localPeerId,
      name,
      ringIndex: this.selectedRing
    });
  }

  calculateRent(tile, propState) {
    if (!propState || propState.mortgaged) return 0;
    const owner = this.state?.players?.find((p) => p.id === propState.ownerId);
    if (owner && owner.inJail) return 0;
    if (tile.type === 'railroad') {
      const count = window.BOARD_TILES.filter(
        (t) => t.type === 'railroad' && this.state.properties[t.id]?.ownerId === propState.ownerId
      ).length;
      return tile.rent[Math.min(count - 1, 3)] || 25;
    }
    if (tile.type === 'utility') {
      const diceSum = (this.state.lastDice?.[0] || 1) + (this.state.lastDice?.[1] || 1);
      const count = window.BOARD_TILES.filter(
        (t) => t.type === 'utility' && this.state.properties[t.id]?.ownerId === propState.ownerId
      ).length;
      return diceSum * (count >= 2 ? 10 : 4);
    }
    if (propState.houses > 0) return tile.rent[propState.houses];
    const isFullUndevelopedSet = Boolean(tile.group) && this.playerOwnsGroup(propState.ownerId, tile.group);
    return isFullUndevelopedSet ? tile.rent[0] * 2 : tile.rent[0];
  }

  playerOwnsGroup(playerId, groupName) {
    if (!groupName) return false;
    const groupTiles = window.BOARD_TILES.filter((t) => t.group === groupName);
    return groupTiles.every((t) => this.state.properties[t.id]?.ownerId === playerId);
  }

  getGroupTiles(groupName) {
    if (!groupName) return [];
    return window.BOARD_TILES.filter((t) => t.group === groupName);
  }

  getBankBuildingSupply() {
    let usedHouses = 0;
    let usedHotels = 0;
    Object.values(this.state.properties || {}).forEach((p) => {
      if (p.houses === 5) usedHotels += 1;
      else if (p.houses > 0) usedHouses += p.houses;
    });
    return {
      housesLeft: Math.max(0, 32 - usedHouses),
      hotelsLeft: Math.max(0, 12 - usedHotels)
    };
  }

  canTransferOrAuctionTile(playerId, tileId) {
    const tile = window.BOARD_TILES[tileId];
    const prop = this.state.properties[tileId];
    if (!tile || !prop || prop.ownerId !== playerId || prop.houses > 0) return false;
    if (tile.group) {
      const groupTiles = this.getGroupTiles(tile.group);
      if (groupTiles.some((gt) => (this.state.properties[gt.id]?.houses || 0) > 0)) return false;
    }
    return true;
  }

  canBuildOnTile(playerId, tileId) {
    const active = this.getActivePlayer();
    const player = this.state.players.find((p) => p.id === playerId);
    const tile = window.BOARD_TILES[tileId];
    const prop = this.state.properties[tileId];
    if (!this.state.started || this.state.gameOver || !active || active.id !== playerId || this._animatingRoll || this.state.auction) {
      return { ok: false, reason: 'Your turn only' };
    }
    if (!player || !tile || !prop || prop.ownerId !== playerId || !tile.houseCost) {
      return { ok: false, reason: 'Cannot build' };
    }
    if (!this.playerOwnsGroup(playerId, tile.group)) {
      return { ok: false, reason: 'Need full color set' };
    }
    const groupTiles = this.getGroupTiles(tile.group);
    if (groupTiles.some((gt) => this.state.properties[gt.id]?.mortgaged)) {
      return { ok: false, reason: 'Unmortgage set first' };
    }
    if (prop.houses >= 5) return { ok: false, reason: 'Max hotel built' };
    const minLevel = Math.min(...groupTiles.map((gt) => this.state.properties[gt.id]?.houses || 0));
    if (prop.houses > minLevel) return { ok: false, reason: 'Build evenly across set' };
    const supply = this.getBankBuildingSupply();
    if (prop.houses < 4 && supply.housesLeft <= 0) return { ok: false, reason: '0 bank houses left' };
    if (prop.houses === 4 && supply.hotelsLeft <= 0) return { ok: false, reason: '0 bank hotels left' };
    if (player.cash < tile.houseCost) return { ok: false, reason: `Need $${tile.houseCost}` };
    return { ok: true, reason: '' };
  }

  canSellOnTile(playerId, tileId) {
    const active = this.getActivePlayer();
    const player = this.state.players.find((p) => p.id === playerId);
    const tile = window.BOARD_TILES[tileId];
    const prop = this.state.properties[tileId];
    const isTurnOrDebt = (active && active.id === playerId) || (player && player.cash < 0);
    if (!this.state.started || this.state.gameOver || !isTurnOrDebt || this._animatingRoll || this.state.auction) {
      return { ok: false, reason: 'Your turn or in debt only' };
    }
    if (!player || !tile || !prop || prop.ownerId !== playerId || prop.houses <= 0) {
      return { ok: false, reason: 'No buildings' };
    }
    const groupTiles = this.getGroupTiles(tile.group);
    const maxLevel = Math.max(...groupTiles.map((gt) => this.state.properties[gt.id]?.houses || 0));
    if (prop.houses < maxLevel) return { ok: false, reason: 'Sell evenly across set' };
    if (prop.houses === 5 && this.getBankBuildingSupply().housesLeft < 4) {
      return { ok: false, reason: 'Need 4 bank houses to split hotel' };
    }
    return { ok: true, reason: '' };
  }

  canMortgageTile(playerId, tileId) {
    const active = this.getActivePlayer();
    const player = this.state.players.find((p) => p.id === playerId);
    const tile = window.BOARD_TILES[tileId];
    const prop = this.state.properties[tileId];
    const isTurn = active && active.id === playerId;
    const inDebt = player && player.cash < 0;
    if (!this.state.started || this.state.gameOver || !player || !tile || !prop || prop.ownerId !== playerId || this._animatingRoll || this.state.auction) {
      return { ok: false, reason: !player || !prop || prop.ownerId !== playerId ? 'Not owner' : 'Your turn only' };
    }
    if (!prop.mortgaged) {
      if (!isTurn && !inDebt) return { ok: false, reason: 'Your turn or below $0 only' };
      if (tile.group) {
        const groupTiles = getGroupTiles(tile.group);
        if (groupTiles.some((gt) => (this.state.properties[gt.id]?.houses || 0) > 0)) {
          return { ok: false, reason: 'Sell all buildings in set first' };
        }
      } else if (prop.houses > 0) {
        return { ok: false, reason: 'Sell buildings first' };
      }
      return { ok: true, reason: '' };
    } else {
      if (!isTurn) return { ok: false, reason: 'Your turn only' };
      const unmortgageCost = Math.floor(Math.floor(tile.price * 0.5) * 1.1);
      if (player.cash < unmortgageCost) return { ok: false, reason: `Need $${unmortgageCost}` };
      return { ok: true, reason: '' };
    }
  }

  getBankSellValue(tile, prop) {
    if (!tile || !prop) return 0;
    const mortgageAmt = Math.floor((tile.price || 0) * 0.5);
    return prop.mortgaged ? Math.floor(mortgageAmt * 0.5) : mortgageAmt;
  }

  canSellPropertyToBank(playerId, tileId) {
    const player = this.state.players.find((p) => p.id === playerId && !p.bankrupt);
    const tile = window.BOARD_TILES[tileId];
    const prop = this.state.properties[tileId];
    if (!this.state.started || this.state.gameOver || !player || !tile || !prop || prop.ownerId !== playerId || this._animatingRoll || this.state.auction) {
      return { ok: false, reason: 'Cannot sell now' };
    }
    if ((prop.houses || 0) > 0) return { ok: false, reason: 'Sell buildings first' };
    if (tile.group) {
      const groupTiles = this.getGroupTiles(tile.group);
      if (groupTiles.some((gt) => (this.state.properties[gt.id]?.houses || 0) > 0)) {
        return { ok: false, reason: 'Sell all buildings in set first' };
      }
    }
    return { ok: true, reason: '' };
  }

  presentCardFlip(deckType, card, targetPlayerId = null) {
    if (this._cardAutoCloseTimer) {
      clearTimeout(this._cardAutoCloseTimer);
      this._cardAutoCloseTimer = null;
    }

    const isChest = deckType === 'chest';
    window.sfx.step();
    this.renderer3d.playCardDrawAnimation(deckType, card.title, card.text);

    const inner = document.getElementById('monopoly-card-inner');
    const back = document.getElementById('monopoly-card-back');
    const front = document.getElementById('monopoly-card-front');

    back.classList.toggle('chest-theme', isChest);
    front.classList.toggle('chest-theme', isChest);

    const chestSvg = `<svg viewBox="0 0 80 56" width="68" height="48"><rect x="10" y="18" width="60" height="32" rx="3" fill="#2563eb" stroke="#111827" stroke-width="3"/><path d="M10 18 Q40 4 70 18" fill="#60a5fa" stroke="#111827" stroke-width="3"/><rect x="34" y="24" width="12" height="10" fill="#facc15" stroke="#111827" stroke-width="2"/></svg>`;
    const mascotSvg = `<svg viewBox="0 0 80 60" width="68" height="50"><circle cx="40" cy="36" r="16" fill="#fde68a" stroke="#111827" stroke-width="3"/><rect x="22" y="18" width="36" height="5" fill="#111827"/><rect x="28" y="4" width="24" height="15" fill="#111827"/><ellipse cx="40" cy="41" rx="11" ry="4.5" fill="#ffffff" stroke="#111827" stroke-width="2"/></svg>`;

    document.getElementById('card-back-art').innerHTML = isChest ? chestSvg : '?';
    document.getElementById('card-back-label').textContent = isChest ? 'COMMUNITY CHEST' : 'CHANCE';
    document.getElementById('card-title').textContent = isChest ? 'COMMUNITY CHEST' : 'CHANCE';
    document.getElementById('card-svg-art').innerHTML = isChest ? chestSvg : mascotSvg;
    document.getElementById('card-text').textContent = card.text;

    if (this._cardRevealTimer) {
      clearTimeout(this._cardRevealTimer);
      this._cardRevealTimer = null;
    }

    document.getElementById('modal-card')?.classList.add('hidden');
    this._cardRevealTimer = setTimeout(() => {
      this._cardRevealTimer = null;
      inner.style.animation = 'none';
      void inner.offsetWidth;
      inner.style.animation = '';
      document.getElementById('modal-card')?.classList.remove('hidden');

      const ctrl = this.getControlledPlayer();
      const isMyCard = Boolean(targetPlayerId && ctrl && ctrl.id === targetPlayerId && !ctrl.isBot);
      if (!isMyCard) {
        this._cardAutoCloseTimer = setTimeout(() => {
          this._cardAutoCloseTimer = null;
          document.getElementById('modal-card')?.classList.add('hidden');
        }, 1000);
      }
    }, 200);
  }

  ensureClientAuctionTicker() {
    if (this.state.auction && !this.clientAuctionTicker) {
      this.clientAuctionTicker = setInterval(() => {
        if (!this.state.auction) {
          clearInterval(this.clientAuctionTicker);
          this.clientAuctionTicker = null;
          document.getElementById('modal-auction')?.classList.add('hidden');
          return;
        }
        this.renderAuctionModal();
        if (window.net.serverAvailable && Date.now() >= Number(this.state.auction.endsAt || 0) + 150) {
          window.net.sendAction({ type: 'TICK' });
        }
      }, 200);
    } else if (!this.state.auction && this.clientAuctionTicker) {
      clearInterval(this.clientAuctionTicker);
      this.clientAuctionTicker = null;
    }
  }

  renderLobby() {
    const picker = document.getElementById('ring-picker');
    const me = this.getControlledPlayer();
    if (me) {
      const myIdx = window.RING_COLORS.findIndex((c) => c.toLowerCase() === me.color.toLowerCase());
      if (myIdx !== -1) this.selectedRing = myIdx;
    }

    const takenByOthers = new Set(
      this.state.players
        .filter((p) => p.id !== me?.id)
        .map((p) => p.color.toLowerCase())
    );

    picker.innerHTML = '';
    window.RING_COLORS.forEach((col, idx) => {
      const isTaken = takenByOthers.has(col.toLowerCase());
      const div = document.createElement('div');
      div.className =
        'ring-opt' +
        (idx === this.selectedRing ? ' selected' : '') +
        (isTaken ? ' taken' : '');
      div.style.background = col;
      div.title = isTaken ? 'Color already chosen by another player' : 'Select ring color';
      div.onclick = () => {
        if (isTaken) return;
        this.selectedRing = idx;
        this.updateLocalProfile();
      };
      picker.appendChild(div);
    });

    const isCreator = this.isRoomCreator();
    const startBtn = document.getElementById('btn-start-game');
    const addBotBtn = document.getElementById('btn-add-bot');
    const addLocalBtn = document.getElementById('btn-add-local');
    if (startBtn) {
      startBtn.disabled = !isCreator || this.state.started;
      startBtn.textContent = isCreator ? 'Start Game' : 'Waiting for Room Creator...';
    }
    if (addBotBtn) addBotBtn.disabled = !isCreator || this.state.started;
    if (addLocalBtn) addLocalBtn.disabled = !isCreator || this.state.started;

    const roster = document.getElementById('lobby-roster');
    roster.innerHTML = '';
    this.state.players.forEach((p) => {
      const li = document.createElement('li');
      const canKick = Boolean(isCreator && !p.isCreator && p.id !== me?.id);
      li.innerHTML = `
        <span><span style="color:${p.color}">●</span> <strong>${this.esc(p.name)}</strong></span>
        <span style="display:flex;align-items:center;gap:8px;">
          <span class="muted">${p.isBot ? 'Bot' : p.isCreator ? 'Creator' : 'Player'}</span>
          ${canKick ? `<button type="button" class="monopoly-dark-btn" data-kick-player="${this.esc(p.id)}" title="Kick player" style="padding:2px 7px;font-size:0.7rem;color:#fca5a5;">✕</button>` : ''}
        </span>
      `;
      roster.appendChild(li);
    });
    roster.querySelectorAll('[data-kick-player]').forEach((btn) => {
      btn.onclick = () => this.removePlayerByHost(btn.dataset.kickPlayer);
    });
    document.getElementById('lobby-count').textContent = this.state.players.length;
  }

  ensureGraphicsHealthy() {
    if (!this.renderer3d) return;
    const ctxLost = Boolean(this.renderer3d.renderer?.getContext?.()?.isContextLost?.());
    const missingMeshes = !Array.isArray(this.renderer3d.tileMeshes) || this.renderer3d.tileMeshes.length === 0;
    if (ctxLost || missingMeshes) {
      this.renderer3d.reloadGraphics(true);
    }
  }

  renderAll() {
    this.ensureGraphicsHealthy();
    this.renderer3d.updatePropertyVisuals(
      this.state.properties,
      this.state.players,
      (tile, prop) => this.calculateRent(tile, prop)
    );
    this.syncTokensWithOverrides();
    this.renderPlayersHUD();
    this.renderActionButtons();
    this.renderTradesAndHistory();
    this.renderAuctionModal();
    if (!document.getElementById('modal-manage').classList.contains('hidden')) {
      this.renderManageModal();
    }

    document.getElementById('modal-buy').classList.add('hidden');

    const endAllBtn = document.getElementById('btn-end-game-all');
    if (endAllBtn) {
      const showEndAll = Boolean(this.isRoomCreator() && this.state.started && !this.state.gameOver);
      endAllBtn.classList.toggle('hidden', !showEndAll);
    }

    const waitPill = document.getElementById('waiting-host-pill');
    const lobbyHidden = document.getElementById('modal-lobby').classList.contains('hidden');
    if (this.state.gameOver) {
      document.getElementById('modal-auction')?.classList.add('hidden');
      document.getElementById('modal-own-auction')?.classList.add('hidden');
      document.getElementById('modal-trade')?.classList.add('hidden');
      document.getElementById('waiting-host-text').textContent = this.state.endedByHost
        ? `🛑 Host ended match — 🏆 ${this.state.winnerName} wins! (Tap for Summary)`
        : `🏆 Game Over — ${this.state.winnerName} wins! (Tap for Summary)`;
      waitPill.style.cursor = 'pointer';
      waitPill.onclick = () => this.renderMatchSummaryModal(true);
      waitPill.classList.remove('hidden');
      this.renderMatchSummaryModal(false);
    } else if (!this.state.started && lobbyHidden) {
      const creator = this.state.players.find((p) => p.isCreator) || this.state.players[0];
      document.getElementById('waiting-host-text').textContent = creator
        ? `In ${creator.name}'s lobby (${this.state.players.length}/6) — waiting to start...`
        : 'Joined server room — waiting for match to start...';
      waitPill.classList.remove('hidden');
    } else {
      waitPill.classList.add('hidden');
    }
  }

  renderPlayersHUD() {
    const panel = document.getElementById('players-panel');
    panel.innerHTML = '';
    const active = this.getActivePlayer();
    const ctrl = this.getControlledPlayer();
    const isCreator = this.isRoomCreator();

    this.state.players.forEach((p) => {
      const row = document.createElement('div');
      row.className = 'monopoly-player-row';
      const isMe = Boolean(
        (ctrl && p.id === ctrl.id) ||
        (this.mySessionToken && p.sessionToken === this.mySessionToken) ||
        (String(p.id).startsWith('local-') && (!p.controllerToken || p.controllerToken === this.mySessionToken))
      );
      const roleTxt = p.isBot ? 'Bot' : p.isCreator ? 'Host' : 'Player';

      row.innerHTML = `
        <div class="p-left-controls">
          <button type="button" class="p-target-btn" data-find-player="${this.esc(p.id)}" title="Find player on board">⌖</button>
          <div class="p-money-stack">
            <div class="p-cash-val ${p.cash < 0 ? 'negative' : ''}">${this.fmtCash(p.cash)}</div>
            ${
              isMe
                ? `<button class="monopoly-cyan-mini" data-bankrupt="${this.esc(p.id)}" ${p.bankrupt || this._animatingRoll ? 'disabled' : ''}>Bankrupt</button>`
                : `<button class="monopoly-cyan-mini" data-trade="${this.esc(p.id)}" ${p.bankrupt ? 'disabled' : ''}>Trade</button>`
            }
            ${
              isCreator && !p.isCreator && !isMe
                ? `<button class="monopoly-dark-btn" data-kick-hud="${this.esc(p.id)}" title="Kick player" style="padding:2px 6px;font-size:0.68rem;color:#fca5a5;">Kick</button>`
                : ''
            }
          </div>
        </div>
        <div class="p-card-box ${active?.id === p.id ? 'active-turn' : ''} ${p.bankrupt ? 'bankrupt' : ''}">
          <div class="monopoly-oct-avatar" style="--ring:${p.color}" data-glyph="?"></div>
          <div class="p-details">
            <div class="p-top-line">
              <span class="p-username">${this.esc(p.name)}</span>
            </div>
            <div class="p-status-line">
              <span class="status-dot"></span> ${p.bankrupt ? '<strong style="color:#f87171;">BANKRUPT</strong>' : roleTxt}
            </div>
            <div class="p-underline"></div>
          </div>
        </div>
      `;
      panel.appendChild(row);
    });

    panel.querySelectorAll('[data-bankrupt]').forEach((b) => {
      b.onclick = () => {
        const targetPid = b.dataset.bankrupt;
        const targetPlayer = this.state.players.find((pl) => pl.id === targetPid);
        if (!targetPlayer || targetPlayer.bankrupt || this._animatingRoll) return;
        this.openConfirmBankruptModal(targetPlayer);
      };
    });

    panel.querySelectorAll('[data-trade]').forEach((b) => {
      b.onclick = () => this.openCreateTradeModal(b.dataset.trade);
    });

    panel.querySelectorAll('[data-find-player]').forEach((b) => {
      b.onclick = () => {
        const pid = b.dataset.findPlayer;
        const targetP = this.state.players.find((pl) => pl.id === pid);
        if (targetP && !targetP.bankrupt) {
          this.renderer3d.focusOnPlayer(targetP);
        }
      };
    });

    panel.querySelectorAll('[data-kick-hud]').forEach((b) => {
      b.onclick = () => {
        if (b.dataset.armed === '1') {
          this.removePlayerByHost(b.dataset.kickHud);
        } else {
          b.dataset.armed = '1';
          b.textContent = 'Kick?';
          b.style.background = '#dc2626';
          b.style.color = '#fff';
          setTimeout(() => {
            if (b.isConnected) {
              b.dataset.armed = '';
              b.textContent = 'Kick';
              b.style.background = '';
              b.style.color = '#fca5a5';
            }
          }, 2600);
        }
      };
    });
  }

  renderActionButtons() {
    const box = document.getElementById('action-bar-container');
    const banner = document.getElementById('turn-status-banner');
    box.innerHTML = '';
    const active = this.getActivePlayer();
    const ctrl = this.getControlledPlayer();
    if (!this.state.started || this.state.gameOver || !active || !ctrl) {
      if (banner) banner.classList.add('hidden');
      this.renderer3d?.setTurnIndicator?.('', '#38bdf8', false);
      return;
    }

    if (banner) banner.classList.add('hidden');
    const isCtrlTurn = active.id === ctrl.id && !active.isBot;
    const statusMsg = this.state.auction
      ? 'Auction in progress...'
      : this._animatingRoll
      ? `${active.name} is moving...`
      : isCtrlTurn
      ? this.state.hasRolled
        ? 'Your Turn — Finish actions'
        : 'Your Turn — Roll dice'
      : `Waiting for ${active.name}...`;
    this.renderer3d?.setTurnIndicator?.(statusMsg, active.color || '#38bdf8', true);

    const isMyTurn = active.id === ctrl.id && !active.isBot && !this.state.auction && !this._animatingRoll;
    const ownsAny = window.BOARD_TILES.some((t) => this.state.properties[t.id]?.ownerId === ctrl.id);
    const canOwnAuction = isMyTurn && (ownsAny || this.state.pendingBuyTile !== null);
    const inDebt = ctrl.cash < 0;

    const pendingTile = this.state.pendingBuyTile !== null ? window.BOARD_TILES[this.state.pendingBuyTile] : null;
    const canBuyPending = isMyTurn && pendingTile && ctrl.cash >= pendingTile.price;

    if (pendingTile && isMyTurn) {
      const rightActionBtn = this.state.hasRolled
        ? `<button id="act-end" class="monopoly-action-btn" ${inDebt ? 'disabled' : ''}>⌛ End turn</button>`
        : `<button id="act-roll" class="monopoly-action-btn" ${inDebt ? 'disabled' : ''}>🎲 Roll dice</button>`;
      box.innerHTML = `
        <button id="act-props" class="monopoly-action-btn">🏠 Properties</button>
        <button id="act-auction" class="monopoly-action-btn">🔒 Own Auction</button>
        <button id="act-buy-now" class="monopoly-action-btn" ${!canBuyPending ? 'disabled' : ''}>💰 Buy ${this.esc(pendingTile.name)} ($${pendingTile.price})</button>
        ${rightActionBtn}
      `;
    } else if (this.state.hasRolled) {
      const endLabel = inDebt ? `⚠️ Debt (${this.fmtCash(ctrl.cash)})` : '⌛ End turn';
      box.innerHTML = `
        <button id="act-props" class="monopoly-action-btn">🏠 Properties</button>
        <button id="act-auction" class="monopoly-action-btn" ${!canOwnAuction ? 'disabled' : ''}>🔒 Own Auction</button>
        <button id="act-end" class="monopoly-action-btn" ${!isMyTurn || inDebt ? 'disabled' : ''}>${endLabel}</button>
      `;
    } else if (ctrl.inJail) {
      box.innerHTML = `
        <button id="act-bailout" class="monopoly-action-btn" ${!isMyTurn || ctrl.cash < 50 ? 'disabled' : ''}>💳 Buy out for $50</button>
        <button id="act-pardon" class="monopoly-action-btn dark-variant" ${!isMyTurn || ctrl.pardonCards <= 0 ? 'disabled' : ''}>🎫 Use pardon card</button>
        <button id="act-props" class="monopoly-action-btn">🏠 Properties</button>
        <button id="act-roll" class="monopoly-action-btn" ${!isMyTurn ? 'disabled' : ''}>🎲 Roll dice</button>
      `;
    } else {
      box.innerHTML = `
        <button id="act-props" class="monopoly-action-btn">🏠 Properties</button>
        <button id="act-auction" class="monopoly-action-btn" ${!canOwnAuction ? 'disabled' : ''}>🔒 Own Auction</button>
        <button id="act-roll" class="monopoly-action-btn" ${!isMyTurn ? 'disabled' : ''}>🎲 Roll dice</button>
      `;
    }

    document.getElementById('act-buy-now')?.addEventListener('click', () => {
      if (this.state.pendingBuyTile !== null) {
        window.net.sendAction({ type: 'BUY_PROPERTY', playerId: ctrl.id, tileId: this.state.pendingBuyTile });
      }
    });
    document.getElementById('act-roll')?.addEventListener('click', () => {
      window.net.sendAction({ type: 'ROLL_DICE', playerId: ctrl.id });
    });
    document.getElementById('act-end')?.addEventListener('click', () => {
      window.net.sendAction({ type: 'END_TURN', playerId: ctrl.id });
    });
    document.getElementById('act-props')?.addEventListener('click', () => {
      this.renderManageModal();
      document.getElementById('modal-manage').classList.remove('hidden');
    });
    document.getElementById('act-auction')?.addEventListener('click', () => {
      this.openOwnAuctionModal();
    });
    document.getElementById('act-bailout')?.addEventListener('click', () => {
      window.net.sendAction({ type: 'BAILOUT_JAIL', playerId: ctrl.id, usePardon: false });
    });
    document.getElementById('act-pardon')?.addEventListener('click', () => {
      window.net.sendAction({ type: 'BAILOUT_JAIL', playerId: ctrl.id, usePardon: true });
    });
  }

  buildRentTableHTML(tile) {
    if (tile.type === 'utility') {
      return `
        <div class="auc-rent-line"><span>with 1 company</span><strong>4 x 🎲</strong></div>
        <div class="auc-rent-line"><span>with 2 companies</span><strong>10 x 🎲</strong></div>
      `;
    }
    if (tile.type === 'railroad') {
      return `
        <div class="auc-rent-line"><span>with 1 airport</span><strong>$ 25</strong></div>
        <div class="auc-rent-line"><span>with 2 airports</span><strong>$ 50</strong></div>
        <div class="auc-rent-line"><span>with 3 airports</span><strong>$ 100</strong></div>
        <div class="auc-rent-line"><span>with 4 airports</span><strong>$ 200</strong></div>
      `;
    }
    if (!tile.rent) return '';
    return `
      <div class="auc-rent-line"><span>Base rent</span><strong>$ ${tile.rent[0]}</strong></div>
      <div class="auc-rent-line"><span>With 1 house</span><strong>$ ${tile.rent[1]}</strong></div>
      <div class="auc-rent-line"><span>With 2 houses</span><strong>$ ${tile.rent[2]}</strong></div>
      <div class="auc-rent-line"><span>With 3 houses</span><strong>$ ${tile.rent[3]}</strong></div>
      <div class="auc-rent-line"><span>With 4 houses</span><strong>$ ${tile.rent[4]}</strong></div>
      <div class="auc-rent-line"><span>With hotel</span><strong>$ ${tile.rent[5]}</strong></div>
    `;
  }

  renderAuctionModal() {
    const modal = document.getElementById('modal-auction');
    if (!modal) return;
    const auc = this.state.auction;
    if (!auc) {
      modal.classList.add('hidden');
      return;
    }

    const tile = window.BOARD_TILES[auc.tileId];
    if (!tile) return;
    const ctrl = this.getControlledPlayer();
    const propColor = tile.color || '#475569';
    const bannerEl = modal.querySelector('#auc-prop-color-bar');
    const swatchEl = modal.querySelector('#auc-prop-swatch');
    if (bannerEl) bannerEl.style.background = propColor;
    if (swatchEl) swatchEl.style.background = propColor;
    const flagEl = modal.querySelector('#auc-prop-flag');
    if (flagEl) flagEl.textContent = '';
    const titleEl = modal.querySelector('#auc-prop-title');
    if (titleEl) titleEl.textContent = tile.name;
    const baseEl = modal.querySelector('#auc-base-price');
    if (baseEl) baseEl.textContent = `$ ${tile.price}`;
    const houseEl = modal.querySelector('#auc-house-val');
    if (houseEl) houseEl.textContent = tile.houseCost ? `$ ${tile.houseCost}` : '-';
    const hotelEl = modal.querySelector('#auc-hotel-val');
    if (hotelEl) hotelEl.textContent = tile.houseCost ? `$ ${tile.houseCost}` : '-';
    const rentEl = modal.querySelector('#auc-rent-table');
    if (rentEl) rentEl.innerHTML = this.buildRentTableHTML(tile);

    const barEl = modal.querySelector('#auc-timer-fill');
    const now = Date.now();
    const totalMs = (auc.resetTime || 6) * 1000;
    const isWarmingUp = auc.startsAt && now < auc.startsAt;
    const remMs = isWarmingUp ? totalMs : Math.max(0, (auc.endsAt || now) - now);
    const pct = Math.max(0, Math.min(100, (remMs / totalMs) * 100));
    const secDisplay = Math.max(1, Math.ceil(remMs / 1000));

    if (barEl) {
      barEl.style.width = `${pct}%`;
      barEl.classList.toggle('has-bidder', Boolean(auc.highBidderId));
      barEl.style.setProperty('--bidder-bar-color', auc.highBidderColor || '#facc15');
    }
    const secEl = modal.querySelector('#auc-sec-left');
    if (secEl) secEl.textContent = isWarmingUp ? `${auc.resetTime} (syncing...)` : secDisplay;
    const avatarEl = modal.querySelector('#auc-bidder-avatar');
    if (avatarEl) avatarEl.style.setProperty('--ring', auc.highBidderColor);
    const bidderNameEl = modal.querySelector('#auc-bidder-name');
    if (bidderNameEl) bidderNameEl.textContent = auc.highBidderName;
    const curBidEl = modal.querySelector('#auc-current-bid');
    if (curBidEl) curBidEl.textContent = this.fmtCash(auc.highBid);

    const isSeller = ctrl && auc.sellerId === ctrl.id;
    [2, 10, 20, 50, 100, 200].forEach((inc) => {
      const nextVal = auc.highBid + inc;
      const valEl = modal.querySelector(`#bid-val-${inc}`);
      if (valEl) valEl.textContent = this.fmtCash(nextVal);
      const btn = modal.querySelector(`.auc-bid-btn[data-inc="${inc}"]`);
      if (btn) btn.disabled = !ctrl || ctrl.bankrupt || isSeller || ctrl.cash < nextVal;
    });

    const pList = modal.querySelector('#auc-players-list');
    if (pList) {
      pList.innerHTML = '';
      this.state.players.filter((p) => !p.bankrupt).forEach((p) => {
        const div = document.createElement('div');
        div.className = 'auc-participant';
        div.innerHTML = `
          <div class="monopoly-oct-avatar sm" style="--ring:${p.color}" data-glyph="?"></div>
          <div>
            <div style="font-size:0.84rem;font-weight:700;">${this.esc(p.name)}</div>
            <div style="font-size:0.8rem;color:#cbd5e1;">${this.fmtCash(p.cash)}</div>
          </div>
        `;
        pList.appendChild(div);
      });
    }

    modal.classList.remove('hidden');
  }

  calculatePlayerNetWorth(player) {
    if (!player || player.bankrupt) return -1;
    let total = Number(player.cash) || 0;
    window.BOARD_TILES.forEach((tile) => {
      const prop = this.state.properties[tile.id];
      if (prop && prop.ownerId === player.id) {
        total += prop.mortgaged ? Math.floor((tile.price || 0) * 0.5) : (tile.price || 0);
        if ((prop.houses || 0) > 0 && tile.houseCost) {
          total += prop.houses * Math.floor(tile.houseCost * 0.5);
        }
      }
    });
    return total;
  }

  renderMatchSummaryModal(forceOpen = false) {
    const modal = document.getElementById('modal-match-summary');
    if (!modal || !this.state.gameOver) return;
    if (!forceOpen && this._matchSummaryShown) return;
    this._matchSummaryShown = true;

    const stats = this.state.stats || { turnsPlayed: 0, rentCollected: {}, highestRent: null, propertiesBought: {} };
    const ranked = [...this.state.players].sort((a, b) => {
      if (a.bankrupt !== b.bankrupt) return a.bankrupt ? 1 : -1;
      return this.calculatePlayerNetWorth(b) - this.calculatePlayerNetWorth(a);
    });

    const winner = ranked.find((p) => p.name === this.state.winnerName && !p.bankrupt) || ranked[0];

    const titleEl = document.getElementById('summary-modal-title');
    if (titleEl) {
      titleEl.textContent = this.state.endedByHost ? '🛑 Match Ended by Host' : '🏆 Match Summary';
    }

    const heroEl = document.getElementById('summary-winner-hero');
    if (heroEl && winner) {
      heroEl.style.setProperty('--winner-color', winner.color || '#facc15');
      const winWorth = Math.max(0, this.calculatePlayerNetWorth(winner));
      heroEl.innerHTML = `
        <div class="summary-hero-badge">🏆</div>
        <div style="min-width:0;flex:1;">
          <div style="font-size:0.68rem;color:#fde047;font-weight:800;text-transform:uppercase;letter-spacing:0.04em;">Champion</div>
          <div style="font-size:1.05rem;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${this.esc(winner.name)}</div>
          <div class="muted" style="font-size:0.75rem;">Net Worth: <strong style="color:#4ade80;">${this.fmtCash(winWorth)}</strong> • Cash: <strong>${this.fmtCash(winner.cash)}</strong></div>
        </div>
      `;
    }

    const highlightsEl = document.getElementById('summary-highlights');
    if (highlightsEl) {
      const totalPropsOwned = Object.keys(this.state.properties || {}).length;
      const topRentTxt = stats.highestRent
        ? `$${stats.highestRent.amount} (${this.esc(stats.highestRent.ownerName)})`
        : '—';
      highlightsEl.innerHTML = `
        <div class="summary-stat-tile">
          <span class="summary-stat-lbl">Dice Rolls</span>
          <span class="summary-stat-val">${stats.turnsPlayed || 0}</span>
        </div>
        <div class="summary-stat-tile">
          <span class="summary-stat-lbl">Deeds Held</span>
          <span class="summary-stat-val">${totalPropsOwned} / 28</span>
        </div>
        <div class="summary-stat-tile">
          <span class="summary-stat-lbl">Top Rent</span>
          <span class="summary-stat-val" title="${topRentTxt}">${topRentTxt}</span>
        </div>
      `;
    }

    const listEl = document.getElementById('summary-standings-list');
    if (listEl) {
      listEl.innerHTML = '';
      ranked.forEach((p, idx) => {
        const ownedTiles = window.BOARD_TILES.filter((t) => this.state.properties[t.id]?.ownerId === p.id);
        const housesCount = ownedTiles.reduce((sum, t) => sum + (this.state.properties[t.id]?.houses || 0), 0);
        const rentEarned = stats.rentCollected?.[p.id] || 0;
        const worth = p.bankrupt ? 0 : Math.max(0, this.calculatePlayerNetWorth(p));
        const isWin = winner && p.id === winner.id;
        const row = document.createElement('div');
        row.className = `summary-player-row${isWin ? ' is-winner' : ''}${p.bankrupt ? ' is-bankrupt' : ''}`;
        row.innerHTML = `
          <div style="display:flex;align-items:center;gap:8px;min-width:0;">
            <strong style="color:${isWin ? '#facc15' : '#94a3b8'};width:18px;">#${idx + 1}</strong>
            <span style="width:10px;height:10px;border-radius:50%;background:${p.color};flex-shrink:0;"></span>
            <div style="min-width:0;">
              <div style="font-weight:700;color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${this.esc(p.name)} ${p.bankrupt ? '<span style="color:#f87171;font-size:0.66rem;">(BANKRUPT)</span>' : ''}</div>
              <div class="muted" style="font-size:0.68rem;">${ownedTiles.length} deeds • ${housesCount} bldgs • +$${rentEarned} rent</div>
            </div>
          </div>
          <div style="text-align:right;flex-shrink:0;">
            <div style="font-weight:800;color:${p.bankrupt ? '#f87171' : '#4ade80'};">${p.bankrupt ? '$0' : this.fmtCash(worth)}</div>
            <div class="muted" style="font-size:0.66rem;">Cash ${this.fmtCash(p.cash)}</div>
          </div>
        `;
        listEl.appendChild(row);
      });
    }

    const closeSummary = () => modal.classList.add('hidden');
    document.getElementById('btn-close-summary-x').onclick = closeSummary;
    document.getElementById('btn-summary-close').onclick = closeSummary;

    const newGameBtn = document.getElementById('btn-summary-new-game');
    if (newGameBtn) {
      newGameBtn.onclick = async () => {
        closeSummary();
        const roomCode = String(window.net?.roomId || '').trim().toUpperCase();
        window.net.clearActiveRoomCode();
        try { await window.net.clearServerRoomData?.(roomCode); } catch (_) {}
        window.location.href = `${window.location.origin}${window.location.pathname}`;
      };
    }

    modal.classList.remove('hidden');
  }

  openConfirmEndAllModal() {
    if (!this.isRoomCreator() || !this.state.started || this.state.gameOver) return;
    const modal = document.getElementById('modal-confirm-end-all');
    const confirmBtn = document.getElementById('btn-confirm-end-all');
    const cancelBtn = document.getElementById('btn-cancel-end-all');
    const closeX = document.getElementById('btn-cancel-end-all-x');
    if (!modal || !confirmBtn) return;

    const closeModal = () => modal.classList.add('hidden');
    if (cancelBtn) cancelBtn.onclick = closeModal;
    if (closeX) closeX.onclick = closeModal;

    confirmBtn.onclick = () => {
      closeModal();
      window.net.sendAction({ type: 'END_GAME_ALL' });
    };

    modal.classList.remove('hidden');
  }

  openConfirmExitModal() {
    const modal = document.getElementById('modal-confirm-exit');
    const txtEl = document.getElementById('exit-confirm-text');
    const confirmBtn = document.getElementById('btn-confirm-exit');
    const cancelBtn = document.getElementById('btn-cancel-exit');
    const closeX = document.getElementById('btn-cancel-exit-x');
    if (!modal || !confirmBtn) return;

    const ctrl = this.getControlledPlayer();
    if (txtEl) {
      if (ctrl?.bankrupt) {
        txtEl.textContent = 'You are currently bankrupted. Exit the game now and return to a fresh lobby?';
      } else {
        txtEl.textContent = 'Exit this match? Your properties will return to the bank while the rest of the room continues on the server.';
      }
    }

    const closeModal = () => modal.classList.add('hidden');
    if (cancelBtn) cancelBtn.onclick = closeModal;
    if (closeX) closeX.onclick = closeModal;

    confirmBtn.onclick = async () => {
      closeModal();
      await this.exitGameNow();
    };

    modal.classList.remove('hidden');
  }

  async exitGameNow() {
    const ctrl = this.getControlledPlayer();
    const leavingId = ctrl?.id || this.localPeerId;
    try {
      await window.net.sendAction({
        type: 'LEAVE_PLAYER',
        playerId: leavingId,
        sessionToken: this.mySessionToken || null
      });
    } catch (_) {}

    window.net.clearActiveRoomCode();
    window.location.href = `${window.location.origin}${window.location.pathname}`;
  }

  openConfirmBankruptModal(player) {
    const modal = document.getElementById('modal-confirm-bankrupt');
    const txtEl = document.getElementById('bankrupt-confirm-text');
    const confirmBtn = document.getElementById('btn-confirm-bankrupt');
    const cancelBtn = document.getElementById('btn-cancel-bankrupt');
    const closeX = document.getElementById('btn-cancel-bankrupt-x');
    if (!modal || !confirmBtn) return;

    if (txtEl) {
      txtEl.textContent = `Declare bankruptcy for ${player.name}? All of your money and properties will return to the bank and you will be out of the round.`;
    }

    const closeModal = () => modal.classList.add('hidden');
    if (cancelBtn) cancelBtn.onclick = closeModal;
    if (closeX) closeX.onclick = closeModal;

    confirmBtn.onclick = () => {
      closeModal();
      window.net.sendAction({
        type: 'BANKRUPT',
        playerId: player.id,
        sessionToken: this.mySessionToken || null
      });
    };

    modal.classList.remove('hidden');
  }

  openOwnAuctionModal() {
    const active = this.getActivePlayer();
    const ctrl = this.getControlledPlayer();
    if (!this.state.started || this.state.gameOver || !active || !ctrl || active.id !== ctrl.id || active.isBot || this._animatingRoll || this.state.auction) return;

    const owned = window.BOARD_TILES.filter(
      (t) => this.state.properties[t.id]?.ownerId === ctrl.id && this.canTransferOrAuctionTile(ctrl.id, t.id)
    );
    if (owned.length === 0) {
      if (this.state.pendingBuyTile !== null) {
        window.net.sendAction({ type: 'START_AUCTION', playerId: ctrl.id, tileId: this.state.pendingBuyTile });
      }
      return;
    }

    this.ownAuctionDraft = {
      selectedTileIds: [],
      resetTime: 6,
      startPrice: 0
    };
    this.renderOwnAuctionModal();
    document.getElementById('modal-own-auction').classList.remove('hidden');
  }

  renderOwnAuctionModal() {
    const ctrl = this.getControlledPlayer();
    if (!ctrl) return;
    const owned = window.BOARD_TILES.filter(
      (t) => this.state.properties[t.id]?.ownerId === ctrl.id && this.canTransferOrAuctionTile(ctrl.id, t.id)
    );
    const list = document.getElementById('own-auc-prop-list');
    list.innerHTML = '';

    const selectedSet = new Set(this.ownAuctionDraft.selectedTileIds || []);

    owned.forEach((tile) => {
      const prop = this.state.properties[tile.id] || { houses: 0 };
      const isSelected = selectedSet.has(tile.id);
      const card = document.createElement('div');
      card.className = 'trade-prop-card' + (isSelected ? ' selected' : '');
      card.innerHTML = `
        <div class="tp-left">
          <div class="tp-top">
            <span style="display:inline-block;width:14px;height:14px;border-radius:2px;background:${tile.color}"></span>
            <span>${this.esc(tile.name)}</span>
          </div>
          <div class="tp-houses">🏠 ${prop.houses} ${prop.mortgaged ? '• Mortgaged' : ''}</div>
        </div>
        <div class="tp-price">$ ${tile.price}</div>
      `;
      card.onclick = () => {
        if (selectedSet.has(tile.id)) selectedSet.delete(tile.id);
        else selectedSet.add(tile.id);
        this.ownAuctionDraft.selectedTileIds = Array.from(selectedSet);
        this.renderOwnAuctionModal();
      };
      list.appendChild(card);
    });

    document.querySelectorAll('#own-auc-time-btns .reset-time-btn').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.sec) === this.ownAuctionDraft.resetTime);
    });

    const slider = document.getElementById('own-auc-price-slider');
    slider.value = this.ownAuctionDraft.startPrice;
    document.getElementById('own-auc-price-lbl').textContent = this.fmtCash(this.ownAuctionDraft.startPrice);
    const conductBtn = document.getElementById('btn-conduct-own-auc');
    if (conductBtn) {
      const hasSel = Array.isArray(this.ownAuctionDraft.selectedTileIds) && this.ownAuctionDraft.selectedTileIds.length > 0;
      conductBtn.disabled = !hasSel;
      conductBtn.title = hasSel ? '' : 'Select at least one property to auction';
    }
  }

  openCreateTradeModal(partnerId = null) {
    const ctrl = this.getControlledPlayer();
    if (!ctrl || ctrl.bankrupt) return;
    const others = this.state.players.filter((p) => p.id !== ctrl.id && !p.bankrupt);
    if (others.length === 0) return;

    this.tradeDraft = {
      mode: 'create',
      tradeId: null,
      leftId: ctrl.id,
      rightId: partnerId || others[0].id,
      leftCash: 0,
      rightCash: 0,
      leftPardons: 0,
      rightPardons: 0,
      leftProps: new Set(),
      rightProps: new Set()
    };
    this.renderTradeModal();
  }

  openReviewTradeModal(trade) {
    this.tradeDraft = {
      mode: 'review',
      tradeId: trade.id,
      leftId: trade.fromId,
      rightId: trade.toId,
      leftCash: trade.offerCash,
      rightCash: trade.reqCash,
      leftPardons: trade.offerPardons || 0,
      rightPardons: trade.reqPardons || 0,
      leftProps: new Set(trade.offerProps),
      rightProps: new Set(trade.reqProps)
    };
    this.renderTradeModal();
  }

  renderTradeModal() {
    const d = this.tradeDraft;
    const leftP = this.state.players.find((p) => p.id === d.leftId);
    const rightP = this.state.players.find((p) => p.id === d.rightId);
    if (!leftP || !rightP) return;

    const isCreate = d.mode === 'create';

    document.getElementById('tr-left-avatar').style.setProperty('--ring', leftP.color);
    document.getElementById('tr-left-name').textContent = leftP.name;
    const lSlider = document.getElementById('tr-left-slider');
    lSlider.max = Math.max(0, leftP.cash);
    lSlider.value = d.leftCash;
    lSlider.disabled = !isCreate;
    document.getElementById('tr-left-max').textContent = this.fmtCash(Math.max(0, leftP.cash));
    document.getElementById('tr-left-cash-lbl').textContent = this.fmtCash(d.leftCash);

    document.getElementById('tr-right-avatar').style.setProperty('--ring', rightP.color);
    document.getElementById('tr-right-name').textContent = rightP.name;
    const rSlider = document.getElementById('tr-right-slider');
    rSlider.max = Math.max(0, rightP.cash);
    rSlider.value = d.rightCash;
    rSlider.disabled = !isCreate;
    document.getElementById('tr-right-max').textContent = this.fmtCash(Math.max(0, rightP.cash));
    document.getElementById('tr-right-cash-lbl').textContent = this.fmtCash(d.rightCash);

    const lMaxP = Math.max(0, leftP.pardonCards || 0);
    const rMaxP = Math.max(0, rightP.pardonCards || 0);
    d.leftPardons = Math.max(0, Math.min(lMaxP, d.leftPardons || 0));
    d.rightPardons = Math.max(0, Math.min(rMaxP, d.rightPardons || 0));

    document.getElementById('tr-left-pardon-avail').textContent = lMaxP;
    document.getElementById('tr-left-pardon-val').textContent = d.leftPardons;
    document.getElementById('tr-left-pardon-minus').disabled = !isCreate || d.leftPardons <= 0;
    document.getElementById('tr-left-pardon-plus').disabled = !isCreate || d.leftPardons >= lMaxP;

    document.getElementById('tr-right-pardon-avail').textContent = rMaxP;
    document.getElementById('tr-right-pardon-val').textContent = d.rightPardons;
    document.getElementById('tr-right-pardon-minus').disabled = !isCreate || d.rightPardons <= 0;
    document.getElementById('tr-right-pardon-plus').disabled = !isCreate || d.rightPardons >= rMaxP;

    const rSelect = document.getElementById('tr-right-select');
    if (isCreate) {
      rSelect.classList.remove('hidden');
      rSelect.innerHTML = '';
      this.state.players.filter((p) => p.id !== leftP.id && !p.bankrupt).forEach((p) => {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = p.name;
        if (p.id === rightP.id) opt.selected = true;
        rSelect.appendChild(opt);
      });
    } else {
      rSelect.classList.add('hidden');
    }

    const renderPropCards = (ownerId, selectedSet, containerId) => {
      const box = document.getElementById(containerId);
      box.innerHTML = '';
      const tiles = window.BOARD_TILES.filter((t) => {
        if (isCreate) return this.canTransferOrAuctionTile(ownerId, t.id);
        return selectedSet.has(t.id);
      });

      tiles.forEach((tile) => {
        const prop = this.state.properties[tile.id] || { houses: 0 };
        const card = document.createElement('div');
        card.className = 'trade-prop-card' + (selectedSet.has(tile.id) ? ' selected' : '');
        card.innerHTML = `
          <div class="tp-left">
            <div class="tp-top">
              <span style="display:inline-block;width:12px;height:12px;border-radius:2px;background:${tile.color}"></span>
              <span>${this.esc(tile.name)}</span>
            </div>
            <div class="tp-houses">🏠 ${prop.houses} ${prop.mortgaged ? '• Mortgaged' : ''}</div>
          </div>
          <div class="tp-price">$ ${tile.price}</div>
        `;
        if (isCreate) {
          card.onclick = () => {
            if (selectedSet.has(tile.id)) selectedSet.delete(tile.id);
            else selectedSet.add(tile.id);
            this.renderTradeModal();
          };
        }
        box.appendChild(card);
      });
    };

    renderPropCards(leftP.id, d.leftProps, 'tr-left-props');
    renderPropCards(rightP.id, d.rightProps, 'tr-right-props');

    const ctrl = this.getControlledPlayer();
    const footer = document.getElementById('trade-footer-btns');
    if (isCreate) {
      footer.innerHTML = `
        <button id="tr-btn-offer" class="monopoly-cyan-btn">Make offer</button>
        <button id="tr-btn-close" class="monopoly-cyan-btn">Close</button>
      `;
      document.getElementById('tr-btn-offer').onclick = () => this.submitTradeOffer();
      document.getElementById('tr-btn-close').onclick = () => document.getElementById('modal-trade').classList.add('hidden');
    } else {
      const canAccept = Boolean(ctrl && ctrl.id === d.rightId);
      const canCancel = Boolean(ctrl && ctrl.id === d.leftId);
      footer.innerHTML = `
        ${canAccept ? `<button id="tr-btn-accept" class="monopoly-cyan-btn">Accept</button>` : ''}
        ${canAccept ? `<button id="tr-btn-negotiate" class="monopoly-cyan-btn">Negotiate</button>` : ''}
        ${canAccept || canCancel ? `<button id="tr-btn-decline" class="monopoly-cyan-btn">${canAccept ? 'Decline' : 'Cancel Offer'}</button>` : ''}
        <button id="tr-btn-close" class="monopoly-cyan-btn">Close</button>
      `;
      document.getElementById('tr-btn-accept')?.addEventListener('click', () => {
        document.getElementById('modal-trade')?.classList.add('hidden');
        window.net.sendAction({ type: 'RESPOND_TRADE', playerId: ctrl.id, tradeId: d.tradeId, accept: true });
      });
      document.getElementById('tr-btn-decline')?.addEventListener('click', () => {
        document.getElementById('modal-trade')?.classList.add('hidden');
        window.net.sendAction({ type: 'RESPOND_TRADE', playerId: ctrl.id, tradeId: d.tradeId, accept: false });
      });
      document.getElementById('tr-btn-negotiate')?.addEventListener('click', () => {
        this.tradeDraft.mode = 'create';
        const tmpId = d.leftId;
        d.leftId = d.rightId;
        d.rightId = tmpId;
        const tmpCash = d.leftCash;
        d.leftCash = d.rightCash;
        d.rightCash = tmpCash;
        const tmpPardons = d.leftPardons;
        d.leftPardons = d.rightPardons;
        d.rightPardons = tmpPardons;
        const tmpProps = d.leftProps;
        d.leftProps = d.rightProps;
        d.rightProps = tmpProps;
        this.renderTradeModal();
      });
      document.getElementById('tr-btn-close').onclick = () => document.getElementById('modal-trade').classList.add('hidden');
    }

    document.getElementById('modal-trade').classList.remove('hidden');
  }

  submitTradeOffer() {
    const d = this.tradeDraft;
    const leftP = this.state.players.find((p) => p.id === d.leftId);
    const rightP = this.state.players.find((p) => p.id === d.rightId);
    if (!leftP || !rightP) return;

    const trade = {
      id: 'tr-' + Date.now(),
      fromId: leftP.id,
      fromName: leftP.name,
      toId: rightP.id,
      toName: rightP.name,
      offerCash: Math.max(0, Number(d.leftCash) || 0),
      reqCash: Math.max(0, Number(d.rightCash) || 0),
      offerPardons: Math.max(0, Number(d.leftPardons) || 0),
      reqPardons: Math.max(0, Number(d.rightPardons) || 0),
      offerProps: Array.from(d.leftProps),
      reqProps: Array.from(d.rightProps)
    };

    document.getElementById('modal-trade').classList.add('hidden');
    window.net.sendAction({ type: 'PROPOSE_TRADE', playerId: leftP.id, trade });
  }

  renderManageModal() {
    const supply = this.getBankBuildingSupply();
    const hEl = document.getElementById('bank-houses-left');
    const hotEl = document.getElementById('bank-hotels-left');
    if (hEl) hEl.textContent = supply.housesLeft;
    if (hotEl) hotEl.textContent = supply.hotelsLeft;

    const list = document.getElementById('manage-list');
    const statsEl = document.getElementById('manage-plan-stats');
    const buildEvenBtn = document.getElementById('btn-build-even-set');
    list.innerHTML = '';
    const ctrl = this.getControlledPlayer();
    if (!ctrl) return;

    const active = this.getActivePlayer();
    const isMyTurn = active && active.id === ctrl.id;
    const cashEl = document.getElementById('manage-player-cash');
    if (cashEl) {
      const modeTag = isMyTurn ? '' : ctrl.cash < 0 ? ' • Debt Mode' : ' • View Only';
      cashEl.textContent = `${this.fmtCash(ctrl.cash)}${modeTag}`;
      cashEl.style.color = ctrl.cash < 0 ? '#f87171' : '#4ade80';
    }

    const activeFilter = this._manageFilter || 'all';
    const owned = window.BOARD_TILES.filter((t) => this.state.properties[t.id]?.ownerId === ctrl.id);

    const uniqueGroups = Array.from(new Set(owned.map((t) => t.group).filter(Boolean)));
    const fullSetCount = uniqueGroups.filter((g) => this.playerOwnsGroup(ctrl.id, g)).length;
    const mortgagedCount = owned.filter((t) => this.state.properties[t.id]?.mortgaged).length;
    const mortgagePotential = owned.reduce((sum, t) => {
      const p = this.state.properties[t.id];
      if (!p || p.mortgaged) return sum;
      if (this.canMortgageTile(ctrl.id, t.id).ok) return sum + Math.floor(t.price * 0.5);
      return sum;
    }, 0);

    if (statsEl) {
      statsEl.innerHTML = `
        <span class="plan-chip">Owned: <strong>${owned.length}</strong></span>
        <span class="plan-chip">Full Sets: <strong>${fullSetCount}</strong></span>
        <span class="plan-chip">Mortgaged: <strong>${mortgagedCount}</strong></span>
        <span class="plan-chip">Can Raise via Mortgage: <strong>+${this.fmtCash(mortgagePotential)}</strong></span>
      `;
    }

    const buildableNow = owned.filter((t) => this.canBuildOnTile(ctrl.id, t.id).ok);
    if (buildEvenBtn) {
      buildEvenBtn.disabled = buildableNow.length === 0;
      buildEvenBtn.onclick = () => {
        if (buildableNow.length === 0) return;
        const target = buildableNow[0];
        window.net.sendAction({ type: 'BUILD_HOUSE', playerId: ctrl.id, tileId: Number(target.id) });
      };
    }

    if (owned.length === 0) {
      list.innerHTML = '<p class="muted">No properties owned yet.</p>';
      return;
    }

    const filtered = owned.filter((t) => {
      const p = this.state.properties[t.id];
      const hasFullSet = Boolean(t.group && this.playerOwnsGroup(ctrl.id, t.group));
      if (activeFilter === 'set') return hasFullSet;
      if (activeFilter === 'mortgaged') return Boolean(p?.mortgaged);
      return true;
    });

    if (filtered.length === 0) {
      list.innerHTML = '<p class="muted">No properties match this filter.</p>';
      return;
    }

    filtered.forEach((tile) => {
      const prop = this.state.properties[tile.id];
      const ownsSet = tile.houseCost && this.playerOwnsGroup(ctrl.id, tile.group);
      const buildCheck = this.canBuildOnTile(ctrl.id, tile.id);
      const sellCheck = this.canSellOnTile(ctrl.id, tile.id);
      const mortCheck = this.canMortgageTile(ctrl.id, tile.id);

      const curRent = this.calculateRent(tile, prop);
      const nextRent =
        tile.type === 'property' && tile.rent && !prop.mortgaged && prop.houses < 5
          ? tile.rent[prop.houses + 1]
          : null;

      const setBadge = tile.group
        ? ownsSet
          ? '✓ Set'
          : `${this.getGroupTiles(tile.group).filter((gt) => this.state.properties[gt.id]?.ownerId === ctrl.id).length}/${this.getGroupTiles(tile.group).length}`
        : tile.type.toUpperCase();

      const hintText = !buildCheck.ok && ownsSet && prop.houses < 5
        ? buildCheck.reason
        : !mortCheck.ok && prop.houses === 0
        ? mortCheck.reason
        : !sellCheck.ok && prop.houses > 0
        ? sellCheck.reason
        : '';

      const item = document.createElement('div');
      item.className = 'manage-item';
      item.style.borderTop = `3px solid ${tile.color}`;
      item.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;font-weight:700;font-size:0.85rem;">
          <span>${this.esc(tile.name)} <span class="muted" style="font-size:0.7rem;">(${this.esc(setBadge)})</span></span>
          <span>${prop.mortgaged ? 'Mortgaged' : prop.houses === 5 ? '🏨 Hotel' : `🏠 ${prop.houses}`}</span>
        </div>
        <div class="manage-rent-meta">
          <span>Rent: <strong>$${curRent}</strong>${nextRent !== null ? ` ➔ <strong>$${nextRent}</strong>` : ''}</span>
          <span>${prop.mortgaged ? `Unmortgage: <strong>$${Math.floor(Math.floor(tile.price * 0.5) * 1.1)}</strong>` : `Mortgage: <strong>+$${Math.floor(tile.price * 0.5)}</strong>`}</span>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          ${
            ownsSet && prop.houses < 5
              ? `<button class="monopoly-cyan-mini" data-b="${tile.id}" ${!buildCheck.ok ? 'disabled' : ''} title="${this.esc(buildCheck.reason)}">+ Build ($${tile.houseCost})</button>`
              : ''
          }
          ${
            prop.houses > 0
              ? `<button class="monopoly-cyan-mini" data-s="${tile.id}" ${!sellCheck.ok ? 'disabled' : ''} title="${this.esc(sellCheck.reason)}">- Sell ($${Math.floor(tile.houseCost * 0.5)})</button>`
              : `<button class="monopoly-cyan-mini" data-m="${tile.id}" ${!mortCheck.ok ? 'disabled' : ''} title="${this.esc(mortCheck.reason)}">${prop.mortgaged ? `Unmortgage ($${Math.floor(Math.floor(tile.price * 0.5) * 1.1)})` : `Mortgage (+$${Math.floor(tile.price * 0.5)})`}</button>
                 <button class="monopoly-dark-btn" data-sell-bank="${tile.id}" ${!this.canSellPropertyToBank(ctrl.id, tile.id).ok ? 'disabled' : ''} title="${this.esc(this.canSellPropertyToBank(ctrl.id, tile.id).reason)}">Sell to Bank (+$${this.getBankSellValue(tile, prop)})</button>`
          }
        </div>
        ${hintText ? `<div class="manage-hint">${this.esc(hintText)}</div>` : ''}
      `;
      list.appendChild(item);
    });

    list.querySelectorAll('[data-b]').forEach((b) => (b.onclick = () => window.net.sendAction({ type: 'BUILD_HOUSE', playerId: ctrl.id, tileId: Number(b.dataset.b) })));
    list.querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => window.net.sendAction({ type: 'SELL_HOUSE', playerId: ctrl.id, tileId: Number(b.dataset.s) })));
    list.querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => window.net.sendAction({ type: 'TOGGLE_MORTGAGE', playerId: ctrl.id, tileId: Number(b.dataset.m) })));
    list.querySelectorAll('[data-sell-bank]').forEach((b) => (b.onclick = () => window.net.sendAction({ type: 'SELL_PROPERTY_TO_BANK', playerId: ctrl.id, tileId: Number(b.dataset.sellBank) })));
  }

  renderTradesAndHistory() {
    document.getElementById('trade-count-lbl').textContent = this.state.trades.length;
    const tList = document.getElementById('feed-trades');
    tList.innerHTML = '';
    const ctrl = this.getControlledPlayer();
    const hasIncoming = Boolean(ctrl && this.state.trades.some((tr) => tr.toId === ctrl.id));
    document.getElementById('feed-panel')?.classList.toggle('has-incoming-trade', hasIncoming);
    this.state.trades.forEach((tr) => {
      const isForMe = Boolean(ctrl && tr.toId === ctrl.id);
      const isFromMe = Boolean(ctrl && tr.fromId === ctrl.id);
      const card = document.createElement('div');
      card.className = 'trade-card-mini' + (isForMe ? ' incoming-for-me' : '');
      const offerList = [
        tr.offerCash > 0 ? `<span class="prop-badge-inline">$ ${tr.offerCash}</span>` : '',
        (tr.offerPardons || 0) > 0 ? `<span class="prop-badge-inline">🎫 ×${tr.offerPardons}</span>` : '',
        ...(tr.offerProps || []).map((id) => this.formatPropBadge(window.BOARD_TILES[id]))
      ].filter(Boolean).join(' ');
      const reqList = [
        tr.reqCash > 0 ? `<span class="prop-badge-inline">$ ${tr.reqCash}</span>` : '',
        (tr.reqPardons || 0) > 0 ? `<span class="prop-badge-inline">🎫 ×${tr.reqPardons}</span>` : '',
        ...(tr.reqProps || []).map((id) => this.formatPropBadge(window.BOARD_TILES[id]))
      ].filter(Boolean).join(' ');
      const previewParts = [offerList || '<span class="muted">Nothing</span>', reqList || '<span class="muted">Nothing</span>'].join(' ⇄ ');
      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
          <span><strong>${this.esc(tr.fromName)}</strong> ➔ <strong>${this.esc(tr.toName)}</strong></span>
          ${isForMe ? '<span class="trade-for-me-badge">FOR YOU</span>' : isFromMe ? '<span class="muted" style="font-size:0.65rem;">SENT</span>' : ''}
        </div>
        <div style="margin-top:4px;display:flex;flex-wrap:wrap;align-items:center;gap:3px;">${previewParts}</div>
        <div class="muted" style="margin-top:3px;">${isForMe ? 'Tap to accept, decline or negotiate' : 'Click to inspect offer'}</div>
      `;
      card.onclick = () => this.openReviewTradeModal(tr);
      tList.appendChild(card);
    });

    const hList = document.getElementById('feed-history');
    hList.innerHTML = this.state.history
      .slice(0, 35)
      .map((h) => `<div class="hist-entry"><span class="hist-dot" style="background:${h.color}"></span><span>${h.html}</span></div>`)
      .join('');
  }

  initOfflineFallbackState(savedName) {
    this.localPeerId = 'p-local';
    this.state.creatorToken = this.mySessionToken;
    this.state.players = [
      {
        id: 'p-local',
        sessionToken: this.mySessionToken,
        controllerToken: this.mySessionToken,
        isCreator: true,
        name: this.sanitizeName(savedName, 'Player 1'),
        color: window.RING_COLORS[this.selectedRing % window.RING_COLORS.length],
        cash: 1500,
        pos: 0,
        inJail: false,
        jailTurns: 0,
        pardonCards: 0,
        bankrupt: false,
        isBot: false,
        level: 0,
        owedTo: null
      }
    ];
  }

  handleLocalOfflineAction(action) {
    if (action.type === 'ADD_BOT' && this.state.players.length < 6) {
      const names = ['Romeo', 'Binith', 'Atlas', 'Vega', 'Orion'];
      const idx = this.state.players.length;
      this.state.players.push({
        id: 'bot-' + Date.now() + '-' + idx,
        name: action.name || names[(idx - 1) % names.length],
        color: this.getAvailableRingColor(idx),
        cash: 1500,
        pos: 0,
        inJail: false,
        jailTurns: 0,
        pardonCards: 0,
        bankrupt: false,
        isBot: true,
        level: 0,
        owedTo: null
      });
    } else if (action.type === 'START_GAME') {
      if (this.state.players.length < 2) {
        this.handleLocalOfflineAction({ type: 'ADD_BOT', name: 'Romeo' });
        this.handleLocalOfflineAction({ type: 'ADD_BOT', name: 'Binith' });
      }
      this.state.started = true;
      this.state.turnIndex = 0;
      this.state.hasRolled = false;
      document.getElementById('modal-lobby')?.classList.add('hidden');
    } else if (action.type === 'UPDATE_PROFILE') {
      const me = this.state.players[0];
      if (me) {
        if (action.name) me.name = this.sanitizeName(action.name, me.name);
        if (Number.isInteger(action.ringIndex)) me.color = this.getAvailableRingColor(action.ringIndex, me.id);
      }
    } else if (action.type === 'ROLL_DICE') {
      const active = this.getActivePlayer();
      if (active && !this.state.hasRolled) {
        const d1 = Math.floor(Math.random() * 6) + 1;
        const d2 = Math.floor(Math.random() * 6) + 1;
        const total = d1 + d2;
        const fromPos = active.pos;
        active.pos = (active.pos + total) % window.BOARD_TILES.length;
        if (active.pos < fromPos) active.cash += 200;
        this.state.lastDice = [d1, d2];
        this.state.hasRolled = d1 !== d2;
        const tile = window.BOARD_TILES[active.pos];
        if (tile?.price && !this.state.properties[tile.id]) {
          this.state.pendingBuyTile = tile.id;
        }
        window.sfx.diceRoll();
        this.renderer3d.rollDiceVisual(d1, d2);
      }
    } else if (action.type === 'BUY_PROPERTY') {
      const active = this.getActivePlayer();
      const tile = window.BOARD_TILES[action.tileId];
      if (active && tile && !this.state.properties[tile.id] && active.cash >= tile.price) {
        active.cash -= tile.price;
        this.state.properties[tile.id] = { ownerId: active.id, houses: 0, mortgaged: false };
        this.state.pendingBuyTile = null;
        window.sfx.cash();
      }
    } else if (action.type === 'END_TURN') {
      this.state.pendingBuyTile = null;
      this.state.hasRolled = false;
      this.state.turnIndex = (this.state.turnIndex + 1) % this.state.players.length;
      const next = this.getActivePlayer();
      if (next?.isBot) {
        setTimeout(() => {
          this.handleLocalOfflineAction({ type: 'ROLL_DICE' });
          setTimeout(() => this.handleLocalOfflineAction({ type: 'END_TURN' }), 600);
        }, 600);
      }
    }
    this.renderLobby();
    this.renderAll();
  }

  bindUI() {
    this.renderer3d.onTileHover = (idx) => {
      const card = document.getElementById('tile-inspector');
      if (idx === null) {
        card.classList.add('hidden');
        return;
      }
      const tile = window.BOARD_TILES[idx];
      if (!tile.price) {
        card.classList.add('hidden');
        return;
      }
      const prop = this.state.properties[idx];
      const owner = prop ? this.state.players.find((p) => p.id === prop.ownerId) : null;

      document.getElementById('insp-flag').textContent = '';
      document.getElementById('insp-color-bar').style.background = tile.color || '#1e293b';
      document.getElementById('insp-name').textContent = tile.name;
      document.getElementById('insp-price').textContent = `$ ${tile.price}`;
      document.getElementById('insp-house-cost').textContent = tile.houseCost ? `$ ${tile.houseCost}` : '-';
      document.getElementById('insp-hotel-cost').textContent = tile.houseCost ? `$ ${tile.houseCost}` : '-';
      document.getElementById('insp-rows').innerHTML = this.buildRentTableHTML(tile);
      document.getElementById('insp-owner').textContent = owner ? `Owner: ${owner.name}` : 'Unowned';
      card.classList.remove('hidden');
    };

    document.getElementById('btn-reset-cam').onclick = () => this.renderer3d.resetCamera(false, true);
    this.renderer3d.onGraphicsReloaded = () => this.renderAll();
    document.getElementById('btn-reset-gfx').onclick = () => {
      this.renderer3d.reloadGraphics(true);
      this.renderAll();
    };
    document.getElementById('btn-top-view').onclick = () => this.renderer3d.resetCamera(true, true);
    document.getElementById('btn-touch-mode').onclick = (e) => {
      const next = this.renderer3d.touchOneFingerMode === 'pan' ? 'rotate' : 'pan';
      this.renderer3d.touchOneFingerMode = next;
      document.getElementById('lbl-touch-mode').textContent = next === 'pan' ? '1-Finger: Pan' : '1-Finger: Rotate';
      e.currentTarget.classList.toggle('mode-active', next === 'rotate');
    };
    this.setCameraFollowEnabled(this.isCameraFollowEnabled());
    document.getElementById('btn-cam-follow')?.addEventListener('click', () => {
      this.setCameraFollowEnabled(!this.isCameraFollowEnabled());
    });
    document.getElementById('btn-zoom-in').onclick = () => {
      this.renderer3d.zoomAtScreenPoint(window.innerWidth * 0.5, window.innerHeight * 0.5, 0.78);
    };
    document.getElementById('btn-zoom-out').onclick = () => {
      this.renderer3d.zoomAtScreenPoint(window.innerWidth * 0.5, window.innerHeight * 0.5, 1.28);
    };

    document.querySelectorAll('#own-auc-time-btns .reset-time-btn').forEach((btn) => {
      btn.onclick = () => {
        this.ownAuctionDraft.resetTime = Number(btn.dataset.sec);
        this.renderOwnAuctionModal();
      };
    });

    const syncOwnAucSlider = (val) => {
      const parsed = Math.max(0, Math.min(8000, Math.floor(Number(val) || 0)));
      this.ownAuctionDraft.startPrice = parsed;
      document.getElementById('own-auc-price-lbl').textContent = this.fmtCash(parsed);
    };
    const ownAucSlider = document.getElementById('own-auc-price-slider');
    ownAucSlider.oninput = (e) => syncOwnAucSlider(e.target.value);
    ownAucSlider.onchange = (e) => syncOwnAucSlider(e.target.value);

    document.getElementById('btn-conduct-own-auc').onclick = () => {
      const ctrl = this.getControlledPlayer();
      const ids = Array.isArray(this.ownAuctionDraft.selectedTileIds)
        ? this.ownAuctionDraft.selectedTileIds.map(Number)
        : [];
      if (!ctrl || ids.length === 0) return;
      const sliderVal = document.getElementById('own-auc-price-slider')?.value;
      const exactStartPrice = Math.max(0, Math.min(8000, Math.floor(Number(sliderVal ?? this.ownAuctionDraft.startPrice) || 0)));
      const exactResetTime = [3, 6, 9].includes(Number(this.ownAuctionDraft.resetTime)) ? Number(this.ownAuctionDraft.resetTime) : 6;
      document.getElementById('modal-own-auction').classList.add('hidden');
      window.net.sendAction({
        type: 'START_AUCTION',
        playerId: ctrl.id,
        tileId: ids[0],
        tileIds: ids,
        startPrice: exactStartPrice,
        resetTime: exactResetTime,
        sellerId: ctrl.id
      });
    };

    const closeOwnAuc = () => document.getElementById('modal-own-auction').classList.add('hidden');
    document.getElementById('btn-close-own-auc-x').onclick = closeOwnAuc;
    document.getElementById('btn-close-own-auc-pill').onclick = closeOwnAuc;

    document.getElementById('btn-lobby-open').onclick = () => document.getElementById('modal-lobby').classList.remove('hidden');
    document.getElementById('btn-end-game-all')?.addEventListener('click', () => this.openConfirmEndAllModal());
    document.getElementById('btn-exit-game')?.addEventListener('click', () => this.openConfirmExitModal());

    document.getElementById('input-player-name').oninput = () => this.updateLocalProfile();
    document.getElementById('btn-add-bot').onclick = () => this.addBotPlayer();
    document.getElementById('btn-add-local').onclick = () => this.addLocalHuman();
    document.getElementById('btn-start-game').onclick = () => this.startGame();

    document.getElementById('btn-copy-link').onclick = (e) => {
      const url = `${window.location.origin}${window.location.pathname}?u=${window.net.roomId}`;
      navigator.clipboard?.writeText(url);
      const btn = e.currentTarget;
      const orig = btn.textContent;
      btn.textContent = 'Copied!';
      document.getElementById('peer-status-text').textContent = `Invite link copied: ${url}`;
      setTimeout(() => { btn.textContent = orig; }, 2200);
    };

    document.getElementById('btn-join-room').onclick = async () => {
      const code = document.getElementById('join-room-input').value.trim().toUpperCase();
      if (!code) return;
      const savedName = document.getElementById('input-player-name')?.value || 'Player';
      await window.net.connectToRoom(code, {
        playerName: savedName,
        ringIndex: this.selectedRing
      });
      document.getElementById('modal-lobby').classList.add('hidden');
      this.renderLobby();
      this.renderAll();
    };

    document.getElementById('btn-reopen-lobby').onclick = () => {
      document.getElementById('modal-lobby').classList.remove('hidden');
      this.renderAll();
    };

    document.getElementById('btn-confirm-buy').onclick = () => {
      const ctrl = this.getControlledPlayer();
      if (ctrl && this.state.pendingBuyTile !== null) {
        window.net.sendAction({ type: 'BUY_PROPERTY', playerId: ctrl.id, tileId: this.state.pendingBuyTile });
      }
    };

    document.getElementById('btn-start-auction').onclick = () => {
      const ctrl = this.getControlledPlayer();
      if (ctrl && this.state.pendingBuyTile !== null) {
        window.net.sendAction({ type: 'START_AUCTION', playerId: ctrl.id, tileId: this.state.pendingBuyTile });
      }
    };

    document.querySelectorAll('.auc-bid-btn').forEach((btn) => {
      btn.onclick = () => {
        const ctrl = this.getControlledPlayer();
        if (ctrl) window.net.sendAction({ type: 'PLACE_BID', playerId: ctrl.id, amount: Number(btn.dataset.inc) });
      };
    });

    document.getElementById('tr-left-slider').oninput = (e) => {
      this.tradeDraft.leftCash = Math.max(0, Number(e.target.value) || 0);
      document.getElementById('tr-left-cash-lbl').textContent = this.fmtCash(this.tradeDraft.leftCash);
    };
    document.getElementById('tr-right-slider').oninput = (e) => {
      this.tradeDraft.rightCash = Math.max(0, Number(e.target.value) || 0);
      document.getElementById('tr-right-cash-lbl').textContent = this.fmtCash(this.tradeDraft.rightCash);
    };
    document.getElementById('tr-left-pardon-minus').onclick = () => {
      this.tradeDraft.leftPardons = Math.max(0, (this.tradeDraft.leftPardons || 0) - 1);
      this.renderTradeModal();
    };
    document.getElementById('tr-left-pardon-plus').onclick = () => {
      const leftP = this.state.players.find((p) => p.id === this.tradeDraft.leftId);
      const maxP = Math.max(0, leftP?.pardonCards || 0);
      this.tradeDraft.leftPardons = Math.min(maxP, (this.tradeDraft.leftPardons || 0) + 1);
      this.renderTradeModal();
    };
    document.getElementById('tr-right-pardon-minus').onclick = () => {
      this.tradeDraft.rightPardons = Math.max(0, (this.tradeDraft.rightPardons || 0) - 1);
      this.renderTradeModal();
    };
    document.getElementById('tr-right-pardon-plus').onclick = () => {
      const rightP = this.state.players.find((p) => p.id === this.tradeDraft.rightId);
      const maxP = Math.max(0, rightP?.pardonCards || 0);
      this.tradeDraft.rightPardons = Math.min(maxP, (this.tradeDraft.rightPardons || 0) + 1);
      this.renderTradeModal();
    };
    document.getElementById('tr-right-select').onchange = (e) => {
      this.tradeDraft.rightId = e.target.value;
      this.tradeDraft.rightCash = 0;
      this.tradeDraft.rightPardons = 0;
      this.tradeDraft.rightProps.clear();
      this.renderTradeModal();
    };
    document.getElementById('btn-close-trade').onclick = () => document.getElementById('modal-trade').classList.add('hidden');

    document.getElementById('btn-card-ok').onclick = () => document.getElementById('modal-card').classList.add('hidden');

    const feedPanel = document.getElementById('feed-panel');
    const toggleFeedBtn = document.getElementById('btn-toggle-feed');
    const setFeedCollapsed = (collapsed) => {
      if (!feedPanel) return;
      feedPanel.classList.toggle('collapsed', collapsed);
      if (toggleFeedBtn) {
        toggleFeedBtn.textContent = collapsed ? '▴' : '▾';
        toggleFeedBtn.title = collapsed ? 'Expand Trades & History' : 'Collapse Trades & History';
        toggleFeedBtn.setAttribute('aria-expanded', String(!collapsed));
      }
    };

    if (toggleFeedBtn && feedPanel) {
      toggleFeedBtn.onclick = (e) => {
        e.stopPropagation();
        setFeedCollapsed(!feedPanel.classList.contains('collapsed'));
      };
    }

    document.querySelectorAll('.feed-tab').forEach((tab) => {
      tab.onclick = () => {
        if (feedPanel?.classList.contains('collapsed')) {
          setFeedCollapsed(false);
        }
        document.querySelectorAll('.feed-tab').forEach((t) => t.classList.remove('active'));
        document.querySelectorAll('.feed-list').forEach((l) => l.classList.remove('active'));
        tab.classList.add('active');
        document.getElementById(`feed-${tab.dataset.feed}`)?.classList.add('active');
      };
    });

    document.querySelectorAll('[data-mfilter]').forEach((btn) => {
      btn.onclick = () => {
        this._manageFilter = btn.dataset.mfilter;
        document.querySelectorAll('[data-mfilter]').forEach((b) => b.classList.toggle('active', b === btn));
        this.renderManageModal();
      };
    });

    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.onclick = () => {
        document.getElementById(btn.dataset.close).classList.add('hidden');
        this.renderAll();
      };
    });

    document.getElementById('btn-fullscreen').onclick = () => {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
      else document.exitFullscreen?.();
    };

    document.getElementById('btn-settings').onclick = () => document.getElementById('modal-settings').classList.remove('hidden');
    document.getElementById('btn-toggle-sound').onclick = (e) => {
      const on = window.sfx.toggle();
      e.target.textContent = on ? '🔊 Sound Effects: ON' : '🔇 Sound Effects: OFF';
    };
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.game = new MonopolyGame();
});
