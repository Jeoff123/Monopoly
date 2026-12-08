// Complete Monopoly Game State, Rules, Auctions, Trading, Loans, Bots & Sync
class MonopolyGame {
  constructor() {
    this.renderer3d = new window.BoardRenderer3D(document.getElementById('canvas-container'));
    this.localPeerId = 'host';
    this.selectedPreset = 0;

    this.state = {
      started: false,
      players: [
        {
          id: 'host',
          name: 'Marvin',
          emoji: '🎩',
          color: '#ef4444',
          cash: 1500,
          pos: 0,
          inJail: false,
          jailTurns: 0,
          pardonCards: 0,
          loan: 0,
          bankrupt: false,
          isBot: false,
          level: 18,
          xp: 75
        }
      ],
      properties: {}, // tileId -> { ownerId, houses (0..5), mortgaged }
      turnIndex: 0,
      hasRolled: false,
      doublesCount: 0,
      lastDice: [1, 1],
      bailoutPool: 100,
      pendingBuyTile: null,
      auction: null,
      trades: [],
      history: []
    };

    this.auctionInterval = null;
    this.bindUI();
    this.setupNetwork();
    this.renderLobby();
    this.renderAll();
  }

  setupNetwork() {
    window.net.onStatusChange = (txt) => {
      document.getElementById('peer-status-text').textContent = txt;
      document.getElementById('host-room-id').value = window.net.roomId;
      document.getElementById('hud-room-code').textContent = window.net.roomId;
      const badge = document.getElementById('net-status-badge');
      badge.textContent = window.net.isHost ? `HOST • ${window.net.roomId}` : `CLIENT • ${window.net.roomId}`;
    };

    window.net.onPeerConnected = (peerId) => {
      if (window.net.isHost) {
        this.logSystem(`Peer ${peerId.slice(0, 6)} joined the room.`);
        window.net.syncState(this.state);
      }
    };

    window.net.onStateReceived = (newState) => {
      this.state = newState;
      this.renderLobby();
      this.renderAll();
    };

    window.net.onActionReceived = (action, senderId) => {
      if (!window.net.isHost) return;
      this.handleRemoteAction(action, senderId);
    };

    window.net.onChatReceived = (msg) => {
      this.appendChatDOM(msg);
    };

    window.net.init();
  }

  handleRemoteAction(action, senderId) {
    switch (action.type) {
      case 'JOIN_PLAYER': {
        if (this.state.started || this.state.players.length >= 6) return;
        if (!this.state.players.some((p) => p.id === action.player.id)) {
          this.state.players.push(action.player);
          this.logSystem(`${action.player.name} joined the lobby.`);
          this.broadcastState();
        }
        break;
      }
      case 'ROLL_DICE':
        this.executeRoll(action.playerId);
        break;
      case 'END_TURN':
        this.endTurn(action.playerId);
        break;
      case 'BUY_PROPERTY':
        this.buyProperty(action.playerId, action.tileId);
        break;
      case 'START_AUCTION':
        this.startAuction(action.tileId);
        break;
      case 'PLACE_BID':
        this.placeBid(action.playerId, action.amount);
        break;
      case 'BUILD_HOUSE':
        this.buildHouse(action.playerId, action.tileId);
        break;
      case 'SELL_HOUSE':
        this.sellHouse(action.playerId, action.tileId);
        break;
      case 'TOGGLE_MORTGAGE':
        this.toggleMortgage(action.playerId, action.tileId);
        break;
      case 'TOGGLE_LOAN':
        this.toggleLoan(action.playerId);
        break;
      case 'BAILOUT_JAIL':
        this.payJailBailout(action.playerId, action.usePardon);
        break;
      case 'PROPOSE_TRADE':
        this.state.trades.push(action.trade);
        this.logSystem(`New trade offer from ${action.trade.fromName} to ${action.trade.toName}.`);
        this.broadcastState();
        break;
      case 'RESPOND_TRADE':
        this.resolveTrade(action.tradeId, action.accept);
        break;
      case 'BANKRUPT':
        this.declareBankruptcy(action.playerId, null);
        break;
    }
  }

  broadcastState() {
    this.renderLobby();
    this.renderAll();
    if (window.net.isHost) {
      window.net.syncState(this.state);
    }
  }

  getActivePlayer() {
    return this.state.players[this.state.turnIndex] || this.state.players[0];
  }

  getControlledPlayer() {
    // In single-device / pass-and-play or host with bots, control current human turn if local
    const active = this.getActivePlayer();
    if (active && !active.isBot && (active.id === this.localPeerId || active.id.startsWith('local-'))) {
      return active;
    }
    return this.state.players.find((p) => p.id === this.localPeerId) || active;
  }

  startGame() {
    if (!window.net.isHost) return;
    if (this.state.players.length < 2) {
      this.addBotPlayer();
    }
    this.state.started = true;
    this.state.turnIndex = 0;
    this.state.hasRolled = false;

    // Optional Fast Start: deal 2 random unowned properties per player
    if (document.getElementById('opt-fast-mode').checked) {
      const purchasable = window.BOARD_TILES.filter((t) => t.price).map((t) => t.id);
      purchasable.sort(() => Math.random() - 0.5);
      this.state.players.forEach((p) => {
        for (let k = 0; k < 2 && purchasable.length > 0; k++) {
          const tid = purchasable.pop();
          this.state.properties[tid] = { ownerId: p.id, houses: 0, mortgaged: false };
        }
      });
      this.logSystem('Fast Start enabled: each player received 2 starter properties!');
    }

    document.getElementById('modal-lobby').classList.add('hidden');
    this.logSystem('Match started! Good luck tycoons.');
    this.broadcastState();
    this.checkBotTurn();
  }

  addBotPlayer() {
    if (this.state.players.length >= 6) return;
    const botNames = ['Alfred', 'Nova', 'Atlas', 'Vega', 'Orion'];
    const idx = this.state.players.length;
    const preset = window.AVATAR_PRESETS[idx % window.AVATAR_PRESETS.length];
    this.state.players.push({
      id: 'bot-' + Date.now() + '-' + idx,
      name: botNames[(idx - 1) % botNames.length],
      emoji: preset.emoji,
      color: preset.color,
      cash: 1500,
      pos: 0,
      inJail: false,
      jailTurns: 0,
      pardonCards: 0,
      loan: 0,
      bankrupt: false,
      isBot: true,
      level: 10 + idx * 3,
      xp: 50
    });
    this.broadcastState();
  }

