// Authentic gidd.io Balkan / European Board Tiles (Exact cities, flags & prices from screenshots)
window.BOARD_TILES = [
  { id: 0,  type: 'go',       name: 'Go',            flag: '🏎️', color: '#dc2626', sub: 'Collect $200' },
  { id: 1,  type: 'property', name: 'Peja',          flag: '🇽🇰', group: 'brown',    color: '#92400e', price: 60,  houseCost: 50,  rent: [2, 10, 30, 90, 160, 250] },
  { id: 2,  type: 'wheel',    name: 'Lucky Wheel',   flag: '🎡', color: '#f59e0b', sub: '' },
  { id: 3,  type: 'property', name: 'Pristina',      flag: '🇽🇰', group: 'brown',    color: '#92400e', price: 60,  houseCost: 50,  rent: [4, 20, 60, 180, 320, 450] },
  { id: 4,  type: 'tax',      name: 'Income Tax',    flag: '💵', color: '#64748b', amount: 10,  sub: '$10' },
  { id: 5,  type: 'railroad', name: 'SKP Railroad',  flag: '🚆', group: 'railroad', color: '#475569', price: 200, rent: [25, 50, 100, 200] },
  { id: 6,  type: 'property', name: 'Tetovo',        flag: '🇲🇰', group: 'lightblue',color: '#0ea5e9', price: 100, houseCost: 50,  rent: [6, 30, 90, 270, 400, 550] },
  { id: 7,  type: 'birthday', name: 'Happy Birthday!',flag:'🎂', color: '#ec4899', sub: '' },
  { id: 8,  type: 'property', name: 'Kumanovo',      flag: '🇲🇰', group: 'lightblue',color: '#0ea5e9', price: 100, houseCost: 50,  rent: [6, 30, 90, 270, 400, 550] },

  { id: 9,  type: 'jail',     name: 'Just Visiting', flag: '⛓️', color: '#f97316', sub: 'Jail' },
  { id: 10, type: 'property', name: 'Skopje',        flag: '🇲🇰', group: 'lightblue',color: '#0ea5e9', price: 120, houseCost: 50,  rent: [8, 40, 100, 300, 450, 600] },
  { id: 11, type: 'property', name: 'Bar',           flag: '🇲🇪', group: 'pink',     color: '#d946ef', price: 140, houseCost: 100, rent: [10, 50, 150, 450, 625, 750] },
  { id: 12, type: 'utility',  name: 'Solar Company', flag: '☀️', group: 'utility',  color: '#eab308', price: 150, rent: [4, 10] },
  { id: 13, type: 'property', name: 'Nikšić',        flag: '🇲🇪', group: 'pink',     color: '#d946ef', price: 140, houseCost: 100, rent: [10, 50, 150, 450, 625, 750] },
  { id: 14, type: 'property', name: 'Podgorica',     flag: '🇲🇪', group: 'pink',     color: '#d946ef', price: 160, houseCost: 100, rent: [12, 60, 180, 500, 700, 900] },
  { id: 15, type: 'railroad', name: 'BEG Railroad',  flag: '🚆', group: 'railroad', color: '#475569', price: 200, rent: [25, 50, 100, 200] },
  { id: 16, type: 'property', name: 'Berat',         flag: '🇦🇱', group: 'orange',   color: '#f97316', price: 180, houseCost: 100, rent: [14, 70, 200, 550, 750, 950] },
  { id: 17, type: 'wheel',    name: 'Lucky Wheel',   flag: '🎡', color: '#f59e0b', sub: '' },

  { id: 18, type: 'bailout',  name: 'Bailout',       flag: '🛟', color: '#06b6d4', sub: '$75' },
  { id: 19, type: 'property', name: 'Fier',          flag: '🇦🇱', group: 'orange',   color: '#f97316', price: 180, houseCost: 100, rent: [14, 70, 200, 550, 750, 950] },
  { id: 20, type: 'property', name: 'Tirana',        flag: '🇦🇱', group: 'orange',   color: '#f97316', price: 200, houseCost: 100, rent: [16, 80, 220, 600, 800, 1000] },
  { id: 21, type: 'property', name: 'Tuzla',         flag: '🇧🇦', group: 'red',      color: '#ef4444', price: 220, houseCost: 150, rent: [18, 90, 250, 700, 875, 1050] },
  { id: 22, type: 'birthday', name: 'Happy Birthday!',flag:'🎂', color: '#ec4899', sub: '' },
  { id: 23, type: 'property', name: 'Banja Luka',    flag: '🇧🇦', group: 'red',      color: '#ef4444', price: 220, houseCost: 150, rent: [18, 90, 250, 700, 875, 1050] },
  { id: 24, type: 'property', name: 'Sarajevo',      flag: '🇧🇦', group: 'red',      color: '#ef4444', price: 240, houseCost: 150, rent: [20, 100, 300, 750, 925, 1100] },
  { id: 25, type: 'railroad', name: 'SJJ Railroad',  flag: '🚆', group: 'railroad', color: '#475569', price: 200, rent: [25, 50, 100, 200] },
  { id: 26, type: 'property', name: 'Odessa',        flag: '🇺🇦', group: 'yellow',   color: '#eab308', price: 260, houseCost: 150, rent: [22, 110, 330, 800, 975, 1150] },

  { id: 27, type: 'gotojail', name: 'Go to jail',    flag: '👮', color: '#dc2626', sub: '' },
  { id: 28, type: 'property', name: 'Kharkiv',       flag: '🇺🇦', group: 'yellow',   color: '#eab308', price: 260, houseCost: 150, rent: [22, 110, 330, 800, 975, 1150] },
  { id: 29, type: 'utility',  name: 'Wind Power Plant',flag:'🌬️',group: 'utility',  color: '#22c55e', price: 150, rent: [4, 10] },
  { id: 30, type: 'property', name: 'Kyiv',          flag: '🇺🇦', group: 'yellow',   color: '#eab308', price: 280, houseCost: 150, rent: [24, 120, 360, 850, 1025, 1200] },
  { id: 31, type: 'property', name: 'Niš',           flag: '🇷🇸', group: 'green',    color: '#16a34a', price: 300, houseCost: 200, rent: [26, 130, 390, 900, 1100, 1275] },
  { id: 32, type: 'property', name: 'Novi Sad',      flag: '🇷🇸', group: 'green',    color: '#16a34a', price: 300, houseCost: 200, rent: [26, 130, 390, 900, 1100, 1275] },
  { id: 33, type: 'wheel',    name: 'Lucky Wheel',   flag: '🎡', color: '#f59e0b', sub: '' },
  { id: 34, type: 'property', name: 'Belgrade',      flag: '🇷🇸', group: 'green',    color: '#16a34a', price: 320, houseCost: 200, rent: [28, 150, 450, 1000, 1200, 1400] },
  { id: 35, type: 'railroad', name: 'AIA Railroad',  flag: '🚆', group: 'railroad', color: '#475569', price: 200, rent: [25, 50, 100, 200] },
  { id: 36, type: 'birthday', name: 'Happy Birthday!',flag:'🎂', color: '#ec4899', sub: '' },
  { id: 37, type: 'property', name: 'Mykonos',       flag: '🇬🇷', group: 'darkblue', color: '#2563eb', price: 350, houseCost: 200, rent: [35, 175, 500, 1100, 1300, 1500] },
  { id: 38, type: 'tax',      name: 'Luxury Tax',    flag: '💎', color: '#64748b', amount: 75,  sub: '$75' },
  { id: 39, type: 'property', name: 'Athens',        flag: '🇬🇷', group: 'darkblue', color: '#2563eb', price: 400, houseCost: 200, rent: [50, 200, 600, 1400, 1700, 2000] }
];

