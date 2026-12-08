// Complete 36-Tile International Board modeled on gidd.io / Monopoly
window.BOARD_TILES = [
  // Bottom-Right to Top-Right (or Top Corner GO clockwise around the 10x10 perimeter)
  // Using a 10x10 grid (indices 0..35, 9 steps per side)
  { id: 0,  type: 'go',       name: 'GO',            flag: '🏁', color: '#10b981', sub: 'Collect $200' },
  { id: 1,  type: 'property', name: 'Delhi',         flag: '🇮🇳', group: 'brown',    color: '#92400e', price: 60,  houseCost: 50,  rent: [4, 20, 60, 180, 320, 450] },
  { id: 2,  type: 'wheel',    name: 'Lucky Wheel',   flag: '🎡', color: '#f59e0b', sub: 'Spin Fate' },
  { id: 3,  type: 'property', name: 'Mumbai',        flag: '🇮🇳', group: 'brown',    color: '#92400e', price: 60,  houseCost: 50,  rent: [6, 30, 90, 270, 400, 550] },
  { id: 4,  type: 'tax',      name: 'Income Tax',    flag: '💸', color: '#64748b', amount: 100, sub: 'Pay $100' },
  { id: 5,  type: 'railroad', name: 'India Railroad',flag: '🚆', group: 'railroad', color: '#475569', price: 200, rent: [25, 50, 100, 200] },
  { id: 6,  type: 'property', name: 'Izmir',         flag: '🇹🇷', group: 'lightblue',color: '#0ea5e9', price: 100, houseCost: 50,  rent: [8, 40, 100, 300, 450, 600] },
  { id: 7,  type: 'birthday', name: 'Happy Birthday!',flag:'🎂', color: '#ec4899', sub: 'Gift Card' },
  { id: 8,  type: 'property', name: 'Ankara',        flag: '🇹🇷', group: 'lightblue',color: '#0ea5e9', price: 100, houseCost: 50,  rent: [8, 40, 100, 300, 450, 600] },

  { id: 9,  type: 'jail',     name: 'Just Visiting', flag: '⛓️', color: '#f97316', sub: 'Jail / Visiting' },
  { id: 10, type: 'property', name: 'Istanbul',      flag: '🇹🇷', group: 'lightblue',color: '#0ea5e9', price: 120, houseCost: 50,  rent: [10, 50, 150, 450, 625, 750] },
  { id: 11, type: 'property', name: 'Vancouver',     flag: '🇨🇦', group: 'pink',     color: '#d946ef', price: 140, houseCost: 100, rent: [12, 60, 180, 500, 700, 900] },
  { id: 12, type: 'utility',  name: 'Solar Company', flag: '☀️', group: 'utility',  color: '#eab308', price: 150, rent: [4, 10] },
  { id: 13, type: 'property', name: 'Montreal',      flag: '🇨🇦', group: 'pink',     color: '#d946ef', price: 140, houseCost: 100, rent: [12, 60, 180, 500, 700, 900] },
  { id: 14, type: 'property', name: 'Toronto',       flag: '🇨🇦', group: 'pink',     color: '#d946ef', price: 160, houseCost: 100, rent: [14, 70, 200, 550, 750, 950] },
  { id: 15, type: 'railroad', name: 'Canada Railroad',flag:'🚄', group: 'railroad', color: '#475569', price: 200, rent: [25, 50, 100, 200] },
  { id: 16, type: 'property', name: 'Brighton',      flag: '🇬🇧', group: 'orange',   color: '#f97316', price: 180, houseCost: 100, rent: [16, 80, 220, 600, 800, 1000] },
  { id: 17, type: 'wheel',    name: 'Lucky Wheel',   flag: '🎡', color: '#f59e0b', sub: 'Spin Fate' },

  { id: 18, type: 'bailout',  name: 'Bailout',       flag: '🛟', color: '#06b6d4', sub: 'Free Parking Pool' },
  { id: 19, type: 'property', name: 'London',        flag: '🇬🇧', group: 'orange',   color: '#f97316', price: 200, houseCost: 100, rent: [18, 90, 250, 700, 875, 1050] },
  { id: 20, type: 'property', name: 'Florence',      flag: '🇮🇹', group: 'red',      color: '#ef4444', price: 220, houseCost: 150, rent: [20, 100, 300, 750, 925, 1100] },
  { id: 21, type: 'birthday', name: 'Happy Birthday!',flag:'🎂', color: '#ec4899', sub: 'Gift Card' },
  { id: 22, type: 'property', name: 'Venice',        flag: '🇮🇹', group: 'red',      color: '#ef4444', price: 220, houseCost: 150, rent: [20, 100, 300, 750, 925, 1100] },
  { id: 23, type: 'property', name: 'Rome',          flag: '🇮🇹', group: 'red',      color: '#ef4444', price: 240, houseCost: 150, rent: [22, 110, 330, 800, 975, 1150] },
  { id: 24, type: 'railroad', name: 'Italy Railroad',flag: '🚅', group: 'railroad', color: '#475569', price: 200, rent: [25, 50, 100, 200] },
  { id: 25, type: 'property', name: 'Suwon',         flag: '🇰🇷', group: 'yellow',   color: '#eab308', price: 260, houseCost: 150, rent: [24, 120, 360, 850, 1025, 1200] },
  { id: 26, type: 'utility',  name: 'Wind Power',    flag: '🌬️', group: 'utility',  color: '#22c55e', price: 150, rent: [4, 10] },

  { id: 27, type: 'gotojail', name: 'Go to Jail',    flag: '🚔', color: '#dc2626', sub: 'Go Directly!' },
  { id: 28, type: 'property', name: 'Busan',         flag: '🇰🇷', group: 'yellow',   color: '#eab308', price: 260, houseCost: 150, rent: [24, 120, 360, 850, 1025, 1200] },
  { id: 29, type: 'property', name: 'Seoul',         flag: '🇰🇷', group: 'yellow',   color: '#eab308', price: 280, houseCost: 150, rent: [26, 130, 390, 900, 1100, 1275] },
  { id: 30, type: 'property', name: 'Odessa',        flag: '🇺🇦', group: 'green',    color: '#16a34a', price: 300, houseCost: 200, rent: [28, 150, 450, 1000, 1200, 1400] },
  { id: 31, type: 'property', name: 'Kharkiv',       flag: '🇺🇦', group: 'green',    color: '#16a34a', price: 300, houseCost: 200, rent: [28, 150, 450, 1000, 1200, 1400] },
  { id: 32, type: 'wheel',    name: 'Lucky Wheel',   flag: '🎡', color: '#f59e0b', sub: 'Spin Fate' },
  { id: 33, type: 'property', name: 'Kyiv',          flag: '🇺🇦', group: 'green',    color: '#16a34a', price: 320, houseCost: 200, rent: [32, 175, 500, 1100, 1300, 1500] },
  { id: 34, type: 'property', name: 'Geneva',        flag: '🇨🇭', group: 'darkblue', color: '#2563eb', price: 350, houseCost: 200, rent: [38, 185, 520, 1150, 1350, 1550] },
  { id: 35, type: 'property', name: 'Zurich',        flag: '🇨🇭', group: 'darkblue', color: '#2563eb', price: 400, houseCost: 200, rent: [50, 200, 600, 1400, 1700, 2000] }
];