  addLocalHuman() {
    if (this.state.players.length >= 6) return;
    const idx = this.state.players.length;
    const preset = window.AVATAR_PRESETS[idx % window.AVATAR_PRESETS.length];
    const name = prompt('Enter Pass & Play player name:', `Player ${idx + 1}`) || `Player ${idx + 1}`;
    this.state.players.push({
      id: 'local-' + idx,
      name: name.slice(0, 16),
      emoji: preset.emoji,
      color: preset.color,
      cash: 1500,
      pos: 0,
      inJail: false,
      jailTurns: 0,
      pardonCards: 0,
      loan: 0,
      bankrupt: false,
      isBot: false,
      level: 5,
      xp: 40
    });
    this.broadcastState();
  }

  executeRoll(playerId) {
    const player = this.getActivePlayer();
    if (!player || player.id !== playerId || this.state.hasRolled || this.state.auction) return;

    const d1 = Math.floor(Math.random() * 6) + 1;
    const d2 = Math.floor(Math.random() * 6) + 1;
    const total = d1 + d2;
    const isDoubles = d1 === d2;

    this.state.lastDice = [d1, d2];
    window.sfx.diceRoll();
    this.renderer3d.rollDiceVisual(d1, d2);
    this.logHistory(`${player.name} rolled ${d1} + ${d2} = ${total}${isDoubles ? ' (DOUBLES!)' : ''}`);

    // Jail handling
    if (player.inJail) {
      if (isDoubles) {
        player.inJail = false;
        player.jailTurns = 0;
        this.logSystem(`${player.name} rolled doubles and escaped Jail!`);
      } else {
        player.jailTurns += 1;
        if (player.jailTurns >= 3) {
          player.cash -= 50;
          this.state.bailoutPool += 50;
          player.inJail = false;
          player.jailTurns = 0;
          this.logSystem(`${player.name} paid mandatory $50 bail after 3 turns.`);
        } else {
          this.state.hasRolled = true;
          this.logSystem(`${player.name} remains in Jail (Turn ${player.jailTurns}/3).`);
          this.broadcastState();
          return;
        }
      }
    } else if (isDoubles) {
      this.state.doublesCount += 1;
      if (this.state.doublesCount >= 3) {
        this.sendToJail(player);
        this.state.hasRolled = true;
        this.logSystem(`${player.name} rolled 3 doubles in a row and was sent to Jail!`);
        this.broadcastState();
        return;
      }
    }

    this.state.hasRolled = !isDoubles;
    this.movePlayerSteps(player, total);
  }

  movePlayerSteps(player, steps) {
    let remaining = steps;
    const stepTimer = setInterval(() => {
      if (remaining <= 0) {
        clearInterval(stepTimer);
        this.resolveTileLanding(player);
        return;
      }
      remaining -= 1;
      player.pos = (player.pos + 1) % window.BOARD_TILES.length;
      window.sfx.step();
      if (player.pos === 0) {
        player.cash += 200;
        window.sfx.cash();
        this.logSystem(`${player.name} passed GO and collected $200!`);
      }
      this.broadcastState();
    }, 150);
  }

  sendToJail(player) {
    player.pos = 9; // Just Visiting / Jail tile
    player.inJail = true;
    player.jailTurns = 0;
    this.state.doublesCount = 0;
    window.sfx.alert();
  }

  resolveTileLanding(player) {
    const tile = window.BOARD_TILES[player.pos];
    this.logHistory(`${player.name} landed on ${tile.name}`);

    if (tile.type === 'property' || tile.type === 'railroad' || tile.type === 'utility') {
      const prop = this.state.properties[tile.id];
      if (!prop) {
        // Unowned -> Offer purchase or auction
        this.state.pendingBuyTile = tile.id;
        this.broadcastState();
        if (player.isBot) {
          setTimeout(() => {
            if (player.cash >= tile.price + 120) {
              this.buyProperty(player.id, tile.id);
            } else {
              this.startAuction(tile.id);
            }
          }, 600);
        } else if (player.id === this.localPeerId || player.id.startsWith('local-')) {
          this.openBuyModal(tile);
        }
        return;
      } else if (prop.ownerId !== player.id && !prop.mortgaged) {
        const owner = this.state.players.find((p) => p.id === prop.ownerId);
        if (owner && !owner.bankrupt) {
          const rent = this.calculateRent(tile, prop);
          this.transferCash(player, owner, rent, `rent at ${tile.name}`);
        }
      }
    } else if (tile.type === 'tax') {
      player.cash -= tile.amount;
      this.state.bailoutPool += tile.amount;
      window.sfx.alert();
      this.logSystem(`${player.name} paid $${tile.amount} ${tile.name} into the Bailout pool.`);
    } else if (tile.type === 'bailout') {
      if (this.state.bailoutPool > 0) {
        const payout = this.state.bailoutPool;
        player.cash += payout;
        this.state.bailoutPool = 100;
        window.sfx.cash();
        this.logSystem(`${player.name} collected $${payout} from the Bailout Pool!`);
      }
    } else if (tile.type === 'gotojail') {
      this.sendToJail(player);
      this.state.hasRolled = true;
      this.logSystem(`${player.name} was sent directly to Jail!`);
    } else if (tile.type === 'wheel' || tile.type === 'birthday') {
      this.triggerCardEvent(player, tile);
    }

    this.broadcastState();
  }

  calculateRent(tile, propState) {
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
    // Standard street property
    if (propState.houses > 0) {
      return tile.rent[propState.houses];
    }
    const ownsMonopoly = this.playerOwnsGroup(propState.ownerId, tile.group);
    return ownsMonopoly ? tile.rent[0] * 2 : tile.rent[0];
  }

  playerOwnsGroup(playerId, groupName) {
    if (!groupName) return false;
    const groupTiles = window.BOARD_TILES.filter((t) => t.group === groupName);
    return groupTiles.every((t) => this.state.properties[t.id]?.ownerId === playerId);
  }

