// Authentic Classic Monopoly 40-Tile Board (Exact layout, corners, properties & prices from reference board)
window.BOARD_TILES = [
  // 0: Bottom-Right Corner — GO
  { id: 0,  type: 'go',        name: 'GO',                   sub: 'COLLECT $200 SALARY AS YOU PASS', color: '#dc2626' },

  // Bottom Row (Right to Left: 1..9)
  { id: 1,  type: 'property',  name: 'MEDITERRANEAN AVENUE', group: 'brown',     color: '#7c3f1d', price: 60,  houseCost: 50,  rent: [2, 10, 30, 90, 160, 250] },
  { id: 2,  type: 'chest',     name: 'COMMUNITY CHEST',      sub: 'FOLLOW INSTRUCTIONS', color: '#0284c7' },
  { id: 3,  type: 'property',  name: 'BALTIC AVENUE',        group: 'brown',     color: '#7c3f1d', price: 60,  houseCost: 50,  rent: [4, 20, 60, 180, 320, 450] },
  { id: 4,  type: 'tax',       name: 'INCOME TAX',           sub: 'PAY $200',  amount: 200, color: '#334155' },
  { id: 5,  type: 'railroad',  name: 'READING RAILROAD',     group: 'railroad',  color: '#1e293b', price: 200, rent: [25, 50, 100, 200] },
  { id: 6,  type: 'property',  name: 'ORIENTAL AVENUE',      group: 'lightblue', color: '#7dd3fc', price: 100, houseCost: 50,  rent: [6, 30, 90, 270, 400, 550] },
  { id: 7,  type: 'chance',    name: 'CHANCE',               sub: '?',         color: '#ec4899' },
  { id: 8,  type: 'property',  name: 'VERMONT AVENUE',       group: 'lightblue', color: '#7dd3fc', price: 100, houseCost: 50,  rent: [6, 30, 90, 270, 400, 550] },
  { id: 9,  type: 'property',  name: 'CONNECTICUT AVENUE',   group: 'lightblue', color: '#7dd3fc', price: 120, houseCost: 50,  rent: [8, 40, 100, 300, 450, 600] },

  // 10: Bottom-Left Corner — IN JAIL / JUST VISITING
  { id: 10, type: 'jail',      name: 'IN JAIL',              sub: 'JUST VISITING', color: '#ea580c' },

  // Left Row (Bottom to Top: 11..19)
  { id: 11, type: 'property',  name: 'ST. CHARLES PLACE',    group: 'pink',      color: '#db2777', price: 140, houseCost: 100, rent: [10, 50, 150, 450, 625, 750] },
  { id: 12, type: 'utility',   name: 'ELECTRIC COMPANY',     group: 'utility',   color: '#eab308', price: 150, rent: [4, 10] },
  { id: 13, type: 'property',  name: 'STATES AVENUE',        group: 'pink',      color: '#db2777', price: 140, houseCost: 100, rent: [10, 50, 150, 450, 625, 750] },
  { id: 14, type: 'property',  name: 'VIRGINIA AVENUE',      group: 'pink',      color: '#db2777', price: 160, houseCost: 100, rent: [12, 60, 180, 500, 700, 900] },
  { id: 15, type: 'railroad',  name: 'PENNSYLVANIA RAILROAD',group: 'railroad',  color: '#1e293b', price: 200, rent: [25, 50, 100, 200] },
  { id: 16, type: 'property',  name: 'ST. JAMES PLACE',      group: 'orange',    color: '#f97316', price: 180, houseCost: 100, rent: [14, 70, 200, 550, 750, 950] },
  { id: 17, type: 'chest',     name: 'COMMUNITY CHEST',      sub: 'FOLLOW INSTRUCTIONS', color: '#0284c7' },
  { id: 18, type: 'property',  name: 'TENNESSEE AVENUE',     group: 'orange',    color: '#f97316', price: 180, houseCost: 100, rent: [14, 70, 200, 550, 750, 950] },
  { id: 19, type: 'property',  name: 'NEW YORK AVENUE',      group: 'orange',    color: '#f97316', price: 200, houseCost: 100, rent: [16, 80, 220, 600, 800, 1000] },

  // 20: Top-Left Corner — FREE PARKING
  { id: 20, type: 'bailout',   name: 'FREE PARKING',         sub: '',          color: '#dc2626' },

  // Top Row (Left to Right: 21..29)
  { id: 21, type: 'property',  name: 'KENTUCKY AVENUE',      group: 'red',       color: '#dc2626', price: 220, houseCost: 150, rent: [18, 90, 250, 700, 875, 1050] },
  { id: 22, type: 'chance',    name: 'CHANCE',               sub: '?',         color: '#0284c7' },
  { id: 23, type: 'property',  name: 'INDIANA AVENUE',       group: 'red',       color: '#dc2626', price: 220, houseCost: 150, rent: [18, 90, 250, 700, 875, 1050] },
  { id: 24, type: 'property',  name: 'ILLINOIS AVENUE',      group: 'red',       color: '#dc2626', price: 240, houseCost: 150, rent: [20, 100, 300, 750, 925, 1100] },
  { id: 25, type: 'railroad',  name: 'B. & O. RAILROAD',     group: 'railroad',  color: '#1e293b', price: 200, rent: [25, 50, 100, 200] },
  { id: 26, type: 'property',  name: 'ATLANTIC AVENUE',      group: 'yellow',    color: '#facc15', price: 260, houseCost: 150, rent: [22, 110, 330, 800, 975, 1150] },
  { id: 27, type: 'property',  name: 'VENTNOR AVENUE',       group: 'yellow',    color: '#facc15', price: 260, houseCost: 150, rent: [22, 110, 330, 800, 975, 1150] },
  { id: 28, type: 'utility',   name: 'WATER WORKS',          group: 'utility',   color: '#0284c7', price: 150, rent: [4, 10] },
  { id: 29, type: 'property',  name: 'MARVIN GARDENS',       group: 'yellow',    color: '#facc15', price: 280, houseCost: 150, rent: [24, 120, 360, 850, 1025, 1200] },

  // 30: Top-Right Corner — GO TO JAIL
  { id: 30, type: 'gotojail',  name: 'GO TO JAIL',           sub: '',          color: '#1d4ed8' },

  // Right Row (Top to Bottom: 31..39)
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

window.CHANCE_CARDS = [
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

window.RING_COLORS = ['#22c55e', '#eab308', '#38bdf8', '#ef4444', '#a855f7', '#ec4899'];
