// ============================================================================
// Server-Authoritative Classic Monopoly Game Engine (Node / Vercel Serverless)
// Executes 100% of game rules, dice rolls, cards, auctions, trades & AI bots.
// ============================================================================

export const BOARD_TILES = [
  { id: 0,  type: 'go',        name: 'GO',                   sub: 'COLLECT $200 SALARY AS YOU PASS', color: '#dc2626' },
  { id: 1,  type: 'property',  name: 'MEDITERRANEAN AVENUE', group: 'brown',     color: '#7c3f1d', price: 60,  houseCost: 50,  rent: [2, 10, 30, 90, 160, 250] },
  { id: 2,  type: 'chest',     name: 'COMMUNITY CHEST',      sub: 'FOLLOW INSTRUCTIONS', color: '#0284c7' },
  { id: 3,  type: 'property',  name: 'BALTIC AVENUE',        group: 'brown',     color: '#7c3f1d', price: 60,  houseCost: 50,  rent: [4, 20, 60, 180, 320, 450] },
  { id: 4,  type: 'tax',       name: 'INCOME TAX',           sub: 'PAY $200',  amount: 200, color: '#334155' },
  { id: 5,  type: 'railroad',  name: 'READING RAILROAD',     group: 'railroad',  color: '#1e293b', price: 200, rent: [25, 50, 100, 200] },
  { id: 6,  type: 'property',  name: 'ORIENTAL AVENUE',      group: 'lightblue', color: '#7dd3fc', price: 100, houseCost: 50,  rent: [6, 30, 90, 270, 400, 550] },
  { id: 7,  type: 'chance',    name: 'CHANCE',               sub: '?',         color: '#ec4899' },
  { id: 8,  type: 'property',  name: 'VERMONT AVENUE',       group: 'lightblue', color: '#7dd3fc', price: 100, houseCost: 50,  rent: [6, 30, 90, 270, 400, 550] },
  { id: 9,  type: 'property',  name: 'CONNECTICUT AVENUE',   group: 'lightblue', color: '#7dd3fc', price: 120, houseCost: 50,  rent: [8, 40, 100, 300, 450, 600] },
  { id: 10, type: 'jail',      name: 'IN JAIL',              sub: 'JUST VISITING', color: '#ea580c' },
  { id: 11, type: 'property',  name: 'ST. CHARLES PLACE',    group: 'pink',      color: '#db2777', price: 140, houseCost: 100, rent: [10, 50, 150, 450, 625, 750] },
  { id: 12, type: 'utility',   name: 'ELECTRIC COMPANY',     group: 'utility',   color: '#eab308', price: 150, rent: [4, 10] },
  { id: 13, type: 'property',  name: 'STATES AVENUE',        group: 'pink',      color: '#db2777', price: 140, houseCost: 100, rent: [10, 50, 150, 450, 625, 750] },
  { id: 14, type: 'property',  name: 'VIRGINIA AVENUE',      group: 'pink',      color: '#db2777', price: 160, houseCost: 100, rent: [12, 60, 180, 500, 700, 900] },
  { id: 15, type: 'railroad',  name: 'PENNSYLVANIA RAILROAD',group: 'railroad',  color: '#1e293b', price: 200, rent: [25, 50, 100, 200] },
  { id: 16, type: 'property',  name: 'ST. JAMES PLACE',      group: 'orange',    color: '#f97316', price: 180, houseCost: 100, rent: [14, 70, 200, 550, 750, 950] },
  { id: 17, type: 'chest',     name: 'COMMUNITY CHEST',      sub: 'FOLLOW INSTRUCTIONS', color: '#0284c7' },
  { id: 18, type: 'property',  name: 'TENNESSEE AVENUE',     group: 'orange',    color: '#f97316', price: 180, houseCost: 100, rent: [14, 70, 200, 550, 750, 950] },
  { id: 19, type: 'property',  name: 'NEW YORK AVENUE',      group: 'orange',    color: '#f97316', price: 200, houseCost: 100, rent: [16, 80, 220, 600, 800, 1000] },
  { id: 20, type: 'bailout',   name: 'FREE PARKING',         sub: '',          color: '#dc2626' },
  { id: 21, type: 'property',  name: 'KENTUCKY AVENUE',      group: 'red',       color: '#dc2626', price: 220, houseCost: 150, rent: [18, 90, 250, 700, 875, 1050] },
  { id: 22, type: 'chance',    name: 'CHANCE',               sub: '?',         color: '#0284c7' },
  { id: 23, type: 'property',  name: 'INDIANA AVENUE',       group: 'red',       color: '#dc2626', price: 220, houseCost: 150, rent: [18, 90, 250, 700, 875, 1050] },
  { id: 24, type: 'property',  name: 'ILLINOIS AVENUE',      group: 'red',       color: '#dc2626', price: 240, houseCost: 150, rent: [20, 100, 300, 750, 925, 1100] },
  { id: 25, type: 'railroad',  name: 'B. & O. RAILROAD',     group: 'railroad',  color: '#1e293b', price: 200, rent: [25, 50, 100, 200] },
  { id: 26, type: 'property',  name: 'ATLANTIC AVENUE',      group: 'yellow',    color: '#facc15', price: 260, houseCost: 150, rent: [22, 110, 330, 800, 975, 1150] },
  { id: 27, type: 'property',  name: 'VENTNOR AVENUE',       group: 'yellow',    color: '#facc15', price: 260, houseCost: 150, rent: [22, 110, 330, 800, 975, 1150] },
  { id: 28, type: 'utility',   name: 'WATER WORKS',          group: 'utility',   color: '#0284c7', price: 150, rent: [4, 10] },
  { id: 29, type: 'property',  name: 'MARVIN GARDENS',       group: 'yellow',    color: '#facc15', price: 280, houseCost: 150, rent: [24, 120, 360, 850, 1025, 1200] },
  { id: 30, type: 'gotojail',  name: 'GO TO JAIL',           sub: '',          color: '#1d4ed8' },
  { id: 31, type: 'property',  name: 'PACIFIC AVENUE',       group: 'green',     color: '#16a34a', price: 300, houseCost: 200, rent: [26, 130, 390, 900, 1100, 1275] },
  { id: 32, type: 'property',  name: 'NORTH CAROLINA AVENUE',group: 'green',     color: '#16a34a', price: 300, houseCost: 200, rent: [26, 130, 390, 900, 1100, 1275] },
  { id: 33, type: 'chest',     name: 'COMMUNITY CHEST',      sub: 'FOLLOW INSTRUCTIONS', color: '#0284c7' },
  { id: 34, type: 'property',  name: 'PENNSYLVANIA AVENUE',  group: 'green',     color: '#16a34a', price: 320, houseCost: 200, rent: [28, 150, 450, 1000, 1200, 1400] },
  { id: 35, type: 'railroad',  name: 'SHORT LINE',           group: 'railroad',  color: '#1e293b', price: 200, rent: [25, 50, 100, 200] },
  { id: 36, type: 'chance',    name: 'CHANCE',               sub: '?',         color: '#ea580c' },
  { id: 37, type: 'property',  name: 'PARK PLACE',           group: 'darkblue',  color: '#1d4ed8', price: 350, houseCost: 200, rent: [35, 175, 500, 1100, 1300, 1500] },
  { id: 38, type: 'tax',       name: 'LUXURY TAX',           sub: 'PAY $100',  amount: 100, color: '#334155' },
  { id: 39, type: 'property',  name: 'BOARDWALK',            group: 'darkblue',  color: '#1d4ed8', price: 400, houseCost: 200, rent: [50, 200, 600, 1400, 1700, 2000] }
];

export const CHANCE_CARDS = [
  { title: '❓ CHANCE', text: 'Advance to GO (Collect $200).', moveTo: 0, collectGo: true },
  { title: '❓ CHANCE', text: 'Advance to Illinois Avenue. If you pass GO, collect $200.', moveTo: 24, collectGo: true },
  { title: '❓ CHANCE', text: 'Advance to St. Charles Place. If you pass GO, collect $200.', moveTo: 11, collectGo: true },
  { title: '❓ CHANCE', text: 'Take a trip to Reading Railroad. If you pass GO, collect $200.', moveTo: 5, collectGo: true },
  { title: '❓ CHANCE', text: 'Advance to Boardwalk.', moveTo: 39, collectGo: false },
  { title: '❓ CHANCE', text: 'Bank pays you dividend of $50.', cash: 50 },
  { title: '❓ CHANCE', text: 'Get Out of Jail Free! Keep this Pardon card.', pardon: 1 },
  { title: '❓ CHANCE', text: 'Go directly to Jail! Do not pass GO, do not collect $200.', jail: true },
  { title: '❓ CHANCE', text: 'Make general repairs on all your property: $25 per house, $100 per hotel.', repair: [25, 100] },
  { title: '📦 COMMUNITY CHEST', text: 'Bank error in your favor! Collect $200.', cash: 200 },
  { title: '📦 COMMUNITY CHEST', text: 'From sale of stock you get $50.', cash: 50 },
  { title: '📦 COMMUNITY CHEST', text: 'Income tax refund! Collect $20.', cash: 20 },
  { title: '📦 COMMUNITY CHEST', text: 'It is your birthday! Collect $10 from every player.', birthdayGift: 10 },
  { title: '📦 COMMUNITY CHEST', text: 'Pay hospital fees of $100.', poolTax: 100 }
];

export const RING_COLORS = ['#22c55e', '#eab308', '#38bdf8', '#ef4444', '#a855f7', '#ec4899'];

export function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeName(raw, fallback = 'Player') {
  const cleaned = String(raw ?? '')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16);
  return cleaned || fallback;
}

export function fisherYatesShuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = a[i];
    a[i] = a[j];
    a[j] = tmp;
  }
  return a;
}

function formatPropBadge(tile) {
  const c = tile.color || '#94a3b8';
  return `<span style="color:${c};font-weight:700;">■ ${esc(tile.name)}</span>`;
}

function addHistory(state, color, html) {
  if (!Array.isArray(state.history)) state.history = [];
  state.history.unshift({ color, html });
  if (state.history.length > 40) state.history.length = 40;
}