  transferCash(fromPlayer, toPlayer, amount, reason) {
    fromPlayer.cash -= amount;
    if (toPlayer) {
      toPlayer.cash += amount;
    }
    window.sfx.cash();
    this.logSystem(`${fromPlayer.name} paid $${amount} to ${toPlayer ? toPlayer.name : 'Bank'} for ${reason}.`);
    if (fromPlayer.cash < 0) {
      this.logSystem(`⚠️ ${fromPlayer.name} is in debt ($${fromPlayer.cash})! Mortgage properties, take a Loan, or declare Bankruptcy.`);
    }
  }

  triggerCardEvent(player, tile) {
    const card = window.CHANCE_CARDS[Math.floor(Math.random() * window.CHANCE_CARDS.length)];
    this.logSystem(`${card.title}: ${card.text}`);

    if (card.cash) {
      player.cash += card.cash;
      window.sfx.cash();
    } else if (card.pardon) {
      player.pardonCards += 1;
      window.sfx.cash();
    } else if (card.jail) {
      this.sendToJail(player);
      this.state.hasRolled = true;
    } else if (card.birthdayGift) {
      this.state.players.forEach((other) => {
        if (other.id !== player.id && !other.bankrupt) {
          other.cash -= card.birthdayGift;
          player.cash += card.birthdayGift;
        }
      });
      window.sfx.cash();
    } else if (card.poolTax) {
      player.cash -= card.poolTax;
      this.state.bailoutPool += card.poolTax;
      window.sfx.alert();
    } else if (card.repair) {
      let cost = 0;
      Object.values(this.state.properties).forEach((p) => {
        if (p.ownerId === player.id) {
          cost += p.houses === 5 ? card.repair[1] : p.houses * card.repair[0];
        }
      });
      player.cash -= cost;
      this.state.bailoutPool += cost;
    } else if (typeof card.moveTo === 'number') {
      if (card.collectGo && card.moveTo < player.pos) {
        player.cash += 200;
      }
      player.pos = card.moveTo;
    }

    if (!player.isBot && (player.id === this.localPeerId || player.id.startsWith('local-'))) {
      document.getElementById('card-modal-title').textContent = card.title;
      document.getElementById('card-icon').textContent = tile.flag;
      document.getElementById('card-description').textContent = card.text;
      document.getElementById('modal-card').classList.remove('hidden');
    }
  }

  buyProperty(playerId, tileId) {
    const player = this.state.players.find((p) => p.id === playerId);
    const tile = window.BOARD_TILES[tileId];
    if (!player || !tile || this.state.properties[tileId] || player.cash < tile.price) return;

    player.cash -= tile.price;
    this.state.properties[tileId] = { ownerId: player.id, houses: 0, mortgaged: false };
    this.state.pendingBuyTile = null;
    window.sfx.cash();
    this.logSystem(`${player.name} purchased ${tile.name} for $${tile.price}!`);
    document.getElementById('modal-buy').classList.add('hidden');
    this.broadcastState();
  }

  startAuction(tileId) {
    const tile = window.BOARD_TILES[tileId];
    if (!tile) return;
    this.state.pendingBuyTile = null;
    document.getElementById('modal-buy').classList.add('hidden');

    this.state.auction = {
      tileId,
      highBid: 20,
      highBidderId: null,
      highBidderName: 'Starting Bid',
      timeLeft: 10
    };
    this.logSystem(`🔨 Auction started for ${tile.name}!`);
    this.broadcastState();

    if (this.auctionInterval) clearInterval(this.auctionInterval);
    this.auctionInterval = setInterval(() => {
      if (!this.state.auction) {
        clearInterval(this.auctionInterval);
        return;
      }
      // Bot bidding logic
      this.state.players.forEach((p) => {
        if (
          p.isBot &&
          !p.bankrupt &&
          this.state.auction.highBidderId !== p.id &&
          this.state.auction.highBid < tile.price * 0.85 &&
          p.cash > this.state.auction.highBid + 60 &&
          Math.random() < 0.25
        ) {
          this.state.auction.highBid += 20;
          this.state.auction.highBidderId = p.id;
          this.state.auction.highBidderName = p.name;
          this.state.auction.timeLeft = 6;
        }
      });

      this.state.auction.timeLeft -= 1;
      if (this.state.auction.timeLeft <= 0) {
        clearInterval(this.auctionInterval);
        this.finalizeAuction();
      } else {
        this.broadcastState();
      }
    }, 1000);
  }

  placeBid(playerId, increment) {
    if (!this.state.auction) return;
    const player = this.state.players.find((p) => p.id === playerId);
    const nextBid = this.state.auction.highBid + increment;
    if (!player || player.cash < nextBid) return;

    this.state.auction.highBid = nextBid;
    this.state.auction.highBidderId = player.id;
    this.state.auction.highBidderName = player.name;
    this.state.auction.timeLeft = 7;
    window.sfx.step();
    this.broadcastState();
  }

  finalizeAuction() {
    const auc = this.state.auction;
    if (!auc) return;
    const tile = window.BOARD_TILES[auc.tileId];
    if (auc.highBidderId) {
      const winner = this.state.players.find((p) => p.id === auc.highBidderId);
      if (winner) {
        winner.cash -= auc.highBid;
        this.state.properties[auc.tileId] = { ownerId: winner.id, houses: 0, mortgaged: false };
        window.sfx.cash();
        this.logSystem(`🔨 ${winner.name} won ${tile.name} at auction for $${auc.highBid}!`);
      }
    } else {
      this.logSystem(`Auction for ${tile.name} ended with no bids.`);
    }
    this.state.auction = null;
    document.getElementById('modal-auction').classList.add('hidden');
    this.broadcastState();
  }

  buildHouse(playerId, tileId) {
    const player = this.state.players.find((p) => p.id === playerId);
    const tile = window.BOARD_TILES[tileId];
    const prop = this.state.properties[tileId];
    if (!player || !tile || !prop || prop.ownerId !== playerId || prop.mortgaged) return;
    if (!tile.houseCost || !this.playerOwnsGroup(playerId, tile.group)) return;
    if (prop.houses >= 5 || player.cash < tile.houseCost) return;

    player.cash -= tile.houseCost;
    prop.houses += 1;
    window.sfx.build();
    const label = prop.houses === 5 ? 'a 3D Skyscraper Hotel' : `House #${prop.houses}`;
    this.logSystem(`${player.name} built ${label} on ${tile.name}!`);
    this.broadcastState();
    this.renderManageModal();
  }

