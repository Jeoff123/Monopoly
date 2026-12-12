// Complete, Hardened Monopoly Classic Monopoly Game Engine
// Fixes all turn-flow race conditions, card landing resolution, jail doubles rules,
// trade/auction exploits, PeerJS sender authentication, XSS sanitization,
// deck-without-replacement, Fisher-Yates shuffle, creditor bankruptcy transfers, and win detection.
class MonopolyGame {
  constructor() {
    this.renderer3d = new window.BoardRenderer3D(document.getElementById('canvas-container'));
    const initParams = new URLSearchParams(window.location.search);
    const initRoom = initParams.get('u') || initParams.get('room') || '';
    this.mySessionToken = this.loadOrCreateSessionToken(initRoom);
    this.localPeerId = 'host';
    this.selectedRing = 0;
    this.moveTimer = null;
    this.auctionInterval = null;
    this.clientAuctionTicker = null;

    // Real-time optimistic responsiveness & low-latency auction sync state
    this._authoritativeState = null;
    this.pendingOptimisticActions = [];
    this._optimisticCleanupTimer = null;
    this._optimisticRollActionId = null;
    this._optimisticBid = null;
    this._auctionLocalTiming = null;
    this._auctionStatusHint = '';
    this._auctionStatusHintUntil = 0;
    this._auctionLastDbPushAt = 0;
    this._closingDrainPolls = 0;

    this.ownAuctionDraft = {
      selectedTileIds: [],
      resetTime: 6,
      startPrice: 0
    };

    this.tradeDraft = {
      mode: 'create',
      tradeId: null,
      leftId: 'host',
      rightId: null,
      leftCash: 0,
      rightCash: 0,
      leftPardons: 0,
      rightPardons: 0,
      leftProps: new Set(),
      rightProps: new Set()
    };

    this.state = {
      started: false,
      gameOver: false,
      winnerName: null,
      hostPlayerId: 'host',
      pendingHostSessionToken: null,
      players: [
        {
          id: 'host',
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
      ackedActionIds: [],
      cardEvent: null,
      fxEvent: null,
      bailoutPool: 75,
      pendingBuyTile: null,
      auction: null,
      auctionQueue: [],
      trades: [],
      history: [],
      chanceDeck: [],
      chestDeck: [],
      turnTimerSec: 0,
      turnDeadlineAt: null,
      stats: {
        turnsPlayed: 0,
        rentCollected: {},
        highestRent: null,
        propertiesBought: {}
      }
    };
    this.selectedTurnTimerSec = 0;
    this._deedModalTileId = null;

    this.bindUI();
    this.setupNetwork();
    this.startTurnTimerLoop();
    this.renderLobby();
    this.renderAll();
  }

  getHostPlayerId() {
    return this.state?.hostPlayerId || 'host';
  }

  getRoomStorageKey(prefix, roomCode) {
    const clean = String(roomCode || window.net?.roomId || 'DEFAULT').trim().toUpperCase();
    return `${prefix}_${clean}`;
  }

  loadOrCreateSessionToken(roomCode) {
    try {
      const cleanRoom = String(roomCode || window.net?.roomId || 'DEFAULT').trim().toUpperCase();
      const tabKey = this.getRoomStorageKey('monopoly_tab_session', cleanRoom);
      let tok = sessionStorage.getItem(tabKey);
      if (!tok) {
        const lsKey = this.getRoomStorageKey('monopoly_session', cleanRoom);
        const saved = localStorage.getItem(lsKey);
        const lockTs = saved ? Number(localStorage.getItem(`monopoly_session_lock_${saved}`) || 0) : 0;
        if (saved && Date.now() - lockTs > 5000) {
          tok = saved;
        } else {
          tok = 'tok-' + Math.random().toString(36).slice(2, 12);
        }
        sessionStorage.setItem(tabKey, tok);
      }
      localStorage.setItem(this.getRoomStorageKey('monopoly_session', cleanRoom), tok);
      localStorage.setItem(`monopoly_session_lock_${tok}`, String(Date.now()));
      if (!this._sessionLockTimer) {
        this._sessionLockTimer = setInterval(() => {
          try {
            if (this.mySessionToken) {
              localStorage.setItem(`monopoly_session_lock_${this.mySessionToken}`, String(Date.now()));
            }
          } catch (_) {}
        }, 2000);
      }
      return tok;
    } catch (_) {
      return 'tok-' + Math.random().toString(36).slice(2, 12);
    }
  }

  saveHostSnapshot() {
    if (!window.net?.isHost || !this.state.started || this.state.gameOver) return;
    const hostPlayer = this.state.players.find((p) => p.id === this.getHostPlayerId());
    if (hostPlayer && hostPlayer.bankrupt) return;
    try {
      const roomCode = String(window.net.roomId || '').trim().toUpperCase();
      if (!roomCode) return;
      const key = this.getRoomStorageKey('monopoly_host_state', roomCode);
      localStorage.setItem(key, JSON.stringify({
        state: this.state,
        savedAt: Date.now()
      }));
      localStorage.setItem('monopoly_active_host_room', roomCode);
    } catch (_) {}
  }

  restoreHostSnapshot(roomCode) {
    try {
      const cleanRoom = String(roomCode || window.net?.roomId || '').trim().toUpperCase();
      if (!cleanRoom) return false;
      const key = this.getRoomStorageKey('monopoly_host_state', cleanRoom);
      const raw = localStorage.getItem(key);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      const saved = parsed && parsed.state && Array.isArray(parsed.state.players) ? parsed.state : parsed;
      if (parsed?.savedAt && Date.now() - Number(parsed.savedAt) >= 10 * 60 * 60 * 1000) {
        this.clearHostSnapshot();
        return false;
      }
      if (!saved || !saved.started || saved.gameOver || !Array.isArray(saved.players) || saved.players.length === 0) {
        return false;
      }
      // Sanitize transient animation/timer states while preserving 100% of cash, properties, houses, positions & turns
      saved.isMoving = false;
      if (saved.auction && saved.auction.endsAt && Date.now() >= saved.auction.endsAt) {
        saved.auction = null;
      }
      this.state = saved;
      this.ensureUniquePlayerColors();
      this._lastSeenRollEventId = this.state.rollEventId || 0;
      this._lastSeenCardEventId = this.state.cardEvent?.id || null;
      this._lastSeenFxEventId = this.state.fxEvent?.id || null;
      document.getElementById('modal-lobby')?.classList.add('hidden');
      this.addHistory('#38bdf8', 'Session restored from saved game state');
      return true;
    } catch (_) {
      return false;
    }
  }

  clearHostSnapshot() {
    try {
      const roomCode = String(window.net?.roomId || '').trim().toUpperCase();
      const key = this.getRoomStorageKey('monopoly_host_state', roomCode);
      localStorage.removeItem(key);
      if (localStorage.getItem('monopoly_active_host_room') === roomCode) {
        localStorage.removeItem('monopoly_active_host_room');
      }
    } catch (_) {}
  }

  saveGuestSnapshot(roomCode, force = false) {
    if (window.net?.isHost || !this.state.started || this.state.gameOver) return;
    const now = Date.now();
    if (!force && this.state.isMoving && this._lastGuestSnapAt && now - this._lastGuestSnapAt < 1400) {
      return;
    }
    this._lastGuestSnapAt = now;
    try {
      const cleanRoom = String(roomCode || window.net?.roomId || '').trim().toUpperCase();
      if (!cleanRoom) return;
      const key = this.getRoomStorageKey('monopoly_guest_state', cleanRoom);
      localStorage.setItem(key, JSON.stringify({
        state: this.state,
        sessionToken: this.mySessionToken,
        savedAt: now
      }));
    } catch (_) {}
  }

  restoreGuestSnapshot(roomCode) {
    try {
      const cleanRoom = String(roomCode || window.net?.roomId || '').trim().toUpperCase();
      if (!cleanRoom) return false;
      const key = this.getRoomStorageKey('monopoly_guest_state', cleanRoom);
      const raw = localStorage.getItem(key);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      const saved = parsed?.state;
      if (parsed?.savedAt && Date.now() - Number(parsed.savedAt) >= 10 * 60 * 60 * 1000) {
        this.clearGuestSnapshot(cleanRoom);
        return false;
      }
      if (!saved || !saved.started || saved.gameOver || !Array.isArray(saved.players)) return false;
      if (parsed.sessionToken) {
        this.mySessionToken = parsed.sessionToken;
      }
      saved.isMoving = false;
      this.state = saved;
      this.ensureUniquePlayerColors();
      const myPlayer = this.state.players.find((p) => p.sessionToken === this.mySessionToken);
      if (myPlayer && myPlayer.bankrupt) {
        this.clearBankruptedPlayerStorage(cleanRoom, false);
        return false;
      }
      if (myPlayer) {
        this.localPeerId = myPlayer.id;
      }
      this._lastSeenRollEventId = this.state.rollEventId || 0;
      this._lastSeenCardEventId = this.state.cardEvent?.id || null;
      this._lastSeenFxEventId = this.state.fxEvent?.id || null;
      document.getElementById('modal-lobby')?.classList.add('hidden');
      return true;
    } catch (_) {
      return false;
    }
  }

  clearBankruptedPlayerStorage(roomCode, includeHostRoom = false) {
    const cleanRoom = String(roomCode || window.net?.roomId || '').trim().toUpperCase();
    this.clearGuestSnapshot(cleanRoom);
    try {
      if (cleanRoom) {
        const lsKey = this.getRoomStorageKey('monopoly_session', cleanRoom);
        const tabKey = this.getRoomStorageKey('monopoly_tab_session', cleanRoom);
        const tok = sessionStorage.getItem(tabKey) || localStorage.getItem(lsKey);
        if (tok) localStorage.removeItem(`monopoly_session_lock_${tok}`);
        sessionStorage.removeItem(tabKey);
        localStorage.removeItem(lsKey);
      }
      if (includeHostRoom) {
        localStorage.removeItem('monopoly_active_host_room');
        localStorage.removeItem('monopoly_host_token_lock');
        if (this.state.gameOver && cleanRoom) {
          localStorage.removeItem(this.getRoomStorageKey('monopoly_host_state', cleanRoom));
        }
      }
    } catch (_) {}
  }

  clearPlayerLocalStorage(roomCode) {
    this.clearBankruptedPlayerStorage(roomCode, Boolean(window.net?.isHost));
  }

  clearGuestSnapshot(roomCode) {
    try {
      const cleanRoom = String(roomCode || window.net?.roomId || '').trim().toUpperCase();
      if (!cleanRoom) return;
      localStorage.removeItem(this.getRoomStorageKey('monopoly_guest_state', cleanRoom));
    } catch (_) {}
  }

  ensureUniquePlayerColors() {
    const used = new Set();
    this.state.players.forEach((p) => {
      const lower = String(p.color || '').toLowerCase();
      if (!lower || used.has(lower)) {
        const free = window.RING_COLORS.find((c) => !used.has(c.toLowerCase())) || window.RING_COLORS[0];
        p.color = free;
      }
      used.add(p.color.toLowerCase());
    });
  }

  formatPropBadge(tile) {
    if (!tile) return '';
    const col = tile.color || '#64748b';
    return `<span class="prop-badge-inline"><span class="prop-badge-swatch" style="background:${col}"></span>${this.esc(tile.name)}</span>`;
  }

  emitBoardFx(tileIndex, glowColor = null, cashDelta = 0) {
    this.state.fxEvent = {
      id: Date.now() + '-' + Math.floor(Math.random() * 10000),
      tileIndex,
      glowColor,
      cashDelta
    };
    this._lastSeenFxEventId = this.state.fxEvent.id;
    if (glowColor) this.renderer3d.highlightLandingTile(tileIndex, glowColor);
    if (cashDelta) this.renderer3d.spawnFloatingCash(tileIndex, cashDelta);
  }

  // Strict HTML/XSS escaping for all user-supplied names & text
  esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  sanitizeName(raw, fallback = 'Player') {
    const cleaned = String(raw ?? '').replace(/[<>]/g, '').trim().slice(0, 16);
    return cleaned || fallback;
  }

  // Unbiased Fisher-Yates Shuffle
  fisherYatesShuffle(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  initCardDecks() {
    const chanceIndices = [];
    const chestIndices = [];
    window.CHANCE_CARDS.forEach((c, idx) => {
      if (c.title.includes('COMMUNITY')) chestIndices.push(idx);
      else chanceIndices.push(idx);
    });
    this.state.chanceDeck = this.fisherYatesShuffle(chanceIndices);
    this.state.chestDeck = this.fisherYatesShuffle(chestIndices);
  }

  drawFromDeck(deckType) {
    const isChest = deckType === 'chest';
    const key = isChest ? 'chestDeck' : 'chanceDeck';
    if (!Array.isArray(this.state[key]) || this.state[key].length === 0) {
      const indices = [];
      window.CHANCE_CARDS.forEach((c, idx) => {
        const match = isChest ? c.title.includes('COMMUNITY') : !c.title.includes('COMMUNITY');
        // Exclude Get-Out-Of-Jail-Free cards currently held by players (draw without replacement)
        const heldCount = this.state.players.reduce((sum, p) => sum + (p.bankrupt ? 0 : p.pardonCards), 0);
        if (match && !(c.pardon && heldCount >= 1)) {
          indices.push(idx);
        }
      });
      this.state[key] = this.fisherYatesShuffle(indices.length ? indices : [0]);
    }
    const cardIdx = this.state[key].shift();
    return window.CHANCE_CARDS[cardIdx] || window.CHANCE_CARDS[0];
  }

  fmtCash(num) {
    const sign = num < 0 ? '-' : '';
    const abs = Math.abs(Math.round(num));
    return `$ ${sign}${abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
  }

  showReloadResumePrompt(role, roomCode) {
    const banner = document.getElementById('resume-game-banner');
    const titleEl = document.getElementById('resume-banner-title');
    const subEl = document.getElementById('resume-banner-sub');
    const resumeBtn = document.getElementById('btn-resume-now');
    const dismissBtn = document.getElementById('btn-dismiss-resume');
    if (!banner || !resumeBtn || !dismissBtn) return;

    const cleanRoom = String(roomCode || window.net?.roomId || '').trim().toUpperCase();
    const storageKey = this.getRoomStorageKey(
      role === 'host' ? 'monopoly_host_state' : 'monopoly_guest_state',
      cleanRoom
    );

    let summary = `Room ${cleanRoom} saved locally`;
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      const st = parsed?.state || parsed;
      if (!st || !st.started || st.gameOver) return;
      const pCount = Array.isArray(st.players) ? st.players.filter((p) => !p.bankrupt).length : 0;
      const propCount = st.properties ? Object.keys(st.properties).length : 0;
      summary = `Room ${cleanRoom} • ${pCount} players • ${propCount} owned props`;
    } catch (_) {
      return;
    }

    if (titleEl) titleEl.textContent = 'Resume ongoing game?';
    if (subEl) subEl.textContent = summary;

    resumeBtn.onclick = () => {
      if (this._resumePromptTimer) {
        clearTimeout(this._resumePromptTimer);
        this._resumePromptTimer = null;
      }
      banner.classList.add('hidden');
      if (role === 'host') {
        if (this.restoreHostSnapshot(cleanRoom)) {
          this.broadcastState();
          this.checkBotTurn();
        }
      } else {
        this.restoreGuestSnapshot(cleanRoom);
        if (window.net?.serverAvailable) {
          const savedName = document.getElementById('input-player-name')?.value || '';
          window.net.resumeFromServer({
            roomId: cleanRoom,
            sessionToken: this.mySessionToken,
            playerName: savedName
          }).then((srv) => {
            if (srv?.room?.state && Array.isArray(srv.room.state.players)) {
              this.state = srv.room.state;
              this.ensureUniquePlayerColors();
              this.renderAll();
            }
          });
        }
        this.sendJoinRequest();
        this.renderAll();
      }
    };

    dismissBtn.onclick = () => {
      if (this._resumePromptTimer) {
        clearTimeout(this._resumePromptTimer);
        this._resumePromptTimer = null;
      }
      banner.classList.add('hidden');
    };

    banner.classList.remove('hidden');
    if (this._resumePromptTimer) clearTimeout(this._resumePromptTimer);
    this._resumePromptTimer = setTimeout(() => {
      this._resumePromptTimer = null;
      banner.classList.add('hidden');
    }, 5000);
  }

  setupNetwork() {
    window.net.onStatusChange = (txt) => {
      document.getElementById('peer-status-text').textContent = txt;
      document.getElementById('host-room-id').value = window.net.roomId;
      document.getElementById('hud-room-code').textContent = window.net.roomId;
      if (window.net.isHost && this.state?.started && !this.state?.gameOver) {
        this.saveHostSnapshot();
      }
    };

    window.net.onPeerOpen = (id) => {
      if (!window.net.isHost) {
        this.localPeerId = id;
      }
    };

    window.net.onPeerConnected = (peerId) => {
      if (window.net.isHost) {
        if (typeof window.net.sendFullStateToPeer === 'function') {
          window.net.sendFullStateToPeer(peerId, this.state);
        } else {
          window.net.syncState(this.state, { forceFull: true });
        }
      } else {
        this.localPeerId = window.net.getClientSenderId();
        this.sendJoinRequest();
        document.getElementById('modal-lobby').classList.add('hidden');
      }
    };

    window.net.onAuctionSync = (payload) => {
      if (window.net.isHost) return;
      this.handleIncomingAuctionSync(payload);
    };

    window.net.onStateReceived = (newState) => {
      const wasMoving = Boolean(this.state?.isMoving);
      // Never allow a slower full STATE_SYNC to rewind a newer low-latency AUCTION_SYNC bidSeq
      const prevAuc = this._authoritativeState?.auction || this.state?.auction;
      if (
        prevAuc &&
        newState.auction &&
        prevAuc.auctionId &&
        prevAuc.auctionId === newState.auction.auctionId &&
        Number(prevAuc.bidSeq || 0) > Number(newState.auction.bidSeq || 0)
      ) {
        newState.auction = prevAuc;
      }

      this._authoritativeState = newState;
      this.state = this.buildGuestDisplayState(newState);
      if (this.pendingOptimisticActions.length === 0) {
        this.clearPendingActionFeedback();
      }
      this.ensureUniquePlayerColors();

      if (!window.net.isHost) {
        const myPlayer = this.state.players.find((p) => p.sessionToken === this.mySessionToken);
        if (myPlayer) {
          this.localPeerId = myPlayer.id;
        } else {
          this.localPeerId = window.net.getClientSenderId();
        }
      }

      if (this.state.started) {
        document.getElementById('modal-lobby').classList.add('hidden');
        const myGuestPlayer = !window.net.isHost
          ? this.state.players.find((p) => p.sessionToken === this.mySessionToken || p.id === this.localPeerId)
          : null;
        if (this.state.gameOver) {
          this.clearGuestSnapshot(window.net.roomId);
        } else if (myGuestPlayer && myGuestPlayer.bankrupt) {
          this.clearBankruptedPlayerStorage(window.net.roomId, false);
        } else {
          this.saveGuestSnapshot(window.net.roomId);
        }
      }

      // Reconcile optimistic auction bid & toggle low-latency auction polling
      window.net.setAuctionFastMode(Boolean(this.state.auction));
      if (this.state.auction) {
        this.reconcileOptimisticBid(this.state.auction, newState.ackedActionIds);
        this.syncAuctionLocalClock(this.state.auction, false);
      } else {
        this._optimisticBid = null;
        this._auctionLocalTiming = null;
      }

      if (this.state.rollEventId && this.state.rollEventId !== this._lastSeenRollEventId) {
        this._lastSeenRollEventId = this.state.rollEventId;
        const rev = this.state.rollEvent;
        const [d1, d2] = rev?.dice || this.state.lastDice || [1, 1];
        const wasMyOptimisticRoll = Boolean(
          this._optimisticRollActionId &&
          (rev?.actionId === this._optimisticRollActionId || rev?.playerId === this.localPeerId)
        );
        this._optimisticRollActionId = null;

        if (wasMyOptimisticRoll) {
          // Seamless landing from the already-tumbling 0ms optimistic dice
          this.renderer3d.landDiceVisual(d1, d2);
        } else {
          window.sfx.diceRoll();
          this.renderer3d.rollDiceVisual(d1, d2);
        }

        const rollerId = rev?.playerId || this.getActivePlayer()?.id;
        const moveSteps = Number(rev?.moveSteps || 0);
        const fromPos = typeof rev?.fromPos === 'number' ? rev.fromPos : null;
        const startDelay = wasMyOptimisticRoll ? 180 : 230;
        const rollIdSnapshot = this.state.rollEventId;

        if (rollerId && moveSteps > 0 && fromPos !== null) {
          setTimeout(() => {
            if (this.state.rollEventId === rollIdSnapshot && this.state.isMoving) {
              this.renderer3d.queuePredictedPawnMove(rollerId, fromPos, moveSteps, this.state.players);
              if (this.shouldFollowPawn(rollerId)) {
                this.renderer3d.startFollowPawn(rollerId);
              }
            }
          }, startDelay);
        } else if (rollerId && this.shouldFollowPawn(rollerId)) {
          setTimeout(() => {
            if (this.state.isMoving && this.shouldFollowPawn(rollerId)) {
              this.renderer3d.startFollowPawn(rollerId);
            }
          }, startDelay);
        }
      } else {
        if (
          this._optimisticRollActionId &&
          !this.pendingOptimisticActions.some((p) => p.actionId === this._optimisticRollActionId)
        ) {
          this._optimisticRollActionId = null;
          this.renderer3d.cancelOptimisticDiceRoll?.();
        }
        if (wasMoving && !this.state.isMoving) {
          this.renderer3d.stopFollowPawn(750);
        }
      }

      if (this.state.cardEvent && this.state.cardEvent.id !== this._lastSeenCardEventId) {
        this._lastSeenCardEventId = this.state.cardEvent.id;
        this.presentCardFlip(
          this.state.cardEvent.deckType,
          {
            title: this.state.cardEvent.title,
            text: this.state.cardEvent.text
          },
          this.state.cardEvent.targetPlayerId || null
        );
      }
      if (this.state.fxEvent && this.state.fxEvent.id !== this._lastSeenFxEventId) {
        this._lastSeenFxEventId = this.state.fxEvent.id;
        const { tileIndex, glowColor, cashDelta } = this.state.fxEvent;
        if (glowColor) this.renderer3d.highlightLandingTile(tileIndex, glowColor);
        if (cashDelta) this.renderer3d.spawnFloatingCash(tileIndex, cashDelta);
      }
      this.ensureClientAuctionTicker();
      if (this.tradeDraft.mode === 'review') {
        const liveTrade = this.state.trades.find((t) => t.id === this.tradeDraft.tradeId);
        if (!liveTrade) {
          document.getElementById('modal-trade').classList.add('hidden');
        } else if (!document.getElementById('modal-trade').classList.contains('hidden')) {
          this.openReviewTradeModal(liveTrade);
        }
      }
      if (!this.state.started || !document.getElementById('modal-lobby')?.classList.contains('hidden')) {
        this.renderLobby();
      }
      this.renderAll();
    };

    window.net.onActionReceived = (action, senderId) => {
      if (!window.net.isHost) return;
      this.handleRemoteAction(action, senderId);
    };

    window.net.onHostMigrated = (promotedPlayerId, cloudState) => {
      if (cloudState && Array.isArray(cloudState.players)) {
        this.state = cloudState;
      }
      this.state.isMoving = false;
      const prevHostId = this.getHostPlayerId();
      const wasExplicitHandoff = Boolean(this.state.pendingHostSessionToken);
      this.state.pendingHostSessionToken = null;

      let me = null;
      if (this.mySessionToken) {
        me = this.state.players.find((p) => p.sessionToken === this.mySessionToken);
        if (me) this.localPeerId = me.id;
      }
      const nextHostId = me?.id || promotedPlayerId || this.localPeerId;
      this.state.hostPlayerId = nextHostId;

      if (!wasExplicitHandoff && prevHostId && prevHostId !== nextHostId) {
        const absentHost = this.state.players.find((p) => p.id === prevHostId);
        if (absentHost && !absentHost.bankrupt && !absentHost.isBot) {
          absentHost.isBot = true;
          absentHost.sessionToken = null;
          if (!String(absentHost.name || '').endsWith(' (Bot)')) {
            absentHost.name = `${absentHost.name} (Bot)`;
          }
          this.addHistory(
            '#38bdf8',
            `⚡ ${this.esc(absentHost.name)} took over for disconnected host — ${this.esc(me?.name || 'Guest')} is now Host`
          );
        } else {
          this.addHistory('#38bdf8', `⚡ Host migrated to ${this.esc(me?.name || 'Guest')} — game continuing`);
        }
      } else {
        this.addHistory('#38bdf8', `⚡ ${this.esc(me?.name || 'Guest')} is now Host — game continuing`);
      }

      if (this.state.auction) {
        this.ensureClientAuctionTicker();
        this.startAuctionTicker();
      }
      this.broadcastState();
      if (this.state.started && !this.state.gameOver) {
        this.checkBotTurn();
      }
    };

    try {
      const savedName = localStorage.getItem('monopoly_player_name');
      const nameInput = document.getElementById('input-player-name');
      if (savedName && nameInput && !nameInput.value) {
        nameInput.value = savedName;
        if (this.state.players[0] && this.state.players[0].id === 'host') {
          this.state.players[0].name = this.sanitizeName(savedName, 'Player 1');
        }
      }
    } catch (_) {}

    const params = new URLSearchParams(window.location.search);
    const urlRoom = params.get('u') || params.get('room');
    if (urlRoom) {
      const cleanUrlRoom = urlRoom.trim().toUpperCase();
      this.mySessionToken = this.loadOrCreateSessionToken(cleanUrlRoom);
      const restoredGuest = this.restoreGuestSnapshot(cleanUrlRoom);
      document.getElementById('modal-lobby').classList.add('hidden');
      if (restoredGuest) {
        this.showReloadResumePrompt('guest', cleanUrlRoom);
      }
    } else if (window.net.isHost) {
      window.addEventListener('pagehide', () => this.saveHostSnapshot());
      window.addEventListener('beforeunload', () => this.saveHostSnapshot());
      const restored = this.restoreHostSnapshot(window.net.roomId);
      if (restored) {
        this.showReloadResumePrompt('host', window.net.roomId);
      }
    }

    window.net.init().then(async () => {
      if (urlRoom) {
        const cleanUrlRoom = urlRoom.trim().toUpperCase();
        if (window.net.serverAvailable) {
          const savedName = document.getElementById('input-player-name')?.value || '';
          const srv = await window.net.resumeFromServer({
            roomId: cleanUrlRoom,
            sessionToken: this.mySessionToken,
            playerName: savedName
          });
          if (srv?.room?.state && Array.isArray(srv.room.state.players)) {
            this.state = srv.room.state;
            this.ensureUniquePlayerColors();
            const myPlayer = this.state.players.find((p) => p.sessionToken === this.mySessionToken);
            if (srv.role === 'host') {
              window.net.isHost = true;
              if (myPlayer) this.localPeerId = myPlayer.id;
              this.state.hostPlayerId = myPlayer?.id || this.localPeerId;
              window.net.startServerSyncLoop();
              window.net.updateStatus(`Host Resumed (${cleanUrlRoom}) — Live`);
              if (this.state.started && !this.state.gameOver) {
                this.saveHostSnapshot();
                this.showReloadResumePrompt('host', cleanUrlRoom);
                this.checkBotTurn();
              }
              this.renderLobby();
              this.renderAll();
              return;
            }
            if (myPlayer && !myPlayer.bankrupt) {
              this.localPeerId = myPlayer.id;
              if (this.state.started && !this.state.gameOver) {
                this.saveGuestSnapshot(cleanUrlRoom);
                this.showReloadResumePrompt('guest', cleanUrlRoom);
              }
            } else if (myPlayer && myPlayer.bankrupt) {
              this.clearBankruptedPlayerStorage(cleanUrlRoom, false);
            }
            this.renderLobby();
            this.renderAll();
          }
        }
        setTimeout(() => this.sendJoinRequest(), 250);
      } else if (window.net.isHost) {
        if (window.net.serverAvailable) {
          const srv = await window.net.resumeFromServer({ roomId: window.net.roomId });
          const srvState = srv?.room?.state;
          if (srv?.role === 'host' && srvState && srvState.started && !srvState.gameOver) {
            const localHistLen = Array.isArray(this.state?.history) ? this.state.history.length : 0;
            const srvHistLen = Array.isArray(srvState.history) ? srvState.history.length : 0;
            if (!this.state.started || srvHistLen >= localHistLen) {
              srvState.isMoving = false;
              this.state = srvState;
              this.ensureUniquePlayerColors();
              this._lastSeenRollEventId = this.state.rollEventId || 0;
              this._lastSeenCardEventId = this.state.cardEvent?.id || null;
              this._lastSeenFxEventId = this.state.fxEvent?.id || null;
              this.saveHostSnapshot();
            }
            document.getElementById('modal-lobby')?.classList.add('hidden');
            this.showReloadResumePrompt('host', window.net.roomId);
          } else if (this.state.started && !this.state.gameOver) {
            await window.net.ensureServerRoomCreated(this.state);
            await window.net.pushStateToServer(this.state);
          } else {
            await window.net.ensureServerRoomCreated(this.state);
          }
        }
        if (this.state.started && !this.state.gameOver) {
          this.broadcastState();
          this.checkBotTurn();
        }
      }
    });
  }

  getAvailableRingColor(preferredIdx = 0, excludePlayerId = null) {
    const usedColors = new Set(
      this.state.players
        .filter((p) => p.id !== excludePlayerId)
        .map((p) => p.color.toLowerCase())
    );
    const safeIdx = Number.isInteger(preferredIdx)
      ? Math.abs(preferredIdx) % window.RING_COLORS.length
      : 0;
    const preferred = window.RING_COLORS[safeIdx];
    if (!usedColors.has(preferred.toLowerCase())) {
      return preferred;
    }
    const free = window.RING_COLORS.find((c) => !usedColors.has(c.toLowerCase()));
    return free || preferred;
  }

  sendJoinRequest() {
    if (window.net.isHost) return;
    this.mySessionToken = this.loadOrCreateSessionToken(window.net.roomId);
    this.localPeerId = window.net.getClientSenderId();
    window.net.sendAction({
      type: 'JOIN_PLAYER',
      playerId: this.localPeerId,
      sessionToken: this.mySessionToken,
      name: this.sanitizeName(document.getElementById('input-player-name').value, 'Guest'),
      ringIndex: this.selectedRing
    });
  }

  // Authoritative Sender Verification:
  // Requires private unforgeable Symbol `LOCAL_HOST_SENDER` for host/local actions,
  // and rejects any remote string ID matching 'host', 'local-*', or 'bot-*'.
  isAuthorizedSender(senderId, claimedPlayerId) {
    if (!claimedPlayerId) return false;
    if (senderId === window.LOCAL_HOST_SENDER) {
      return (
        claimedPlayerId === this.getHostPlayerId() ||
        claimedPlayerId === 'host' ||
        claimedPlayerId === this.localPeerId ||
        String(claimedPlayerId).startsWith('local-')
      );
    }
    if (typeof senderId !== 'string') return false;
    if (senderId === 'host' || senderId.startsWith('local-') || senderId.startsWith('bot-')) {
      return false;
    }
    return senderId === claimedPlayerId;
  }

  handleRemoteAction(action, senderId) {
    if (!action || typeof action !== 'object' || !action.type) return;

    // 1. Guest Join: Host builds the guest player object itself (prevents forged cash/level/jail payloads)
    if (action.type === 'JOIN_PLAYER') {
      if (typeof senderId === 'string' && (senderId === 'host' || senderId.startsWith('local-') || senderId.startsWith('bot-'))) return;
      const guestId = typeof senderId === 'string' ? senderId : 'peer-' + Math.floor(Math.random() * 99999);
      const safeToken = typeof action.sessionToken === 'string' ? action.sessionToken.slice(0, 32) : null;

      // Resume full player session (cash, owned properties, houses, jail status, position) on reload/re-entry!
      if (!this.state.gameOver) {
        const reqName = this.sanitizeName(action.name, '');
        const hostId = this.getHostPlayerId();
        const existingPlayer =
          (safeToken && this.state.players.find((p) => p.sessionToken === safeToken && !p.isBot)) ||
          (this.state.started && reqName && this.state.players.find((p) => !p.isBot && p.id !== hostId && p.name.toLowerCase() === reqName.toLowerCase()));

        if (existingPlayer && !existingPlayer.bankrupt) {
          const oldId = existingPlayer.id;
          if (oldId !== guestId) {
            existingPlayer.id = guestId;
            // Migrate every owned property, pending trade, and creditor link to the reconnected peer ID
            Object.values(this.state.properties).forEach((prop) => {
              if (prop && prop.ownerId === oldId) prop.ownerId = guestId;
            });
            this.state.players.forEach((pl) => {
              if (pl.owedTo === oldId) pl.owedTo = guestId;
            });
            this.state.trades.forEach((tr) => {
              if (tr.fromId === oldId) tr.fromId = guestId;
              if (tr.toId === oldId) tr.toId = guestId;
            });
            if (this.state.auction) {
              if (this.state.auction.sellerId === oldId) this.state.auction.sellerId = guestId;
              if (this.state.auction.highBidderId === oldId) this.state.auction.highBidderId = guestId;
            }
            if (Array.isArray(this.state.auctionQueue)) {
              this.state.auctionQueue.forEach((item) => {
                if (item && item.sellerId === oldId) item.sellerId = guestId;
              });
            }
            if (this.state.stats) {
              ['rentCollected', 'propertiesBought'].forEach((statKey) => {
                const map = this.state.stats[statKey];
                if (map && Object.prototype.hasOwnProperty.call(map, oldId)) {
                  map[guestId] = (map[guestId] || 0) + (map[oldId] || 0);
                  delete map[oldId];
                }
              });
            }
          }
          if (safeToken) existingPlayer.sessionToken = safeToken;
          this.addHistory(existingPlayer.color, `${this.esc(existingPlayer.name)} resumed the game`);
          this.broadcastState();
          return;
        }
      }

      if (this.state.started || this.state.players.length >= 6) return;
      if (this.state.players.some((p) => p.id === guestId)) return;

      const safeName = this.sanitizeName(action.name, `Player ${this.state.players.length + 1}`);
      const ringIdx = Number.isInteger(action.ringIndex)
        ? Math.abs(action.ringIndex) % window.RING_COLORS.length
        : this.state.players.length % window.RING_COLORS.length;
      const uniqueColor = this.getAvailableRingColor(ringIdx, guestId);

      this.state.players.push({
        id: guestId,
        sessionToken: safeToken,
        name: safeName,
        color: uniqueColor,
        cash: 1500,
        pos: 0,
        inJail: false,
        jailTurns: 0,
        pardonCards: 0,
        bankrupt: false,
        isBot: false,
        level: 0,
        owedTo: null
      });
      this.broadcastState();
      return;
    }

    if (this.state.gameOver) return;

    // Strict sender identity check:
    // Remote connections are bound directly to their authoritative `senderId` (conn.peer / tabClientId),
    // while local host actions require the unforgeable `LOCAL_HOST_SENDER` Symbol.
    const actorId = senderId === window.LOCAL_HOST_SENDER ? action.playerId : senderId;

    // Allow any player (even if already bankrupted!) to exit/leave the room cleanly
    if (action.type === 'LEAVE_PLAYER') {
      let leavingPlayer = null;
      if (senderId === window.LOCAL_HOST_SENDER && action.playerId) {
        leavingPlayer = this.state.players.find((p) => p.id === action.playerId);
      } else {
        const tok = typeof action.sessionToken === 'string' ? action.sessionToken : null;
        leavingPlayer =
          (tok && this.state.players.find((p) => p.sessionToken === tok && !p.isBot)) ||
          this.state.players.find((p) => p.id === senderId && !p.isBot);
      }
      if (leavingPlayer && leavingPlayer.id !== this.getHostPlayerId()) {
        this.removePlayerFromMatch(leavingPlayer.id, 'exited the game');
      }
      return;
    }

    if (!this.isAuthorizedSender(senderId, actorId)) return;
    const actor = this.state.players.find((p) => p.id === actorId);
    if (!actor || actor.bankrupt || actor.isBot) return;

    if (action.actionId) {
      this.recordAckedAction(action.actionId);
    }

    // Any manual human action clears AFK status and restores full turn window if active
    if ((actor.afkStrikes || 0) > 0) {
      actor.afkStrikes = 0;
      if (this.getActivePlayer()?.id === actor.id) {
        this.resetTurnTimer();
      }
    }

    switch (action.type) {
      case 'CLEAR_AFK':
        actor.afkStrikes = 0;
        if (this.getActivePlayer()?.id === actor.id) {
          this.resetTurnTimer();
        }
        this.broadcastState();
        break;
      case 'ROLL_DICE':
        this.executeRoll(actorId, action.actionId || null);
        break;
      case 'END_TURN':
        this.endTurn(actorId);
        break;
      case 'BUY_PROPERTY':
        this.buyProperty(actorId, Number(action.tileId));
        break;
      case 'START_AUCTION': {
        const active = this.getActivePlayer();
        if (!active || active.id !== actorId || this.state.isMoving || this.state.auction) break;
        const rawList = Array.from(
          new Set(
            Array.isArray(action.tileIds) && action.tileIds.length > 0
              ? action.tileIds.map(Number)
              : [Number(action.tileId)]
          )
        );
        const startPrice = Math.max(0, Math.min(8000, Math.floor(Number(action.startPrice) || 0)));
        const resetTime = [3, 6, 9].includes(Number(action.resetTime)) ? Number(action.resetTime) : 6;

        const validOwnTiles = rawList.filter((tid) => {
          const p = this.state.properties[tid];
          return p && p.ownerId === actorId && this.canTransferOrAuctionTile(actorId, tid);
        });

        if (validOwnTiles.length > 0) {
          const [firstTid, ...restTids] = validOwnTiles;
          this.state.auctionQueue = restTids.map((tId) => ({
            tileId: tId,
            startPrice,
            resetTime,
            sellerId: actorId
          }));
          this.startAuction(firstTid, startPrice, resetTime, actorId);
        } else {
          const tid = rawList[0];
          if (!this.state.properties[tid] && this.state.pendingBuyTile === tid) {
            this.state.auctionQueue = [];
            this.startAuction(tid, 10, 6, null);
          }
        }
        break;
      }
      case 'PLACE_BID':
        this.placeBid(actorId, Number(action.amount), action);
        break;
      case 'BUILD_HOUSE':
        this.buildHouse(actorId, Number(action.tileId));
        break;
      case 'SELL_HOUSE':
        this.sellHouse(actorId, Number(action.tileId));
        break;
      case 'TOGGLE_MORTGAGE':
        this.toggleMortgage(actorId, Number(action.tileId));
        break;
      case 'SELL_PROPERTY_TO_BANK':
        this.sellPropertyToBank(actorId, Number(action.tileId));
        break;
      case 'BAILOUT_JAIL':
        this.payJailBailout(actorId, Boolean(action.usePardon));
        break;
      case 'PROPOSE_TRADE':
        this.proposeTrade(actorId, action.trade);
        break;
      case 'RESPOND_TRADE':
        this.resolveTrade(actorId, action.tradeId, Boolean(action.accept));
        break;
      case 'UPDATE_PROFILE': {
        if (this.state.started) break;
        if (typeof action.name === 'string') {
          actor.name = this.sanitizeName(action.name, actor.name);
        }
        if (Number.isInteger(action.ringIndex)) {
          actor.color = this.getAvailableRingColor(action.ringIndex, actor.id);
        }
        this.broadcastState();
        break;
      }
      case 'BANKRUPT': {
        let targetBankruptId = actorId;
        if (senderId === window.LOCAL_HOST_SENDER && action.playerId) {
          if (
            action.playerId === this.getHostPlayerId() ||
            action.playerId === 'host' ||
            action.playerId === this.localPeerId ||
            String(action.playerId).startsWith('local-')
          ) {
            targetBankruptId = action.playerId;
          }
        } else if (action.sessionToken) {
          const byTok = this.state.players.find((pl) => pl.sessionToken === action.sessionToken);
          if (byTok) targetBankruptId = byTok.id;
        }
        this.declareBankruptcy(targetBankruptId);
        break;
      }
    }
  }

  recordAckedAction(actionId) {
    if (!actionId || typeof actionId !== 'string') return;
    if (!Array.isArray(this.state.ackedActionIds)) {
      this.state.ackedActionIds = [];
    }
    if (!this.state.ackedActionIds.includes(actionId)) {
      this.state.ackedActionIds.push(actionId);
      if (this.state.ackedActionIds.length > 40) {
        this.state.ackedActionIds.splice(0, this.state.ackedActionIds.length - 40);
      }
    }
  }

  broadcastState(options = {}) {
    this.ensureUniquePlayerColors();
    if (!this.state.started || !document.getElementById('modal-lobby')?.classList.contains('hidden')) {
      this.renderLobby();
    }
    this.renderAll();
    if (window.net.isHost) {
      if (this.state.gameOver) {
        this.clearHostSnapshot();
        window.net.syncState(this.state);
        window.net.scheduleServerRoomCleanup?.(window.net.roomId);
      } else {
        if (!options.skipDbPush) {
          this.saveHostSnapshot();
        }
        window.net.syncState(this.state, options);
      }
    }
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
    return this.state.players[this.state.turnIndex] || this.state.players[0];
  }

  getControlledPlayer() {
    if (!window.net.isHost) {
      const myPlayer = this.state.players.find((p) => p.sessionToken === this.mySessionToken);
      if (myPlayer) {
        this.localPeerId = myPlayer.id;
        return myPlayer;
      }
      this.localPeerId = window.net.getClientSenderId();
    }
    const active = this.getActivePlayer();
    if (active && !active.isBot && (active.id === this.localPeerId || String(active.id).startsWith('local-'))) {
      return active;
    }
    return this.state.players.find((p) => p.id === this.localPeerId) || active;
  }

  startGame() {
    if (!window.net.isHost || this.state.started) return;
    if (this.state.players.length < 2) {
      this.addBotPlayer('Romeo');
      this.addBotPlayer('Binith');
    }
    this.state.started = true;
    this.state.gameOver = false;
    this.state.winnerName = null;
    this.state.turnIndex = 0;
    this.state.isMoving = false;
    this.state.hasRolled = false;
    this.state.doublesCount = 0;
    this.initCardDecks();
    this._matchSummaryShown = false;
    this.state.endedByHost = false;
    this.state.stats = {
      turnsPlayed: 0,
      rentCollected: {},
      highestRent: null,
      propertiesBought: {}
    };

    const validTimers = [0, 45, 60, 90];
    const chosenTimer = validTimers.includes(Number(this.selectedTurnTimerSec)) ? Number(this.selectedTurnTimerSec) : 0;
    this.state.turnTimerSec = chosenTimer;
    this.state.players.forEach((p) => { p.afkStrikes = 0; });

    if (document.getElementById('opt-fast-mode').checked) {
      const purchasable = this.fisherYatesShuffle(window.BOARD_TILES.filter((t) => t.price).map((t) => t.id));
      this.state.players.forEach((p) => {
        for (let k = 0; k < 2 && purchasable.length > 0; k++) {
          const tid = purchasable.pop();
          this.state.properties[tid] = { ownerId: p.id, houses: 0, mortgaged: false };
        }
      });
    }

    this.resetTurnTimer();
    document.getElementById('modal-lobby').classList.add('hidden');
    window.net.purgeStaleServerRooms?.();
    this.broadcastState();
    this.checkBotTurn();
  }

  addBotPlayer(customName = null) {
    if (this.state.players.length >= 6) return;
    const names = ['Romeo', 'Binith', 'Atlas', 'Vega', 'Orion'];
    const idx = this.state.players.length;
    const color = this.getAvailableRingColor(idx);
    this.state.players.push({
      id: 'bot-' + Date.now() + '-' + idx,
      name: customName || names[(idx - 1) % names.length],
      color,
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
    this.broadcastState();
  }

  addLocalHuman() {
    if (this.state.players.length >= 6) return;
    const idx = this.state.players.length;
    const color = this.getAvailableRingColor(idx);
    const inputEl = document.getElementById('local-human-name');
    const name = this.sanitizeName(inputEl?.value, `Player ${idx + 1}`);
    if (inputEl) inputEl.value = '';
    this.state.players.push({
      id: 'local-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      name,
      color,
      cash: 1500,
      pos: 0,
      inJail: false,
      jailTurns: 0,
      pardonCards: 0,
      bankrupt: false,
      isBot: false,
      level: 0,
      owedTo: null,
      owedUnpaid: 0
    });
    this.broadcastState();
  }

  // Rule: Lock movement & turn transitions while token is moving, player is in debt, or an auction/unowned decision is pending
  executeRoll(playerId, actionId = null) {
    const player = this.getActivePlayer();
    if (
      !this.state.started ||
      this.state.gameOver ||
      !player ||
      player.id !== playerId ||
      player.cash < 0 ||
      this.state.isMoving ||
      this.state.hasRolled ||
      this.state.auction ||
      this.state.pendingBuyTile !== null
    ) {
      return;
    }

    const d1 = Math.floor(Math.random() * 6) + 1;
    const d2 = Math.floor(Math.random() * 6) + 1;
    const total = d1 + d2;
    const isDoubles = d1 === d2;

    // Pre-compute deterministic move steps so remote clients can animate smooth continuous hops immediately
    let plannedMoveSteps = total;
    if (player.inJail) {
      if (!isDoubles && (player.jailTurns + 1) < 3) {
        plannedMoveSteps = 0;
      }
    } else if (isDoubles && (this.state.doublesCount + 1) >= 3) {
      plannedMoveSteps = 0;
    }

    this.state.lastDice = [d1, d2];
    this.state.rollEventId = (this.state.rollEventId || 0) + 1;
    this.state.rollEvent = {
      id: this.state.rollEventId,
      actionId: actionId || null,
      playerId: player.id,
      dice: [d1, d2],
      fromPos: player.pos,
      moveSteps: plannedMoveSteps,
      isDoubles,
      sentAt: Date.now()
    };
    if (!this.state.stats) {
      this.state.stats = { turnsPlayed: 0, rentCollected: {}, highestRent: null, propertiesBought: {} };
    }
    this.state.stats.turnsPlayed = (this.state.stats.turnsPlayed || 0) + 1;
    this._lastSeenRollEventId = this.state.rollEventId;
    this.state.isMoving = true;
    window.sfx.diceRoll();
    this.renderer3d.rollDiceVisual(d1, d2);
    this.addHistory(player.color, `${this.esc(player.name)} rolled ${d1} & ${d2}`);
    this.broadcastState({ skipDbPush: true });

    // Start pawn movement 230ms after the dice roll
    const DICE_SETTLE_MS = 230;
    setTimeout(() => {
      if (player.bankrupt || this.state.gameOver) {
        this.state.isMoving = false;
        this.broadcastState();
        return;
      }

      if (this.shouldFollowPawn(player.id)) {
        this.renderer3d.startFollowPawn(player.id);
      }

      // Official Monopoly Jail Rule:
      // Rolling doubles in Jail frees you and moves you that roll,
      // AND your turn ends after resolving that landing (NO extra doubles roll!).
      if (player.inJail) {
        if (isDoubles) {
          player.inJail = false;
          player.jailTurns = 0;
          this.state.doublesCount = 0;
          this.addHistory(player.color, `${this.esc(player.name)} rolled doubles and left Jail`);
          this.movePlayerSteps(player, total, /* grantExtraRoll */ false);
        } else {
          player.jailTurns += 1;
          if (player.jailTurns >= 3) {
            this.debitPlayer(player, 50, null);
            this.state.bailoutPool += 50;
            player.inJail = false;
            player.jailTurns = 0;
            this.addHistory(player.color, `${this.esc(player.name)} paid $ 50 bailout and moved ${total}`);
            this.movePlayerSteps(player, total, /* grantExtraRoll */ false);
          } else {
            this.state.isMoving = false;
            this.state.hasRolled = true;
            this.ensurePostRollTimerGrace(player);
            this.renderer3d.stopFollowPawn(650);
            this.broadcastState();
          }
        }
        return;
      }

      if (isDoubles) {
        this.state.doublesCount += 1;
        if (this.state.doublesCount >= 3) {
          this.sendToJail(player);
          this.state.isMoving = false;
          this.state.hasRolled = true;
          this.ensurePostRollTimerGrace(player);
          this.renderer3d.stopFollowPawn(750);
          this.addHistory(player.color, `${this.esc(player.name)} went to Jail (3 doubles)`);
          this.broadcastState();
          return;
        }
      }

      this.movePlayerSteps(player, total, /* grantExtraRoll */ isDoubles);
    }, DICE_SETTLE_MS);
  }

  movePlayerSteps(player, steps, grantExtraRoll = false) {
    if (this.moveTimer) {
      clearInterval(this.moveTimer);
      this.moveTimer = null;
    }

    // Lock isMoving = true so neither Roll nor End Turn can fire mid-flight!
    this.state.isMoving = true;

    let remaining = steps;
    const performStep = () => {
      if (player.bankrupt || this.state.gameOver) {
        if (this.moveTimer) {
          clearInterval(this.moveTimer);
          this.moveTimer = null;
        }
        this.state.isMoving = false;
        return;
      }
      if (remaining <= 0) {
        if (this.moveTimer) {
          clearInterval(this.moveTimer);
          this.moveTimer = null;
        }
        this.state.isMoving = false;
        // Only unlock extra roll AFTER the token has finished landing
        this.state.hasRolled = !grantExtraRoll;
        this.resolveTileLanding(player);
        return;
      }
      remaining -= 1;
      player.pos = (player.pos + 1) % window.BOARD_TILES.length;
      window.sfx.step();
      if (player.pos === 0) {
        this.creditPlayer(player, 200);
        window.sfx.cash();
        this.emitBoardFx(0, '#4ade80', 200);
        this.addHistory(player.color, `${this.esc(player.name)} passed Go and collected $ 200`);
      }
      this.broadcastState({ skipDbPush: true });
    };

    // Take the first step right at 230ms so there is no extra interval lag before movement starts
    performStep();
    if (remaining >= 0 && this.state.isMoving) {
      this.moveTimer = setInterval(performStep, 260);
    }
  }

  sendToJail(player) {
    player.pos = 10;
    player.inJail = true;
    player.jailTurns = 0;
    this.state.doublesCount = 0;
    this.state.hasRolled = true;
    this.state.pendingBuyTile = null;
    window.sfx.alert();
  }

  creditPlayer(player, amount, visited = null) {
    const gain = Math.floor(Number(amount) || 0);
    if (!player || gain <= 0) return;
    const seen = visited || new Set();
    if (seen.has(player.id)) {
      player.cash += gain;
      if (player.cash >= 0) {
        player.owedTo = null;
        player.owedUnpaid = 0;
      }
      return;
    }
    seen.add(player.id);

    if (player.owedTo && (player.owedUnpaid || 0) > 0) {
      const creditor = this.state.players.find((p) => p.id === player.owedTo && !p.bankrupt);
      const settle = Math.min(player.owedUnpaid, gain);
      player.owedUnpaid = Math.max(0, player.owedUnpaid - settle);
      if (creditor && settle > 0) {
        this.creditPlayer(creditor, settle, seen);
      }
    }

    player.cash += gain;
    if (player.cash >= 0) {
      player.owedTo = null;
      player.owedUnpaid = 0;
    }
  }

  debitPlayer(player, amount, creditorId = null) {
    const due = Math.max(0, Math.floor(Number(amount) || 0));
    if (!player || due <= 0) return 0;
    const paidNow = Math.max(0, Math.min(player.cash, due));
    const shortfall = due - paidNow;
    player.cash -= due;

    if (creditorId) {
      const creditor = this.state.players.find((p) => p.id === creditorId && !p.bankrupt);
      if (creditor && paidNow > 0) {
        this.creditPlayer(creditor, paidNow);
      }
    }

    if (player.cash < 0) {
      if (creditorId) {
        if (!player.owedTo || player.owedTo === creditorId) {
          player.owedTo = creditorId;
          player.owedUnpaid = (player.owedUnpaid || 0) + shortfall;
        } else {
          player.owedTo = creditorId;
          player.owedUnpaid = shortfall;
        }
      } else if (!player.owedTo) {
        player.owedTo = null;
        player.owedUnpaid = 0;
      }
    } else {
      player.owedTo = null;
      player.owedUnpaid = 0;
    }
    return paidNow;
  }

  resolveTileLanding(player) {
    const tile = window.BOARD_TILES[player.pos];
    if (this.shouldFollowPawn(player.id)) {
      this.renderer3d.stopFollowPawn(750);
    }

    // Highlight the landed tile on the 3D board
    this.emitBoardFx(player.pos, tile.color || player.color, 0);
    this.ensurePostRollTimerGrace(player);

    if (tile.type === 'property' || tile.type === 'railroad' || tile.type === 'utility') {
      const prop = this.state.properties[tile.id];
      if (!prop) {
        this.state.pendingBuyTile = tile.id;
        this.broadcastState();
        return;
      } else if (prop.ownerId !== player.id && !prop.mortgaged) {
        const owner = this.state.players.find((p) => p.id === prop.ownerId);
        if (owner && owner.inJail) {
          this.addHistory(player.color, `${this.esc(owner.name)} is in Jail — no rent collected on ${this.esc(tile.name)}`);
          this.broadcastState();
          return;
        }
        if (player.inJail) {
          this.addHistory(player.color, `${this.esc(player.name)} is in Jail — no rent charged on ${this.esc(tile.name)}`);
          this.broadcastState();
          return;
        }
        if (owner && !owner.bankrupt) {
          const rent = this.calculateRent(tile, prop);
          this.debitPlayer(player, rent, owner.id);
          if (!this.state.stats) {
            this.state.stats = { turnsPlayed: 0, rentCollected: {}, highestRent: null, propertiesBought: {} };
          }
          this.state.stats.rentCollected[owner.id] = (this.state.stats.rentCollected[owner.id] || 0) + rent;
          if (!this.state.stats.highestRent || rent > this.state.stats.highestRent.amount) {
            this.state.stats.highestRent = { amount: rent, ownerName: owner.name, tileName: tile.name };
          }
          window.sfx.cash();
          this.emitBoardFx(player.pos, owner.color, -rent);
          this.addHistory(player.color, `${this.esc(player.name)} paid $ ${rent} rent on ${this.formatPropBadge(tile)} to ${this.esc(owner.name)}`);
        }
      }
    } else if (tile.type === 'tax') {
      this.debitPlayer(player, tile.amount, null);
      this.state.bailoutPool += tile.amount;
      window.sfx.alert();
      this.emitBoardFx(player.pos, '#f87171', -tile.amount);
      this.addHistory(player.color, `${this.esc(player.name)} paid $ ${tile.amount} ${this.esc(tile.name)}`);
    } else if (tile.type === 'bailout') {
      const pool = this.state.bailoutPool;
      this.creditPlayer(player, pool);
      this.state.bailoutPool = 75;
      window.sfx.cash();
      this.emitBoardFx(player.pos, '#4ade80', pool);
      this.addHistory(player.color, `${this.esc(player.name)} collected $ ${pool} from Free Parking`);
    } else if (tile.type === 'gotojail') {
      this.sendToJail(player);
      this.addHistory(player.color, `${this.esc(player.name)} was sent to Jail`);
    } else if (tile.type === 'chance' || tile.type === 'chest') {
      // Brief pause after landing on Chance / Community Chest so the card draw never feels jarring or instant
      if (this._cardDrawDelayTimer) {
        clearTimeout(this._cardDrawDelayTimer);
        this._cardDrawDelayTimer = null;
      }
      this.state.isMoving = true;
      this.broadcastState({ skipDbPush: true });
      this._cardDrawDelayTimer = setTimeout(() => {
        this._cardDrawDelayTimer = null;
        const stillActive = this.state.players.some((p) => p.id === player.id && !p.bankrupt);
        if (this.state.gameOver || !stillActive) {
          this.state.isMoving = false;
          this.broadcastState();
          return;
        }
        this.state.isMoving = false;
        this.triggerCardEvent(player, tile);
      }, 280);
      return;
    }

    this.broadcastState();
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
      const diceSum = this.state.lastDice[0] + this.state.lastDice[1];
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
    Object.values(this.state.properties).forEach((p) => {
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
      if (groupTiles.some((gt) => (this.state.properties[gt.id]?.houses || 0) > 0)) {
        return false;
      }
    }
    return true;
  }

  canBuildOnTile(playerId, tileId) {
    const active = this.getActivePlayer();
    const player = this.state.players.find((p) => p.id === playerId);
    const tile = window.BOARD_TILES[tileId];
    const prop = this.state.properties[tileId];

    if (!this.state.started || this.state.gameOver || !active || active.id !== playerId || this.state.isMoving || this.state.auction) {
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
    if (prop.houses >= 5) {
      return { ok: false, reason: 'Max hotel built' };
    }

    const minLevel = Math.min(...groupTiles.map((gt) => this.state.properties[gt.id]?.houses || 0));
    if (prop.houses > minLevel) {
      return { ok: false, reason: 'Build evenly across set' };
    }

    const supply = this.getBankBuildingSupply();
    if (prop.houses < 4 && supply.housesLeft <= 0) {
      return { ok: false, reason: '0 bank houses left' };
    }
    if (prop.houses === 4 && supply.hotelsLeft <= 0) {
      return { ok: false, reason: '0 bank hotels left' };
    }

    if (player.cash < tile.houseCost) {
      return { ok: false, reason: `Need $${tile.houseCost}` };
    }

    return { ok: true, reason: '' };
  }

  canSellOnTile(playerId, tileId) {
    const active = this.getActivePlayer();
    const player = this.state.players.find((p) => p.id === playerId);
    const tile = window.BOARD_TILES[tileId];
    const prop = this.state.properties[tileId];

    const isTurnOrDebt = (active && active.id === playerId) || (player && player.cash < 0);
    if (!this.state.started || this.state.gameOver || !isTurnOrDebt || this.state.isMoving || this.state.auction) {
      return { ok: false, reason: 'Your turn or in debt only' };
    }
    if (!player || !tile || !prop || prop.ownerId !== playerId || prop.houses <= 0) {
      return { ok: false, reason: 'No buildings' };
    }

    const groupTiles = this.getGroupTiles(tile.group);
    const maxLevel = Math.max(...groupTiles.map((gt) => this.state.properties[gt.id]?.houses || 0));
    if (prop.houses < maxLevel) {
      return { ok: false, reason: 'Sell evenly across set' };
    }

    if (prop.houses === 5) {
      const supply = this.getBankBuildingSupply();
      if (supply.housesLeft < 4) {
        return { ok: true, reason: '', splitTo: supply.housesLeft };
      }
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
    if (!this.state.started || this.state.gameOver || !player || !tile || !prop || prop.ownerId !== playerId || this.state.isMoving || this.state.auction) {
      return { ok: false, reason: !player || !prop || prop.ownerId !== playerId ? 'Not owner' : 'Your turn only' };
    }

    if (!prop.mortgaged) {
      if (!isTurn && !inDebt) {
        return { ok: false, reason: 'Your turn or below $0 only' };
      }
      if (tile.group) {
        const groupTiles = this.getGroupTiles(tile.group);
        if (groupTiles.some((gt) => (this.state.properties[gt.id]?.houses || 0) > 0)) {
          return { ok: false, reason: 'Sell all buildings in set first' };
        }
      } else if (prop.houses > 0) {
        return { ok: false, reason: 'Sell buildings first' };
      }
      return { ok: true, reason: '' };
    } else {
      if (!isTurn) {
        return { ok: false, reason: 'Your turn only' };
      }
      const unmortgageCost = Math.floor(Math.floor(tile.price * 0.5) * 1.1);
      if (player.cash < unmortgageCost) {
        return { ok: false, reason: `Need $${unmortgageCost}` };
      }
      return { ok: true, reason: '' };
    }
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
        }, 1500);
      }
    }, 320);
  }

  // Fix #4: Chance & Community Chest "Advance to..." cards now resolve the destination landing!
  triggerCardEvent(player, tile) {
    const isChest = tile.type === 'chest';
    const card = this.drawFromDeck(isChest ? 'chest' : 'chance');
    this.addHistory(player.color, `${this.esc(player.name)}: ${this.esc(card.text)}`);

    const deckType = isChest ? 'chest' : 'chance';
    this.state.cardEvent = {
      id: Date.now() + '-' + Math.floor(Math.random() * 10000),
      deckType,
      title: card.title,
      text: card.text,
      targetPlayerId: player.id
    };
    this._lastSeenCardEventId = this.state.cardEvent.id;

    // Show both the 3D board card draw AND the flipping card reveal on all devices
    this.presentCardFlip(deckType, card, player.id);

    if (card.cash) {
      if (card.cash > 0) {
        this.creditPlayer(player, card.cash);
      } else {
        this.debitPlayer(player, Math.abs(card.cash), null);
      }
      this.emitBoardFx(player.pos, card.cash > 0 ? '#4ade80' : '#f87171', card.cash);
      window.sfx.cash();
    } else if (card.pardon) {
      player.pardonCards += 1;
    } else if (card.jail) {
      this.sendToJail(player);
    } else if (card.birthdayGift) {
      const indebtedBots = [];
      this.state.players.forEach((o) => {
        if (o.id !== player.id && !o.bankrupt) {
          this.debitPlayer(o, card.birthdayGift, player.id);
          if (o.isBot && o.cash < 0) indebtedBots.push(o);
        }
      });
      indebtedBots.forEach((b) => {
        if (!b.bankrupt && !this.state.gameOver) {
          this.liquidateBotDebt(b);
          if (b.cash < 0) this.declareBankruptcy(b.id);
        }
      });
      window.sfx.cash();
    } else if (card.poolTax) {
      this.debitPlayer(player, card.poolTax, null);
      this.state.bailoutPool += card.poolTax;
    } else if (card.repair) {
      let cost = 0;
      Object.values(this.state.properties).forEach((p) => {
        if (p.ownerId === player.id) cost += p.houses === 5 ? card.repair[1] : p.houses * card.repair[0];
      });
      this.debitPlayer(player, cost, null);
      this.state.bailoutPool += cost;
    } else if (typeof card.moveTo === 'number') {
      if (card.collectGo && card.moveTo <= player.pos) {
        this.creditPlayer(player, 200);
        window.sfx.cash();
        this.addHistory(player.color, `${this.esc(player.name)} passed Go and collected $ 200`);
      }
      player.pos = card.moveTo;
      if (card.moveTo !== 0) {
        // Resolve rent or unowned buy/auction on the destination tile!
        this.resolveTileLanding(player);
        return;
      }
    }

    this.broadcastState();
  }

  // Fix #9: Strict active-turn + pendingBuyTile validation on BUY_PROPERTY
  buyProperty(playerId, tileId) {
    const active = this.getActivePlayer();
    const player = this.state.players.find((p) => p.id === playerId);
    const tile = window.BOARD_TILES[tileId];
    if (
      !active ||
      active.id !== playerId ||
      this.state.isMoving ||
      this.state.auction ||
      this.state.pendingBuyTile !== tileId ||
      !player ||
      !tile ||
      this.state.properties[tileId] ||
      player.cash < tile.price
    ) {
      return;
    }

    player.cash -= tile.price;
    this.state.properties[tileId] = { ownerId: player.id, houses: 0, mortgaged: false };
    if (!this.state.stats) {
      this.state.stats = { turnsPlayed: 0, rentCollected: {}, highestRent: null, propertiesBought: {} };
    }
    this.state.stats.propertiesBought[player.id] = (this.state.stats.propertiesBought[player.id] || 0) + 1;
    this.state.pendingBuyTile = null;
    window.sfx.cash();
    this.addHistory(player.color, `${this.esc(player.name)} bought ${this.formatPropBadge(tile)} for $ ${tile.price}`);
    document.getElementById('modal-buy').classList.add('hidden');
    this.broadcastState();
  }

  setAuctionStatusHint(msg, durationMs = 1800) {
    this._auctionStatusHint = msg || '';
    this._auctionStatusHintUntil = msg ? Date.now() + durationMs : 0;
  }

  syncAuctionLocalClock(auc, force = false) {
    if (!auc) {
      this._auctionLocalTiming = null;
      return;
    }
    const now = Date.now();
    const totalMs = (auc.resetTime || 6) * 1000;
    const aucKey = auc.auctionId || String(auc.tileId);
    const seq = Number(auc.bidSeq || 0);

    if (window.net?.isHost) {
      this._auctionLocalTiming = {
        auctionId: aucKey,
        bidSeq: seq,
        phase: auc.phase || (auc.startsAt && now < auc.startsAt ? 'warmup' : 'live'),
        localStartsAt: auc.startsAt || now,
        localEndsAt: auc.endsAt || now,
        totalMs
      };
      return;
    }

    // Clock-skew-free duration conversion using relative remainingMs/warmupMs minus half RTT
    const oneWayMs = Math.min(250, Math.max(0, Math.round((window.net?.rttMs || 80) * 0.5)));
    const rawWarmup = typeof auc.warmupMs === 'number'
      ? auc.warmupMs
      : (auc.startsAt && auc.hostNow ? Math.max(0, auc.startsAt - auc.hostNow) : 0);
    const rawRem = auc.phase === 'closing'
      ? 0
      : typeof auc.remainingMs === 'number'
      ? auc.remainingMs
      : (auc.endsAt && auc.hostNow ? Math.max(0, auc.endsAt - auc.hostNow) : totalMs);

    const adjWarmup = Math.max(0, rawWarmup - oneWayMs);
    const adjRem = Math.max(0, rawRem - oneWayMs);
    const newStartsAt = now + adjWarmup;
    const newEndsAt = auc.phase === 'closing' ? now : newStartsAt + adjRem;
    const phase = auc.phase || (adjWarmup > 0 ? 'warmup' : 'live');

    const cur = this._auctionLocalTiming;
    const drift = cur ? Math.abs(cur.localEndsAt - newEndsAt) : Infinity;

    if (
      force ||
      !cur ||
      cur.auctionId !== aucKey ||
      seq > cur.bidSeq ||
      cur.phase !== phase ||
      drift > 450
    ) {
      this._auctionLocalTiming = {
        auctionId: aucKey,
        bidSeq: seq,
        phase,
        localStartsAt: newStartsAt,
        localEndsAt: newEndsAt,
        totalMs
      };
    }
  }

  reconcileOptimisticBid(auc, ackedIds = [], rejectedActionId = null, rejectReason = null) {
    if (!this._optimisticBid) return;
    const opt = this._optimisticBid;
    const acked = Array.isArray(ackedIds) && opt.actionId && ackedIds.includes(opt.actionId);

    if (rejectedActionId && rejectedActionId === opt.actionId) {
      this._optimisticBid = null;
      this.setAuctionStatusHint(rejectReason || 'Outbid — try again', 2000);
      this.syncAuctionLocalClock(auc, true);
      return;
    }
    if (!auc || (auc.auctionId && opt.auctionId && auc.auctionId !== opt.auctionId)) {
      this._optimisticBid = null;
      this.setAuctionStatusHint('', 0);
      return;
    }
    if (acked || (Number(auc.bidSeq || 0) > opt.baseBidSeq && auc.highBid >= opt.expectedBid)) {
      this._optimisticBid = null;
      if (this._auctionStatusHint === 'Confirming bid...') {
        this.setAuctionStatusHint('', 0);
      }
      return;
    }
    if (Date.now() >= opt.expiresAt) {
      this._optimisticBid = null;
      this.setAuctionStatusHint('', 0);
      this.syncAuctionLocalClock(auc, true);
    }
  }

  handleIncomingAuctionSync(payload) {
    if (!payload || typeof payload !== 'object' || window.net?.isHost) return;
    const incomingAuc = payload.auction || null;
    const prevAuc = this.state?.auction || null;
    const prevSeq = prevAuc && incomingAuc && prevAuc.auctionId === incomingAuc.auctionId
      ? Number(prevAuc.bidSeq || 0)
      : -1;

    if (this._authoritativeState) {
      this._authoritativeState.auction = incomingAuc;
      if (Array.isArray(payload.ackedActionIds)) {
        this._authoritativeState.ackedActionIds = payload.ackedActionIds;
      }
    }
    this.state.auction = incomingAuc;
    window.net.setAuctionFastMode(Boolean(incomingAuc));

    this.reconcileOptimisticBid(
      incomingAuc,
      payload.ackedActionIds,
      payload.rejectedActionId || null,
      payload.rejectReason || null
    );

    if (incomingAuc) {
      this.syncAuctionLocalClock(incomingAuc, true);
      if (
        Number(incomingAuc.bidSeq || 0) > prevSeq &&
        prevSeq >= 0 &&
        incomingAuc.highBidderId &&
        incomingAuc.highBidderId !== this.localPeerId
      ) {
        window.sfx?.step?.();
      }
    } else {
      this._auctionLocalTiming = null;
      this._optimisticBid = null;
      this.setAuctionStatusHint('', 0);
    }

    this.ensureClientAuctionTicker();
    this.renderAuctionModal();
  }

  ensureClientAuctionTicker() {
    if (this.state.auction && !this.clientAuctionTicker) {
      this.clientAuctionTicker = setInterval(() => {
        if (!this.state.auction) {
          clearInterval(this.clientAuctionTicker);
          this.clientAuctionTicker = null;
          document.getElementById('modal-auction').classList.add('hidden');
          return;
        }
        this.renderAuctionModal();
      }, 50);
    } else if (!this.state.auction && this.clientAuctionTicker) {
      clearInterval(this.clientAuctionTicker);
      this.clientAuctionTicker = null;
    }
  }

  // Low-Latency Synchronized Multi-Device Auction:
  // Uses relative remainingMs (immune to device clock skew), dedicated AUCTION_SYNC WS channel,
  // fast polling mode, and a 1.4s anti-latency closing grace window so last-second bids are never lost.
  startAuction(tileId, customStartPrice = 10, customResetTime = 6, sellerId = null) {
    if (this.state.auction) return;
    const tile = window.BOARD_TILES[tileId];
    if (!tile) return;

    if (!sellerId || this.state.pendingBuyTile === tileId) {
      this.state.pendingBuyTile = null;
    }
    document.getElementById('modal-buy').classList.add('hidden');
    document.getElementById('modal-own-auction').classList.add('hidden');

    const resetSec = Math.max(3, Number(customResetTime) || 6);
    const initBid = Math.max(0, Number(customStartPrice) || 0);
    const allOnLan = Boolean(window.net.hasAllRemotePeersOnLan?.());
    const hasRemotePeers =
      window.net.connections.size > 0 ||
      (window.net.lanPeers?.size || 0) > 0 ||
      window.net.serverAvailable ||
      window.net.localRealtimeAvailable;
    const syncGraceMs = allOnLan ? 120 : hasRemotePeers ? 350 : 80;
    const now = Date.now();
    const startsAt = now + syncGraceMs;
    const endsAt = startsAt + resetSec * 1000;

    this._closingDrainPolls = 0;
    this._auctionLastDbPushAt = now;
    this.setAuctionStatusHint('', 0);

    this.state.auction = {
      auctionId: 'auc-' + now + '-' + Math.floor(Math.random() * 10000),
      bidSeq: 0,
      phase: syncGraceMs > 0 ? 'warmup' : 'live',
      tileId: Number(tileId),
      sellerId,
      startPrice: initBid,
      highBid: initBid,
      highBidderId: null,
      highBidderName: 'No bidder yet',
      highBidderColor: '#3898c9',
      resetTime: resetSec,
      startsAt,
      endsAt,
      closingStartedAt: null,
      closingUntil: null,
      hostNow: now,
      remainingMs: resetSec * 1000,
      warmupMs: syncGraceMs,
      timeLeft: resetSec
    };

    this.state.turnDeadlineAt = null;
    window.net.setAuctionFastMode(true);
    this.syncAuctionLocalClock(this.state.auction, true);
    window.net.broadcastAuctionSync({
      auction: this.state.auction,
      ackedActionIds: this.state.ackedActionIds
    });
    this.ensureClientAuctionTicker();
    this.renderAuctionModal();
    this.broadcastState();
    this.startAuctionTicker();
  }

  startAuctionTicker() {
    if (!window.net?.isHost || !this.state.auction) return;
    if (this.auctionInterval) clearInterval(this.auctionInterval);
    this.auctionInterval = setInterval(() => {
      const auc = this.state.auction;
      if (!auc || !window.net?.isHost) {
        clearInterval(this.auctionInterval);
        this.auctionInterval = null;
        return;
      }

      const tile = window.BOARD_TILES[auc.tileId];
      if (!tile) {
        clearInterval(this.auctionInterval);
        this.auctionInterval = null;
        return;
      }

      const tickNow = Date.now();
      // Do not count down or allow bot bids until the sync warm-up finishes
      if (tickNow < auc.startsAt) {
        auc.phase = 'warmup';
        this.renderAuctionModal();
        return;
      }

      // Transition from warm-up to live countdown
      if (auc.phase === 'warmup') {
        auc.phase = 'live';
        this.syncAuctionLocalClock(auc, true);
        window.net.broadcastAuctionSync({
          auction: auc,
          ackedActionIds: this.state.ackedActionIds
        });
      }

      // Anti-latency Closing Grace Window: drain any in-flight HTTP/WS bids before finalizing!
      if (auc.phase === 'closing') {
        const elapsedClosing = tickNow - (auc.closingStartedAt || tickNow);
        if (this._closingDrainPolls < 2 && elapsedClosing >= 600) {
          this._closingDrainPolls = 2;
          window.net.pollHostActionsOnce?.();
        }
        const graceExpired = tickNow >= (auc.closingUntil || tickNow);
        const pollDoneOrTimedOut = !window.net.actionPollInFlight || tickNow >= (auc.closingUntil || tickNow) + 450;
        if (graceExpired && pollDoneOrTimedOut) {
          clearInterval(this.auctionInterval);
          this.auctionInterval = null;
          this.finalizeAuction();
        } else {
          this.renderAuctionModal();
        }
        return;
      }

      const preBotRemMs = auc.endsAt - tickNow;
      let botBidPlaced = false;
      // Bots never snipe in the final 900ms so human bids feel fair
      if (preBotRemMs > 900) {
        this.state.players.forEach((p) => {
          if (
            !botBidPlaced &&
            p.isBot &&
            !p.bankrupt &&
            p.id !== auc.sellerId &&
            auc.highBidderId !== p.id
          ) {
            const plan = this.getBotAuctionPlan(p, tile, auc.highBid);
            const bidChance = plan?.urgent ? 0.34 : 0.18;
            if (plan && Math.random() < bidChance) {
              const bidNow = Date.now();
              auc.highBid += plan.inc;
              auc.highBidderId = p.id;
              auc.highBidderName = p.name;
              auc.highBidderColor = p.color;
              auc.bidSeq = (auc.bidSeq || 0) + 1;
              auc.phase = 'live';
              auc.closingStartedAt = null;
              auc.closingUntil = null;
              auc.endsAt = bidNow + auc.resetTime * 1000;
              auc.timeLeft = auc.resetTime;
              botBidPlaced = true;
            }
          }
        });
      }

      if (botBidPlaced) {
        const bidNow = Date.now();
        this.syncAuctionLocalClock(auc, true);
        window.net.broadcastAuctionSync({
          auction: auc,
          ackedActionIds: this.state.ackedActionIds
        });
        const skipDb = bidNow - this._auctionLastDbPushAt < 1000;
        if (!skipDb) this._auctionLastDbPushAt = bidNow;
        this.broadcastState({ skipDbPush: skipDb });
        return;
      }

      const remainingMs = auc.endsAt - Date.now();
      auc.timeLeft = Math.max(0, Math.ceil(remainingMs / 1000));

      if (remainingMs <= 0) {
        // Enter anti-latency closing grace window so last-second network bids are guaranteed to register
        const allOnLan = Boolean(window.net.hasAllRemotePeersOnLan?.());
        const hasRemote =
          window.net.connections.size > 0 ||
          (window.net.lanPeers?.size || 0) > 0 ||
          window.net.serverAvailable ||
          window.net.localRealtimeAvailable;
        const graceMs = allOnLan ? 480 : hasRemote ? 1400 : 120;
        auc.phase = 'closing';
        auc.timeLeft = 0;
        auc.closingStartedAt = tickNow;
        auc.closingUntil = tickNow + graceMs;
        this._closingDrainPolls = 1;
        this.syncAuctionLocalClock(auc, true);
        window.net.broadcastAuctionSync({
          auction: auc,
          ackedActionIds: this.state.ackedActionIds
        });
        window.net.pollHostActionsOnce?.();
        this.renderAuctionModal();
      } else {
        this.renderAuctionModal();
      }
    }, 100);
  }

  placeBid(playerId, increment, actionMeta = null) {
    const auc = this.state.auction;
    const actionId = actionMeta?.actionId || null;
    if (actionId) this.recordAckedAction(actionId);

    const rejectBid = (reason) => {
      if (actionId && window.net?.isHost) {
        window.net.broadcastAuctionSync({
          auction: this.state.auction,
          ackedActionIds: this.state.ackedActionIds,
          rejectedActionId: actionId,
          rejectReason: reason
        });
      }
    };

    if (!auc) {
      rejectBid('Auction already ended');
      return;
    }
    if (actionMeta?.auctionId && auc.auctionId && actionMeta.auctionId !== auc.auctionId) {
      rejectBid('Auction already changed');
      return;
    }
    const validIncrements = [2, 10, 20, 50, 100, 200];
    if (!validIncrements.includes(increment)) {
      rejectBid('Invalid bid increment');
      return;
    }
    if (playerId === auc.sellerId) {
      rejectBid('Seller cannot bid');
      return;
    }

    // Prevent stale duplicate self-bid if guest tapped twice before host ack arrived
    if (
      auc.highBidderId === playerId &&
      actionMeta?.expectedBid &&
      Number(actionMeta.expectedBid) <= auc.highBid
    ) {
      rejectBid('Already highest bidder');
      return;
    }

    const player = this.state.players.find((p) => p.id === playerId);
    const nextBid = auc.highBid + increment;
    if (!player || player.bankrupt || player.cash < nextBid) {
      rejectBid(player && player.cash < nextBid ? 'Outbid — insufficient cash' : 'Cannot bid');
      return;
    }

    // Bid accepted (including during 'warmup' AND 'closing' grace window!)
    const now = Date.now();
    auc.highBid = nextBid;
    auc.highBidderId = player.id;
    auc.highBidderName = player.name;
    auc.highBidderColor = player.color;
    auc.bidSeq = (auc.bidSeq || 0) + 1;
    auc.phase = 'live';
    auc.closingStartedAt = null;
    auc.closingUntil = null;
    this._closingDrainPolls = 0;
    if (now < auc.startsAt) auc.startsAt = now;
    auc.endsAt = now + (auc.resetTime || 6) * 1000;
    auc.timeLeft = auc.resetTime || 6;

    this.syncAuctionLocalClock(auc, true);
    window.sfx.step();

    // 1. Instant zero-DB-wait auction sync over WebSocket / PeerJS / BroadcastChannel
    window.net.broadcastAuctionSync({
      auction: auc,
      ackedActionIds: this.state.ackedActionIds
    });

    // 2. Throttle Postgres persistence during rapid bidding so DB round-trips never lag the auction
    const skipDb = now - this._auctionLastDbPushAt < 1000;
    if (!skipDb) this._auctionLastDbPushAt = now;
    this.broadcastState({ skipDbPush: skipDb });
  }

  finalizeAuction() {
    const auc = this.state.auction;
    if (!auc) return;
    const tile = window.BOARD_TILES[auc.tileId];
    const existingProp = this.state.properties[auc.tileId];

    if (auc.highBidderId) {
      const winner = this.state.players.find((p) => p.id === auc.highBidderId);
      if (winner && !winner.bankrupt && winner.cash >= auc.highBid) {
        winner.cash -= auc.highBid;
        if (auc.sellerId) {
          const seller = this.state.players.find((p) => p.id === auc.sellerId);
          if (seller && !seller.bankrupt) {
            this.creditPlayer(seller, auc.highBid);
          }
        }
        // Preserve mortgaged status if a mortgaged property was sold via Own Auction!
        this.state.properties[auc.tileId] = {
          ownerId: winner.id,
          houses: 0,
          mortgaged: Boolean(existingProp?.mortgaged)
        };
        if (!this.state.stats) {
          this.state.stats = { turnsPlayed: 0, rentCollected: {}, highestRent: null, propertiesBought: {} };
        }
        this.state.stats.propertiesBought[winner.id] = (this.state.stats.propertiesBought[winner.id] || 0) + 1;
        window.sfx.cash();
        this.addHistory(winner.color, `${this.esc(winner.name)} won ${this.formatPropBadge(tile)} in auction for $ ${auc.highBid}`);
      }
    }
    this.state.auction = null;
    this._closingDrainPolls = 0;
    this._auctionLocalTiming = null;
    this.ensureClientAuctionTicker();
    if (Array.isArray(this.state.auctionQueue) && this.state.auctionQueue.length > 0) {
      const nextItem = this.state.auctionQueue.shift();
      this.startAuction(nextItem.tileId, nextItem.startPrice, nextItem.resetTime, nextItem.sellerId);
      return;
    }
    this.resetTurnTimer();
    window.net.setAuctionFastMode(false);
    window.net.broadcastAuctionSync({
      auction: null,
      ackedActionIds: this.state.ackedActionIds
    });
    document.getElementById('modal-auction').classList.add('hidden');
    this.broadcastState();
  }

  buildHouse(playerId, tileId) {
    const check = this.canBuildOnTile(playerId, tileId);
    if (!check.ok) return;

    const player = this.state.players.find((p) => p.id === playerId);
    const tile = window.BOARD_TILES[tileId];
    const prop = this.state.properties[tileId];

    player.cash -= tile.houseCost;
    prop.houses += 1;
    window.sfx.build();
    const builtLabel = prop.houses === 5 ? 'a hotel' : `house #${prop.houses}`;
    this.addHistory(player.color, `${this.esc(player.name)} built ${builtLabel} on ${this.formatPropBadge(tile)}`);
    this.broadcastState();
    this.renderManageModal();
  }

  getBankSellValue(tile, prop) {
    if (!tile || !prop) return 0;
    const mortgageAmt = Math.floor((tile.price || 0) * 0.5);
    if (prop.mortgaged) {
      return Math.floor(mortgageAmt * 0.5);
    }
    return mortgageAmt;
  }

  canSellPropertyToBank(playerId, tileId) {
    const active = this.getActivePlayer();
    const player = this.state.players.find((p) => p.id === playerId && !p.bankrupt);
    const tile = window.BOARD_TILES[tileId];
    const prop = this.state.properties[tileId];
    const isTurnOrDebt = (active && active.id === playerId) || (player && player.cash < 0);
    if (!this.state.started || this.state.gameOver || !player || !tile || !prop || prop.ownerId !== playerId || this.state.isMoving || this.state.auction) {
      return { ok: false, reason: 'Cannot sell now' };
    }
    if (!isTurnOrDebt) {
      return { ok: false, reason: 'Your turn or below $0 only' };
    }
    if ((prop.houses || 0) > 0) {
      return { ok: false, reason: 'Sell buildings first' };
    }
    if (tile.group) {
      const groupTiles = this.getGroupTiles(tile.group);
      if (groupTiles.some((gt) => (this.state.properties[gt.id]?.houses || 0) > 0)) {
        return { ok: false, reason: 'Sell all buildings in set first' };
      }
    }
    return { ok: true, reason: '' };
  }

  sellPropertyToBank(playerId, tileId) {
    const check = this.canSellPropertyToBank(playerId, tileId);
    if (!check.ok) return;

    const player = this.state.players.find((p) => p.id === playerId);
    const tile = window.BOARD_TILES[tileId];
    const prop = this.state.properties[tileId];
    if (!player || !tile || !prop) return;

    const wasMortgaged = Boolean(prop.mortgaged);
    const payout = this.getBankSellValue(tile, prop);

    delete this.state.properties[tileId];
    this.creditPlayer(player, payout);
    window.sfx.cash();
    const label = wasMortgaged ? 'mortgaged property' : 'property';
    this.addHistory(player.color, `${this.esc(player.name)} sold ${label} ${this.formatPropBadge(tile)} to bank for $ ${payout}`);
    this.broadcastState();
    this.renderManageModal();
  }

  sellHouse(playerId, tileId) {
    const check = this.canSellOnTile(playerId, tileId);
    if (!check.ok) return;

    const player = this.state.players.find((p) => p.id === playerId);
    const tile = window.BOARD_TILES[tileId];
    const prop = this.state.properties[tileId];

    const wasHotel = prop.houses === 5;
    const targetHouses = typeof check.splitTo === 'number' ? check.splitTo : prop.houses - 1;
    const levelsRemoved = Math.max(1, prop.houses - targetHouses);
    prop.houses = targetHouses;
    const payout = levelsRemoved * Math.floor(tile.houseCost * 0.5);
    this.creditPlayer(player, payout);
    window.sfx.cash();
    const soldDesc = wasHotel && levelsRemoved > 1
      ? `a hotel + ${levelsRemoved - 1} house${levelsRemoved - 1 > 1 ? 's' : ''}`
      : `a ${wasHotel ? 'hotel' : 'house'}`;
    this.addHistory(player.color, `${this.esc(player.name)} sold ${soldDesc} on ${this.formatPropBadge(tile)} (+$${payout})`);
    this.broadcastState();
    this.renderManageModal();
  }

  toggleMortgage(playerId, tileId) {
    const check = this.canMortgageTile(playerId, tileId);
    if (!check.ok) return;

    const player = this.state.players.find((p) => p.id === playerId);
    const tile = window.BOARD_TILES[tileId];
    const prop = this.state.properties[tileId];

    const half = Math.floor(tile.price * 0.5);
    if (!prop.mortgaged) {
      prop.mortgaged = true;
      this.creditPlayer(player, half);
      this.addHistory(player.color, `${this.esc(player.name)} mortgaged ${this.formatPropBadge(tile)} for $ ${half}`);
    } else {
      const cost = Math.floor(half * 1.1);
      if (player.cash < cost) return;
      prop.mortgaged = false;
      player.cash -= cost;
      this.addHistory(player.color, `${this.esc(player.name)} unmortgaged ${this.formatPropBadge(tile)} for $ ${cost}`);
    }
    window.sfx.cash();
    this.broadcastState();
    this.renderManageModal();
  }

  payJailBailout(playerId, usePardon = false) {
    const active = this.getActivePlayer();
    const player = this.state.players.find((p) => p.id === playerId);
    if (
      !this.state.started ||
      this.state.gameOver ||
      !active ||
      active.id !== playerId ||
      this.state.isMoving ||
      this.state.hasRolled ||
      this.state.auction ||
      !player ||
      !player.inJail
    ) {
      return;
    }

    let released = false;
    if (usePardon) {
      if (player.pardonCards > 0) {
        player.pardonCards -= 1;
        player.inJail = false;
        player.jailTurns = 0;
        this.state.hasRolled = true;
        this.state.doublesCount = 0;
        this.addHistory(player.color, `${this.esc(player.name)} used a pardon card (turn ends after actions)`);
        released = true;
      }
    } else if (player.cash >= 50) {
      player.cash -= 50;
      this.state.bailoutPool += 50;
      player.inJail = false;
      player.jailTurns = 0;
      this.state.hasRolled = true;
      this.state.doublesCount = 0;
      this.addHistory(player.color, `${this.esc(player.name)} bought out of jail for $ 50 (no roll)`);
      released = true;
    }

    if (!released) return;
    window.sfx.cash();
    this.broadcastState();
  }

  // Fix #7 & #11: Clamp trade cash >= 0, verify property ownership + 0 buildings in color set on BOTH propose & accept!
  proposeTrade(senderId, rawTrade) {
    if (!rawTrade || typeof rawTrade !== 'object') return;
    const fromP = this.state.players.find((p) => p.id === senderId && !p.bankrupt);
    const toP = this.state.players.find((p) => p.id === rawTrade.toId && !p.bankrupt);
    if (!fromP || !toP || fromP.id === toP.id) return;

    const offerCash = Math.max(0, Math.min(fromP.cash, Math.floor(Number(rawTrade.offerCash) || 0)));
    const reqCash = Math.max(0, Math.min(toP.cash, Math.floor(Number(rawTrade.reqCash) || 0)));
    const offerPardons = Math.max(0, Math.min(fromP.pardonCards || 0, Math.floor(Number(rawTrade.offerPardons) || 0)));
    const reqPardons = Math.max(0, Math.min(toP.pardonCards || 0, Math.floor(Number(rawTrade.reqPardons) || 0)));

    const offerProps = Array.from(new Set((rawTrade.offerProps || []).map(Number))).filter((tid) =>
      this.canTransferOrAuctionTile(fromP.id, tid)
    );
    const reqProps = Array.from(new Set((rawTrade.reqProps || []).map(Number))).filter((tid) =>
      this.canTransferOrAuctionTile(toP.id, tid)
    );

    const trade = {
      id: 'tr-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      fromId: fromP.id,
      fromToken: fromP.sessionToken || null,
      fromName: fromP.name,
      toId: toP.id,
      toToken: toP.sessionToken || null,
      toName: toP.name,
      offerCash,
      reqCash,
      offerPardons,
      reqPardons,
      offerProps,
      reqProps
    };

    this.state.trades.unshift(trade);
    this.addHistory(
      fromP.color,
      `${this.esc(fromP.name)} sent <span style="color:${toP.color}">●</span> ${this.esc(toP.name)} a trade offer`
    );
    this.broadcastState();

    if (toP.isBot) {
      setTimeout(() => {
        if (!window.net.isHost || this.state.gameOver || toP.bankrupt) return;
        const acceptBot = this.evaluateBotTradeOffer(toP, trade);
        this.resolveTrade(toP.id, trade.id, acceptBot);
      }, 1100);
    }
  }

  // Fix #7 & #10: Only the recipient (`tr.toId`) can accept a trade (either party can decline/cancel),
  // and atomic validation aborts the entire trade if ANY offered/requested property was lost or built on!
  resolveTrade(responderId, tradeId, accept) {
    const idx = this.state.trades.findIndex((t) => t.id === tradeId);
    if (idx === -1) return;
    const tr = this.state.trades[idx];

    const responderPlayer = this.state.players.find((p) => p.id === responderId);
    const isRecipient = responderId === tr.toId || (responderPlayer && tr.toToken && responderPlayer.sessionToken === tr.toToken);
    const isSender = responderId === tr.fromId || (responderPlayer && tr.fromToken && responderPlayer.sessionToken === tr.fromToken);
    if (accept && !isRecipient) return;
    if (!accept && !isRecipient && !isSender) return;

    this.state.trades.splice(idx, 1);

    if (accept) {
      const fromP = this.state.players.find((p) => p.id === tr.fromId && !p.bankrupt);
      const toP = this.state.players.find((p) => p.id === tr.toId && !p.bankrupt);
      const offerCash = Math.max(0, Math.floor(Number(tr.offerCash) || 0));
      const reqCash = Math.max(0, Math.floor(Number(tr.reqCash) || 0));
      const offerPardons = Math.max(0, Math.floor(Number(tr.offerPardons) || 0));
      const reqPardons = Math.max(0, Math.floor(Number(tr.reqPardons) || 0));

      const allOfferValid = tr.offerProps.every((tid) => this.canTransferOrAuctionTile(fromP?.id, tid));
      const allReqValid = tr.reqProps.every((tid) => this.canTransferOrAuctionTile(toP?.id, tid));

      if (
        fromP &&
        toP &&
        (offerCash === 0 || fromP.cash >= offerCash) &&
        (reqCash === 0 || toP.cash >= reqCash) &&
        (fromP.pardonCards || 0) >= offerPardons &&
        (toP.pardonCards || 0) >= reqPardons &&
        allOfferValid &&
        allReqValid
      ) {
        if (offerCash > 0) fromP.cash -= offerCash;
        if (reqCash > 0) toP.cash -= reqCash;
        if (reqCash > 0) this.creditPlayer(fromP, reqCash);
        if (offerCash > 0) this.creditPlayer(toP, offerCash);
        fromP.pardonCards = (fromP.pardonCards || 0) - offerPardons + reqPardons;
        toP.pardonCards = (toP.pardonCards || 0) - reqPardons + offerPardons;
        tr.offerProps.forEach((tid) => {
          this.state.properties[tid].ownerId = toP.id;
        });
        tr.reqProps.forEach((tid) => {
          this.state.properties[tid].ownerId = fromP.id;
        });
        window.sfx.cash();
        this.addHistory(fromP.color, `${this.esc(fromP.name)} and ${this.esc(toP.name)} completed a trade`);
      } else {
        this.addHistory('#94a3b8', `Trade between ${this.esc(tr.fromName)} and ${this.esc(tr.toName)} voided (assets changed)`);
      }
    } else {
      this.addHistory('#94a3b8', `${this.esc(tr.toName)} declined ${this.esc(tr.fromName)}'s trade`);
    }

    if (this.tradeDraft?.mode === 'review' && this.tradeDraft.tradeId === tradeId) {
      document.getElementById('modal-trade')?.classList.add('hidden');
    }
    this.broadcastState();
  }

  // Real Monopoly Bankruptcy: Clears active move timers & auctions cleanly,
  // transfers remaining cash, Pardon cards & properties to the creditor, and checks for match victory!
  removePlayerByHost(targetPlayerId) {
    if (!window.net?.isHost) return;
    this.removePlayerFromMatch(targetPlayerId, 'was removed from the room by the host');
  }

  removePlayerFromMatch(targetPlayerId, reasonText = 'was removed from the room by the host', options = {}) {
    const { allowHost = false, skipBroadcast = false } = options;
    if (!window.net?.isHost || !targetPlayerId) return;
    if (!allowHost && targetPlayerId === this.getHostPlayerId()) return;
    const idx = this.state.players.findIndex((p) => p.id === targetPlayerId);
    if (idx === -1) return;

    const target = this.state.players[idx];
    const wasActiveTurn = this.getActivePlayer()?.id === target.id;

    if (wasActiveTurn && this.moveTimer) {
      clearInterval(this.moveTimer);
      this.moveTimer = null;
      this.state.isMoving = false;
    }
    if (wasActiveTurn && this._cardDrawDelayTimer) {
      clearTimeout(this._cardDrawDelayTimer);
      this._cardDrawDelayTimer = null;
      this.state.isMoving = false;
    }
    if (wasActiveTurn && this.state.pendingBuyTile !== null) {
      this.state.pendingBuyTile = null;
      document.getElementById('modal-buy')?.classList.add('hidden');
    }

    if (Array.isArray(this.state.auctionQueue)) {
      this.state.auctionQueue = wasActiveTurn
        ? []
        : this.state.auctionQueue.filter((item) => item && item.sellerId !== target.id);
    }

    if (
      this.state.auction &&
      (wasActiveTurn ||
        this.state.auction.sellerId === target.id ||
        this.state.auction.highBidderId === target.id)
    ) {
      if (this.auctionInterval) {
        clearInterval(this.auctionInterval);
        this.auctionInterval = null;
      }
      this.state.auction = null;
      window.net.setAuctionFastMode(false);
      window.net.broadcastAuctionSync({ auction: null, ackedActionIds: this.state.ackedActionIds });
      document.getElementById('modal-auction')?.classList.add('hidden');
    }

    // Return removed player's properties to the bank, clear creditor links & open trades
    Object.keys(this.state.properties).forEach((tid) => {
      if (this.state.properties[tid].ownerId === target.id) {
        delete this.state.properties[tid];
      }
    });
    this.state.players.forEach((pl) => {
      if (pl.owedTo === target.id) {
        pl.owedTo = null;
        pl.owedUnpaid = 0;
      }
    });
    this.state.trades = this.state.trades.filter((t) => t.fromId !== target.id && t.toId !== target.id);

    this.state.players.splice(idx, 1);

    if (this.state.players.length === 0) {
      this.state.turnIndex = 0;
    } else if (idx < this.state.turnIndex) {
      this.state.turnIndex = Math.max(0, this.state.turnIndex - 1);
    } else if (this.state.turnIndex >= this.state.players.length) {
      this.state.turnIndex = 0;
    }

    this.addHistory(target.color, `${this.esc(target.name)} ${this.esc(reasonText)}`);

    if (this.state.started && !this.state.gameOver) {
      const alive = this.state.players.filter((p) => !p.bankrupt);
      if (alive.length === 1) {
        this.state.gameOver = true;
        this.state.winnerName = alive[0].name;
        this.state.isMoving = false;
        this.state.pendingBuyTile = null;
        window.sfx.cash();
        this.addHistory(alive[0].color, `🏆 ${this.esc(alive[0].name)} won the game!`);
        if (!skipBroadcast) this.broadcastState();
        return;
      }
      if (wasActiveTurn) {
        this.state.hasRolled = false;
        this.state.doublesCount = 0;
        const total = this.state.players.length;
        for (let i = 0; i < total; i++) {
          const candIdx = (this.state.turnIndex + i) % total;
          if (!this.state.players[candIdx].bankrupt) {
            this.state.turnIndex = candIdx;
            break;
          }
        }
        this.resetTurnTimer();
      }
    }

    if (!skipBroadcast) {
      this.broadcastState();
      if (this.state.started && !this.state.gameOver) {
        this.checkBotTurn();
      }
    }
  }

  declareBankruptcy(playerId) {
    const player = this.state.players.find((p) => p.id === playerId);
    if (!player || player.bankrupt) return;

    const isActiveTurn = this.getActivePlayer()?.id === player.id;

    // Fix #2: Clear any in-flight movement & card-draw timers immediately so they cannot fire a stale landing
    if (isActiveTurn && this.moveTimer) {
      clearInterval(this.moveTimer);
      this.moveTimer = null;
    }
    if (isActiveTurn && this._cardDrawDelayTimer) {
      clearTimeout(this._cardDrawDelayTimer);
      this._cardDrawDelayTimer = null;
    }
    if (isActiveTurn) {
      this.state.isMoving = false;
      this.state.pendingBuyTile = null;
      document.getElementById('modal-buy').classList.add('hidden');
    }

    if (Array.isArray(this.state.auctionQueue)) {
      this.state.auctionQueue = isActiveTurn
        ? []
        : this.state.auctionQueue.filter((item) => item && item.sellerId !== player.id);
    }

    // Fix #1: Cancel any running auction involving the active/bankrupt player so endTurn() never freezes
    if (
      this.state.auction &&
      (isActiveTurn ||
        this.state.auction.sellerId === player.id ||
        this.state.auction.highBidderId === player.id)
    ) {
      if (this.auctionInterval) {
        clearInterval(this.auctionInterval);
        this.auctionInterval = null;
      }
      this.state.auction = null;
      window.net.setAuctionFastMode(false);
      window.net.broadcastAuctionSync({ auction: null, ackedActionIds: this.state.ackedActionIds });
      document.getElementById('modal-auction').classList.add('hidden');
    }

    const creditor = player.owedTo
      ? this.state.players.find((p) => p.id === player.owedTo && !p.bankrupt && p.id !== player.id)
      : null;
    const leftoverCash = Math.max(0, Math.floor(Number(player.cash) || 0));
    const leftoverPardons = Math.max(0, Math.floor(Number(player.pardonCards) || 0));

    player.bankrupt = true;
    player.cash = 0;
    player.owedTo = null;
    player.owedUnpaid = 0;
    player.pardonCards = 0;

    if (player.id === this.getHostPlayerId()) {
      this.clearBankruptedPlayerStorage(window.net?.roomId, true);
    } else if (player.id === this.localPeerId) {
      this.clearBankruptedPlayerStorage(window.net?.roomId, false);
    }

    // Clear creditor links pointing to this bankrupt player & cancel open trades
    this.state.players.forEach((pl) => {
      if (pl.owedTo === player.id) {
        pl.owedTo = null;
        pl.owedUnpaid = 0;
      }
    });
    this.state.trades = this.state.trades.filter((t) => t.fromId !== player.id && t.toId !== player.id);

    if (creditor) {
      let buildingLiquidation = 0;
      Object.keys(this.state.properties).forEach((tid) => {
        const prop = this.state.properties[tid];
        if (prop && prop.ownerId === player.id) {
          const tile = window.BOARD_TILES[Number(tid)];
          if ((prop.houses || 0) > 0 && tile?.houseCost) {
            buildingLiquidation += prop.houses * Math.floor(tile.houseCost * 0.5);
          }
          prop.houses = 0;
          prop.ownerId = creditor.id;
        }
      });
      if (leftoverCash + buildingLiquidation > 0) {
        this.creditPlayer(creditor, leftoverCash + buildingLiquidation);
      }
      if (leftoverPardons > 0) {
        creditor.pardonCards = (creditor.pardonCards || 0) + leftoverPardons;
      }
      this.addHistory(
        player.color,
        `${this.esc(player.name)} went bankrupt to ${this.esc(creditor.name)} — remaining assets transferred`
      );
    } else {
      // Bankrupt to Bank: return all houses/hotels and make all owned properties unowned
      Object.keys(this.state.properties).forEach((tid) => {
        if (this.state.properties[tid].ownerId === player.id) {
          this.state.properties[tid].houses = 0;
          this.state.properties[tid].mortgaged = false;
          delete this.state.properties[tid];
        }
      });
      this.addHistory(player.color, `${this.esc(player.name)} went bankrupt — money and properties returned to the bank`);
    }

    window.sfx.alert();

    // Check for Win Condition (1 player remaining)
    const alive = this.state.players.filter((p) => !p.bankrupt);
    if (this.state.started && alive.length === 1) {
      this.state.gameOver = true;
      this.state.winnerName = alive[0].name;
      this.state.isMoving = false;
      this.state.pendingBuyTile = null;
      window.sfx.cash();
      this.addHistory(alive[0].color, `🏆 ${this.esc(alive[0].name)} won the game!`);
      this.broadcastState();
      return;
    }

    if (this.getActivePlayer()?.id === player.id) {
      this.state.isMoving = false;
      this.state.pendingBuyTile = null;
      this.endTurn(player.id, /* forceSkipDebt */ true);
    } else {
      this.broadcastState();
    }
  }

  // Block End Turn while token is moving, before rolling, or while in debt
  endTurn(playerId, forceSkipDebt = false) {
    const active = this.getActivePlayer();
    if (!active || active.id !== playerId || this.state.isMoving || this.state.auction || this.state.gameOver) return;
    if (!forceSkipDebt && !this.state.hasRolled) return;
    if (!forceSkipDebt && active.cash < 0) return;

    // Player chose not to buy the unowned property: clear pendingBuyTile, keep it unowned, and end turn
    if (this.state.pendingBuyTile !== null) {
      this.state.pendingBuyTile = null;
      document.getElementById('modal-buy').classList.add('hidden');
    }

    this.state.hasRolled = false;
    this.state.doublesCount = 0;
    this.state.pendingBuyTile = null;

    const total = this.state.players.length;
    for (let i = 1; i <= total; i++) {
      const nextIdx = (this.state.turnIndex + i) % total;
      if (!this.state.players[nextIdx].bankrupt) {
        this.state.turnIndex = nextIdx;
        break;
      }
    }
    this.resetTurnTimer();
    this.broadcastState();
    this.checkBotTurn();
  }

  resetTurnTimer(now = Date.now()) {
    if (!this.state.started || this.state.gameOver || this.state.auction || !this.state.turnTimerSec) {
      this.state.turnDeadlineAt = null;
      return;
    }
    const active = this.getActivePlayer();
    if (!active || active.isBot || active.bankrupt) {
      this.state.turnDeadlineAt = null;
      return;
    }
    const durSec = (active.afkStrikes || 0) >= 2 ? 8 : Number(this.state.turnTimerSec);
    this.state.turnDeadlineAt = now + durSec * 1000;
  }

  ensurePostRollTimerGrace(player) {
    if (!player || player.isBot || !this.state.turnTimerSec || this.state.auction || this.state.gameOver) return;
    const now = Date.now();
    const minSec = (player.afkStrikes || 0) >= 2 ? 6 : 15;
    const minDeadline = now + minSec * 1000;
    if (!this.state.turnDeadlineAt || this.state.turnDeadlineAt < minDeadline) {
      this.state.turnDeadlineAt = minDeadline;
    }
  }

  startTurnTimerLoop() {
    if (this._turnTimerInterval) clearInterval(this._turnTimerInterval);
    this._turnTimerInterval = setInterval(() => {
      this.updateTurnTimerDisplay();
      if (
        window.net?.isHost &&
        this.state.started &&
        !this.state.gameOver &&
        !this.state.auction &&
        !this.state.isMoving &&
        this.state.turnTimerSec > 0 &&
        this.state.turnDeadlineAt &&
        Date.now() >= Number(this.state.turnDeadlineAt)
      ) {
        this.handleTurnTimeout();
      }
    }, 500);
  }

  handleTurnTimeout() {
    if (!window.net?.isHost || !this.state.started || this.state.gameOver || this.state.auction || this.state.isMoving) {
      return;
    }
    const active = this.getActivePlayer();
    if (!active || active.isBot || active.bankrupt) {
      this.state.turnDeadlineAt = null;
      return;
    }

    active.afkStrikes = (active.afkStrikes || 0) + 1;
    const isAfk = active.afkStrikes >= 2;
    const prefix = isAfk ? 'AFK auto-play' : 'Timed out';

    if (this.state.pendingBuyTile !== null) {
      this.state.pendingBuyTile = null;
      document.getElementById('modal-buy')?.classList.add('hidden');
    }

    if (!this.state.hasRolled) {
      if (active.cash < 0) {
        this.liquidateBotDebt(active);
        if (active.cash < 0) {
          this.declareBankruptcy(active.id);
          return;
        }
      }
      this.addHistory(active.color, `⏱ ${this.esc(active.name)} (${prefix}) — auto-rolled`);
      this.state.turnDeadlineAt = Date.now() + (isAfk ? 6000 : 12000);
      this.executeRoll(active.id);
      return;
    }

    if (active.cash < 0) {
      this.liquidateBotDebt(active);
      if (active.cash < 0) {
        this.declareBankruptcy(active.id);
        return;
      }
    }
    this.addHistory(active.color, `⏱ ${this.esc(active.name)} (${prefix}) — turn ended`);
    this.endTurn(active.id);
  }

  formatTurnCountdown(remSec) {
    const s = Math.max(0, Math.ceil(remSec));
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${mins}:${String(secs).padStart(2, '0')} left`;
  }

  updateTurnTimerDisplay() {
    const active = this.getActivePlayer();
    const showTimer = Boolean(
      this.state.started &&
      !this.state.gameOver &&
      !this.state.auction &&
      this.state.turnTimerSec > 0 &&
      this.state.turnDeadlineAt &&
      active &&
      !active.isBot &&
      !active.bankrupt
    );
    const remSec = showTimer ? Math.max(0, (Number(this.state.turnDeadlineAt) - Date.now()) / 1000) : 0;

    document.querySelectorAll('[data-turn-timer-id]').forEach((el) => {
      const isTarget = showTimer && el.dataset.turnTimerId === active.id;
      if (!isTarget) {
        el.textContent = '';
        el.className = 'p-turn-timer';
        return;
      }
      el.textContent = this.formatTurnCountdown(remSec);
      el.className = 'p-turn-timer' + (remSec <= 5 ? ' critical' : remSec <= 12 ? ' urgent' : '');
    });

    const afkBar = document.getElementById('afk-resume-bar');
    if (afkBar) {
      const ctrl = this.getControlledPlayer();
      const showAfkBar = Boolean(
        this.state.started &&
        !this.state.gameOver &&
        ctrl &&
        !ctrl.isBot &&
        !ctrl.bankrupt &&
        (ctrl.afkStrikes || 0) >= 2
      );
      afkBar.classList.toggle('hidden', !showAfkBar);
    }
  }

  // Smart Bot Liquidator: Sells houses evenly, mortgages deeds, then sells mortgaged deeds to bank before bankruptcy!
  liquidateBotDebt(bot) {
    while (bot.cash < 0) {
      let raised = false;
      // 1. Sell buildings evenly first
      for (const t of window.BOARD_TILES) {
        if (this.canSellOnTile(bot.id, t.id).ok) {
          this.sellHouse(bot.id, t.id);
          raised = true;
          if (bot.cash >= 0) break;
        }
      }
      if (bot.cash >= 0) break;

      // 2. Mortgage unimproved properties
      for (const t of window.BOARD_TILES) {
        if (this.canMortgageTile(bot.id, t.id).ok && !this.state.properties[t.id]?.mortgaged) {
          this.toggleMortgage(bot.id, t.id);
          raised = true;
          if (bot.cash >= 0) break;
        }
      }
      if (bot.cash >= 0) break;

      // 3. Sell properties (including mortgaged ones for extra 25% salvage value) to bank as last resort
      for (const t of window.BOARD_TILES) {
        if (this.canSellPropertyToBank(bot.id, t.id).ok) {
          this.sellPropertyToBank(bot.id, t.id);
          raised = true;
          if (bot.cash >= 0) break;
        }
      }
      if (!raised) break;
    }
  }

  checkBotTurn() {
    if (!window.net.isHost || !this.state.started || this.state.gameOver) return;
    const active = this.getActivePlayer();
    if (!active || !active.isBot || active.bankrupt) return;

    if (this._botTurnTimeout) clearTimeout(this._botTurnTimeout);
    if (this._botWaitInterval) clearInterval(this._botWaitInterval);
    this._botPendingBuyScheduled = false;

    this._botTurnTimeout = setTimeout(() => {
      this._botTurnTimeout = null;
      if (!window.net.isHost || active.bankrupt || this.state.gameOver) return;
      if (this.getActivePlayer()?.id !== active.id) return;

      // Settle any off-turn debt (e.g. from another player's Birthday card) before attempting to roll
      if (active.cash < 0) {
        this.liquidateBotDebt(active);
        if (active.cash < 0) {
          this.declareBankruptcy(active.id);
          return;
        }
      }

      if (active.inJail && active.pardonCards > 0) this.payJailBailout(active.id, true);
      else if (active.inJail && active.cash > 250) this.payJailBailout(active.id, false);

      if (!this.state.hasRolled && !this.state.isMoving && this.state.pendingBuyTile === null && !this.state.auction) {
        this.executeRoll(active.id);
      }

      this._botWaitInterval = setInterval(() => {
        if (!window.net.isHost || active.bankrupt || this.state.gameOver || this.getActivePlayer()?.id !== active.id) {
          clearInterval(this._botWaitInterval);
          this._botWaitInterval = null;
          return;
        }
        if (this.state.pendingBuyTile !== null && !this.state.isMoving && !this._botPendingBuyScheduled) {
          this._botPendingBuyScheduled = true;
          const tileId = this.state.pendingBuyTile;
          const tile = window.BOARD_TILES[tileId];
          setTimeout(() => {
            this._botPendingBuyScheduled = false;
            if (!window.net.isHost || active.bankrupt || this.state.gameOver) return;
            if (this.getActivePlayer()?.id === active.id && this.state.pendingBuyTile === tileId) {
              if (tile && active.cash >= tile.price + 100) {
                this.buyProperty(active.id, tileId);
              } else {
                this.state.pendingBuyTile = null;
                this.broadcastState();
              }
            }
          }, 500);
        }
        if (this.state.isMoving || this.state.auction || this.state.pendingBuyTile !== null) return;
        clearInterval(this._botWaitInterval);
        this._botWaitInterval = null;
        if (active.bankrupt || this.state.gameOver) return;

        // Build houses evenly if holding a monopoly
        let builtThisPass = true;
        while (builtThisPass) {
          builtThisPass = false;
          for (const t of window.BOARD_TILES) {
            if (t.houseCost && active.cash > t.houseCost + 250 && this.canBuildOnTile(active.id, t.id).ok) {
              this.buildHouse(active.id, t.id);
              builtThisPass = true;
            }
          }
        }

        // Proactively propose a strategic monopoly trade if 1 tile short
        this.tryBotProposeTrade(active);

        // Sell buildings & mortgage properties before declaring bankruptcy
        if (active.cash < 0) {
          this.liquidateBotDebt(active);
        }
        if (active.cash < 0) {
          this.declareBankruptcy(active.id);
          return;
        }

        if (this.state.hasRolled && !this.state.auction) {
          this.endTurn(active.id);
        } else if (!this.state.hasRolled && !this.state.auction) {
          this.checkBotTurn();
        }
      }, 350);
    }, 850);
  }

  evaluateBotTileValue(player, tileId, opts = {}) {
    const tile = window.BOARD_TILES[tileId];
    if (!tile || !tile.price || !player) return 0;
    const role = opts.role || 'gain';
    const prop = this.state.properties[tileId];
    let mult = 1.0;

    if (tile.type === 'property' && tile.group) {
      const grp = this.getGroupTiles(tile.group);
      const groupSize = grp.length;
      const myCount = grp.filter((t) => this.state.properties[t.id]?.ownerId === player.id).length;

      const oppCounts = {};
      grp.forEach((t) => {
        const ownerId = this.state.properties[t.id]?.ownerId;
        if (ownerId && ownerId !== player.id) {
          oppCounts[ownerId] = (oppCounts[ownerId] || 0) + 1;
        }
      });

      if (role === 'gain' || role === 'bid') {
        const alreadyMine = prop?.ownerId === player.id;
        const newCount = alreadyMine ? myCount : myCount + 1;
        if (newCount >= groupSize) mult *= 1.85;
        else if (myCount > 0) mult *= 1.28;

        const ownerOfTile = prop?.ownerId || null;
        const blockingRival = Object.entries(oppCounts).some(
          ([oid, cnt]) => oid !== ownerOfTile && cnt === groupSize - 1
        );
        if (blockingRival) mult *= 1.48;
      } else if (role === 'give') {
        if (myCount >= groupSize) mult *= 2.8;
        else if (myCount >= groupSize - 1) mult *= 1.25;
        if (opts.otherPlayerId) {
          const otherCount = oppCounts[opts.otherPlayerId] || 0;
          if (otherCount + 1 >= groupSize) mult *= 1.75;
        }
      }
    } else if (tile.type === 'railroad') {
      const myRR = window.BOARD_TILES.filter(
        (t) => t.type === 'railroad' && this.state.properties[t.id]?.ownerId === player.id
      ).length;
      const rrTable = [1.0, 1.16, 1.38, 1.68];
      mult *= role === 'give' ? rrTable[Math.min(3, Math.max(0, myRR - 1))] : rrTable[Math.min(3, myRR)];
    } else if (tile.type === 'utility') {
      const myUtil = window.BOARD_TILES.filter(
        (t) => t.type === 'utility' && this.state.properties[t.id]?.ownerId === player.id
      ).length;
      mult *= role === 'give' ? (myUtil >= 2 ? 1.35 : 0.95) : (myUtil === 1 ? 1.25 : 0.95);
    }

    if (prop?.mortgaged) {
      mult *= role === 'give' ? 0.82 : 0.78;
    }

    return Math.round(tile.price * mult);
  }

  countCompletedColorSets(playerId, addIds = [], removeIds = []) {
    const groups = ['brown', 'lightblue', 'pink', 'orange', 'red', 'yellow', 'green', 'darkblue'];
    const addSet = new Set(addIds.map(Number));
    const remSet = new Set(removeIds.map(Number));
    let count = 0;
    for (const grpName of groups) {
      const grp = this.getGroupTiles(grpName);
      const ownsAll = grp.every((t) => {
        if (remSet.has(t.id)) return false;
        if (addSet.has(t.id)) return true;
        return this.state.properties[t.id]?.ownerId === playerId;
      });
      if (ownsAll) count += 1;
    }
    return count;
  }

  evaluateBotTradeOffer(bot, trade) {
    if (!bot || !trade) return false;
    const senderId = trade.fromId;
    const offerCash = Math.max(0, Number(trade.offerCash) || 0);
    const reqCash = Math.max(0, Number(trade.reqCash) || 0);
    const offerPardons = Math.max(0, Number(trade.offerPardons) || 0);
    const reqPardons = Math.max(0, Number(trade.reqPardons) || 0);
    const offerProps = Array.isArray(trade.offerProps) ? trade.offerProps.map(Number) : [];
    const reqProps = Array.isArray(trade.reqProps) ? trade.reqProps.map(Number) : [];

    const botSetsBefore = this.countCompletedColorSets(bot.id);
    const botSetsAfter = this.countCompletedColorSets(bot.id, offerProps, reqProps);
    const botGainsMonopoly = botSetsAfter > botSetsBefore;
    const botBreaksMonopoly = botSetsAfter < botSetsBefore;

    const senderSetsBefore = this.countCompletedColorSets(senderId);
    const senderSetsAfter = this.countCompletedColorSets(senderId, reqProps, offerProps);
    const senderGainsMonopoly = senderSetsAfter > senderSetsBefore;

    const remainingCash = bot.cash - reqCash + offerCash;
    if (remainingCash < 0) return false;
    if (reqCash > 0 && remainingCash < 60 && !botGainsMonopoly) return false;

    const incomingVal =
      offerCash +
      offerPardons * 50 +
      offerProps.reduce((sum, tid) => sum + this.evaluateBotTileValue(bot, tid, { role: 'gain', otherPlayerId: senderId }), 0) +
      (botGainsMonopoly ? 140 : 0);

    const outgoingVal =
      reqCash +
      reqPardons * 50 +
      reqProps.reduce((sum, tid) => sum + this.evaluateBotTileValue(bot, tid, { role: 'give', otherPlayerId: senderId }), 0) +
      (senderGainsMonopoly && !botGainsMonopoly ? 120 : 0);

    if (botBreaksMonopoly && !botGainsMonopoly) {
      return incomingVal >= outgoingVal * 1.45;
    }
    if (outgoingVal === 0 && incomingVal > 0) return true;
    return incomingVal >= outgoingVal * 0.96;
  }

  getBotAuctionPlan(bot, tile, currentBid) {
    const val = this.evaluateBotTileValue(bot, tile.id, { role: 'bid' });
    const grp = tile.group && tile.type === 'property' ? this.getGroupTiles(tile.group) : [];
    const myCount = grp.filter((t) => this.state.properties[t.id]?.ownerId === bot.id).length;
    const completesOrBlocks =
      grp.length > 0 &&
      (myCount + 1 === grp.length ||
        this.state.players.some(
          (o) =>
            o.id !== bot.id &&
            !o.bankrupt &&
            grp.filter((t) => this.state.properties[t.id]?.ownerId === o.id).length === grp.length - 1
        ));

    const reserve = completesOrBlocks ? 40 : 85;
    const seed = ((bot.id.charCodeAt(bot.id.length - 1) || 7) * 13 + tile.id * 7) % 15;
    const jitter = 0.93 + seed * 0.01;
    const maxBid = Math.min(Math.max(0, bot.cash - reserve), Math.floor(val * jitter));
    const gap = maxBid - currentBid;
    if (gap < 10) return null;

    let inc = 10;
    if (gap >= 150 && bot.cash >= currentBid + 50) inc = 50;
    else if (gap >= 60 && bot.cash >= currentBid + 20) inc = 20;
    if (bot.cash < currentBid + inc) inc = 10;
    if (bot.cash < currentBid + inc) return null;

    return { inc, maxBid, urgent: completesOrBlocks };
  }

  tryBotProposeTrade(bot) {
    if (!window.net.isHost || !bot || bot.bankrupt || !bot.isBot || this.state.auction || this.state.gameOver) return false;
    if ((this.state.trades || []).length >= 4) return false;
    if ((this.state.trades || []).some((t) => t.fromId === bot.id)) return false;

    const turnNum = this.state.stats?.turnsPlayed || 0;
    if (typeof bot._lastTradeTurn === 'number' && turnNum - bot._lastTradeTurn < 3) return false;

    const groups = ['brown', 'lightblue', 'pink', 'orange', 'red', 'yellow', 'green', 'darkblue'];
    for (const grpName of groups) {
      const grp = this.getGroupTiles(grpName);
      const myTiles = grp.filter((t) => this.state.properties[t.id]?.ownerId === bot.id);
      if (myTiles.length !== grp.length - 1) continue;

      const missingTile = grp.find((t) => this.state.properties[t.id]?.ownerId !== bot.id);
      if (!missingTile) continue;
      const missingProp = this.state.properties[missingTile.id];
      if (!missingProp || missingProp.ownerId === bot.id) continue;

      const target = this.state.players.find((p) => p.id === missingProp.ownerId && !p.bankrupt);
      if (!target || !this.canTransferOrAuctionTile(target.id, missingTile.id)) continue;

      let bestSwapTile = null;
      let bestSwapScore = -1;
      for (const t of window.BOARD_TILES) {
        if (!t.price || t.group === grpName) continue;
        if (!this.canTransferOrAuctionTile(bot.id, t.id)) continue;
        if (t.type === 'property' && t.group) {
          const tg = this.getGroupTiles(t.group);
          const botCnt = tg.filter((gt) => this.state.properties[gt.id]?.ownerId === bot.id).length;
          if (botCnt >= tg.length - 1) continue;
          const targetCnt = tg.filter((gt) => this.state.properties[gt.id]?.ownerId === target.id).length;
          if (targetCnt > 0) {
            const score = targetCnt === tg.length - 1 ? 1000 + t.price : 400 + t.price;
            if (score > bestSwapScore) {
              bestSwapScore = score;
              bestSwapTile = t;
            }
          }
        }
      }

      let offerProps = [];
      let offerCash = 0;
      let reqCash = 0;

      if (bestSwapTile) {
        offerProps = [bestSwapTile.id];
        const diff = (missingTile.price || 0) - (bestSwapTile.price || 0);
        if (diff > 0) {
          offerCash = Math.min(Math.max(0, bot.cash - 120), Math.ceil((diff * 1.2) / 10) * 10);
        } else if (diff < -40 && target.cash >= 60) {
          reqCash = Math.min(Math.max(0, target.cash - 80), Math.floor((Math.abs(diff) * 0.7) / 10) * 10);
        }
      } else {
        const targetVal = this.evaluateBotTileValue(target, missingTile.id, { role: 'give', otherPlayerId: bot.id });
        const buyout = Math.ceil((Math.max(missingTile.price * 1.35, targetVal * 1.02)) / 10) * 10;
        if (bot.cash >= buyout + 160) {
          offerCash = buyout;
        } else {
          continue;
        }
      }

      bot._lastTradeTurn = turnNum;
      this.proposeTrade(bot.id, {
        toId: target.id,
        offerCash,
        reqCash,
        offerPardons: 0,
        reqPardons: 0,
        offerProps,
        reqProps: [missingTile.id]
      });
      return true;
    }
    return false;
  }

  // UI Rendering (XSS-safe textContent / escaped strings everywhere)
  renderLobby() {
    const picker = document.getElementById('ring-picker');
    const me = this.state.players.find((p) => p.id === this.localPeerId);
    if (me) {
      const myIdx = window.RING_COLORS.findIndex((c) => c.toLowerCase() === me.color.toLowerCase());
      if (myIdx !== -1) this.selectedRing = myIdx;
    }

    const takenByOthers = new Set(
      this.state.players
        .filter((p) => p.id !== this.localPeerId)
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

    const roster = document.getElementById('lobby-roster');
    roster.innerHTML = '';
    const hostId = this.getHostPlayerId();
    this.state.players.forEach((p) => {
      const li = document.createElement('li');
      const canKick = Boolean(window.net?.isHost && p.id !== hostId && p.id !== this.localPeerId);
      li.innerHTML = `
        <span><span style="color:${p.color}">●</span> <strong>${this.esc(p.name)}</strong></span>
        <span style="display:flex;align-items:center;gap:8px;">
          <span class="muted">${p.isBot ? 'Bot' : p.id === hostId ? 'Host' : 'User'}</span>
          ${canKick ? `<button type="button" class="monopoly-dark-btn" data-kick-player="${this.esc(p.id)}" title="Remove player" style="padding:2px 7px;font-size:0.7rem;color:#fca5a5;">✕</button>` : ''}
        </span>
      `;
      roster.appendChild(li);
    });
    roster.querySelectorAll('[data-kick-player]').forEach((btn) => {
      btn.onclick = () => this.removePlayerByHost(btn.dataset.kickPlayer);
    });
    document.getElementById('lobby-count').textContent = this.state.players.length;
  }

  updateLocalProfile() {
    const name = this.sanitizeName(document.getElementById('input-player-name').value, window.net.isHost ? 'Player 1' : 'Guest');
    try { localStorage.setItem('monopoly_player_name', name); } catch (_) {}
    if (window.net.isHost) {
      const me = this.state.players.find((p) => p.id === this.localPeerId);
      if (me) {
        me.name = name;
        me.color = this.getAvailableRingColor(this.selectedRing, me.id);
        this.broadcastState();
      }
    } else if (this.localPeerId && this.localPeerId !== 'host') {
      window.net.sendAction({
        type: 'UPDATE_PROFILE',
        playerId: this.localPeerId,
        name,
        ringIndex: this.selectedRing
      });
    }
  }

  ensureGraphicsHealthy() {
    if (!this.renderer3d) return;
    const ctxLost = Boolean(this.renderer3d.renderer?.getContext?.()?.isContextLost?.());
    const missingMeshes = !Array.isArray(this.renderer3d.tileMeshes) || this.renderer3d.tileMeshes.length === 0;
    if (ctxLost || missingMeshes) {
      this.renderer3d.reloadGraphics(true);
    }
  }

  buildPropertyVisualMeta() {
    const ctrl = this.getControlledPlayer();
    const meta = {};
    window.BOARD_TILES.forEach((tile, idx) => {
      if (tile.type !== 'property' || !tile.group) return;
      const prop = this.state.properties[idx];
      if (!prop || !prop.ownerId || prop.mortgaged) return;
      const isMonopoly = this.playerOwnsGroup(prop.ownerId, tile.group);
      if (!isMonopoly) return;
      const canBuild = Boolean(ctrl && prop.ownerId === ctrl.id && this.canBuildOnTile(ctrl.id, idx).ok);
      meta[idx] = { isMonopoly: true, canBuild };
    });
    return meta;
  }

  renderAll() {
    this.ensureGraphicsHealthy();
    this.renderer3d.updatePropertyVisuals(
      this.state.properties,
      this.state.players,
      (tile, prop) => this.calculateRent(tile, prop),
      this.buildPropertyVisualMeta()
    );
    this.renderer3d.syncTokens(this.state.players);
    this.renderPlayersHUD();
    this.updateTurnTimerDisplay();
    this.renderActionButtons();
    this.renderTradesAndHistory();
    this.renderAuctionModal();
    if (!document.getElementById('modal-manage').classList.contains('hidden')) {
      this.renderManageModal();
    }
    if (this._deedModalTileId !== null && !document.getElementById('modal-deed')?.classList.contains('hidden')) {
      this.renderDeedModal();
    }

    // Do not pop up the blocking buy modal; keep buy action right next to Roll / End Turn
    document.getElementById('modal-buy').classList.add('hidden');

    const endAllBtn = document.getElementById('btn-end-game-all');
    if (endAllBtn) {
      const showEndAll = Boolean(window.net?.isHost && this.state.started && !this.state.gameOver);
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
      const hostPlayer = this.state.players.find((p) => p.id === this.getHostPlayerId());
      document.getElementById('waiting-host-text').textContent = hostPlayer
        ? `In ${hostPlayer.name}'s lobby (${this.state.players.length}/6) — waiting for host to start...`
        : 'Joined lobby — waiting for host to start the game...';
      waitPill.classList.remove('hidden');
    } else {
      waitPill.classList.add('hidden');
    }
  }

  clearPendingActionFeedback() {
    if (this._pendingActionTimer) {
      clearTimeout(this._pendingActionTimer);
      this._pendingActionTimer = null;
    }
    this._pendingActionType = null;
  }

  cloneStateForOptimistic(src) {
    if (!src) return src;
    const propsCopy = {};
    if (src.properties) {
      Object.keys(src.properties).forEach((k) => {
        const p = src.properties[k];
        if (p) propsCopy[k] = { ...p };
      });
    }
    return {
      ...src,
      players: Array.isArray(src.players) ? src.players.map((p) => ({ ...p })) : [],
      properties: propsCopy
    };
  }

  buildGuestDisplayState(authState) {
    if (!authState || window.net?.isHost) return authState;
    const now = Date.now();
    const acked = new Set(Array.isArray(authState.ackedActionIds) ? authState.ackedActionIds : []);

    // Drop confirmed or expired optimistic entries
    this.pendingOptimisticActions = this.pendingOptimisticActions.filter((entry) => {
      if (!entry || entry.expiresAt <= now) return false;
      if (entry.actionId && acked.has(entry.actionId)) return false;
      return true;
    });

    if (this.pendingOptimisticActions.length === 0) {
      return authState;
    }

    const display = this.cloneStateForOptimistic(authState);

    for (const entry of this.pendingOptimisticActions) {
      const act = entry.action;
      if (!act) continue;
      const active = display.players[display.turnIndex] || display.players[0];
      const player = display.players.find((p) => p.id === act.playerId);

      switch (act.type) {
        case 'ROLL_DICE': {
          if (
            active &&
            active.id === act.playerId &&
            !display.hasRolled &&
            !display.isMoving &&
            !display.auction &&
            display.pendingBuyTile === null
          ) {
            display.isMoving = true;
          }
          break;
        }
        case 'BUY_PROPERTY': {
          const tid = Number(act.tileId);
          const tile = window.BOARD_TILES[tid];
          if (
            player &&
            tile &&
            active &&
            active.id === player.id &&
            display.pendingBuyTile === tid &&
            !display.properties[tid] &&
            player.cash >= tile.price
          ) {
            player.cash -= tile.price;
            display.properties[tid] = { ownerId: player.id, houses: 0, mortgaged: false };
            display.pendingBuyTile = null;
          }
          break;
        }
        case 'BUILD_HOUSE': {
          const tid = Number(act.tileId);
          const tile = window.BOARD_TILES[tid];
          const prop = display.properties[tid];
          if (
            player &&
            tile?.houseCost &&
            prop &&
            prop.ownerId === player.id &&
            prop.houses < 5 &&
            player.cash >= tile.houseCost
          ) {
            player.cash -= tile.houseCost;
            prop.houses += 1;
          }
          break;
        }
        case 'SELL_HOUSE': {
          const tid = Number(act.tileId);
          const tile = window.BOARD_TILES[tid];
          const prop = display.properties[tid];
          if (player && tile?.houseCost && prop && prop.ownerId === player.id && prop.houses > 0) {
            prop.houses -= 1;
            player.cash += Math.floor(tile.houseCost * 0.5);
            if (player.cash >= 0) player.owedTo = null;
          }
          break;
        }
        case 'TOGGLE_MORTGAGE': {
          const tid = Number(act.tileId);
          const tile = window.BOARD_TILES[tid];
          const prop = display.properties[tid];
          if (player && tile?.price && prop && prop.ownerId === player.id) {
            const half = Math.floor(tile.price * 0.5);
            if (!prop.mortgaged) {
              prop.mortgaged = true;
              player.cash += half;
              if (player.cash >= 0) player.owedTo = null;
            } else {
              const cost = Math.floor(half * 1.1);
              if (player.cash >= cost) {
                prop.mortgaged = false;
                player.cash -= cost;
              }
            }
          }
          break;
        }
        case 'SELL_PROPERTY_TO_BANK': {
          const tid = Number(act.tileId);
          const tile = window.BOARD_TILES[tid];
          const prop = display.properties[tid];
          if (player && tile && prop && prop.ownerId === player.id && (prop.houses || 0) === 0) {
            const payout = this.getBankSellValue(tile, prop);
            delete display.properties[tid];
            player.cash += payout;
            if (player.cash >= 0) player.owedTo = null;
          }
          break;
        }
        case 'BAILOUT_JAIL': {
          if (player && player.inJail) {
            if (act.usePardon && player.pardonCards > 0) {
              player.pardonCards -= 1;
              player.inJail = false;
              player.jailTurns = 0;
              display.hasRolled = true;
              display.doublesCount = 0;
            } else if (!act.usePardon && player.cash >= 50) {
              player.cash -= 50;
              display.bailoutPool = (display.bailoutPool || 0) + 50;
              player.inJail = false;
              player.jailTurns = 0;
              display.hasRolled = true;
              display.doublesCount = 0;
            }
          }
          break;
        }
        case 'END_TURN': {
          if (active && active.id === act.playerId && !display.isMoving && !display.auction && active.cash >= 0) {
            display.pendingBuyTile = null;
            display.hasRolled = false;
            display.doublesCount = 0;
            const total = display.players.length;
            for (let i = 1; i <= total; i++) {
              const nextIdx = (display.turnIndex + i) % total;
              if (!display.players[nextIdx].bankrupt) {
                display.turnIndex = nextIdx;
                break;
              }
            }
          }
          break;
        }
      }
    }

    return display;
  }

  scheduleOptimisticReconcile() {
    if (this._optimisticCleanupTimer) clearTimeout(this._optimisticCleanupTimer);
    this._optimisticCleanupTimer = setTimeout(() => {
      this._optimisticCleanupTimer = null;
      if (window.net?.isHost || !this._authoritativeState) return;
      const hadOptRoll = Boolean(this._optimisticRollActionId);
      this.state = this.buildGuestDisplayState(this._authoritativeState);
      if (
        hadOptRoll &&
        !this.pendingOptimisticActions.some((p) => p.actionId === this._optimisticRollActionId)
      ) {
        this._optimisticRollActionId = null;
        this.renderer3d.cancelOptimisticDiceRoll?.();
      }
      if (this.pendingOptimisticActions.length === 0) {
        this.clearPendingActionFeedback();
      } else {
        this.scheduleOptimisticReconcile();
      }
      const box = document.getElementById('action-bar-container');
      if (box) box.dataset.lastActKey = '';
      this.renderAll();
    }, 2850);
  }

  sendGuestActionOptimistic(actionObj, btnEl = null, pendingLabel = null) {
    if (!actionObj) return;
    if (window.net?.isHost) {
      window.net.sendAction(actionObj);
      return;
    }

    // Prevent duplicate double-clicks on turn-transition actions while already in-flight
    const singleFlightTypes = ['ROLL_DICE', 'BUY_PROPERTY', 'END_TURN', 'BAILOUT_JAIL'];
    if (
      singleFlightTypes.includes(actionObj.type) &&
      this.pendingOptimisticActions.some((p) => p.action?.type === actionObj.type && p.expiresAt > Date.now())
    ) {
      return;
    }

    if (!this._authoritativeState) {
      this._authoritativeState = this.state;
    }

    // Send over Realtime WS / PeerJS / HTTP immediately and capture unique actionId
    const actionId = window.net.sendAction(actionObj);
    const stamped = { ...actionObj, actionId };

    this.pendingOptimisticActions.push({
      actionId,
      action: stamped,
      expiresAt: Date.now() + 2800
    });
    this._pendingActionType = actionObj.type;

    // Instant 0ms sensory & 3D board feedback for the acting player
    const ctrl = this.getControlledPlayer();
    const tileId = Number(actionObj.tileId);
    const tile = Number.isInteger(tileId) ? window.BOARD_TILES[tileId] : null;
    const existingProp = Number.isInteger(tileId) ? this.state.properties?.[tileId] : null;

    switch (actionObj.type) {
      case 'ROLL_DICE':
        this._optimisticRollActionId = actionId;
        window.sfx?.diceRoll?.();
        this.renderer3d?.startOptimisticDiceRoll?.();
        break;
      case 'BUY_PROPERTY':
        window.sfx?.cash?.();
        document.getElementById('modal-buy')?.classList.add('hidden');
        if (tile) {
          this.renderer3d?.highlightLandingTile?.(tile.id, tile.color || ctrl?.color || '#38bdf8');
          this.renderer3d?.spawnFloatingCash?.(tile.id, -tile.price);
        }
        break;
      case 'BUILD_HOUSE':
        window.sfx?.build?.();
        if (tile) {
          this.renderer3d?.highlightLandingTile?.(tile.id, tile.color || '#38bdf8');
          this.renderer3d?.spawnFloatingCash?.(tile.id, -(tile.houseCost || 0));
        }
        break;
      case 'SELL_HOUSE':
        window.sfx?.cash?.();
        if (tile?.houseCost) {
          this.renderer3d?.spawnFloatingCash?.(tile.id, Math.floor(tile.houseCost * 0.5));
        }
        break;
      case 'TOGGLE_MORTGAGE':
        window.sfx?.cash?.();
        if (tile && existingProp) {
          const half = Math.floor((tile.price || 0) * 0.5);
          const delta = existingProp.mortgaged ? -Math.floor(half * 1.1) : half;
          this.renderer3d?.spawnFloatingCash?.(tile.id, delta);
        }
        break;
      case 'SELL_PROPERTY_TO_BANK':
        window.sfx?.cash?.();
        if (tile && existingProp) {
          this.renderer3d?.spawnFloatingCash?.(tile.id, this.getBankSellValue(tile, existingProp));
        }
        break;
      case 'BAILOUT_JAIL':
        window.sfx?.cash?.();
        if (!actionObj.usePardon) {
          this.renderer3d?.spawnFloatingCash?.(10, -50);
        }
        break;
      default:
        window.sfx?.step?.();
        break;
    }

    if (btnEl) {
      btnEl.disabled = true;
      if (pendingLabel) btnEl.textContent = pendingLabel;
    }

    // Apply optimistic state immediately so HUD, 3D properties, houses, and buttons update at 0ms
    this.state = this.buildGuestDisplayState(this._authoritativeState);
    this.renderAll();
    this.scheduleOptimisticReconcile();
  }

  renderPlayersHUD() {
    const panel = document.getElementById('players-panel');
    if (!panel) return;
    const active = this.getActivePlayer();
    const hostId = this.getHostPlayerId();
    const hudKey = [
      window.net?.isHost ? 1 : 0,
      this.localPeerId,
      active?.id || '',
      this.state.isMoving ? 1 : 0,
      this.state.turnTimerSec || 0,
      ...this.state.players.map((p) => `${p.id}:${p.name}:${p.color}:${p.cash}:${p.bankrupt ? 1 : 0}:${p.isBot ? 1 : 0}:${(p.afkStrikes || 0) >= 2 ? 1 : 0}`)
    ].join('|');
    if (panel.dataset.lastHudKey === hudKey) return;
    panel.dataset.lastHudKey = hudKey;

    panel.innerHTML = '';

    this.state.players.forEach((p) => {
      const row = document.createElement('div');
      row.className = 'monopoly-player-row';
      const isMe = p.id === this.localPeerId || String(p.id).startsWith('local-');
      const roleTxt = p.isBot ? 'Bot' : p.id === hostId ? 'Owner' : 'User';
      const isAfk = !p.isBot && !p.bankrupt && (p.afkStrikes || 0) >= 2;

      row.innerHTML = `
        <div class="p-left-controls">
          <button type="button" class="p-target-btn" data-find-player="${this.esc(p.id)}" title="Find player on board">⌖</button>
          <div class="p-money-stack">
            <div class="p-cash-val ${p.cash < 0 ? 'negative' : ''}">${this.fmtCash(p.cash)}</div>
            ${
              isMe
                ? `<button class="monopoly-cyan-mini" data-bankrupt="${this.esc(p.id)}" ${p.bankrupt || this.state.isMoving ? 'disabled' : ''}>Bankrupt</button>`
                : `<button class="monopoly-cyan-mini" data-trade="${this.esc(p.id)}" ${p.bankrupt ? 'disabled' : ''}>Trade</button>`
            }
            ${
              window.net?.isHost && p.id !== hostId && p.id !== this.localPeerId
                ? `<button class="monopoly-dark-btn" data-kick-hud="${this.esc(p.id)}" title="Kick player" style="padding:3px 6px;font-size:0.64rem;line-height:1;color:#fca5a5;">Kick</button>`
                : ''
            }
          </div>
        </div>
        <div class="p-card-box ${active?.id === p.id ? 'active-turn' : ''} ${p.bankrupt ? 'bankrupt' : ''}">
          <div class="monopoly-oct-avatar" style="--ring:${p.color}" data-glyph="?"></div>
          <div class="p-details">
            <div class="p-top-line">
              <span class="p-username">${this.esc(p.name)}</span>
              <span class="p-turn-timer" data-turn-timer-id="${this.esc(p.id)}"></span>
            </div>
            <div class="p-status-line">
              <span class="status-dot"></span> ${p.bankrupt ? '<strong style="color:#f87171;">BANKRUPT</strong>' : roleTxt}${isAfk ? '<span class="p-afk-tag">AFK</span>' : ''}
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
        if (!targetPlayer || targetPlayer.bankrupt || this.state.isMoving) return;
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

  // Fix #1 & #3: Lock Roll/End Turn while `isMoving` is true, and always keep `Properties` accessible
  // after rolling so players in debt ($ < 0) can sell houses or mortgage properties instead of soft-locking!
  renderActionButtons() {
    const box = document.getElementById('action-bar-container');
    const banner = document.getElementById('turn-status-banner');
    const active = this.getActivePlayer();
    const ctrl = this.getControlledPlayer();
    if (!this.state.started || this.state.gameOver || !active || !ctrl) {
      if (box.dataset.lastActKey !== 'empty') {
        box.dataset.lastActKey = 'empty';
        box.innerHTML = '';
      }
      if (banner) banner.classList.add('hidden');
      this.renderer3d?.setTurnIndicator?.('', '#38bdf8', false);
      return;
    }

    if (banner) banner.classList.add('hidden');
    const isCtrlTurn = active.id === ctrl.id && !active.isBot;
    const statusMsg = this.state.auction
      ? 'Auction in progress...'
      : this.state.isMoving
      ? `${active.name} is moving...`
      : isCtrlTurn
      ? this.state.hasRolled
        ? 'Your Turn — Finish actions'
        : 'Your Turn — Roll dice'
      : `Waiting for ${active.name}...`;
    this.renderer3d?.setTurnIndicator?.(statusMsg, active.color || '#38bdf8', true);

    const isMyTurn = active.id === ctrl.id && !active.isBot && !this.state.auction && !this.state.isMoving;
    const ownedCtrlTiles = window.BOARD_TILES.filter((t) => this.state.properties[t.id]?.ownerId === ctrl.id);
    const ownsAny = ownedCtrlTiles.length > 0;
    const buildableCount = ownedCtrlTiles.filter((t) => this.canBuildOnTile(ctrl.id, t.id).ok).length;
    const canOwnAuction = isMyTurn && (ownsAny || this.state.pendingBuyTile !== null);
    const inDebt = ctrl.cash < 0;

    const pendingTile = this.state.pendingBuyTile !== null ? window.BOARD_TILES[this.state.pendingBuyTile] : null;
    const canBuyPending = isMyTurn && pendingTile && ctrl.cash >= pendingTile.price;
    const actKey = [
      active.id,
      ctrl.id,
      ctrl.cash,
      ctrl.inJail ? 1 : 0,
      ctrl.pardonCards || 0,
      this.state.hasRolled ? 1 : 0,
      this.state.isMoving ? 1 : 0,
      this.state.auction ? 1 : 0,
      this.state.pendingBuyTile ?? '',
      ownsAny ? 1 : 0,
      buildableCount,
      this._pendingActionType || ''
    ].join('|');

    if (box.dataset.lastActKey === actKey) {
      return;
    }
    box.dataset.lastActKey = actKey;
    box.innerHTML = '';

    const propsBtnHtml = buildableCount > 0
      ? `<button id="act-props" class="monopoly-action-btn has-buildable">🏠 Properties <span class="btn-build-badge">Build ${buildableCount}</span></button>`
      : `<button id="act-props" class="monopoly-action-btn">🏠 Properties</button>`;

    if (pendingTile && isMyTurn) {
      const rightActionBtn = this.state.hasRolled
        ? `<button id="act-end" class="monopoly-action-btn" ${inDebt ? 'disabled' : ''}>⌛ End turn</button>`
        : `<button id="act-roll" class="monopoly-action-btn" ${inDebt ? 'disabled' : ''}>🎲 Roll dice</button>`;
      box.innerHTML = `
        ${propsBtnHtml}
        <button id="act-auction" class="monopoly-action-btn">🔒 Own Auction</button>
        <button id="act-buy-now" class="monopoly-action-btn" ${!canBuyPending ? 'disabled' : ''}>💰 Buy ${this.esc(pendingTile.name)} ($${pendingTile.price})</button>
        ${rightActionBtn}
      `;
    } else if (this.state.hasRolled) {
      const endLabel = inDebt
        ? `⚠️ Debt (${this.fmtCash(ctrl.cash)})`
        : '⌛ End turn';

      box.innerHTML = `
        ${propsBtnHtml}
        <button id="act-auction" class="monopoly-action-btn" ${!canOwnAuction ? 'disabled' : ''}>🔒 Own Auction</button>
        <button id="act-end" class="monopoly-action-btn" ${!isMyTurn || inDebt ? 'disabled' : ''}>${endLabel}</button>
      `;
    } else if (ctrl.inJail) {
      box.innerHTML = `
        <button id="act-bailout" class="monopoly-action-btn" ${!isMyTurn || ctrl.cash < 50 ? 'disabled' : ''}>💳 Buy out for $50</button>
        <button id="act-pardon" class="monopoly-action-btn dark-variant" ${!isMyTurn || ctrl.pardonCards <= 0 ? 'disabled' : ''}>🎫 Use pardon card</button>
        ${propsBtnHtml}
        <button id="act-roll" class="monopoly-action-btn" ${!isMyTurn ? 'disabled' : ''}>🎲 Roll dice</button>
      `;
    } else {
      box.innerHTML = `
        ${propsBtnHtml}
        <button id="act-auction" class="monopoly-action-btn" ${!canOwnAuction ? 'disabled' : ''}>🔒 Own Auction</button>
        <button id="act-roll" class="monopoly-action-btn" ${!isMyTurn ? 'disabled' : ''}>🎲 Roll dice</button>
      `;
    }

    document.getElementById('act-buy-now')?.addEventListener('click', (e) => {
      if (this.state.pendingBuyTile !== null) {
        this.sendGuestActionOptimistic(
          { type: 'BUY_PROPERTY', playerId: ctrl.id, tileId: this.state.pendingBuyTile },
          e.currentTarget,
          '⏳ Buying...'
        );
      }
    });
    document.getElementById('act-roll')?.addEventListener('click', (e) => {
      this.sendGuestActionOptimistic(
        { type: 'ROLL_DICE', playerId: ctrl.id },
        e.currentTarget,
        '🎲 Rolling...'
      );
    });
    document.getElementById('act-end')?.addEventListener('click', (e) => {
      this.sendGuestActionOptimistic(
        { type: 'END_TURN', playerId: ctrl.id },
        e.currentTarget,
        '⏳ Ending...'
      );
    });
    document.getElementById('act-props')?.addEventListener('click', () => {
      this.renderManageModal();
      document.getElementById('modal-manage').classList.remove('hidden');
    });
    document.getElementById('act-auction')?.addEventListener('click', () => {
      this.openOwnAuctionModal();
    });
    document.getElementById('act-bailout')?.addEventListener('click', (e) => {
      this.sendGuestActionOptimistic(
        { type: 'BAILOUT_JAIL', playerId: ctrl.id, usePardon: false },
        e.currentTarget,
        '⏳ Paying...'
      );
    });
    document.getElementById('act-pardon')?.addEventListener('click', (e) => {
      this.sendGuestActionOptimistic(
        { type: 'BAILOUT_JAIL', playerId: ctrl.id, usePardon: true },
        e.currentTarget,
        '⏳ Using...'
      );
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
    const now = Date.now();

    // Expire stale optimistic bid if unconfirmed
    if (
      this._optimisticBid &&
      (now >= this._optimisticBid.expiresAt ||
        (auc.auctionId && this._optimisticBid.auctionId && auc.auctionId !== this._optimisticBid.auctionId))
    ) {
      this._optimisticBid = null;
      this.syncAuctionLocalClock(auc, true);
    }

    const optBid = this._optimisticBid && this._optimisticBid.expectedBid > auc.highBid
      ? this._optimisticBid
      : null;

    const displayHighBid = optBid ? optBid.expectedBid : auc.highBid;
    const displayBidderId = optBid ? optBid.bidderId : auc.highBidderId;
    const displayBidderName = optBid ? optBid.bidderName : auc.highBidderName;
    const displayBidderColor = optBid ? optBid.bidderColor : auc.highBidderColor;

    const propColor = tile.color || '#475569';
    const bannerEl = modal.querySelector('#auc-prop-color-bar');
    const swatchEl = modal.querySelector('#auc-prop-swatch');
    if (bannerEl) bannerEl.style.background = propColor;
    if (swatchEl) swatchEl.style.background = propColor;
    const flagEl = modal.querySelector('#auc-prop-flag');
    if (flagEl) flagEl.textContent = '';
    if (modal.dataset.lastRentTileId !== String(auc.tileId)) {
      modal.dataset.lastRentTileId = String(auc.tileId);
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
    }

    if (!this._auctionLocalTiming || this._auctionLocalTiming.auctionId !== (auc.auctionId || String(auc.tileId))) {
      this.syncAuctionLocalClock(auc, true);
    }
    const timing = this._auctionLocalTiming;
    const totalMs = timing?.totalMs || (auc.resetTime || 6) * 1000;
    const isWarmingUp = !optBid && timing && now < timing.localStartsAt;
    const remMs = isWarmingUp
      ? totalMs
      : Math.max(0, (timing ? timing.localEndsAt : (auc.endsAt || now)) - now);
    const isClosing = !optBid && !isWarmingUp && (auc.phase === 'closing' || remMs <= 0);
    const pct = isClosing ? 4 : Math.max(0, Math.min(100, (remMs / totalMs) * 100));

    const barEl = modal.querySelector('#auc-timer-fill');
    if (barEl) {
      barEl.style.width = `${pct}%`;
      barEl.classList.toggle('has-bidder', Boolean(displayBidderId));
      barEl.classList.toggle('closing', isClosing);
      barEl.style.setProperty('--bidder-bar-color', displayBidderColor || '#facc15');
    }

    const soldLineEl = modal.querySelector('.auc-sold-in');
    if (soldLineEl) {
      if (isWarmingUp) {
        soldLineEl.innerHTML = `Starting in <span id="auc-sec-left">${auc.resetTime}</span>s...`;
      } else if (isClosing) {
        soldLineEl.innerHTML = `<span class="auc-closing-label">Finalizing bids...</span>`;
      } else {
        const secDisplay = remMs < 1500 ? `${(remMs / 1000).toFixed(1)}s` : `${Math.ceil(remMs / 1000)}`;
        soldLineEl.innerHTML = `Sold in <span id="auc-sec-left">${secDisplay}</span>...`;
      }
    }

    const statusNoteEl = modal.querySelector('#auc-status-note');
    if (statusNoteEl) {
      const hasTimedHint = this._auctionStatusHint && now < this._auctionStatusHintUntil;
      if (hasTimedHint) {
        statusNoteEl.textContent = this._auctionStatusHint;
        statusNoteEl.classList.toggle('is-warn', /outbid|insufficient|ended|cannot/i.test(this._auctionStatusHint));
        statusNoteEl.classList.toggle('is-confirming', Boolean(optBid));
      } else if (isClosing) {
        statusNoteEl.textContent = 'Finalizing — last-moment bids still accepted';
        statusNoteEl.classList.remove('is-warn', 'is-confirming');
      } else {
        statusNoteEl.textContent = '';
        statusNoteEl.classList.remove('is-warn', 'is-confirming');
      }
    }

    const avatarEl = modal.querySelector('#auc-bidder-avatar');
    if (avatarEl) avatarEl.style.setProperty('--ring', displayBidderColor);
    const bidderNameEl = modal.querySelector('#auc-bidder-name');
    if (bidderNameEl) bidderNameEl.textContent = displayBidderName;
    const curBidEl = modal.querySelector('#auc-current-bid');
    if (curBidEl) {
      curBidEl.textContent = this.fmtCash(displayHighBid);
      curBidEl.classList.toggle('optimistic-bid', Boolean(optBid));
    }

    const isSeller = ctrl && auc.sellerId === ctrl.id;
    [2, 10, 20, 50, 100, 200].forEach((inc) => {
      const nextVal = displayHighBid + inc;
      const valEl = modal.querySelector(`#bid-val-${inc}`);
      if (valEl) valEl.textContent = this.fmtCash(nextVal);
      const btn = modal.querySelector(`.auc-bid-btn[data-inc="${inc}"]`);
      if (btn) btn.disabled = !ctrl || ctrl.bankrupt || isSeller || ctrl.cash < nextVal;
    });

    const pList = modal.querySelector('#auc-players-list');
    if (pList) {
      const activeList = this.state.players.filter((p) => !p.bankrupt);
      const partKey = activeList.map((p) => `${p.id}:${p.cash}:${p.color}`).join('|');
      if (pList.dataset.lastPartKey !== partKey) {
        pList.dataset.lastPartKey = partKey;
        pList.innerHTML = '';
        activeList.forEach((p) => {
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

    const winner =
      ranked.find((p) => p.name === this.state.winnerName && !p.bankrupt) ||
      ranked[0];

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
        if (window.net?.isHost) {
          this.clearHostSnapshot();
          try { await window.net.clearServerRoomData?.(roomCode); } catch (_) {}
        } else {
          this.clearBankruptedPlayerStorage(roomCode, false);
        }
        window.location.href = `${window.location.origin}${window.location.pathname}`;
      };
    }

    modal.classList.remove('hidden');
  }

  openConfirmEndAllModal() {
    if (!window.net?.isHost || !this.state.started || this.state.gameOver) return;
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
      this.endGameForAll();
    };

    modal.classList.remove('hidden');
  }

  endGameForAll() {
    if (!window.net?.isHost || !this.state.started || this.state.gameOver) return;

    if (this.moveTimer) {
      clearInterval(this.moveTimer);
      this.moveTimer = null;
    }
    if (this.auctionInterval) {
      clearInterval(this.auctionInterval);
      this.auctionInterval = null;
    }

    this.state.isMoving = false;
    this.state.pendingBuyTile = null;
    this.state.auction = null;
    this.state.auctionQueue = [];
    this.state.trades = [];
    window.net.setAuctionFastMode(false);
    window.net.broadcastAuctionSync({ auction: null, ackedActionIds: this.state.ackedActionIds });

    document.getElementById('modal-buy')?.classList.add('hidden');
    document.getElementById('modal-auction')?.classList.add('hidden');
    document.getElementById('modal-own-auction')?.classList.add('hidden');
    document.getElementById('modal-trade')?.classList.add('hidden');
    document.getElementById('modal-manage')?.classList.add('hidden');

    const alive = this.state.players.filter((p) => !p.bankrupt);
    let leader = alive[0] || this.state.players[0];
    let bestWorth = -Infinity;
    alive.forEach((p) => {
      const worth = this.calculatePlayerNetWorth(p);
      if (worth > bestWorth) {
        bestWorth = worth;
        leader = p;
      }
    });

    this.state.gameOver = true;
    this.state.endedByHost = true;
    this.state.winnerName = leader ? leader.name : 'Host';

    window.sfx.cash();
    this.addHistory(
      leader?.color || '#f59e0b',
      `🛑 Host ended the game for all players — 🏆 ${this.esc(this.state.winnerName)} leads ($${Math.max(0, bestWorth)})!`
    );
    this.broadcastState();
  }

  openConfirmExitModal() {
    const modal = document.getElementById('modal-confirm-exit');
    const txtEl = document.getElementById('exit-confirm-text');
    const confirmBtn = document.getElementById('btn-confirm-exit');
    const cancelBtn = document.getElementById('btn-cancel-exit');
    const closeX = document.getElementById('btn-cancel-exit-x');
    if (!modal || !confirmBtn) return;

    const ctrl = this.getControlledPlayer();
    const isHost = Boolean(window.net?.isHost);
    const hasOtherHumans = this.state.players.some(
      (p) => p.id !== this.localPeerId && !p.isBot && !p.bankrupt && !String(p.id).startsWith('local-') && p.sessionToken
    );
    if (txtEl) {
      if (isHost && hasOtherHumans) {
        txtEl.textContent = 'Exit the game? Host control will automatically pass to another player and the match will continue for everyone else.';
      } else if (isHost) {
        txtEl.textContent = 'Exit this game as Host? No other online players remain, so the room will close and return you to a new lobby.';
      } else if (ctrl?.bankrupt) {
        txtEl.textContent = `You are currently bankrupted. Exit the game now and return to the main lobby?`;
      } else {
        txtEl.textContent = `Exit the game now? Your properties will return to the bank and you will leave this match.`;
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
    const roomCode = String(window.net?.roomId || '').trim().toUpperCase();
    const ctrl = this.getControlledPlayer();

    if (window.net?.isHost) {
      const hostId = this.getHostPlayerId();
      const otherHumans = this.state.players.filter(
        (p) => p.id !== hostId && p.id !== this.localPeerId && !p.isBot && !p.bankrupt && !String(p.id).startsWith('local-') && p.sessionToken
      );

      if (otherHumans.length > 0) {
        const nextHost = otherHumans[0];
        if (this.moveTimer) {
          clearInterval(this.moveTimer);
          this.moveTimer = null;
        }
        if (this.auctionInterval) {
          clearInterval(this.auctionInterval);
          this.auctionInterval = null;
        }
        if (this._botTurnTimeout) clearTimeout(this._botTurnTimeout);
        if (this._botWaitInterval) clearInterval(this._botWaitInterval);
        this.state.isMoving = false;

        const remainingNonBankrupt = this.state.players.filter(
          (p) => p.id !== hostId && p.id !== this.localPeerId && !p.bankrupt
        );

        if (!this.state.started || remainingNonBankrupt.length >= 2) {
          this.removePlayerFromMatch(hostId, 'left the game', { allowHost: true, skipBroadcast: true });
        } else {
          // 2-player match: convert departing host into an AI Bot so the remaining player's game keeps running
          const hostPlayer = this.state.players.find((p) => p.id === hostId || p.id === this.localPeerId);
          if (hostPlayer) {
            hostPlayer.isBot = true;
            hostPlayer.sessionToken = null;
            if (!String(hostPlayer.name || '').endsWith(' (Bot)')) {
              hostPlayer.name = `${hostPlayer.name} (Bot)`;
            }
            this.addHistory('#38bdf8', `${this.esc(hostPlayer.name)} took over for departing host`);
          }
        }

        this.state.hostPlayerId = nextHost.id;
        this.state.pendingHostSessionToken = nextHost.sessionToken;
        this.addHistory('#38bdf8', `⚡ ${this.esc(nextHost.name)} is now Host — game continuing`);
        this.clearHostSnapshot();
        this.clearBankruptedPlayerStorage(roomCode, true);

        try {
          await window.net.handoffHostTo(nextHost.sessionToken, this.state);
        } catch (_) {}

        window.location.href = `${window.location.origin}${window.location.pathname}`;
        return;
      }

      // No other online humans remain: close room cleanly
      this.state.gameOver = true;
      this.state.isMoving = false;
      this.clearHostSnapshot();
      this.clearBankruptedPlayerStorage(roomCode, true);
      try {
        window.net.broadcast?.({ type: 'STATE_SYNC', payload: this.state });
        await window.net.clearServerRoomData?.(roomCode);
      } catch (_) {}
      window.location.href = `${window.location.origin}${window.location.pathname}`;
      return;
    }

    // Guest exiting (works whether bankrupted or active): notify host to remove player and clear local room session
    const leavingId = ctrl?.id || this.localPeerId;
    try {
      window.net.sendAction({
        type: 'LEAVE_PLAYER',
        playerId: leavingId,
        sessionToken: this.mySessionToken || null
      });
    } catch (_) {}

    this.clearBankruptedPlayerStorage(roomCode, false);
    setTimeout(() => {
      window.location.href = `${window.location.origin}${window.location.pathname}`;
    }, 220);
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
    if (!this.state.started || this.state.gameOver || !active || !ctrl || active.id !== ctrl.id || active.isBot || this.state.isMoving || this.state.auction) return;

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
        if (selectedSet.has(tile.id)) {
          selectedSet.delete(tile.id);
        } else {
          selectedSet.add(tile.id);
        }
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

  openBuyModal(tile) {
    document.getElementById('buy-flag').textContent = '🏠';
    document.getElementById('buy-name').textContent = tile.name;
    document.getElementById('buy-price').textContent = `$ ${tile.price}`;
    document.getElementById('buy-btn-amt').textContent = `$ ${tile.price}`;
    document.getElementById('buy-rent-list').innerHTML = this.buildRentTableHTML(tile);

    const ctrl = this.getControlledPlayer();
    document.getElementById('btn-confirm-buy').disabled = !ctrl || ctrl.cash < tile.price;
    document.getElementById('modal-buy').classList.remove('hidden');
  }

  openCreateTradeModal(partnerId = null, presetReqTileId = null) {
    const ctrl = this.getControlledPlayer();
    if (!ctrl || ctrl.bankrupt) return;
    const others = this.state.players.filter((p) => p.id !== ctrl.id && !p.bankrupt);
    if (others.length === 0) return;

    const targetId = partnerId || others[0].id;
    const rightProps = new Set();
    if (presetReqTileId !== null && presetReqTileId !== undefined) {
      const tid = Number(presetReqTileId);
      if (Number.isInteger(tid) && this.canTransferOrAuctionTile(targetId, tid)) {
        rightProps.add(tid);
      }
    }

    this.tradeDraft = {
      mode: 'create',
      tradeId: null,
      leftId: ctrl.id,
      rightId: targetId,
      leftCash: 0,
      rightCash: 0,
      leftPardons: 0,
      rightPardons: 0,
      leftProps: new Set(),
      rightProps
    };
    this.renderTradeModal();
  }

  openDeedModal(tileId) {
    const idx = Number(tileId);
    const tile = window.BOARD_TILES[idx];
    if (!tile) return;
    this._deedModalTileId = idx;
    document.getElementById('tile-inspector')?.classList.add('hidden');
    this.renderDeedModal();
    document.getElementById('modal-deed')?.classList.remove('hidden');
  }

  closeDeedModal() {
    this._deedModalTileId = null;
    document.getElementById('modal-deed')?.classList.add('hidden');
  }

  renderDeedModal() {
    const idx = this._deedModalTileId;
    if (idx === null || idx === undefined) return;
    const tile = window.BOARD_TILES[idx];
    if (!tile) return;

    const headerEl = document.getElementById('deed-modal-header');
    const kickerEl = document.getElementById('deed-modal-kicker');
    const titleEl = document.getElementById('deed-modal-title');
    const statsEl = document.getElementById('deed-modal-stats');
    const ownerBarEl = document.getElementById('deed-modal-owner-bar');
    const rentSecEl = document.getElementById('deed-modal-rent-section');
    const rentRowsEl = document.getElementById('deed-modal-rent-rows');
    const groupSecEl = document.getElementById('deed-modal-group-section');
    const groupLabelEl = document.getElementById('deed-modal-group-label');
    const groupListEl = document.getElementById('deed-modal-group-list');
    const specialEl = document.getElementById('deed-modal-special-body');
    const actionsEl = document.getElementById('deed-modal-actions');
    if (!headerEl || !titleEl || !actionsEl) return;

    const lightGroups = new Set(['lightblue', 'yellow', 'utility']);
    const isLightHeader = lightGroups.has(tile.group);
    headerEl.style.background = tile.color || '#1e293b';
    headerEl.style.color = isLightHeader ? '#0f172a' : '#ffffff';

    const typeLabels = {
      property: 'TITLE DEED',
      railroad: 'RAILROAD DEED',
      utility: 'UTILITY DEED',
      go: 'CORNER SPACE',
      jail: 'CORNER SPACE',
      bailout: 'FREE PARKING',
      gotojail: 'CORNER SPACE',
      tax: 'TAX SPACE',
      chance: 'CARD SPACE',
      chest: 'CARD SPACE'
    };
    kickerEl.textContent = typeLabels[tile.type] || 'BOARD SPACE';
    titleEl.textContent = tile.name;

    const isPurchasable = tile.type === 'property' || tile.type === 'railroad' || tile.type === 'utility';
    const prop = this.state.properties[idx] || null;
    const owner = prop ? this.state.players.find((p) => p.id === prop.ownerId) : null;
    const ctrl = this.getControlledPlayer();
    const active = this.getActivePlayer();

    if (!isPurchasable) {
      statsEl.classList.add('hidden');
      ownerBarEl.classList.add('hidden');
      rentSecEl.classList.add('hidden');
      groupSecEl.classList.add('hidden');
      specialEl.classList.remove('hidden');

      const visitors = this.state.players.filter((p) => !p.bankrupt && p.pos === idx);
      const visitorLine = visitors.length > 0
        ? `<div><strong>Currently here:</strong> ${visitors.map((v) => `<span style="color:${v.color}">●</span> ${this.esc(v.name)}`).join(', ')}</div>`
        : '<div class="muted">No players currently on this space.</div>';

      let descHtml = '';
      if (tile.type === 'go') {
        descHtml = '<div>Collect <strong>$ 200</strong> salary every time you pass or land on GO.</div>';
      } else if (tile.type === 'jail') {
        const jailed = this.state.players.filter((p) => !p.bankrupt && p.inJail);
        descHtml = `<div>Just Visiting has no penalty. Players in Jail may roll doubles, pay <strong>$ 50</strong> bailout, or use a Pardon card.</div>` +
          (jailed.length > 0 ? `<div><strong>In Jail:</strong> ${jailed.map((j) => this.esc(j.name)).join(', ')}</div>` : '');
      } else if (tile.type === 'bailout') {
        descHtml = `<div>Landing on Free Parking awards the entire tax & fine pool.</div><div class="deed-special-pot">Current Pool: $ ${this.state.bailoutPool || 0}</div>`;
      } else if (tile.type === 'gotojail') {
        descHtml = '<div>Move directly to Jail without passing GO or collecting $ 200. Your turn ends immediately.</div>';
      } else if (tile.type === 'tax') {
        descHtml = `<div>Pay <strong>$ ${tile.amount || 0}</strong> into the Free Parking pool when landing here.</div>`;
      } else if (tile.type === 'chance') {
        descHtml = '<div>Draw the top Chance card and follow its instructions immediately.</div>';
      } else if (tile.type === 'chest') {
        descHtml = '<div>Draw the top Community Chest card and follow its instructions immediately.</div>';
      }

      specialEl.innerHTML = descHtml + visitorLine;
      actionsEl.innerHTML = `<button type="button" class="monopoly-dark-btn" id="deed-act-close">Close</button>`;
      document.getElementById('deed-act-close').onclick = () => this.closeDeedModal();
      return;
    }

    // Purchasable deed (Property, Railroad, or Utility)
    statsEl.classList.remove('hidden');
    ownerBarEl.classList.remove('hidden');
    rentSecEl.classList.remove('hidden');
    groupSecEl.classList.remove('hidden');
    specialEl.classList.add('hidden');

    const mortgageVal = Math.floor((tile.price || 0) * 0.5);
    const bankSellVal = prop ? this.getBankSellValue(tile, prop) : mortgageVal;
    const buildLabel = tile.houseCost ? `$ ${tile.houseCost}` : '—';

    statsEl.innerHTML = `
      <div class="deed-stat-cell"><div class="deed-stat-label">Price</div><div class="deed-stat-val">$ ${tile.price}</div></div>
      <div class="deed-stat-cell"><div class="deed-stat-label">Mortgage</div><div class="deed-stat-val">$ ${mortgageVal}</div></div>
      <div class="deed-stat-cell"><div class="deed-stat-label">Bank Sell</div><div class="deed-stat-val">$ ${bankSellVal}</div></div>
      <div class="deed-stat-cell"><div class="deed-stat-label">Build</div><div class="deed-stat-val">${buildLabel}</div></div>
    `;

    const grpTiles = tile.group ? this.getGroupTiles(tile.group) : [];
    const ownerGroupCnt = owner ? grpTiles.filter((gt) => this.state.properties[gt.id]?.ownerId === owner.id).length : 0;
    const ownsFullSet = Boolean(owner && grpTiles.length > 0 && ownerGroupCnt === grpTiles.length);

    if (owner) {
      let statusTxt = `Set ${ownerGroupCnt}/${grpTiles.length}`;
      let statusCls = '';
      if (prop.mortgaged) {
        statusTxt = 'Mortgaged ($0 rent)';
        statusCls = 'is-mortgaged';
      } else if (owner.inJail) {
        statusTxt = 'Owner in Jail ($0 rent)';
        statusCls = 'is-mortgaged';
      } else if (prop.houses === 5) {
        statusTxt = 'Hotel Built';
        statusCls = 'is-monopoly';
      } else if (prop.houses > 0) {
        statusTxt = `${prop.houses} House${prop.houses === 1 ? '' : 's'}`;
        statusCls = 'is-monopoly';
      } else if (ownsFullSet && tile.type === 'property') {
        statusTxt = 'Full Set (2× Base Rent)';
        statusCls = 'is-monopoly';
      }
      ownerBarEl.innerHTML = `
        <span class="deed-owner-name">
          <span class="deed-owner-swatch" style="background:${owner.color}"></span>
          <span>Owner: ${this.esc(owner.name)}</span>
        </span>
        <span class="deed-owner-status ${statusCls}">${statusTxt}</span>
      `;
    } else {
      ownerBarEl.innerHTML = `
        <span class="deed-owner-name">Unowned Property</span>
        <span class="deed-owner-status">Available from Bank</span>
      `;
    }

    // Build Rent Schedule with active tier highlighted
    let rentRows = [];
    const rentActiveAllowed = Boolean(owner && !prop.mortgaged && !owner.inJail);
    if (tile.type === 'railroad') {
      rentRows = [
        { label: '1 Railroad owned', amt: `$ ${tile.rent[0]}`, active: rentActiveAllowed && ownerGroupCnt === 1 },
        { label: '2 Railroads owned', amt: `$ ${tile.rent[1]}`, active: rentActiveAllowed && ownerGroupCnt === 2 },
        { label: '3 Railroads owned', amt: `$ ${tile.rent[2]}`, active: rentActiveAllowed && ownerGroupCnt === 3 },
        { label: '4 Railroads owned', amt: `$ ${tile.rent[3]}`, active: rentActiveAllowed && ownerGroupCnt >= 4 }
      ];
    } else if (tile.type === 'utility') {
      rentRows = [
        { label: '1 Utility owned', amt: '4× dice roll', active: rentActiveAllowed && ownerGroupCnt === 1 },
        { label: '2 Utilities owned', amt: '10× dice roll', active: rentActiveAllowed && ownerGroupCnt >= 2 }
      ];
    } else {
      const h = prop?.houses || 0;
      rentRows = [
        { label: 'Base Rent', amt: `$ ${tile.rent[0]}`, active: rentActiveAllowed && h === 0 && !ownsFullSet },
        { label: 'Full Color Set (unimproved)', amt: `$ ${tile.rent[0] * 2}`, active: rentActiveAllowed && h === 0 && ownsFullSet },
        { label: '1 House', amt: `$ ${tile.rent[1]}`, active: rentActiveAllowed && h === 1 },
        { label: '2 Houses', amt: `$ ${tile.rent[2]}`, active: rentActiveAllowed && h === 2 },
        { label: '3 Houses', amt: `$ ${tile.rent[3]}`, active: rentActiveAllowed && h === 3 },
        { label: '4 Houses', amt: `$ ${tile.rent[4]}`, active: rentActiveAllowed && h === 4 },
        { label: 'Hotel', amt: `$ ${tile.rent[5]}`, active: rentActiveAllowed && h === 5 }
      ];
    }

    rentRowsEl.innerHTML = rentRows
      .map(
        (r) => `
          <div class="deed-rent-row ${r.active ? 'is-active' : ''}">
            <span>${r.label}${r.active ? '<span class="deed-active-tag">Current</span>' : ''}</span>
            <span class="deed-rent-amt">${r.amt}</span>
          </div>
        `
      )
      .join('');

    // Group Ownership Breakdown (clickable to inspect sibling tiles!)
    groupLabelEl.textContent = tile.type === 'railroad'
      ? `Railroads (${owner ? `${ownerGroupCnt}/4 owned by ${owner.name}` : '4 total'})`
      : tile.type === 'utility'
      ? `Utilities (${owner ? `${ownerGroupCnt}/2 owned by ${owner.name}` : '2 total'})`
      : `Color Group (${owner ? `${ownerGroupCnt}/${grpTiles.length} owned by ${owner.name}` : `${grpTiles.length} properties`})`;

    groupListEl.innerHTML = '';
    grpTiles.forEach((gt) => {
      const gp = this.state.properties[gt.id];
      const go = gp ? this.state.players.find((p) => p.id === gp.ownerId) : null;
      const item = document.createElement('div');
      item.className = 'deed-group-item' + (gt.id === idx ? ' is-current' : '');
      const bldgTxt = gp?.mortgaged
        ? 'Mortgaged'
        : gp?.houses === 5
        ? 'Hotel'
        : (gp?.houses || 0) > 0
        ? `${gp.houses}H`
        : '';
      item.innerHTML = `
        <span>${this.esc(gt.name)}</span>
        <span class="deed-group-owner">
          ${go ? `<span class="deed-owner-swatch" style="background:${go.color}"></span><span>${this.esc(go.name)}${bldgTxt ? ` · ${bldgTxt}` : ''}</span>` : '<span>Unowned</span>'}
        </span>
      `;
      item.onclick = () => {
        if (gt.id !== idx) this.openDeedModal(gt.id);
      };
      groupListEl.appendChild(item);
    });

    // Context-Aware Quick Actions
    actionsEl.innerHTML = '';
    const isMyTurn = Boolean(
      this.state.started &&
      !this.state.gameOver &&
      ctrl &&
      active &&
      ctrl.id === active.id &&
      !ctrl.isBot &&
      !this.state.isMoving &&
      !this.state.auction
    );

    if (!owner && isMyTurn && this.state.pendingBuyTile === idx) {
      const buyBtn = document.createElement('button');
      buyBtn.type = 'button';
      buyBtn.className = 'monopoly-cyan-btn';
      buyBtn.disabled = ctrl.cash < tile.price;
      buyBtn.textContent = `Buy for $ ${tile.price}`;
      buyBtn.onclick = () => {
        this.sendGuestActionOptimistic({ type: 'BUY_PROPERTY', playerId: ctrl.id, tileId: idx }, buyBtn, 'Buying...');
      };
      actionsEl.appendChild(buyBtn);

      const aucBtn = document.createElement('button');
      aucBtn.type = 'button';
      aucBtn.className = 'monopoly-dark-btn';
      aucBtn.textContent = 'Start Auction';
      aucBtn.onclick = () => {
        this.closeDeedModal();
        window.net.sendAction({ type: 'START_AUCTION', playerId: ctrl.id, tileId: idx });
      };
      actionsEl.appendChild(aucBtn);
    } else if (owner && ctrl && owner.id === ctrl.id && !ctrl.bankrupt && this.state.started && !this.state.gameOver) {
      const buildCheck = this.canBuildOnTile(ctrl.id, idx);
      const sellCheck = this.canSellOnTile(ctrl.id, idx);
      const mortCheck = this.canMortgageTile(ctrl.id, idx);
      const bankSellCheck = this.canSellPropertyToBank(ctrl.id, idx);

      if (tile.houseCost && buildCheck.ok) {
        const bBtn = document.createElement('button');
        bBtn.type = 'button';
        bBtn.className = 'monopoly-cyan-btn';
        bBtn.textContent = (prop.houses || 0) === 4 ? `Build Hotel ($ ${tile.houseCost})` : `Build House ($ ${tile.houseCost})`;
        bBtn.onclick = () => {
          this.sendGuestActionOptimistic({ type: 'BUILD_HOUSE', playerId: ctrl.id, tileId: idx }, bBtn, 'Building...');
        };
        actionsEl.appendChild(bBtn);
      }

      if (tile.houseCost && sellCheck.ok) {
        const sBtn = document.createElement('button');
        sBtn.type = 'button';
        sBtn.className = 'monopoly-dark-btn';
        const refund = Math.floor(tile.houseCost * 0.5);
        sBtn.textContent = (prop.houses || 0) === 5 ? `Sell Hotel (+$ ${refund})` : `Sell House (+$ ${refund})`;
        sBtn.onclick = () => {
          this.sendGuestActionOptimistic({ type: 'SELL_HOUSE', playerId: ctrl.id, tileId: idx }, sBtn, 'Selling...');
        };
        actionsEl.appendChild(sBtn);
      }

      if (mortCheck.ok) {
        const mBtn = document.createElement('button');
        mBtn.type = 'button';
        mBtn.className = 'monopoly-dark-btn';
        const unmortCost = Math.floor(mortgageVal * 1.1);
        mBtn.textContent = prop.mortgaged ? `Unmortgage ($ ${unmortCost})` : `Mortgage (+$ ${mortgageVal})`;
        mBtn.onclick = () => {
          this.sendGuestActionOptimistic({ type: 'TOGGLE_MORTGAGE', playerId: ctrl.id, tileId: idx }, mBtn, 'Updating...');
        };
        actionsEl.appendChild(mBtn);
      }

      if (bankSellCheck.ok) {
        const sbBtn = document.createElement('button');
        sbBtn.type = 'button';
        sbBtn.className = 'monopoly-dark-btn';
        sbBtn.style.color = '#fca5a5';
        sbBtn.textContent = `Sell to Bank (+$ ${bankSellVal})`;
        sbBtn.onclick = () => {
          this.sendGuestActionOptimistic({ type: 'SELL_PROPERTY_TO_BANK', playerId: ctrl.id, tileId: idx }, sbBtn, 'Selling...');
        };
        actionsEl.appendChild(sbBtn);
      }
    } else if (owner && ctrl && owner.id !== ctrl.id && !owner.bankrupt && !ctrl.bankrupt && this.state.started && !this.state.gameOver) {
      const canTradeTile = this.canTransferOrAuctionTile(owner.id, idx);
      const tBtn = document.createElement('button');
      tBtn.type = 'button';
      tBtn.className = 'monopoly-cyan-btn';
      tBtn.disabled = !canTradeTile;
      tBtn.textContent = canTradeTile ? `Propose Trade with ${owner.name}` : 'Cannot Trade (Buildings on Set)';
      tBtn.onclick = () => {
        this.closeDeedModal();
        this.openCreateTradeModal(owner.id, idx);
      };
      actionsEl.appendChild(tBtn);
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'monopoly-dark-btn';
    closeBtn.textContent = 'Close';
    closeBtn.onclick = () => this.closeDeedModal();
    actionsEl.appendChild(closeBtn);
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

    const renderPropCards = (ownerId, recipientId, selectedSet, recipientOutgoingSet, containerId) => {
      const box = document.getElementById(containerId);
      box.innerHTML = '';
      const tiles = window.BOARD_TILES.filter((t) => {
        // Only allow trading unimproved properties (0 houses in color set)
        if (isCreate) return this.canTransferOrAuctionTile(ownerId, t.id);
        return selectedSet.has(t.id);
      });

      tiles.forEach((tile) => {
        const prop = this.state.properties[tile.id] || { houses: 0 };
        let setTagHtml = '';
        let completesSet = false;

        if (tile.group) {
          const groupTiles = this.getGroupTiles(tile.group);
          const ownerCount = groupTiles.filter((gt) => this.state.properties[gt.id]?.ownerId === ownerId).length;
          const isOwnerFull = ownerCount === groupTiles.length;

          // Check whether acquiring this tile (plus any currently selected tiles from this owner) completes the set for recipient
          const recWouldOwnAll = groupTiles.every((gt) => {
            if (gt.id === tile.id) return true;
            if (selectedSet.has(gt.id)) return true;
            return this.state.properties[gt.id]?.ownerId === recipientId && !recipientOutgoingSet.has(gt.id);
          });
          completesSet = recWouldOwnAll && !this.playerOwnsGroup(recipientId, tile.group);

          if (completesSet) {
            setTagHtml = `<span class="set-pill completes">★ Completes Set</span>`;
          } else if (isOwnerFull) {
            setTagHtml = `<span class="set-pill full">★ Full Set</span>`;
          } else {
            setTagHtml = `<span class="set-pill partial">${ownerCount}/${groupTiles.length}</span>`;
          }
        } else if (tile.type === 'railroad' || tile.type === 'utility') {
          const sameType = window.BOARD_TILES.filter((gt) => gt.type === tile.type);
          const ownerCount = sameType.filter((gt) => this.state.properties[gt.id]?.ownerId === ownerId).length;
          setTagHtml = `<span class="set-pill partial">${ownerCount}/${sameType.length}</span>`;
        }

        const card = document.createElement('div');
        card.className =
          'trade-prop-card' +
          (selectedSet.has(tile.id) ? ' selected' : '') +
          (completesSet ? ' completes-set' : '');
        card.innerHTML = `
          <div class="tp-left">
            <div class="tp-top">
              <span style="display:inline-block;width:12px;height:12px;border-radius:2px;background:${tile.color}"></span>
              <span>${this.esc(tile.name)}</span>
              ${setTagHtml}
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

    renderPropCards(leftP.id, rightP.id, d.leftProps, d.rightProps, 'tr-left-props');
    renderPropCards(rightP.id, leftP.id, d.rightProps, d.leftProps, 'tr-right-props');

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
        this.sendGuestActionOptimistic({ type: 'BUILD_HOUSE', playerId: ctrl.id, tileId: Number(target.id) });
      };
    }

    if (owned.length === 0) {
      list.innerHTML = '<p class="muted">No properties owned yet.</p>';
      return;
    }

    const filtered = owned
      .filter((t) => {
        const p = this.state.properties[t.id];
        const hasFullSet = Boolean(t.group && this.playerOwnsGroup(ctrl.id, t.group));
        if (activeFilter === 'set') return hasFullSet;
        if (activeFilter === 'mortgaged') return Boolean(p?.mortgaged);
        return true;
      })
      .sort((a, b) => {
        const aBuild = this.canBuildOnTile(ctrl.id, a.id).ok ? 1 : 0;
        const bBuild = this.canBuildOnTile(ctrl.id, b.id).ok ? 1 : 0;
        if (bBuild !== aBuild) return bBuild - aBuild;
        const aSet = a.group && this.playerOwnsGroup(ctrl.id, a.group) ? 1 : 0;
        const bSet = b.group && this.playerOwnsGroup(ctrl.id, b.group) ? 1 : 0;
        if (bSet !== aSet) return bSet - aSet;
        return a.id - b.id;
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

      let setBadgeHtml = '';
      if (tile.group) {
        const grp = this.getGroupTiles(tile.group);
        const ownedInGrp = grp.filter((gt) => this.state.properties[gt.id]?.ownerId === ctrl.id).length;
        if (ownsSet && buildCheck.ok) {
          setBadgeHtml = `<span class="set-pill completes">★ Ready to Build</span>`;
        } else if (ownsSet) {
          setBadgeHtml = `<span class="set-pill full">★ Monopoly</span>`;
        } else {
          setBadgeHtml = `<span class="set-pill partial">${ownedInGrp}/${grp.length}</span>`;
        }
      } else {
        const sameType = window.BOARD_TILES.filter((gt) => gt.type === tile.type);
        const ownedSame = sameType.filter((gt) => this.state.properties[gt.id]?.ownerId === ctrl.id).length;
        setBadgeHtml = `<span class="set-pill partial">${ownedSame}/${sameType.length}</span>`;
      }

      const hintText = !buildCheck.ok && ownsSet && prop.houses < 5
        ? buildCheck.reason
        : !mortCheck.ok && prop.houses === 0
        ? mortCheck.reason
        : !sellCheck.ok && prop.houses > 0
        ? sellCheck.reason
        : '';

      const item = document.createElement('div');
      item.className =
        'manage-item' +
        (ownsSet && !prop.mortgaged ? ' is-monopoly' : '') +
        (buildCheck.ok ? ' can-build' : '');
      item.style.borderTop = `3px solid ${tile.color}`;
      item.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;font-weight:700;font-size:0.85rem;gap:6px;">
          <span style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">${this.esc(tile.name)} ${setBadgeHtml}</span>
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

    list.querySelectorAll('[data-b]').forEach((b) => (b.onclick = () => this.sendGuestActionOptimistic({ type: 'BUILD_HOUSE', playerId: ctrl.id, tileId: Number(b.dataset.b) })));
    list.querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => this.sendGuestActionOptimistic({ type: 'SELL_HOUSE', playerId: ctrl.id, tileId: Number(b.dataset.s) })));
    list.querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => this.sendGuestActionOptimistic({ type: 'TOGGLE_MORTGAGE', playerId: ctrl.id, tileId: Number(b.dataset.m) })));
    list.querySelectorAll('[data-sell-bank]').forEach((b) => (b.onclick = () => this.sendGuestActionOptimistic({ type: 'SELL_PROPERTY_TO_BANK', playerId: ctrl.id, tileId: Number(b.dataset.sellBank) })));
  }

  renderTradesAndHistory() {
    document.getElementById('trade-count-lbl').textContent = this.state.trades.length;
    const tList = document.getElementById('feed-trades');
    const ctrl = this.getControlledPlayer();
    const hasIncoming = Boolean(ctrl && this.state.trades.some((tr) => tr.toId === ctrl.id));
    document.getElementById('feed-panel')?.classList.toggle('has-incoming-trade', hasIncoming);

    const tradesKey = `${ctrl?.id || ''}|` + this.state.trades.map((tr) => `${tr.id}:${tr.offerCash}:${tr.reqCash}`).join(',');
    if (tList.dataset.lastTradesKey !== tradesKey) {
      tList.dataset.lastTradesKey = tradesKey;
      tList.innerHTML = '';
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
    }

    const hList = document.getElementById('feed-history');
    const histSlice = this.state.history.slice(0, 35);
    const histKey = `${this.state.history.length}:${histSlice[0]?.html || ''}:${histSlice[histSlice.length - 1]?.html || ''}`;
    if (hList.dataset.lastHistKey !== histKey) {
      hList.dataset.lastHistKey = histKey;
      hList.innerHTML = histSlice
        .map((h) => `<div class="hist-entry"><span class="hist-dot" style="background:${h.color}"></span><span>${h.html}</span></div>`)
        .join('');
    }
  }

  addHistory(color, html) {
    this.state.history.unshift({ color, html });
    if (this.state.history.length > 40) {
      this.state.history.length = 40;
    }
  }

  bindUI() {
    this.renderer3d.onTileHover = (idx) => {
      const card = document.getElementById('tile-inspector');
      const deedOpen = !document.getElementById('modal-deed')?.classList.contains('hidden');
      if (idx === null || deedOpen) {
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
      let ownerSummary = 'Unowned';
      if (owner) {
        let setSuffix = '';
        if (tile.group) {
          const grp = this.getGroupTiles(tile.group);
          const cnt = grp.filter((gt) => this.state.properties[gt.id]?.ownerId === owner.id).length;
          if (cnt === grp.length) {
            const ctrl = this.getControlledPlayer();
            const canBuildHere = ctrl && ctrl.id === owner.id && this.canBuildOnTile(ctrl.id, idx).ok;
            setSuffix = canBuildHere ? ' • ★ Ready to Build' : ' • ★ Full Set';
          } else {
            setSuffix = ` • Set ${cnt}/${grp.length}`;
          }
        }
        ownerSummary = `Owner: ${owner.name}${prop?.mortgaged ? ' (Mortgaged)' : setSuffix}`;
      }
      document.getElementById('insp-owner').textContent = ownerSummary;
      card.classList.remove('hidden');
    };

    this.renderer3d.onTileClick = (idx) => {
      if (idx !== null && idx !== undefined) {
        this.openDeedModal(idx);
      }
    };

    document.getElementById('btn-close-deed')?.addEventListener('click', () => this.closeDeedModal());
    document.getElementById('modal-deed')?.addEventListener('click', (e) => {
      if (e.target && e.target.id === 'modal-deed') {
        this.closeDeedModal();
      }
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !document.getElementById('modal-deed')?.classList.contains('hidden')) {
        this.closeDeedModal();
      }
    });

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

    document.querySelectorAll('#lobby-timer-group .timer-opt-btn').forEach((btn) => {
      btn.onclick = () => {
        const sec = Number(btn.dataset.timerSec) || 0;
        this.selectedTurnTimerSec = sec;
        document.querySelectorAll('#lobby-timer-group .timer-opt-btn').forEach((b) => {
          const isAct = b === btn;
          b.classList.toggle('active', isAct);
          b.setAttribute('aria-checked', String(isAct));
        });
      };
    });

    document.getElementById('btn-afk-resume')?.addEventListener('click', () => {
      const ctrl = this.getControlledPlayer();
      if (ctrl && !ctrl.isBot && !ctrl.bankrupt) {
        window.net.sendAction({ type: 'CLEAR_AFK', playerId: ctrl.id });
      }
    });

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
      this.mySessionToken = this.loadOrCreateSessionToken(code);
      this.restoreGuestSnapshot(code);
      await window.net.connectToHost(code);
      if (window.net.serverAvailable) {
        const savedName = document.getElementById('input-player-name')?.value || '';
        const srv = await window.net.resumeFromServer({
          roomId: code,
          sessionToken: this.mySessionToken,
          playerName: savedName
        });
        if (srv?.room?.state && Array.isArray(srv.room.state.players)) {
          this.state = srv.room.state;
          this.ensureUniquePlayerColors();
          const myPlayer = this.state.players.find((p) => p.sessionToken === this.mySessionToken);
          if (myPlayer && !myPlayer.bankrupt) {
            this.localPeerId = myPlayer.id;
            if (this.state.started && !this.state.gameOver) {
              this.saveGuestSnapshot(code);
              this.showReloadResumePrompt('guest', code);
            }
          }
        }
      }
      document.getElementById('modal-lobby').classList.add('hidden');
      this.renderAll();
      setTimeout(() => this.sendJoinRequest(), 300);
      setTimeout(() => this.sendJoinRequest(), 1100);
    };

    document.getElementById('btn-reopen-lobby').onclick = () => {
      document.getElementById('modal-lobby').classList.remove('hidden');
      this.renderAll();
    };

    document.getElementById('btn-confirm-buy').onclick = (e) => {
      const ctrl = this.getControlledPlayer();
      if (ctrl && this.state.pendingBuyTile !== null) {
        this.sendGuestActionOptimistic(
          { type: 'BUY_PROPERTY', playerId: ctrl.id, tileId: this.state.pendingBuyTile },
          e.currentTarget,
          '⏳ Buying...'
        );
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
        const auc = this.state.auction;
        if (!ctrl || !auc || btn.disabled) return;
        const inc = Number(btn.dataset.inc);
        const now = Date.now();
        const curEffectiveBid =
          this._optimisticBid &&
          this._optimisticBid.auctionId === auc.auctionId &&
          now < this._optimisticBid.expiresAt
            ? Math.max(auc.highBid, this._optimisticBid.expectedBid)
            : auc.highBid;
        const expectedBid = curEffectiveBid + inc;
        if (ctrl.cash < expectedBid) return;

        if (window.net?.isHost) {
          window.net.sendAuctionBid({
            type: 'PLACE_BID',
            playerId: ctrl.id,
            amount: inc,
            auctionId: auc.auctionId,
            expectedBid
          });
          return;
        }

        // Instant 0ms local bid confirmation preview & high-priority delivery
        window.sfx?.step?.();
        const actionId = window.net.sendAuctionBid({
          type: 'PLACE_BID',
          playerId: ctrl.id,
          amount: inc,
          auctionId: auc.auctionId,
          expectedBid
        });
        const resetSec = auc.resetTime || 6;
        this._optimisticBid = {
          actionId,
          auctionId: auc.auctionId || String(auc.tileId),
          baseBidSeq: Number(auc.bidSeq || 0),
          expectedBid,
          bidderId: ctrl.id,
          bidderName: ctrl.name,
          bidderColor: ctrl.color,
          resetTime: resetSec,
          createdAt: now,
          expiresAt: now + 2600
        };
        this._auctionLocalTiming = {
          auctionId: auc.auctionId || String(auc.tileId),
          bidSeq: Number(auc.bidSeq || 0),
          phase: 'live',
          localStartsAt: now,
          localEndsAt: now + resetSec * 1000,
          totalMs: resetSec * 1000
        };
        this.setAuctionStatusHint('Confirming bid...', 2600);
        this.renderAuctionModal();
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