function emitBoardFx(state, tileIndex, glowColor = null, cashDelta = 0) {
  state.fxEvent = {
    id: `${Date.now()}-${Math.floor(Math.random() * 100000)}`,
    tileIndex,
    glowColor,
    cashDelta
  };
}

function getAvailableRingColor(state, preferredIdx = 0, excludePlayerId = null) {
  const used = new Set(
    (state.players || [])
      .filter((p) => p.id !== excludePlayerId)
      .map((p) => String(p.color || '').toLowerCase())
  );
  const total = RING_COLORS.length;
  for (let offset = 0; offset < total; offset++) {
    const candidate = RING_COLORS[(preferredIdx + offset) % total];
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return RING_COLORS[preferredIdx % total];
}

function ensureUniquePlayerColors(state) {
  const seen = new Set();
  (state.players || []).forEach((p, idx) => {
    const lower = String(p.color || '').toLowerCase();
    if (!lower || seen.has(lower)) {
      const nextCol = getAvailableRingColor(state, idx, p.id);
      p.color = nextCol;
      seen.add(nextCol.toLowerCase());
    } else {
      seen.add(lower);
    }
  });
}

function initCardDecks(state) {
  const chanceIndices = [];
  const chestIndices = [];
  CHANCE_CARDS.forEach((c, idx) => {
    if (c.title.includes('COMMUNITY CHEST')) chestIndices.push(idx);
    else chanceIndices.push(idx);
  });
  state.chanceDeck = fisherYatesShuffle(chanceIndices);
  state.chestDeck = fisherYatesShuffle(chestIndices);
}

function drawFromDeck(state, deckType) {
  const key = deckType === 'chest' ? 'chestDeck' : 'chanceDeck';
  if (!Array.isArray(state[key]) || state[key].length === 0) {
    initCardDecks(state);
  }
  const idx = state[key].shift();
  return CHANCE_CARDS[idx] || CHANCE_CARDS[0];
}

function getActivePlayer(state) {
  return state.players[state.turnIndex] || state.players[0] || null;
}

function playerOwnsGroup(state, playerId, groupName) {
  if (!groupName) return false;
  const groupTiles = BOARD_TILES.filter((t) => t.group === groupName);
  return groupTiles.every((t) => state.properties[t.id]?.ownerId === playerId);
}

function getGroupTiles(groupName) {
  if (!groupName) return [];
  return BOARD_TILES.filter((t) => t.group === groupName);
}

function getBankBuildingSupply(state) {
  let usedHouses = 0;
  let usedHotels = 0;
  Object.values(state.properties || {}).forEach((p) => {
    if (p.houses === 5) usedHotels += 1;
    else if (p.houses > 0) usedHouses += p.houses;
  });
  return {
    housesLeft: Math.max(0, 32 - usedHouses),
    hotelsLeft: Math.max(0, 12 - usedHotels)
  };
}

function calculateRent(state, tile, propState) {
  if (!propState || propState.mortgaged) return 0;
  const owner = state.players.find((p) => p.id === propState.ownerId);
  if (owner && owner.inJail) return 0;
  if (tile.type === 'railroad') {
    const count = BOARD_TILES.filter(
      (t) => t.type === 'railroad' && state.properties[t.id]?.ownerId === propState.ownerId
    ).length;
    return tile.rent[Math.min(count - 1, 3)] || 25;
  }
  if (tile.type === 'utility') {
    const diceSum = (state.lastDice?.[0] || 1) + (state.lastDice?.[1] || 1);
    const count = BOARD_TILES.filter(
      (t) => t.type === 'utility' && state.properties[t.id]?.ownerId === propState.ownerId
    ).length;
    return diceSum * (count >= 2 ? 10 : 4);
  }
  if (propState.houses > 0) return tile.rent[propState.houses];
  const isFullUndevelopedSet = Boolean(tile.group) && playerOwnsGroup(state, propState.ownerId, tile.group);
  return isFullUndevelopedSet ? tile.rent[0] * 2 : tile.rent[0];
}

function calculatePlayerNetWorth(state, player) {
  if (!player || player.bankrupt) return -1;
  let total = Number(player.cash) || 0;
  BOARD_TILES.forEach((tile) => {
    const prop = state.properties[tile.id];
    if (prop && prop.ownerId === player.id) {
      total += prop.mortgaged ? Math.floor((tile.price || 0) * 0.5) : (tile.price || 0);
      if ((prop.houses || 0) > 0 && tile.houseCost) {
        total += prop.houses * Math.floor(tile.houseCost * 0.5);
      }
    }
  });
  return total;
}

function canTransferOrAuctionTile(state, playerId, tileId) {
  const tile = BOARD_TILES[tileId];
  const prop = state.properties[tileId];
  if (!tile || !prop || prop.ownerId !== playerId || prop.houses > 0) return false;
  if (tile.group) {
    const groupTiles = getGroupTiles(tile.group);
    if (groupTiles.some((gt) => (state.properties[gt.id]?.houses || 0) > 0)) {
      return false;
    }
  }
  return true;
}

function canBuildOnTile(state, playerId, tileId) {
  const active = getActivePlayer(state);
  const player = state.players.find((p) => p.id === playerId);
  const tile = BOARD_TILES[tileId];
  const prop = state.properties[tileId];

  if (!state.started || state.gameOver || !active || active.id !== playerId || state.auction) {
    return { ok: false, reason: 'Your turn only' };
  }
  if (!player || !tile || !prop || prop.ownerId !== playerId || !tile.houseCost) {
    return { ok: false, reason: 'Cannot build' };
  }
  if (!playerOwnsGroup(state, playerId, tile.group)) {
    return { ok: false, reason: 'Need full color set' };
  }
  const groupTiles = getGroupTiles(tile.group);
  if (groupTiles.some((gt) => state.properties[gt.id]?.mortgaged)) {
    return { ok: false, reason: 'Unmortgage set first' };
  }
  if (prop.houses >= 5) {
    return { ok: false, reason: 'Max hotel built' };
  }
  const minLevel = Math.min(...groupTiles.map((gt) => state.properties[gt.id]?.houses || 0));
  if (prop.houses > minLevel) {
    return { ok: false, reason: 'Build evenly across set' };
  }
  const supply = getBankBuildingSupply(state);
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

function canSellOnTile(state, playerId, tileId) {
  const active = getActivePlayer(state);
  const player = state.players.find((p) => p.id === playerId);
  const tile = BOARD_TILES[tileId];
  const prop = state.properties[tileId];

  const isTurnOrDebt = (active && active.id === playerId) || (player && player.cash < 0);
  if (!state.started || state.gameOver || !isTurnOrDebt || state.auction) {
    return { ok: false, reason: 'Your turn or in debt only' };
  }
  if (!player || !tile || !prop || prop.ownerId !== playerId || prop.houses <= 0) {
    return { ok: false, reason: 'No buildings' };
  }
  const groupTiles = getGroupTiles(tile.group);
  const maxLevel = Math.max(...groupTiles.map((gt) => state.properties[gt.id]?.houses || 0));
  if (prop.houses < maxLevel) {
    return { ok: false, reason: 'Sell evenly across set' };
  }
  if (prop.houses === 5) {
    const supply = getBankBuildingSupply(state);
    if (supply.housesLeft < 4) {
      return { ok: true, reason: '', splitTo: supply.housesLeft };
    }
  }
  return { ok: true, reason: '' };
}

function canMortgageTile(state, playerId, tileId) {
  const active = getActivePlayer(state);
  const player = state.players.find((p) => p.id === playerId);
  const tile = BOARD_TILES[tileId];
  const prop = state.properties[tileId];

  const isTurn = active && active.id === playerId;
  const inDebt = player && player.cash < 0;
  if (!state.started || state.gameOver || !player || !tile || !prop || prop.ownerId !== playerId || state.auction) {
    return { ok: false, reason: !player || !prop || prop.ownerId !== playerId ? 'Not owner' : 'Your turn only' };
  }

  if (!prop.mortgaged) {
    if (!isTurn && !inDebt) {
      return { ok: false, reason: 'Your turn or below $0 only' };
    }
    if (tile.group) {
      const groupTiles = getGroupTiles(tile.group);
      if (groupTiles.some((gt) => (state.properties[gt.id]?.houses || 0) > 0)) {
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

function sendToJail(state, player) {
  player.pos = 10;
  player.inJail = true;
  player.jailTurns = 0;
  state.doublesCount = 0;
  state.hasRolled = true;
  state.pendingBuyTile = null;
}

function creditPlayer(state, player, amount, visited = null) {
  const gain = Math.max(0, Math.floor(Number(amount) || 0));
  if (!player || gain <= 0) return;
  const seen = visited || new Set();
  seen.add(player.id);

  player.cash += gain;
  const owedAmt = Math.max(0, Number(player.owedUnpaid) || 0);
  if (owedAmt > 0 && player.owedTo) {
    const payNow = Math.min(owedAmt, gain);
    player.owedUnpaid = Math.max(0, owedAmt - payNow);
    const creditor = state.players.find((p) => p.id === player.owedTo && !p.bankrupt);
    if (creditor && payNow > 0 && !seen.has(creditor.id)) {
      creditPlayer(state, creditor, payNow, seen);
    }
  }
  if (player.cash >= 0) {
    player.owedTo = null;
    player.owedUnpaid = 0;
  }
}

function debitPlayer(state, player, amount, creditorId = null) {
  const due = Math.max(0, Math.floor(Number(amount) || 0));
  if (!player || due <= 0) return 0;
  const paidNow = Math.max(0, Math.min(player.cash, due));
  const unpaid = due - paidNow;
  player.cash -= due;
  if (creditorId) {
    const creditor = state.players.find((p) => p.id === creditorId && !p.bankrupt);
    if (creditor && paidNow > 0) {
      creditPlayer(state, creditor, paidNow);
    }
  }
  if (player.cash < 0) {
    player.owedTo = creditorId;
    player.owedUnpaid = creditorId ? Math.max(0, Number(player.owedUnpaid) || 0) + unpaid : 0;
  } else {
    player.owedTo = null;
    player.owedUnpaid = 0;
  }
  return paidNow;
}

function resolveTileLanding(state, player, now) {
  const tile = BOARD_TILES[player.pos];
  emitBoardFx(state, player.pos, tile.color || player.color, 0);

  if (tile.type === 'property' || tile.type === 'railroad' || tile.type === 'utility') {
    const prop = state.properties[tile.id];
    if (!prop) {
      state.pendingBuyTile = tile.id;
      return;
    } else if (prop.ownerId !== player.id && !prop.mortgaged) {
      const owner = state.players.find((p) => p.id === prop.ownerId);
      if (owner && owner.inJail) {
        addHistory(state, player.color, `${esc(owner.name)} is in Jail — no rent collected on ${esc(tile.name)}`);
        return;
      }
      if (player.inJail) {
        addHistory(state, player.color, `${esc(player.name)} is in Jail — no rent charged on ${esc(tile.name)}`);
        return;
      }
      if (owner && !owner.bankrupt) {
        const rent = calculateRent(state, tile, prop);
        debitPlayer(state, player, rent, owner.id);
        if (!state.stats) {
          state.stats = { turnsPlayed: 0, rentCollected: {}, highestRent: null, propertiesBought: {} };
        }
        state.stats.rentCollected[owner.id] = (state.stats.rentCollected[owner.id] || 0) + rent;
        if (!state.stats.highestRent || rent > state.stats.highestRent.amount) {
          state.stats.highestRent = { amount: rent, ownerName: owner.name, tileName: tile.name };
        }
        emitBoardFx(state, player.pos, owner.color, -rent);
        addHistory(state, player.color, `${esc(player.name)} paid $ ${rent} rent on ${formatPropBadge(tile)} to ${esc(owner.name)}`);
      }
    }
  } else if (tile.type === 'tax') {
    debitPlayer(state, player, tile.amount, null);
    state.bailoutPool += tile.amount;
    emitBoardFx(state, player.pos, '#f87171', -tile.amount);
    addHistory(state, player.color, `${esc(player.name)} paid $ ${tile.amount} ${esc(tile.name)}`);
  } else if (tile.type === 'bailout') {
    const pool = state.bailoutPool;
    creditPlayer(state, player, pool);
    state.bailoutPool = 75;
    emitBoardFx(state, player.pos, '#4ade80', pool);
    addHistory(state, player.color, `${esc(player.name)} collected $ ${pool} from Free Parking`);
  } else if (tile.type === 'gotojail') {
    sendToJail(state, player);
    addHistory(state, player.color, `${esc(player.name)} was sent to Jail`);
  } else if (tile.type === 'chance' || tile.type === 'chest') {
    triggerCardEvent(state, player, tile, now);
  }
}

function triggerCardEvent(state, player, tile, now) {
  const isChest = tile.type === 'chest';
  const card = drawFromDeck(state, isChest ? 'chest' : 'chance');
  addHistory(state, player.color, `${esc(player.name)}: ${esc(card.text)}`);

  const deckType = isChest ? 'chest' : 'chance';
  state.cardEvent = {
    id: `${now}-${Math.floor(Math.random() * 100000)}`,
    deckType,
    title: card.title,
    text: card.text,
    targetPlayerId: player.id
  };

  if (card.cash) {
    if (card.cash > 0) {
      creditPlayer(state, player, card.cash);
    } else {
      debitPlayer(state, player, Math.abs(card.cash), null);
    }
    emitBoardFx(state, player.pos, card.cash > 0 ? '#4ade80' : '#f87171', card.cash);
  } else if (card.pardon) {
    player.pardonCards += 1;
  } else if (card.jail) {
    sendToJail(state, player);
  } else if (card.birthdayGift) {
    const indebtedBots = [];
    state.players.forEach((o) => {
      if (o.id !== player.id && !o.bankrupt) {
        debitPlayer(state, o, card.birthdayGift, player.id);
        if (o.isBot && o.cash < 0) indebtedBots.push(o);
      }
    });
    indebtedBots.forEach((b) => {
      if (!b.bankrupt && b.cash < 0 && !state.gameOver) {
        liquidateBotDebt(state, b);
      }
    });
  } else if (card.poolTax) {
    debitPlayer(state, player, card.poolTax, null);
    state.bailoutPool += card.poolTax;
  } else if (card.repair) {
    let cost = 0;
    Object.values(state.properties).forEach((p) => {
      if (p.ownerId === player.id) cost += p.houses === 5 ? card.repair[1] : p.houses * card.repair[0];
    });
    debitPlayer(state, player, cost, null);
    state.bailoutPool += cost;
  } else if (typeof card.moveTo === 'number') {
    if (card.collectGo && card.moveTo <= player.pos) {
      creditPlayer(state, player, 200);
      addHistory(state, player.color, `${esc(player.name)} passed Go and collected $ 200`);
    }
    player.pos = card.moveTo;
    if (card.moveTo !== 0) {
      resolveTileLanding(state, player, now);
    }
  }
}

function advancePlayerPosition(state, player, steps, grantExtraRoll, now) {
  const fromPos = player.pos;
  let passedGo = false;
  for (let s = 0; s < steps; s++) {
    player.pos = (player.pos + 1) % BOARD_TILES.length;
    if (player.pos === 0) {
      passedGo = true;
      creditPlayer(state, player, 200);
      emitBoardFx(state, 0, '#4ade80', 200);
      addHistory(state, player.color, `${esc(player.name)} passed Go and collected $ 200`);
    }
  }
  state.hasRolled = !grantExtraRoll;
  resolveTileLanding(state, player, now);
  return { fromPos, toPos: player.pos, steps, passedGo };
}

function executeRoll(state, playerId, now) {
  const player = getActivePlayer(state);
  if (
    !state.started ||
    state.gameOver ||
    !player ||
    player.id !== playerId ||
    player.cash < 0 ||
    state.hasRolled ||
    state.auction ||
    state.pendingBuyTile !== null
  ) {
    return false;
  }

  const d1 = Math.floor(Math.random() * 6) + 1;
  const d2 = Math.floor(Math.random() * 6) + 1;
  const total = d1 + d2;
  const isDoubles = d1 === d2;

  state.lastDice = [d1, d2];
  state.rollEventId = (state.rollEventId || 0) + 1;
  if (!state.stats) {
    state.stats = { turnsPlayed: 0, rentCollected: {}, highestRent: null, propertiesBought: {} };
  }
  state.stats.turnsPlayed = (state.stats.turnsPlayed || 0) + 1;
  addHistory(state, player.color, `${esc(player.name)} rolled ${d1} & ${d2}`);

  const startPos = player.pos;
  let moveInfo = { fromPos: startPos, toPos: startPos, steps: 0, passedGo: false };

  if (player.inJail) {
    if (isDoubles) {
      player.inJail = false;
      player.jailTurns = 0;
      state.doublesCount = 0;
      addHistory(state, player.color, `${esc(player.name)} rolled doubles and left Jail`);
      moveInfo = advancePlayerPosition(state, player, total, false, now);
    } else {
      player.jailTurns += 1;
      if (player.jailTurns >= 3) {
        debitPlayer(state, player, 50, null);
        state.bailoutPool += 50;
        player.inJail = false;
        player.jailTurns = 0;
        addHistory(state, player.color, `${esc(player.name)} paid $ 50 bailout and moved ${total}`);
        moveInfo = advancePlayerPosition(state, player, total, false, now);
      } else {
        state.hasRolled = true;
      }
    }
  } else if (isDoubles) {
    state.doublesCount += 1;
    if (state.doublesCount >= 3) {
      sendToJail(state, player);
      addHistory(state, player.color, `${esc(player.name)} went to Jail (3 doubles)`);
    } else {
      moveInfo = advancePlayerPosition(state, player, total, true, now);
    }
  } else {
    moveInfo = advancePlayerPosition(state, player, total, false, now);
  }

  state.rollEvent = {
    id: state.rollEventId,
    playerId: player.id,
    dice: [d1, d2],
    fromPos: startPos,
    toPos: player.pos,
    steps: moveInfo.steps,
    passedGo: moveInfo.passedGo,
    timestamp: now
  };
  if (!player.isBot && state.turnTimerSec > 0 && !state.auction && !state.gameOver) {
    const postRollSec = (player.afkStrikes || 0) >= 2 ? 6 : 15;
    const minDeadline = now + postRollSec * 1000;
    if (!state.turnDeadlineAt || state.turnDeadlineAt < minDeadline) {
      state.turnDeadlineAt = minDeadline;
    }
  }
  return true;
}

function startAuction(state, tileId, customStartPrice = 10, customResetTime = 6, sellerId = null, now = Date.now()) {
  if (state.auction) return false;
  const tile = BOARD_TILES[tileId];
  if (!tile) return false;

  if (!sellerId || state.pendingBuyTile === tileId) {
    state.pendingBuyTile = null;
  }

  const resetSec = Math.max(3, Number(customResetTime) || 6);
  const initBid = Math.max(0, Number(customStartPrice) || 0);
  const startsAt = now + 250;
  const endsAt = startsAt + resetSec * 1000;

  state.auction = {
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
    timeLeft: resetSec
  };
  state.turnDeadlineAt = null;
  return true;
}

function finalizeAuction(state, now = Date.now()) {
  const auc = state.auction;
  if (!auc) return false;
  const tile = BOARD_TILES[auc.tileId];
  const existingProp = state.properties[auc.tileId];

  if (auc.highBidderId) {
    const winner = state.players.find((p) => p.id === auc.highBidderId);
    if (winner && !winner.bankrupt && winner.cash >= auc.highBid) {
      winner.cash -= auc.highBid;
      if (auc.sellerId) {
        const seller = state.players.find((p) => p.id === auc.sellerId);
        if (seller) {
          creditPlayer(state, seller, auc.highBid);
        }
      }
      state.properties[auc.tileId] = {
        ownerId: winner.id,
        houses: 0,
        mortgaged: Boolean(existingProp?.mortgaged)
      };
      if (!state.stats) state.stats = { turnsPlayed: 0, rentCollected: {}, highestRent: null, propertiesBought: {} };
      state.stats.propertiesBought[winner.id] = (state.stats.propertiesBought[winner.id] || 0) + 1;
      addHistory(state, winner.color, `${esc(winner.name)} won ${formatPropBadge(tile)} in auction for $ ${auc.highBid}`);
    }
  }
  state.auction = null;
  if (Array.isArray(state.auctionQueue) && state.auctionQueue.length > 0) {
    const nextItem = state.auctionQueue.shift();
    startAuction(state, nextItem.tileId, nextItem.startPrice, nextItem.resetTime, nextItem.sellerId, now);
  } else {
    resetTurnTimer(state, now);
  }
  return true;
}

function placeBid(state, playerId, increment, now = Date.now()) {
  const auc = state.auction;
  if (!auc) return false;
  const validIncrements = [2, 10, 20, 50, 100, 200];
  if (!validIncrements.includes(increment)) return false;
  if (playerId === auc.sellerId) return false;

  const player = state.players.find((p) => p.id === playerId);
  const nextBid = auc.highBid + increment;
  if (!player || player.bankrupt || player.cash < nextBid) return false;

  auc.highBid = nextBid;
  auc.highBidderId = player.id;
  auc.highBidderName = player.name;
  auc.highBidderColor = player.color;
  if (now < auc.startsAt) auc.startsAt = now;
  auc.endsAt = now + (auc.resetTime || 6) * 1000;
  auc.timeLeft = auc.resetTime || 6;
  return true;
}

function declareBankruptcy(state, playerId) {
  const player = state.players.find((p) => p.id === playerId);
  if (!player || player.bankrupt) return false;

  const isActiveTurn = getActivePlayer(state)?.id === player.id;
  if (isActiveTurn) {
    state.pendingBuyTile = null;
  }
  if (
    state.auction &&
    (isActiveTurn || state.auction.sellerId === player.id || state.auction.highBidderId === player.id)
  ) {
    state.auction = null;
  }
  if (isActiveTurn) {
    state.auctionQueue = [];
  } else if (Array.isArray(state.auctionQueue)) {
    state.auctionQueue = state.auctionQueue.filter((item) => item.sellerId !== player.id);
  }

  const creditorId = player.owedTo;
  const creditor = creditorId
    ? state.players.find((p) => p.id === creditorId && !p.bankrupt && p.id !== player.id)
    : null;
  const transferPardons = Math.max(0, player.pardonCards || 0);

  player.bankrupt = true;
  player.cash = 0;
  player.owedTo = null;
  player.owedUnpaid = 0;
  player.pardonCards = 0;

  state.players.forEach((other) => {
    if (other.id !== player.id && other.owedTo === player.id) {
      other.owedTo = null;
      other.owedUnpaid = 0;
    }
  });

  state.trades = (state.trades || []).filter((t) => t.fromId !== player.id && t.toId !== player.id);
  if (creditor) {
    let buildingSalvage = 0;
    Object.keys(state.properties).forEach((tid) => {
      const prop = state.properties[tid];
      if (prop && prop.ownerId === player.id) {
        const tile = BOARD_TILES[Number(tid)];
        if ((prop.houses || 0) > 0 && tile?.houseCost) {
          buildingSalvage += prop.houses * Math.floor(tile.houseCost * 0.5);
        }
        state.properties[tid] = {
          ownerId: creditor.id,
          houses: 0,
          mortgaged: Boolean(prop.mortgaged)
        };
      }
    });
    if (buildingSalvage > 0) {
      creditPlayer(state, creditor, buildingSalvage);
    }
    if (transferPardons > 0) {
      creditor.pardonCards = (creditor.pardonCards || 0) + transferPardons;
    }
    addHistory(state, player.color, `${esc(player.name)} went bankrupt — remaining assets transferred to ${esc(creditor.name)}`);
  } else {
    Object.keys(state.properties).forEach((tid) => {
      if (state.properties[tid].ownerId === player.id) {
        delete state.properties[tid];
      }
    });
    addHistory(state, player.color, `${esc(player.name)} went bankrupt — money and properties returned to the bank`);
  }

  const alive = state.players.filter((p) => !p.bankrupt);
  if (state.started && alive.length === 1) {
    state.gameOver = true;
    state.winnerName = alive[0].name;
    state.pendingBuyTile = null;
    addHistory(state, alive[0].color, `🏆 ${esc(alive[0].name)} won the game!`);
    return true;
  }

  if (isActiveTurn) {
    state.pendingBuyTile = null;
    endTurn(state, player.id, true);
  }
  return true;
}

function endTurn(state, playerId, forceSkipDebt = false, now = Date.now()) {
  const active = getActivePlayer(state);
  if (!active || active.id !== playerId || state.auction || state.gameOver) return false;
  if (!forceSkipDebt && !state.hasRolled) return false;
  if (!forceSkipDebt && active.cash < 0) return false;

  state.pendingBuyTile = null;
  state.hasRolled = false;
  state.doublesCount = 0;

  const total = state.players.length;
  for (let i = 1; i <= total; i++) {
    const nextIdx = (state.turnIndex + i) % total;
    if (!state.players[nextIdx].bankrupt) {
      state.turnIndex = nextIdx;
      break;
    }
  }
  resetTurnTimer(state, now);
  return true;
}

function removePlayerFromMatch(state, targetPlayerId, reasonText = 'was removed from the room') {
  const idx = state.players.findIndex((p) => p.id === targetPlayerId);
  if (idx === -1) return false;

  const target = state.players[idx];
  const wasActiveTurn = getActivePlayer(state)?.id === target.id;
  if (wasActiveTurn) state.pendingBuyTile = null;

  if (
    state.auction &&
    (wasActiveTurn || state.auction.sellerId === target.id || state.auction.highBidderId === target.id)
  ) {
    state.auction = null;
  }
  if (wasActiveTurn) {
    state.auctionQueue = [];
  } else if (Array.isArray(state.auctionQueue)) {
    state.auctionQueue = state.auctionQueue.filter((item) => item.sellerId !== target.id);
  }

  Object.keys(state.properties).forEach((tid) => {
    if (state.properties[tid].ownerId === target.id) {
      delete state.properties[tid];
    }
  });
  state.trades = (state.trades || []).filter((t) => t.fromId !== target.id && t.toId !== target.id);
  state.players.forEach((other) => {
    if (other.id !== target.id && other.owedTo === target.id) {
      other.owedTo = null;
      other.owedUnpaid = 0;
    }
  });
  const wasCreator = Boolean(target.isCreator);
  state.players.splice(idx, 1);

  if (wasCreator) {
    const nextHumanOwner = state.players.find((p) => !p.isBot && !p.bankrupt) || state.players.find((p) => !p.isBot);
    if (nextHumanOwner) {
      nextHumanOwner.isCreator = true;
      state.creatorToken = nextHumanOwner.sessionToken || state.creatorToken;
    } else {
      state.creatorToken = null;
    }
  }

  if (state.players.length === 0) {
    state.turnIndex = 0;
  } else if (idx < state.turnIndex) {
    state.turnIndex = Math.max(0, state.turnIndex - 1);
  } else if (state.turnIndex >= state.players.length) {
    state.turnIndex = 0;
  }

  addHistory(state, target.color, `${esc(target.name)} ${esc(reasonText)}`);

  if (state.started && !state.gameOver) {
    const alive = state.players.filter((p) => !p.bankrupt);
    if (alive.length === 1) {
      state.gameOver = true;
      state.winnerName = alive[0].name;
      state.pendingBuyTile = null;
      addHistory(state, alive[0].color, `🏆 ${esc(alive[0].name)} won the game!`);
      return true;
    }
    if (wasActiveTurn) {
      state.hasRolled = false;
      state.doublesCount = 0;
      const total = state.players.length;
      for (let i = 0; i < total; i++) {
        const candIdx = (state.turnIndex + i) % total;
        if (!state.players[candIdx].bankrupt) {
          state.turnIndex = candIdx;
          break;
        }
      }
      resetTurnTimer(state, Date.now());
    }
  }
  return true;
}

function liquidateBotDebt(state, bot) {
  if (!bot || bot.bankrupt || bot.cash >= 0) return false;
  let changed = false;
  while (bot.cash < 0) {
    let raised = false;
    // 1. Sell buildings first
    for (const t of BOARD_TILES) {
      const check = canSellOnTile(state, bot.id, t.id);
      if (check.ok) {
        const prop = state.properties[t.id];
        const wasHotel = prop.houses === 5;
        const targetHouses = wasHotel && typeof check.splitTo === 'number'
          ? Math.max(0, Math.min(4, check.splitTo))
          : prop.houses - 1;
        const levelsRemoved = Math.max(1, prop.houses - targetHouses);
        prop.houses = targetHouses;
        const refund = levelsRemoved * Math.floor(t.houseCost * 0.5);
        creditPlayer(state, bot, refund);
        addHistory(state, bot.color, `${esc(bot.name)} sold a ${wasHotel ? 'hotel' : 'house'} on ${formatPropBadge(t)} for $ ${refund}`);
        raised = true;
        changed = true;
        if (bot.cash >= 0) break;
      }
    }
    if (bot.cash >= 0) break;
    // 2. Mortgage unmortgaged properties
    for (const t of BOARD_TILES) {
      if (canMortgageTile(state, bot.id, t.id).ok && !state.properties[t.id]?.mortgaged) {
        const half = Math.floor(t.price * 0.5);
        state.properties[t.id].mortgaged = true;
        creditPlayer(state, bot, half);
        addHistory(state, bot.color, `${esc(bot.name)} mortgaged ${formatPropBadge(t)} for $ ${half}`);
        raised = true;
        changed = true;
        if (bot.cash >= 0) break;
      }
    }
    if (bot.cash >= 0) break;
    // 3. Sell properties (including mortgaged ones for extra 25% salvage) to bank before bankruptcy
    for (const t of BOARD_TILES) {
      const prop = state.properties[t.id];
      if (!prop || prop.ownerId !== bot.id || (prop.houses || 0) > 0) continue;
      if (t.group && getGroupTiles(t.group).some((gt) => (state.properties[gt.id]?.houses || 0) > 0)) continue;
      const wasMortgaged = Boolean(prop.mortgaged);
      const mortgageAmt = Math.floor((t.price || 0) * 0.5);
      const payout = wasMortgaged ? Math.floor(mortgageAmt * 0.5) : mortgageAmt;
      delete state.properties[t.id];
      creditPlayer(state, bot, payout);
      addHistory(state, bot.color, `${esc(bot.name)} sold ${wasMortgaged ? 'mortgaged property' : 'property'} ${formatPropBadge(t)} to bank for $ ${payout}`);
      raised = true;
      changed = true;
      if (bot.cash >= 0) break;
    }
    if (!raised) break;
  }

  if (bot.cash < 0) {
    declareBankruptcy(state, bot.id);
    return true;
  }
  return changed;
}

const COLOR_GROUPS = ['brown', 'lightblue', 'pink', 'orange', 'red', 'yellow', 'green', 'darkblue'];

export function evaluateBotTileValue(state, player, tileId, opts = {}) {
  const tile = BOARD_TILES[tileId];
  if (!tile || !tile.price || !player) return 0;
  const role = opts.role || 'gain'; // 'gain' | 'give' | 'bid'
  const prop = state.properties[tileId];
  let mult = 1.0;

  if (tile.type === 'property' && tile.group) {
    const grp = getGroupTiles(tile.group);
    const groupSize = grp.length;
    const myCount = grp.filter((t) => state.properties[t.id]?.ownerId === player.id).length;

    let maxOppCount = 0;
    const oppCounts = {};
    grp.forEach((t) => {
      const ownerId = state.properties[t.id]?.ownerId;
      if (ownerId && ownerId !== player.id) {
        oppCounts[ownerId] = (oppCounts[ownerId] || 0) + 1;
        if (oppCounts[ownerId] > maxOppCount) maxOppCount = oppCounts[ownerId];
      }
    });

    if (role === 'gain' || role === 'bid') {
      const alreadyMine = prop?.ownerId === player.id;
      const newCount = alreadyMine ? myCount : myCount + 1;
      if (newCount >= groupSize) {
        mult *= 1.85;
      } else if (myCount > 0) {
        mult *= 1.28;
      }
      // Blocking bonus if an opponent is 1 short of completing this group
      const ownerOfTile = prop?.ownerId || null;
      const blockingRival = Object.entries(oppCounts).some(
        ([oid, cnt]) => oid !== ownerOfTile && cnt === groupSize - 1
      );
      if (blockingRival) {
        mult *= 1.48;
      }
    } else if (role === 'give') {
      if (myCount >= groupSize) {
        mult *= 2.8;
      } else if (myCount >= groupSize - 1) {
        mult *= 1.25;
      }
      if (opts.otherPlayerId) {
        const otherCount = oppCounts[opts.otherPlayerId] || 0;
        if (otherCount + 1 >= groupSize) {
          mult *= 1.75;
        }
      }
    }
  } else if (tile.type === 'railroad') {
    const myRR = BOARD_TILES.filter((t) => t.type === 'railroad' && state.properties[t.id]?.ownerId === player.id).length;
    const rrTable = [1.0, 1.16, 1.38, 1.68];
    if (role === 'give') {
      mult *= rrTable[Math.min(3, Math.max(0, myRR - 1))];
    } else {
      mult *= rrTable[Math.min(3, myRR)];
    }
  } else if (tile.type === 'utility') {
    const myUtil = BOARD_TILES.filter((t) => t.type === 'utility' && state.properties[t.id]?.ownerId === player.id).length;
    if (role === 'give') {
      mult *= myUtil >= 2 ? 1.35 : 0.95;
    } else {
      mult *= myUtil === 1 ? 1.25 : 0.95;
    }
  }

  if (prop?.mortgaged) {
    mult *= role === 'give' ? 0.82 : 0.78;
  }

  return Math.round(tile.price * mult);
}

function countCompletedColorSets(state, playerId, addIds = [], removeIds = []) {
  const addSet = new Set(addIds.map(Number));
  const remSet = new Set(removeIds.map(Number));
  let count = 0;
  for (const grpName of COLOR_GROUPS) {
    const grp = getGroupTiles(grpName);
    const ownsAll = grp.every((t) => {
      if (remSet.has(t.id)) return false;
      if (addSet.has(t.id)) return true;
      return state.properties[t.id]?.ownerId === playerId;
    });
    if (ownsAll) count += 1;
  }
  return count;
}

export function evaluateBotTradeOffer(state, bot, trade) {
  if (!bot || !trade) return false;
  const senderId = trade.fromId;
  const offerCash = Math.max(0, Number(trade.offerCash) || 0);
  const reqCash = Math.max(0, Number(trade.reqCash) || 0);
  const offerPardons = Math.max(0, Number(trade.offerPardons) || 0);
  const reqPardons = Math.max(0, Number(trade.reqPardons) || 0);
  const offerProps = Array.isArray(trade.offerProps) ? trade.offerProps.map(Number) : [];
  const reqProps = Array.isArray(trade.reqProps) ? trade.reqProps.map(Number) : [];

  const botSetsBefore = countCompletedColorSets(state, bot.id);
  const botSetsAfter = countCompletedColorSets(state, bot.id, offerProps, reqProps);
  const botGainsMonopoly = botSetsAfter > botSetsBefore;
  const botBreaksMonopoly = botSetsAfter < botSetsBefore;

  const senderSetsBefore = countCompletedColorSets(state, senderId);
  const senderSetsAfter = countCompletedColorSets(state, senderId, reqProps, offerProps);
  const senderGainsMonopoly = senderSetsAfter > senderSetsBefore;

  // Never bankrupt self or drop dangerously low unless gaining a monopoly
  const remainingCash = bot.cash - reqCash + offerCash;
  if (remainingCash < 0) return false;
  if (reqCash > 0 && remainingCash < 60 && !botGainsMonopoly) return false;

  const incomingVal =
    offerCash +
    offerPardons * 50 +
    offerProps.reduce((sum, tid) => sum + evaluateBotTileValue(state, bot, tid, { role: 'gain', otherPlayerId: senderId }), 0) +
    (botGainsMonopoly ? 140 : 0);

  const outgoingVal =
    reqCash +
    reqPardons * 50 +
    reqProps.reduce((sum, tid) => sum + evaluateBotTileValue(state, bot, tid, { role: 'give', otherPlayerId: senderId }), 0) +
    (senderGainsMonopoly && !botGainsMonopoly ? 120 : 0);

  if (botBreaksMonopoly && !botGainsMonopoly) {
    return incomingVal >= outgoingVal * 1.45;
  }

  if (outgoingVal === 0 && incomingVal > 0) return true;
  return incomingVal >= outgoingVal * 0.96;
}

function getBotAuctionPlan(state, bot, tile, currentBid) {
  const val = evaluateBotTileValue(state, bot, tile.id, { role: 'bid' });
  const grp = tile.group && tile.type === 'property' ? getGroupTiles(tile.group) : [];
  const myCount = grp.filter((t) => state.properties[t.id]?.ownerId === bot.id).length;
  const completesOrBlocks =
    grp.length > 0 &&
    (myCount + 1 === grp.length ||
      state.players.some(
        (o) =>
          o.id !== bot.id &&
          !o.bankrupt &&
          grp.filter((t) => state.properties[t.id]?.ownerId === o.id).length === grp.length - 1
      ));

  const reserve = completesOrBlocks ? 40 : 85;
  // Deterministic subtle personality variance per bot+tile so bots don't share identical ceilings
  const seed = ((bot.id.charCodeAt(bot.id.length - 1) || 7) * 13 + tile.id * 7) % 15;
  const jitter = 0.93 + seed * 0.01; // 0.93..1.07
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

function tryBotProposeTrade(state, bot, now = Date.now()) {
  if (!bot || bot.bankrupt || !bot.isBot || state.auction || state.gameOver) return false;
  if ((state.trades || []).length >= 4) return false;
  if ((state.trades || []).some((t) => t.fromId === bot.id)) return false;

  const turnNum = state.stats?.turnsPlayed || 0;
  if (typeof bot._lastTradeTurn === 'number' && turnNum - bot._lastTradeTurn < 3) return false;

  // Scan color groups where bot is 1 tile short of a monopoly
  for (const grpName of COLOR_GROUPS) {
    const grp = getGroupTiles(grpName);
    const myTiles = grp.filter((t) => state.properties[t.id]?.ownerId === bot.id);
    if (myTiles.length !== grp.length - 1) continue;

    const missingTile = grp.find((t) => state.properties[t.id]?.ownerId !== bot.id);
    if (!missingTile) continue;
    const missingProp = state.properties[missingTile.id];
    if (!missingProp || missingProp.ownerId === bot.id) continue;

    const target = state.players.find((p) => p.id === missingProp.ownerId && !p.bankrupt);
    if (!target || !canTransferOrAuctionTile(state, target.id, missingTile.id)) continue;

    // Strategy A: Find a swap tile owned by bot (not in a bot monopoly or 1-short group) that helps target
    let bestSwapTile = null;
    let bestSwapScore = -1;
    for (const t of BOARD_TILES) {
      if (!t.price || t.group === grpName) continue;
      if (!canTransferOrAuctionTile(state, bot.id, t.id)) continue;
      if (t.type === 'property' && t.group) {
        const tg = getGroupTiles(t.group);
        const botCnt = tg.filter((gt) => state.properties[gt.id]?.ownerId === bot.id).length;
        if (botCnt >= tg.length - 1) continue; // Don't trade away own monopoly or 1-short set
        const targetCnt = tg.filter((gt) => state.properties[gt.id]?.ownerId === target.id).length;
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
        const cashTopUp = Math.min(Math.max(0, bot.cash - 120), Math.ceil((diff * 1.2) / 10) * 10);
        offerCash = cashTopUp;
      } else if (diff < -40 && target.cash >= 60) {
        reqCash = Math.min(Math.max(0, target.cash - 80), Math.floor((Math.abs(diff) * 0.7) / 10) * 10);
      }
    } else {
      // Strategy B: Pure cash buyout with generous monopoly premium (1.4x) if bot has healthy reserve
      const targetVal = evaluateBotTileValue(state, target, missingTile.id, { role: 'give', otherPlayerId: bot.id });
      const buyout = Math.ceil((Math.max(missingTile.price * 1.35, targetVal * 1.02)) / 10) * 10;
      if (bot.cash >= buyout + 160) {
        offerCash = buyout;
      } else {
        continue;
      }
    }

    bot._lastTradeTurn = turnNum;
    const trade = {
      id: `tr-${now}-${Math.floor(Math.random() * 10000)}`,
      fromId: bot.id,
      fromToken: null,
      fromName: bot.name,
      toId: target.id,
      toToken: target.sessionToken || null,
      toName: target.name,
      offerCash,
      reqCash,
      offerPardons: 0,
      reqPardons: 0,
      offerProps,
      reqProps: [missingTile.id]
    };

    state.trades.unshift(trade);
    addHistory(
      state,
      bot.color,
      `${esc(bot.name)} sent <span style="color:${target.color}">●</span> ${esc(target.name)} a trade offer`
    );

    if (target.isBot) {
      const acceptBot = evaluateBotTradeOffer(state, target, trade);
      applyTradeResolution(state, target.id, trade.id, acceptBot);
    }
    return true;
  }
  return false;
}

function runSingleBotStep(state, now = Date.now()) {
  if (!state.started || state.gameOver) return false;

  if (state.auction && now >= state.auction.startsAt) {
    const auc = state.auction;
    const tile = BOARD_TILES[auc.tileId];
    if (tile) {
      const bidders = state.players.filter(
        (p) => p.isBot && !p.bankrupt && p.id !== auc.sellerId && auc.highBidderId !== p.id
      );
      for (const p of bidders) {
        const plan = getBotAuctionPlan(state, p, tile, auc.highBid);
        const bidChance = plan?.urgent ? 0.65 : 0.38;
        if (plan && Math.random() < bidChance) {
          placeBid(state, p.id, plan.inc, now);
          return true;
        }
      }
    }
    return false;
  }

  // Settle any off-turn indebted bot first (e.g. pushed below $0 by Birthday card)
  const indebtedOffTurnBot = state.players.find((p) => p.isBot && !p.bankrupt && p.cash < 0);
  const active = getActivePlayer(state);
  if (indebtedOffTurnBot && (!active || indebtedOffTurnBot.id !== active.id)) {
    return liquidateBotDebt(state, indebtedOffTurnBot);
  }

  if (!active || !active.isBot || active.bankrupt) return false;

  if (active.cash < 0) {
    return liquidateBotDebt(state, active);
  }

  if (active.inJail && !state.hasRolled) {
    if (active.pardonCards > 0) {
      active.pardonCards -= 1;
      active.inJail = false;
      active.jailTurns = 0;
      state.hasRolled = true;
      state.doublesCount = 0;
      addHistory(state, active.color, `${esc(active.name)} used a pardon card`);
      return true;
    } else if (active.cash > 250) {
      active.cash -= 50;
      state.bailoutPool += 50;
      active.inJail = false;
      active.jailTurns = 0;
      state.hasRolled = true;
      state.doublesCount = 0;
      addHistory(state, active.color, `${esc(active.name)} bought out of jail for $ 50`);
      return true;
    }
  }

  if (state.pendingBuyTile !== null) {
    const tile = BOARD_TILES[state.pendingBuyTile];
    if (tile && !state.properties[tile.id] && active.cash >= tile.price + 100) {
      active.cash -= tile.price;
      state.properties[tile.id] = { ownerId: active.id, houses: 0, mortgaged: false };
      if (!state.stats) state.stats = { turnsPlayed: 0, rentCollected: {}, highestRent: null, propertiesBought: {} };
      state.stats.propertiesBought[active.id] = (state.stats.propertiesBought[active.id] || 0) + 1;
      addHistory(state, active.color, `${esc(active.name)} bought ${formatPropBadge(tile)} for $ ${tile.price}`);
    }
    state.pendingBuyTile = null;
    return true;
  }

  if (!state.hasRolled) {
    return executeRoll(state, active.id, now);
  }

  let builtAny = false;
  let keepBuilding = true;
  while (keepBuilding) {
    keepBuilding = false;
    for (const t of BOARD_TILES) {
      if (t.houseCost && active.cash > t.houseCost + 250 && canBuildOnTile(state, active.id, t.id).ok) {
        active.cash -= t.houseCost;
        state.properties[t.id].houses += 1;
        const lbl = state.properties[t.id].houses === 5 ? 'a hotel' : `house #${state.properties[t.id].houses}`;
        addHistory(state, active.color, `${esc(active.name)} built ${lbl} on ${formatPropBadge(t)}`);
        builtAny = true;
        keepBuilding = true;
      }
    }
  }
  if (builtAny) return true;

  if (tryBotProposeTrade(state, active, now)) return true;

  if (active.cash < 0) {
    return liquidateBotDebt(state, active);
  }

  return endTurn(state, active.id, false, now);
}

const VALID_TURN_TIMERS = [0, 45, 60, 90];

function resetTurnTimer(state, now = Date.now()) {
  if (!state || !state.started || state.gameOver || state.auction || !state.turnTimerSec) {
    if (state) state.turnDeadlineAt = null;
    return;
  }
  const active = getActivePlayer(state);
  if (!active || active.isBot || active.bankrupt) {
    state.turnDeadlineAt = null;
    return;
  }
  const durSec = (active.afkStrikes || 0) >= 2 ? 8 : Number(state.turnTimerSec);
  state.turnDeadlineAt = now + durSec * 1000;
}

function handleTurnTimeout(state, now = Date.now()) {
  if (!state || !state.started || state.gameOver || state.auction || !state.turnTimerSec || !state.turnDeadlineAt) {
    return false;
  }
  if (now < Number(state.turnDeadlineAt)) return false;

  const active = getActivePlayer(state);
  if (!active || active.isBot || active.bankrupt) {
    state.turnDeadlineAt = null;
    return false;
  }

  active.afkStrikes = (active.afkStrikes || 0) + 1;
  const isAfk = active.afkStrikes >= 2;
  const prefix = isAfk ? 'AFK auto-play' : 'Timed out';

  if (state.pendingBuyTile !== null) {
    state.pendingBuyTile = null;
  }

  if (!state.hasRolled) {
    if (active.cash < 0) {
      liquidateBotDebt(state, active);
      if (active.bankrupt || state.gameOver) return true;
    }
    addHistory(state, active.color, `⏱ ${esc(active.name)} (${prefix}) — auto-rolled`);
    executeRoll(state, active.id, now);
    if (!state.gameOver && !state.auction && getActivePlayer(state)?.id === active.id) {
      state.turnDeadlineAt = now + (isAfk ? 6000 : 12000);
    }
    return true;
  }

  if (active.cash < 0) {
    liquidateBotDebt(state, active);
    if (active.bankrupt || state.gameOver) return true;
  }
  addHistory(state, active.color, `⏱ ${esc(active.name)} (${prefix}) — turn ended`);
  endTurn(state, active.id, false, now);
  return true;
}

export function settleTimedEvents(state, now = Date.now()) {
  if (!state || typeof state !== 'object') return false;
  let changed = false;
  if (state.auction && now >= Number(state.auction.endsAt || 0)) {
    finalizeAuction(state, now);
    changed = true;
  }
  if (!state.auction && handleTurnTimeout(state, now)) {
    changed = true;
  }
  return changed;
}

export function createInitialRoomState({ creatorName = 'Player 1', creatorSessionToken = null, ringIndex = 0 } = {}) {
  const safeName = sanitizeName(creatorName, 'Player 1');
  const safeToken = creatorSessionToken ? String(creatorSessionToken).slice(0, 64) : null;
  const color = RING_COLORS[Math.abs(Number(ringIndex) || 0) % RING_COLORS.length];

  const state = {
    serverAuthoritative: true,
    started: false,
    gameOver: false,
    endedByHost: false,
    winnerName: null,
    creatorToken: safeToken,
    players: [
      {
        id: 'p-' + (safeToken ? safeToken.slice(-8) : Math.random().toString(36).slice(2, 10)),
        sessionToken: safeToken,
        controllerToken: safeToken,
        isCreator: true,
        name: safeName,
        color,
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
  initCardDecks(state);
  return state;
}

function resolveActorPlayer(state, senderId, sessionToken, claimedPlayerId) {
  const tok = sessionToken ? String(sessionToken).slice(0, 64) : '';
  const sid = senderId ? String(senderId).slice(0, 64) : '';

  if (claimedPlayerId) {
    const target = state.players.find((p) => p.id === claimedPlayerId);
    if (target && !target.isBot) {
      if (tok && (target.sessionToken === tok || target.controllerToken === tok)) return target;
      if (sid && target.id === sid) return target;
    }
  }

  if (tok) {
    const byTok = state.players.find((p) => !p.isBot && (p.sessionToken === tok || p.controllerToken === tok));
    if (byTok) return byTok;
  }
  if (sid) {
    const byId = state.players.find((p) => !p.isBot && p.id === sid);
    if (byId) return byId;
  }
  return null;
}

export function applyServerAction(rawState, { action, senderId, sessionToken, now = Date.now() } = {}) {
  const state = JSON.parse(JSON.stringify(rawState || {}));
  if (!Array.isArray(state.players)) state.players = [];
  if (!state.properties || typeof state.properties !== 'object') state.properties = {};
  if (!Array.isArray(state.trades)) state.trades = [];
  if (!Array.isArray(state.history)) state.history = [];
  state.serverAuthoritative = true;
  state.isMoving = false;

  let changed = settleTimedEvents(state, now);

  if (!action || typeof action !== 'object' || !action.type) {
    return { state, changed };
  }

  const cleanToken = sessionToken
    ? String(sessionToken).slice(0, 64)
    : action.sessionToken
    ? String(action.sessionToken).slice(0, 64)
    : '';
  const cleanSender = senderId ? String(senderId).slice(0, 64) : '';

  if (action.type === 'TICK') {
    const botMoved = runSingleBotStep(state, now);
    ensureUniquePlayerColors(state);
    return { state, changed: changed || botMoved };
  }

  if (action.type === 'JOIN_PLAYER') {
    const reqName = sanitizeName(action.name, '');
    if (!state.gameOver) {
      const existing =
        (cleanToken && state.players.find((p) => p.sessionToken === cleanToken && !p.isBot)) ||
        (state.started && reqName && state.players.find((p) => !p.isBot && p.name.toLowerCase() === reqName.toLowerCase()));

      if (existing && !existing.bankrupt) {
        if (cleanToken) {
          existing.sessionToken = cleanToken;
          existing.controllerToken = cleanToken;
        }
        if (!state.started && reqName) {
          existing.name = reqName;
          if (Number.isInteger(action.ringIndex)) {
            existing.color = getAvailableRingColor(state, action.ringIndex, existing.id);
          }
        }
        ensureUniquePlayerColors(state);
        return { state, changed: true };
      }
    }

    if (state.started || state.gameOver || state.players.length >= 6) {
      return { state, changed };
    }

    const newId =
      cleanToken
        ? 'p-' + cleanToken.slice(-8)
        : cleanSender && !cleanSender.startsWith('bot-') && !cleanSender.startsWith('local-')
        ? cleanSender
        : 'p-' + Math.random().toString(36).slice(2, 10);

    if (state.players.some((p) => p.id === newId)) {
      return { state, changed };
    }

    const safeName = sanitizeName(action.name, `Player ${state.players.length + 1}`);
    const ringIdx = Number.isInteger(action.ringIndex)
      ? Math.abs(action.ringIndex) % RING_COLORS.length
      : state.players.length % RING_COLORS.length;
    const uniqueColor = getAvailableRingColor(state, ringIdx, newId);

    state.players.push({
      id: newId,
      sessionToken: cleanToken || null,
      controllerToken: cleanToken || null,
      isCreator: state.players.length === 0,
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
    if (!state.creatorToken && cleanToken) state.creatorToken = cleanToken;
    ensureUniquePlayerColors(state);
    return { state, changed: true };
  }

  if (action.type === 'LEAVE_PLAYER') {
    const actor = resolveActorPlayer(state, cleanSender, cleanToken, action.playerId);
    if (actor) {
      removePlayerFromMatch(state, actor.id, 'exited the game');
      return { state, changed: true };
    }
    return { state, changed };
  }

  if (state.gameOver) {
    return { state, changed };
  }

  const hasSeatedCreator = state.players.some(
    (p) => !p.isBot && (p.isCreator || (state.creatorToken && p.sessionToken === state.creatorToken))
  );
  const firstHumanPlayer = state.players.find((p) => !p.isBot);
  const isCreator = Boolean(
    (cleanToken && state.creatorToken && cleanToken === state.creatorToken) ||
      state.players.some((p) => p.isCreator && cleanToken && p.sessionToken === cleanToken) ||
      (!hasSeatedCreator && firstHumanPlayer && cleanToken && firstHumanPlayer.sessionToken === cleanToken)
  );

  if (action.type === 'END_GAME_ALL') {
    if (!isCreator || !state.started) return { state, changed };
    state.pendingBuyTile = null;
    state.auction = null;
    state.auctionQueue = [];
    state.trades = [];

    const alive = state.players.filter((p) => !p.bankrupt);
    let leader = alive[0] || state.players[0];
    let bestWorth = -Infinity;
    alive.forEach((p) => {
      const worth = calculatePlayerNetWorth(state, p);
      if (worth > bestWorth) {
        bestWorth = worth;
        leader = p;
      }
    });

    state.gameOver = true;
    state.endedByHost = true;
    state.winnerName = leader ? leader.name : 'Host';
    addHistory(
      state,
      leader?.color || '#f59e0b',
      `🛑 Host ended the game for all players — 🏆 ${esc(state.winnerName)} leads ($${Math.max(0, bestWorth)})!`
    );
    return { state, changed: true };
  }

  if (action.type === 'KICK_PLAYER') {
    if (!isCreator) return { state, changed };
    const targetId = String(action.targetPlayerId || '');
    const target = state.players.find((p) => p.id === targetId);
    if (!target || target.isCreator) return { state, changed };
    removePlayerFromMatch(state, target.id, 'was removed from the room by the host');
    return { state, changed: true };
  }

  if (action.type === 'ADD_BOT') {
    if (!isCreator || state.started || state.players.length >= 6) return { state, changed };
    const names = ['Romeo', 'Binith', 'Atlas', 'Vega', 'Orion'];
    const idx = state.players.length;
    const color = getAvailableRingColor(state, idx);
    state.players.push({
      id: 'bot-' + now + '-' + idx,
      name: sanitizeName(action.name, names[(idx - 1) % names.length]),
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
    return { state, changed: true };
  }

  if (action.type === 'ADD_LOCAL_HUMAN') {
    if (!isCreator || state.started || state.players.length >= 6) return { state, changed };
    const idx = state.players.length;
    const color = getAvailableRingColor(state, idx);
    const name = sanitizeName(action.name, `Player ${idx + 1}`);
    state.players.push({
      id: 'local-' + idx + '-' + Math.random().toString(36).slice(2, 6),
      sessionToken: null,
      controllerToken: cleanToken || state.creatorToken || null,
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
      owedTo: null
    });
    return { state, changed: true };
  }

  if (action.type === 'START_GAME') {
    if (!isCreator || state.started) return { state, changed };
    if (state.players.length < 2) {
      ['Romeo', 'Binith'].forEach((bName) => {
        if (state.players.length < 6) {
          const idx = state.players.length;
          state.players.push({
            id: 'bot-' + now + '-' + idx,
            name: bName,
            color: getAvailableRingColor(state, idx),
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
        }
      });
    }

    state.started = true;
    state.gameOver = false;
    state.endedByHost = false;
    state.winnerName = null;
    state.turnIndex = 0;
    state.isMoving = false;
    state.hasRolled = false;
    state.doublesCount = 0;
    state.stats = {
      turnsPlayed: 0,
      rentCollected: {},
      highestRent: null,
      propertiesBought: {}
    };
    initCardDecks(state);

    const reqTimer = Number(action.turnTimerSec) || 0;
    state.turnTimerSec = VALID_TURN_TIMERS.includes(reqTimer) ? reqTimer : 0;
    state.players.forEach((p) => { p.afkStrikes = 0; });

    if (action.fastMode) {
      const purchasable = fisherYatesShuffle(BOARD_TILES.filter((t) => t.price).map((t) => t.id));
      state.players.forEach((p) => {
        for (let k = 0; k < 2 && purchasable.length > 0; k++) {
          const tid = purchasable.pop();
          state.properties[tid] = { ownerId: p.id, houses: 0, mortgaged: false };
        }
      });
    }

    ensureUniquePlayerColors(state);
    resetTurnTimer(state, now);
    return { state, changed: true };
  }

  const actor = resolveActorPlayer(state, cleanSender, cleanToken, action.playerId);
  if (!actor || actor.bankrupt || actor.isBot) {
    return { state, changed };
  }

  // Any manual human action clears AFK status and restores full turn window if active
  if ((actor.afkStrikes || 0) > 0) {
    actor.afkStrikes = 0;
    if (getActivePlayer(state)?.id === actor.id) {
      resetTurnTimer(state, now);
    }
    changed = true;
  }

  switch (action.type) {
    case 'CLEAR_AFK': {
      actor.afkStrikes = 0;
      if (getActivePlayer(state)?.id === actor.id) {
        resetTurnTimer(state, now);
      }
      changed = true;
      break;
    }

    case 'UPDATE_PROFILE': {
      if (state.started) break;
      if (typeof action.name === 'string') {
        actor.name = sanitizeName(action.name, actor.name);
      }
      if (Number.isInteger(action.ringIndex)) {
        actor.color = getAvailableRingColor(state, action.ringIndex, actor.id);
      }
      ensureUniquePlayerColors(state);
      changed = true;
      break;
    }

    case 'ROLL_DICE': {
      if (executeRoll(state, actor.id, now)) changed = true;
      break;
    }

    case 'END_TURN': {
      if (endTurn(state, actor.id, false, now)) changed = true;
      break;
    }

    case 'BUY_PROPERTY': {
      const tileId = Number(action.tileId);
      const active = getActivePlayer(state);
      const tile = BOARD_TILES[tileId];
      if (
        active &&
        active.id === actor.id &&
        !state.auction &&
        state.pendingBuyTile === tileId &&
        tile &&
        !state.properties[tileId] &&
        actor.cash >= tile.price
      ) {
        actor.cash -= tile.price;
        state.properties[tileId] = { ownerId: actor.id, houses: 0, mortgaged: false };
        if (!state.stats) state.stats = { turnsPlayed: 0, rentCollected: {}, highestRent: null, propertiesBought: {} };
        state.stats.propertiesBought[actor.id] = (state.stats.propertiesBought[actor.id] || 0) + 1;
        state.pendingBuyTile = null;
        addHistory(state, actor.color, `${esc(actor.name)} bought ${formatPropBadge(tile)} for $ ${tile.price}`);
        changed = true;
      }
      break;
    }

    case 'START_AUCTION': {
      const active = getActivePlayer(state);
      if (!active || active.id !== actor.id || state.auction) break;
      const rawList = Array.from(
        new Set(
          (Array.isArray(action.tileIds) && action.tileIds.length > 0 ? action.tileIds : [action.tileId])
            .map(Number)
            .filter((n) => Number.isInteger(n))
        )
      );
      if (rawList.length === 0) break;
      const startPrice = Math.max(0, Math.min(8000, Math.floor(Number(action.startPrice) || 0)));
      const resetTime = [3, 6, 9].includes(Number(action.resetTime)) ? Number(action.resetTime) : 6;

      const validOwnTiles = rawList.filter((tid) => {
        const p = state.properties[tid];
        return p && p.ownerId === actor.id && canTransferOrAuctionTile(state, actor.id, tid);
      });

      if (validOwnTiles.length > 0) {
        const [firstTid, ...restTids] = validOwnTiles;
        state.auctionQueue = restTids.map((tId) => ({
          tileId: tId,
          startPrice,
          resetTime,
          sellerId: actor.id
        }));
        if (startAuction(state, firstTid, startPrice, resetTime, actor.id, now)) changed = true;
      } else {
        const tid = rawList[0];
        if (!state.properties[tid] && state.pendingBuyTile === tid) {
          state.auctionQueue = [];
          if (startAuction(state, tid, 10, 6, null, now)) changed = true;
        }
      }
      break;
    }

    case 'PLACE_BID': {
      if (placeBid(state, actor.id, Number(action.amount), now)) changed = true;
      break;
    }

    case 'BUILD_HOUSE': {
      const tileId = Number(action.tileId);
      if (!canBuildOnTile(state, actor.id, tileId).ok) break;
      const tile = BOARD_TILES[tileId];
      const prop = state.properties[tileId];
      actor.cash -= tile.houseCost;
      prop.houses += 1;
      const builtLabel = prop.houses === 5 ? 'a hotel' : `house #${prop.houses}`;
      addHistory(state, actor.color, `${esc(actor.name)} built ${builtLabel} on ${formatPropBadge(tile)}`);
      changed = true;
      break;
    }

    case 'SELL_HOUSE': {
      const tileId = Number(action.tileId);
      const sellCheck = canSellOnTile(state, actor.id, tileId);
      if (!sellCheck.ok) break;
      const tile = BOARD_TILES[tileId];
      const prop = state.properties[tileId];
      const wasHotel = prop.houses === 5;
      const targetHouses = wasHotel && typeof sellCheck.splitTo === 'number'
        ? Math.max(0, Math.min(4, sellCheck.splitTo))
        : prop.houses - 1;
      const levelsRemoved = Math.max(1, prop.houses - targetHouses);
      prop.houses = targetHouses;
      const refund = levelsRemoved * Math.floor(tile.houseCost * 0.5);
      creditPlayer(state, actor, refund);
      const soldNote = wasHotel && targetHouses < 4
        ? `hotel (bank short — reduced to ${targetHouses} house${targetHouses === 1 ? '' : 's'})`
        : wasHotel ? 'hotel' : 'house';
      addHistory(state, actor.color, `${esc(actor.name)} sold a ${soldNote} on ${formatPropBadge(tile)} for $ ${refund}`);
      changed = true;
      break;
    }

    case 'TOGGLE_MORTGAGE': {
      const tileId = Number(action.tileId);
      if (!canMortgageTile(state, actor.id, tileId).ok) break;
      const tile = BOARD_TILES[tileId];
      const prop = state.properties[tileId];
      const half = Math.floor(tile.price * 0.5);
      if (!prop.mortgaged) {
        prop.mortgaged = true;
        creditPlayer(state, actor, half);
        addHistory(state, actor.color, `${esc(actor.name)} mortgaged ${formatPropBadge(tile)} for $ ${half}`);
      } else {
        const cost = Math.floor(half * 1.1);
        if (actor.cash < cost) break;
        prop.mortgaged = false;
        actor.cash -= cost;
        addHistory(state, actor.color, `${esc(actor.name)} unmortgaged ${formatPropBadge(tile)} for $ ${cost}`);
      }
      changed = true;
      break;
    }

    case 'SELL_PROPERTY_TO_BANK': {
      const tileId = Number(action.tileId);
      const active = getActivePlayer(state);
      const isTurnOrDebt = (active && active.id === actor.id) || actor.cash < 0;
      const tile = BOARD_TILES[tileId];
      const prop = state.properties[tileId];
      if (!state.started || state.gameOver || !isTurnOrDebt || !tile || !prop || prop.ownerId !== actor.id || state.auction) break;
      if ((prop.houses || 0) > 0) break;
      if (tile.group && getGroupTiles(tile.group).some((gt) => (state.properties[gt.id]?.houses || 0) > 0)) break;

      const wasMortgaged = Boolean(prop.mortgaged);
      const mortgageAmt = Math.floor((tile.price || 0) * 0.5);
      const payout = wasMortgaged ? Math.floor(mortgageAmt * 0.5) : mortgageAmt;
      delete state.properties[tileId];
      creditPlayer(state, actor, payout);
      addHistory(state, actor.color, `${esc(actor.name)} sold ${wasMortgaged ? 'mortgaged property' : 'property'} ${formatPropBadge(tile)} to bank for $ ${payout}`);
      changed = true;
      break;
    }

    case 'BAILOUT_JAIL': {
      const active = getActivePlayer(state);
      if (!state.started || state.gameOver || !active || active.id !== actor.id || !actor.inJail || state.hasRolled || state.auction) break;
      if (action.usePardon) {
        if ((actor.pardonCards || 0) <= 0) break;
        actor.pardonCards -= 1;
        actor.inJail = false;
        actor.jailTurns = 0;
        state.hasRolled = true;
        state.doublesCount = 0;
        addHistory(state, actor.color, `${esc(actor.name)} used a pardon card (turn ends after actions)`);
        changed = true;
      } else if (actor.cash >= 50) {
        actor.cash -= 50;
        state.bailoutPool += 50;
        actor.inJail = false;
        actor.jailTurns = 0;
        state.hasRolled = true;
        state.doublesCount = 0;
        addHistory(state, actor.color, `${esc(actor.name)} bought out of jail for $ 50 (no roll)`);
        changed = true;
      }
      break;
    }

    case 'PROPOSE_TRADE': {
      const rawTrade = action.trade;
      if (!rawTrade || typeof rawTrade !== 'object') break;
      const toP = state.players.find((p) => p.id === rawTrade.toId && !p.bankrupt);
      if (!toP || actor.id === toP.id) break;

      const offerCash = Math.max(0, Math.min(actor.cash, Math.floor(Number(rawTrade.offerCash) || 0)));
      const reqCash = Math.max(0, Math.min(toP.cash, Math.floor(Number(rawTrade.reqCash) || 0)));
      const offerPardons = Math.max(0, Math.min(actor.pardonCards || 0, Math.floor(Number(rawTrade.offerPardons) || 0)));
      const reqPardons = Math.max(0, Math.min(toP.pardonCards || 0, Math.floor(Number(rawTrade.reqPardons) || 0)));

      const offerProps = Array.from(new Set((rawTrade.offerProps || []).map(Number))).filter((tid) =>
        canTransferOrAuctionTile(state, actor.id, tid)
      );
      const reqProps = Array.from(new Set((rawTrade.reqProps || []).map(Number))).filter((tid) =>
        canTransferOrAuctionTile(state, toP.id, tid)
      );

      const trade = {
        id: `tr-${now}-${Math.floor(Math.random() * 10000)}`,
        fromId: actor.id,
        fromToken: actor.sessionToken || null,
        fromName: actor.name,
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

      state.trades.unshift(trade);
      addHistory(
        state,
        actor.color,
        `${esc(actor.name)} sent <span style="color:${toP.color}">●</span> ${esc(toP.name)} a trade offer`
      );

      if (toP.isBot) {
        const acceptBot = evaluateBotTradeOffer(state, toP, trade);
        applyTradeResolution(state, toP.id, trade.id, acceptBot);
      }
      changed = true;
      break;
    }

    case 'RESPOND_TRADE': {
      if (applyTradeResolution(state, actor.id, action.tradeId, Boolean(action.accept))) {
        changed = true;
      }
      break;
    }

    case 'BANKRUPT': {
      if (declareBankruptcy(state, actor.id)) changed = true;
      break;
    }

    default:
      break;
  }

  return { state, changed };
}

function applyTradeResolution(state, responderId, tradeId, accept) {
  const idx = state.trades.findIndex((t) => t.id === tradeId);
  if (idx === -1) return false;
  const tr = state.trades[idx];

  const responderPlayer = state.players.find((p) => p.id === responderId);
  const isRecipient = responderId === tr.toId || (responderPlayer && tr.toToken && responderPlayer.sessionToken === tr.toToken);
  const isSender = responderId === tr.fromId || (responderPlayer && tr.fromToken && responderPlayer.sessionToken === tr.fromToken);
  if (accept && !isRecipient) return false;
  if (!accept && !isRecipient && !isSender) return false;

  state.trades.splice(idx, 1);

  if (accept) {
    const fromP = state.players.find((p) => p.id === tr.fromId && !p.bankrupt);
    const toP = state.players.find((p) => p.id === tr.toId && !p.bankrupt);
    const offerCash = Math.max(0, Math.floor(Number(tr.offerCash) || 0));
    const reqCash = Math.max(0, Math.floor(Number(tr.reqCash) || 0));
    const offerPardons = Math.max(0, Math.floor(Number(tr.offerPardons) || 0));
    const reqPardons = Math.max(0, Math.floor(Number(tr.reqPardons) || 0));

    const allOfferValid = tr.offerProps.every((tid) => canTransferOrAuctionTile(state, fromP?.id, tid));
    const allReqValid = tr.reqProps.every((tid) => canTransferOrAuctionTile(state, toP?.id, tid));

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
      const netFrom = reqCash - offerCash;
      if (netFrom > 0) {
        creditPlayer(state, fromP, netFrom);
      } else if (netFrom < 0) {
        fromP.cash += netFrom;
      }
      const netTo = offerCash - reqCash;
      if (netTo > 0) {
        creditPlayer(state, toP, netTo);
      } else if (netTo < 0) {
        toP.cash += netTo;
      }
      fromP.pardonCards = (fromP.pardonCards || 0) - offerPardons + reqPardons;
      toP.pardonCards = (toP.pardonCards || 0) - reqPardons + offerPardons;
      tr.offerProps.forEach((tid) => {
        state.properties[tid].ownerId = toP.id;
      });
      tr.reqProps.forEach((tid) => {
        state.properties[tid].ownerId = fromP.id;
      });
      addHistory(state, fromP.color, `${esc(fromP.name)} and ${esc(toP.name)} completed a trade`);
    } else {
      addHistory(state, '#94a3b8', `Trade between ${esc(tr.fromName)} and ${esc(tr.toName)} voided (assets changed)`);
    }
  } else {
    addHistory(state, '#94a3b8', `${esc(tr.toName)} declined ${esc(tr.fromName)}'s trade`);
  }
  return true;
}