  sellHouse(playerId, tileId) {
    const player = this.state.players.find((p) => p.id === playerId);
    const tile = window.BOARD_TILES[tileId];
    const prop = this.state.properties[tileId];
    if (!player || !tile || !prop || prop.ownerId !== playerId || prop.houses <= 0) return;

    prop.houses -= 1;
    player.cash += Math.floor(tile.houseCost * 0.5);
    window.sfx.cash();
    this.broadcastState();
    this.renderManageModal();
  }

  toggleMortgage(playerId, tileId) {
    const player = this.state.players.find((p) => p.id === playerId);
    const tile = window.BOARD_TILES[tileId];
    const prop = this.state.properties[tileId];
    if (!player || !tile || !prop || prop.ownerId !== playerId || prop.houses > 0) return;

    const half = Math.floor(tile.price * 0.5);
    if (!prop.mortgaged) {
      prop.mortgaged = true;
      player.cash += half;
      this.logSystem(`${player.name} mortgaged ${tile.name} for $${half}.`);
    } else {
      const unmortgageCost = Math.floor(half * 1.1);
      if (player.cash < unmortgageCost) return;
      prop.mortgaged = false;
      player.cash -= unmortgageCost;
      this.logSystem(`${player.name} unmortgaged ${tile.name} for $${unmortgageCost}.`);
    }
    window.sfx.cash();
    this.broadcastState();
    this.renderManageModal();
  }

  toggleLoan(playerId) {
    const player = this.state.players.find((p) => p.id === playerId);
    if (!player) return;
    if (player.loan === 0) {
      player.loan = 550;
      player.cash += 500;
      window.sfx.cash();
      this.logSystem(`🏦 ${player.name} took a $500 Bank Loan ($550 repayment due).`);
    } else if (player.cash >= 550) {
      player.cash -= 550;
      player.loan = 0;
      window.sfx.cash();
      this.logSystem(`🏦 ${player.name} repaid their $550 Bank Loan!`);
    }
    this.broadcastState();
  }

  payJailBailout(playerId, usePardon = false) {
    const player = this.state.players.find((p) => p.id === playerId);
    if (!player || !player.inJail) return;
    if (usePardon && player.pardonCards > 0) {
      player.pardonCards -= 1;
      player.inJail = false;
      player.jailTurns = 0;
      this.logSystem(`🎫 ${player.name} used a Pardon Card to leave Jail!`);
    } else if (player.cash >= 50) {
      player.cash -= 50;
      this.state.bailoutPool += 50;
      player.inJail = false;
      player.jailTurns = 0;
      this.logSystem(`🔓 ${player.name} paid $50 buyout to leave Jail!`);
    }
    window.sfx.cash();
    this.broadcastState();
  }

  resolveTrade(tradeId, accept) {
    const idx = this.state.trades.findIndex((t) => t.id === tradeId);
    if (idx === -1) return;
    const tr = this.state.trades[idx];
    this.state.trades.splice(idx, 1);

    if (accept) {
      const fromP = this.state.players.find((p) => p.id === tr.fromId);
      const toP = this.state.players.find((p) => p.id === tr.toId);
      if (fromP && toP && fromP.cash >= tr.offerCash && toP.cash >= tr.reqCash) {
        fromP.cash += tr.reqCash - tr.offerCash;
        toP.cash += tr.offerCash - tr.reqCash;
        fromP.pardonCards += tr.reqPardon - tr.offerPardon;
        toP.pardonCards += tr.offerPardon - tr.reqPardon;

        tr.offerProps.forEach((tid) => {
          if (this.state.properties[tid]?.ownerId === fromP.id) {
            this.state.properties[tid].ownerId = toP.id;
          }
        });
        tr.reqProps.forEach((tid) => {
          if (this.state.properties[tid]?.ownerId === toP.id) {
            this.state.properties[tid].ownerId = fromP.id;
          }
        });
        window.sfx.cash();
        this.logSystem(`🤝 Trade accepted between ${fromP.name} and ${toP.name}!`);
      }
    } else {
      this.logSystem(`Trade offer declined.`);
    }
    this.broadcastState();
  }

  declareBankruptcy(playerId) {
    const player = this.state.players.find((p) => p.id === playerId);
    if (!player || player.bankrupt) return;
    player.bankrupt = true;
    player.cash = 0;
    Object.keys(this.state.properties).forEach((tid) => {
      if (this.state.properties[tid].ownerId === player.id) {
        delete this.state.properties[tid];
      }
    });
    window.sfx.alert();
    this.logSystem(`💀 ${player.name} declared bankruptcy! All assets returned to the market.`);

    const alive = this.state.players.filter((p) => !p.bankrupt);
    if (alive.length === 1 && this.state.started) {
      this.logSystem(`🏆 VICTORY! ${alive[0].name} wins the match!`);
    } else if (this.getActivePlayer()?.id === player.id) {
      this.endTurn(player.id);
    }
    this.broadcastState();
  }