window.CHANCE_CARDS = [
  { title: '🎡 Lucky Wheel Jackpot', text: 'Your global index fund surged! Collect $200.', cash: 200 },
  { title: '🎡 Lucky Wheel Express', text: 'Advance directly to GO and collect $200!', moveTo: 0, collectGo: true },
  { title: '🎡 Diplomatic Pardon', text: 'Received a Pardon Card! Keep it to escape Jail for free.', pardon: 1 },
  { title: '🎡 Urban Renovation Tax', text: 'Pay $40 per house and $115 per skyscraper hotel.', repair: [40, 115] },
  { title: '🎡 Bullet Train Ticket', text: 'Advance to Seoul! If you pass GO, collect $200.', moveTo: 29, collectGo: true },
  { title: '🎡 Customs Inspection', text: 'Go directly to Jail! Do not pass GO.', jail: true },
  { title: '🎂 Happy Birthday!', text: 'Every other player gifts you $50 for your birthday!', birthdayGift: 50 },
  { title: '🎂 Tech Patent Dividend', text: 'Royalties arrived! Collect $150 from the bank.', cash: 150 },
  { title: '🎂 Luxury Yacht Maintenance', text: 'Pay $100 to the Bailout pool.', poolTax: 100 },
  { title: '🎂 Swiss Bank Bonus', text: 'Advance to Zurich! Collect $200 if you pass GO.', moveTo: 35, collectGo: true }
];

window.AVATAR_PRESETS = [
  { emoji: '🎩', color: '#ef4444' },
  { emoji: '🦊', color: '#3b82f6' },
  { emoji: '👑', color: '#10b981' },
  { emoji: '🚀', color: '#f59e0b' },
  { emoji: '💎', color: '#a855f7' },
  { emoji: '🐉', color: '#ec4899' }
];