window.CHANCE_CARDS = [
  { title: '🎡 Lucky Wheel', text: 'Your Balkan tech startup surged! Collect $200.', cash: 200 },
  { title: '🎡 Lucky Wheel', text: 'Advance directly to Go and collect $200!', moveTo: 0, collectGo: true },
  { title: '🎡 Lucky Wheel', text: 'Received a Pardon Card! Keep it to leave Jail for free.', pardon: 1 },
  { title: '🎡 Lucky Wheel', text: 'Street repair tax: pay $40 per house and $115 per skyscraper.', repair: [40, 115] },
  { title: '🎡 Lucky Wheel', text: 'Advance to Athens! Collect $200 if you pass Go.', moveTo: 39, collectGo: true },
  { title: '🎡 Lucky Wheel', text: 'Go directly to Jail! Do not pass Go.', jail: true },
  { title: '🎂 Happy Birthday!', text: 'Every player gifts you $50 in cash!', birthdayGift: 50 },
  { title: '🎂 Happy Birthday!', text: 'Dividend payout! Collect $150 from the bank.', cash: 150 },
  { title: '🎂 Happy Birthday!', text: 'Pay $75 into the Bailout pool.', poolTax: 75 }
];

window.RING_COLORS = ['#22c55e', '#eab308', '#38bdf8', '#ef4444', '#a855f7', '#ec4899'];