  endTurn(playerId) {
    const active = this.getActivePlayer();
    if (!active || active.id !== playerId) return;
    if (active.cash < 0) {
      this.logSystem(`⚠️ ${active.name} must settle negative cash ($${active.cash}) or declare Bankrupt.`);
      return;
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

    this.broadcastState();
    this.checkBotTurn();
  }

  checkBotTurn() {
    if (!window.net.isHost || !this.state.started) return;
    const active = this.getActivePlayer();
    if (!active || !active.isBot || active.bankrupt) return;

    setTimeout(() => {
      if (active.inJail && active.pardonCards > 0) {
        this.payJailBailout(active.id, true);
      } else if (active.inJail && active.cash > 300) {
        this.payJailBailout(active.id, false);
      }

      if (!this.state.hasRolled) {
        this.executeRoll(active.id);
      }

      setTimeout(() => {
        // Smart Bot builds houses if holding a monopoly
        window.BOARD_TILES.forEach((t) => {
          const prop = this.state.properties[t.id];
          if (prop && prop.ownerId === active.id && t.houseCost && active.cash > t.houseCost + 250) {
            this.buildHouse(active.id, t.id);
          }
        });

        if (active.cash < 0) {
          if (active.loan === 0) this.toggleLoan(active.id);
          if (active.cash < 0) this.declareBankruptcy(active.id);
        }

        if (this.state.hasRolled && !this.state.auction) {
          this.endTurn(active.id);
        } else if (!this.state.hasRolled && !this.state.auction) {
          // Rolled doubles -> roll again
          this.checkBotTurn();
        }
      }, 1600);
    }, 900);
  }

  // UI Rendering Methods
  renderLobby() {
    const picker = document.getElementById('avatar-picker');
    if (picker.children.length === 0) {
      window.AVATAR_PRESETS.forEach((preset, idx) => {
        const btn = document.createElement('div');
        btn.className = 'avatar-opt' + (idx === this.selectedPreset ? ' selected' : '');
        btn.style.background = preset.color;
        btn.textContent = preset.emoji;
        btn.onclick = () => {
          this.selectedPreset = idx;
          document.querySelectorAll('.avatar-opt').forEach((el, i) => {
            el.classList.toggle('selected', i === idx);
          });
          this.updateLocalProfile();
        };
        picker.appendChild(btn);
      });
    }

    const roster = document.getElementById('lobby-roster');
    roster.innerHTML = '';
    this.state.players.forEach((p) => {
      const li = document.createElement('li');
      li.innerHTML = `<span>${p.emoji} <strong>${p.name}</strong></span><span>${p.isBot ? '🤖 BOT' : '👤 HUMAN'}</span>`;
      roster.appendChild(li);
    });
    document.getElementById('lobby-count').textContent = this.state.players.length;
  }

  updateLocalProfile() {
    const name = document.getElementById('input-player-name').value.trim() || 'Player';
    const preset = window.AVATAR_PRESETS[this.selectedPreset];
    const me = this.state.players.find((p) => p.id === this.localPeerId);
    if (me) {
      me.name = name;
      me.emoji = preset.emoji;
      me.color = preset.color;
      this.broadcastState();
    }
  }

  renderAll() {
    this.renderer3d.updatePropertyVisuals(this.state.properties, this.state.players);
    this.renderer3d.syncTokens(this.state.players);
    this.renderPlayersHUD();
    this.renderActionButtons();
    this.renderTradesTab();
    this.renderAuctionModal();
  }

  renderPlayersHUD() {
    const panel = document.getElementById('players-panel');
    panel.innerHTML = '';
    const active = this.getActivePlayer();

    this.state.players.forEach((p) => {
      const card = document.createElement('div');
      card.className = `player-card ${active?.id === p.id ? 'active-turn' : ''} ${p.bankrupt ? 'bankrupt' : ''}`;
      const isMe = p.id === this.localPeerId || p.id.startsWith('local-');

      card.innerHTML = `
        <div class="p-money-col">
          <div class="p-cash">$ ${p.cash.toLocaleString()}</div>
          ${p.loan > 0 ? `<div class="p-loan-tag">Loan: -$${p.loan}</div>` : ''}
          ${
            isMe && !p.bankrupt
              ? `<button class="p-mini-btn danger" data-bankrupt="${p.id}">Bankrupt</button>`
              : `<button class="p-mini-btn" data-trade-with="${p.id}">Trade</button>`
          }
        </div>
        <div class="p-avatar-box" style="background:${p.color}22; border-color:${p.color}">
          <span>${p.emoji}</span>
          ${p.inJail ? `<span class="p-jail-badge">JAIL</span>` : ''}
        </div>
        <div class="p-info-col">
          <div class="p-name-row">
            <span class="p-name">${p.name}</span>
            <span style="font-size:0.7rem;color:#94a3b8;">LEVEL <strong>${p.level}</strong></span>
          </div>
          <div class="p-role">
            <span class="online-dot"></span> ${p.isBot ? 'Bot' : p.id === 'host' ? 'Owner' : 'User'}
          </div>
          <div class="p-xp-bar"><div class="p-xp-fill" style="width:${p.xp}%"></div></div>
        </div>
      `;
      panel.appendChild(card);
    });

    panel.querySelectorAll('[data-bankrupt]').forEach((btn) => {
      btn.onclick = () => {
        if (confirm('Declare bankruptcy and forfeit all properties?')) {
          window.net.sendAction({ type: 'BANKRUPT', playerId: btn.dataset.bankrupt });
        }
      };
    });

    panel.querySelectorAll('[data-trade-with]').forEach((btn) => {
      btn.onclick = () => this.openTradeModal(btn.dataset.tradeWith);
    });
  }

  renderActionButtons() {
    const active = this.getActivePlayer();
    const ctrl = this.getControlledPlayer();
    const isMyTurn = this.state.started && active && ctrl && active.id === ctrl.id && !active.isBot;

    const btnRoll = document.getElementById('btn-roll');
    const lblRoll = document.getElementById('lbl-roll');
    const btnLoan = document.getElementById('btn-loan');
    const lblLoan = document.getElementById('lbl-loan');
    const btnBail = document.getElementById('btn-bailout');
    const btnPardon = document.getElementById('btn-pardon');
    const btnAuction = document.getElementById('btn-auction');

    if (!this.state.started) {
      btnRoll.disabled = true;
      document.getElementById('turn-banner').textContent = 'Open Room Lobby to start match';
      return;
    }

    document.getElementById('turn-banner').textContent = active
      ? `Turn: ${active.emoji} ${active.name} ${active.inJail ? '(In Jail)' : ''} • Bailout Pool: $${this.state.bailoutPool}`
      : '';

    btnRoll.disabled = !isMyTurn || Boolean(this.state.auction);
    lblRoll.textContent = this.state.hasRolled ? 'End Turn' : 'Roll dice';

    if (ctrl) {
      lblLoan.textContent = ctrl.loan > 0 ? 'Repay Loan ($550)' : 'Loan ($500)';
      btnLoan.disabled = ctrl.loan > 0 && ctrl.cash < 550;
      btnBail.disabled = !isMyTurn || !ctrl.inJail || ctrl.cash < 50;
      document.getElementById('pardon-count').textContent = ctrl.pardonCards;
      btnPardon.disabled = !isMyTurn || !ctrl.inJail || ctrl.pardonCards <= 0;
      btnAuction.disabled = !isMyTurn || this.state.pendingBuyTile === null;
    }
  }

  openBuyModal(tile) {
    document.getElementById('buy-modal-header').style.background = tile.color || '#1e293b';
    document.getElementById('buy-flag').textContent = tile.flag;
    document.getElementById('buy-prop-name').textContent = tile.name;
    document.getElementById('buy-prop-group').textContent = (tile.group || tile.type).toUpperCase();
    document.getElementById('buy-prop-price').textContent = `$${tile.price}`;
    document.getElementById('buy-rent-preview').textContent = tile.rent
      ? `Base Rent: $${tile.rent[0]} • Top Rent: $${tile.rent[tile.rent.length - 1]}`
      : '';

    const ctrl = this.getControlledPlayer();
    document.getElementById('btn-confirm-buy').disabled = !ctrl || ctrl.cash < tile.price;
    document.getElementById('modal-buy').classList.remove('hidden');
  }

  renderAuctionModal() {
    const modal = document.getElementById('modal-auction');
    const auc = this.state.auction;
    if (!auc) {
      modal.classList.add('hidden');
      return;
    }
    const tile = window.BOARD_TILES[auc.tileId];
    document.getElementById('auc-prop-name').textContent = `${tile.flag} ${tile.name}`;
    document.getElementById('auc-market-val').textContent = `$${tile.price}`;
    document.getElementById('auc-high-bid').textContent = `$${auc.highBid}`;
    document.getElementById('auc-high-bidder').textContent = `Highest Bidder: ${auc.highBidderName}`;
    document.getElementById('auc-timer-fill').style.width = `${(auc.timeLeft / 10) * 100}%`;
    modal.classList.remove('hidden');
  }

  renderManageModal() {
    const list = document.getElementById('manage-list');
    list.innerHTML = '';
    const ctrl = this.getControlledPlayer();
    if (!ctrl) return;

    const ownedTiles = window.BOARD_TILES.filter((t) => this.state.properties[t.id]?.ownerId === ctrl.id);
    if (ownedTiles.length === 0) {
      list.innerHTML = '<p class="empty-msg">You do not own any properties yet.</p>';
      return;
    }

    ownedTiles.forEach((tile) => {
      const prop = this.state.properties[tile.id];
      const canBuild = tile.houseCost && this.playerOwnsGroup(ctrl.id, tile.group) && !prop.mortgaged;
      const card = document.createElement('div');
      card.className = 'manage-card';
      card.style.borderTop = `4px solid ${tile.color}`;
      card.innerHTML = `
        <div class="manage-card-top">
          <span>${tile.flag} ${tile.name}</span>
          <span>${prop.mortgaged ? 'MORTGAGED' : prop.houses === 5 ? '🏙️ Hotel' : `🏠 x${prop.houses}`}</span>
        </div>
        <div class="manage-btns">
          ${
            canBuild && prop.houses < 5
              ? `<button class="p-mini-btn" data-build="${tile.id}">+ Build ($${tile.houseCost})</button>`
              : ''
          }
          ${
            prop.houses > 0
              ? `<button class="p-mini-btn danger" data-sell="${tile.id}">- Sell</button>`
              : `<button class="p-mini-btn" data-mort="${tile.id}">${prop.mortgaged ? 'Unmortgage' : 'Mortgage'}</button>`
          }
        </div>
      `;
      list.appendChild(card);
    });

    list.querySelectorAll('[data-build]').forEach((b) => {
      b.onclick = () => window.net.sendAction({ type: 'BUILD_HOUSE', playerId: ctrl.id, tileId: Number(b.dataset.build) });
    });
    list.querySelectorAll('[data-sell]').forEach((b) => {
      b.onclick = () => window.net.sendAction({ type: 'SELL_HOUSE', playerId: ctrl.id, tileId: Number(b.dataset.sell) });
    });
    list.querySelectorAll('[data-mort]').forEach((b) => {
      b.onclick = () => window.net.sendAction({ type: 'TOGGLE_MORTGAGE', playerId: ctrl.id, tileId: Number(b.dataset.mort) });
    });
  }

  openTradeModal(preselectPartnerId = null) {
    const ctrl = this.getControlledPlayer();
    if (!ctrl) return;
    const select = document.getElementById('trade-partner-select');
    select.innerHTML = '';

    const others = this.state.players.filter((p) => p.id !== ctrl.id && !p.bankrupt);
    if (others.length === 0) return;

    others.forEach((p) => {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = `${p.emoji} ${p.name} ($${p.cash})`;
      if (p.id === preselectPartnerId) opt.selected = true;
      select.appendChild(opt);
    });

    const populateChecklist = (ownerId, containerId) => {
      const box = document.getElementById(containerId);
      box.innerHTML = '';
      window.BOARD_TILES.filter((t) => this.state.properties[t.id]?.ownerId === ownerId).forEach((t) => {
        const lbl = document.createElement('label');
        lbl.innerHTML = `<input type="checkbox" value="${t.id}" /> ${t.flag} ${t.name} ($${t.price})`;
        box.appendChild(lbl);
      });
    };

    populateChecklist(ctrl.id, 'trade-offer-props');
    populateChecklist(select.value, 'trade-req-props');
    select.onchange = () => populateChecklist(select.value, 'trade-req-props');
    document.getElementById('modal-trade').classList.remove('hidden');
  }

  renderTradesTab() {
    const list = document.getElementById('trades-list');
    const badge = document.getElementById('trade-badge');
    badge.textContent = this.state.trades.length;
    badge.classList.toggle('hidden', this.state.trades.length === 0);

    if (this.state.trades.length === 0) {
      list.innerHTML = '<p class="empty-msg">No active trades. Click "+ Propose Trade" to negotiate.</p>';
      return;
    }

    const ctrl = this.getControlledPlayer();
    list.innerHTML = '';
    this.state.trades.forEach((tr) => {
      const div = document.createElement('div');
      div.className = 'trade-item';
      const offerNames = tr.offerProps.map((id) => window.BOARD_TILES[id].name).join(', ') || 'No properties';
      const reqNames = tr.reqProps.map((id) => window.BOARD_TILES[id].name).join(', ') || 'No properties';
      div.innerHTML = `
        <div><strong>${tr.fromName}</strong> ➔ <strong>${tr.toName}</strong></div>
        <div>Offers: $${tr.offerCash} + [${offerNames}]</div>
        <div>Wants: $${tr.reqCash} + [${reqNames}]</div>
        <div class="trade-actions">
          ${
            ctrl && ctrl.id === tr.toId
              ? `<button class="p-mini-btn" data-acc="${tr.id}">Accept</button>
                 <button class="p-mini-btn danger" data-dec="${tr.id}">Decline</button>`
              : `<span class="muted-text">Awaiting response...</span>`
          }
        </div>
      `;
      list.appendChild(div);
    });

    list.querySelectorAll('[data-acc]').forEach((b) => {
      b.onclick = () => window.net.sendAction({ type: 'RESPOND_TRADE', tradeId: b.dataset.acc, accept: true });
    });
    list.querySelectorAll('[data-dec]').forEach((b) => {
      b.onclick = () => window.net.sendAction({ type: 'RESPOND_TRADE', tradeId: b.dataset.dec, accept: false });
    });
  }

  logSystem(text) {
    const msg = { author: 'Alfred', isBot: true, text, time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) };
    this.appendChatDOM(msg);
    this.logHistory(text);
  }

  logHistory(text) {
    this.state.history.unshift(text);
    const list = document.getElementById('history-list');
    list.innerHTML = this.state.history
      .slice(0, 40)
      .map((h) => `<div class="chat-msg">• ${h}</div>`)
      .join('');
  }

  appendChatDOM(msg) {
    const feed = document.getElementById('chat-messages');
    const div = document.createElement('div');
    div.className = 'chat-msg';
    div.innerHTML = `
      <span class="chat-author">${msg.author}</span>
      ${msg.isBot ? '<span class="bot-tag">BOT</span>' : ''}
      <span class="chat-time">${msg.time}</span>
      <div>${msg.text}</div>
    `;
    feed.appendChild(div);
    feed.scrollTop = feed.scrollHeight;
  }

  bindUI() {
    // Tile hover inspector
    this.renderer3d.onTileHover = (tileIdx) => {
      const insp = document.getElementById('tile-inspector');
      if (tileIdx === null) {
        insp.classList.add('hidden');
        return;
      }
      const tile = window.BOARD_TILES[tileIdx];
      const prop = this.state.properties[tileIdx];
      const owner = prop ? this.state.players.find((p) => p.id === prop.ownerId) : null;

      document.getElementById('insp-color-bar').style.background = tile.color || '#1e293b';
      document.getElementById('insp-flag').textContent = tile.flag;
      document.getElementById('insp-name').textContent = tile.name;
      document.getElementById('insp-group').textContent = (tile.group || tile.type).toUpperCase();
      document.getElementById('insp-price').textContent = tile.price ? `$${tile.price}` : '';
      document.getElementById('insp-owner').textContent = owner ? `${owner.emoji} ${owner.name}` : 'Unowned';

      if (tile.rent && tile.rent.length === 6) {
        document.getElementById('insp-rent').textContent = `$${tile.rent[0]}`;
        document.getElementById('insp-houses').textContent = `$${tile.rent[1]} / $${tile.rent[2]} / $${tile.rent[3]} / $${tile.rent[4]}`;
        document.getElementById('insp-hotel').textContent = `$${tile.rent[5]}`;
        document.getElementById('insp-build').textContent = `$${tile.houseCost} / $${tile.price / 2}`;
      } else {
        document.getElementById('insp-rent').textContent = tile.sub || 'Special';
        document.getElementById('insp-houses').textContent = '—';
        document.getElementById('insp-hotel').textContent = '—';
        document.getElementById('insp-build').textContent = '—';
      }
      insp.classList.remove('hidden');
    };

    // Camera buttons
    document.getElementById('btn-reset-cam').onclick = () => this.renderer3d.resetCamera(false, true);
    document.getElementById('btn-top-cam').onclick = () => this.renderer3d.resetCamera(true, true);
    document.getElementById('btn-zoom-in').onclick = () => {
      this.renderer3d.camSpherical.radius = Math.max(6.5, this.renderer3d.camSpherical.radius * 0.8);
      this.renderer3d.updateCamera();
    };
    document.getElementById('btn-zoom-out').onclick = () => {
      this.renderer3d.camSpherical.radius = Math.min(46, this.renderer3d.camSpherical.radius * 1.25);
      this.renderer3d.updateCamera();
    };
    document.getElementById('btn-lobby-open').onclick = () => document.getElementById('modal-lobby').classList.remove('hidden');

    // Lobby controls
    document.getElementById('input-player-name').oninput = () => this.updateLocalProfile();
    document.getElementById('btn-add-bot').onclick = () => this.addBotPlayer();
    document.getElementById('btn-add-local').onclick = () => this.addLocalHuman();
    document.getElementById('btn-start-game').onclick = () => this.startGame();

    document.getElementById('btn-copy-link').onclick = () => {
      const url = `${window.location.origin}${window.location.pathname}?room=${window.net.roomId}`;
      navigator.clipboard?.writeText(url);
      alert(`Invite link copied!
${url}

Share this with friends on your Wi-Fi or online to join your room.`);
    };

    document.getElementById('btn-join-room').onclick = () => {
      const code = document.getElementById('join-room-input').value.trim();
      if (!code) return;
      this.localPeerId = 'peer-' + Math.floor(Math.random() * 99999);
      window.net.connectToHost(code);
      setTimeout(() => {
        const name = document.getElementById('input-player-name').value.trim() || 'Guest';
        const preset = window.AVATAR_PRESETS[this.selectedPreset];
        window.net.sendAction({
          type: 'JOIN_PLAYER',
          player: {
            id: this.localPeerId,
            name,
            emoji: preset.emoji,
            color: preset.color,
            cash: 1500,
            pos: 0,
            inJail: false,
            jailTurns: 0,
            pardonCards: 0,
            loan: 0,
            bankrupt: false,
            isBot: false,
            level: 1,
            xp: 20
          }
        });
      }, 1200);
    };

    // Main Action Grid
    document.getElementById('btn-roll').onclick = () => {
      const ctrl = this.getControlledPlayer();
      if (!ctrl) return;
      if (this.state.hasRolled) {
        window.net.sendAction({ type: 'END_TURN', playerId: ctrl.id });
      } else {
        window.net.sendAction({ type: 'ROLL_DICE', playerId: ctrl.id });
      }
    };

    document.getElementById('btn-loan').onclick = () => {
      const ctrl = this.getControlledPlayer();
      if (ctrl) window.net.sendAction({ type: 'TOGGLE_LOAN', playerId: ctrl.id });
    };

    document.getElementById('btn-manage').onclick = () => {
      this.renderManageModal();
      document.getElementById('modal-manage').classList.remove('hidden');
    };

    document.getElementById('btn-auction').onclick = () => {
      if (this.state.pendingBuyTile !== null) {
        window.net.sendAction({ type: 'START_AUCTION', tileId: this.state.pendingBuyTile });
      }
    };

    document.getElementById('btn-bailout').onclick = () => {
      const ctrl = this.getControlledPlayer();
      if (ctrl) window.net.sendAction({ type: 'BAILOUT_JAIL', playerId: ctrl.id, usePardon: false });
    };

    document.getElementById('btn-pardon').onclick = () => {
      const ctrl = this.getControlledPlayer();
      if (ctrl) window.net.sendAction({ type: 'BAILOUT_JAIL', playerId: ctrl.id, usePardon: true });
    };

    // Buy / Auction modals
    document.getElementById('btn-confirm-buy').onclick = () => {
      const ctrl = this.getControlledPlayer();
      if (ctrl && this.state.pendingBuyTile !== null) {
        window.net.sendAction({ type: 'BUY_PROPERTY', playerId: ctrl.id, tileId: this.state.pendingBuyTile });
      }
    };

    document.getElementById('btn-start-auction').onclick = () => {
      if (this.state.pendingBuyTile !== null) {
        window.net.sendAction({ type: 'START_AUCTION', tileId: this.state.pendingBuyTile });
      }
    };

    document.querySelectorAll('.bid-inc').forEach((btn) => {
      btn.onclick = () => {
        const ctrl = this.getControlledPlayer();
        if (ctrl) window.net.sendAction({ type: 'PLACE_BID', playerId: ctrl.id, amount: Number(btn.dataset.inc) });
      };
    });

    document.getElementById('btn-auc-pass').onclick = () => {
      document.getElementById('modal-auction').classList.add('hidden');
    };

    document.getElementById('btn-card-ok').onclick = () => {
      document.getElementById('modal-card').classList.add('hidden');
    };

    // Trades
    document.getElementById('btn-new-trade').onclick = () => this.openTradeModal();
    document.getElementById('btn-submit-trade').onclick = () => {
      const ctrl = this.getControlledPlayer();
      const partnerId = document.getElementById('trade-partner-select').value;
      const partner = this.state.players.find((p) => p.id === partnerId);
      if (!ctrl || !partner) return;

      const offerProps = Array.from(document.querySelectorAll('#trade-offer-props input:checked')).map((el) => Number(el.value));
      const reqProps = Array.from(document.querySelectorAll('#trade-req-props input:checked')).map((el) => Number(el.value));

      const trade = {
        id: 'tr-' + Date.now(),
        fromId: ctrl.id,
        fromName: ctrl.name,
        toId: partner.id,
        toName: partner.name,
        offerCash: Number(document.getElementById('trade-offer-cash').value) || 0,
        reqCash: Number(document.getElementById('trade-req-cash').value) || 0,
        offerPardon: Number(document.getElementById('trade-offer-pardon').value) || 0,
        reqPardon: Number(document.getElementById('trade-req-pardon').value) || 0,
        offerProps,
        reqProps
      };

      window.net.sendAction({ type: 'PROPOSE_TRADE', trade });
      document.getElementById('modal-trade').classList.add('hidden');
      if (partner.isBot) {
        // Bot evaluates fairness automatically
        setTimeout(() => {
          const offerVal = trade.offerCash + offerProps.reduce((s, id) => s + window.BOARD_TILES[id].price, 0);
          const reqVal = trade.reqCash + reqProps.reduce((s, id) => s + window.BOARD_TILES[id].price, 0);
          this.resolveTrade(trade.id, offerVal >= reqVal * 0.95);
        }, 1200);
      }
    };

    // Tabs & Utilities
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.onclick = () => {
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach((c) => c.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
      };
    });

    document.querySelectorAll('.close-modal').forEach((btn) => {
      btn.onclick = () => document.getElementById(btn.dataset.close).classList.add('hidden');
    });

    document.getElementById('btn-fullscreen').onclick = () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.();
      } else {
        document.exitFullscreen?.();
      }
    };

    document.getElementById('btn-sound').onclick = () => {
      const on = window.sfx.toggle();
      document.getElementById('btn-sound').innerHTML = `<span id="sound-icon">${on ? '🔊' : '🔇'}</span> Sound: ${on ? 'ON' : 'OFF'}`;
    };

    document.getElementById('btn-rules').onclick = () => {
      document.getElementById('modal-rules').classList.remove('hidden');
    };

    document.getElementById('chat-form').onsubmit = (e) => {
      e.preventDefault();
      const input = document.getElementById('chat-input');
      const txt = input.value.trim();
      if (!txt) return;
      input.value = '';
      if (txt === '/help') {
        this.logSystem('Commands: /help, /roll, /pool — Or use the HUD buttons on the left!');
        return;
      }
      if (txt === '/pool') {
        this.logSystem(`Current Bailout Free Parking Pool: $${this.state.bailoutPool}`);
        return;
      }
      const ctrl = this.getControlledPlayer();
      window.net.sendChat({
        author: ctrl ? ctrl.name : 'Player',
        isBot: false,
        text: txt,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      });
    };

    this.logSystem('Welcome to gidd.poly 3D! Share your Room Link to play on GitHub Pages with friends.');
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.game = new MonopolyGame();
});
