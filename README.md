# gidd.io 3D — Serverless Online Classic Monopoly for GitHub Pages

Built with **HTML5, CSS3, Three.js, and PeerJS (WebRTC)**—zero backend server required.

## Project Files
- `index.html` — HUD layout, 3-column live auction window, "Create own auction" window, split-pane trade & negotiation modal, property manager, and lobby.
- `style.css` — Dark-slate styling, octagonal `?` player avatars, angled auction countdown bar, and vintage printed card flip animations.
- `board-data.js` — Classic 40-tile Monopoly board (`Go`, `Mediterranean Avenue` through `Boardwalk`, four railroads, `Electric Company`, `Water Works`, `Chance`, `Community Chest`, `In Jail / Just Visiting`, `Free Parking`, and `Go to Jail`).
- `graphics3d.js` — Three.js 3D board with mint-cream center field, diagonal red MONOPOLY banner, 3D green houses & red hotels, 3D Chance & Community Chest card draw/flip animation, single-direction upright tile text, and lightweight touchscreen pinch-to-zoom & rotation.
- `game.js` — Authoritative Monopoly rules engine: even building & selling, 32-house / 12-hotel bank supply cap, turn-locked auctions & building, creditor bankruptcy transfers, win detection, and smart AI bots.
- `network.js` — Room-scoped `BroadcastChannel` + PeerJS WebRTC P2P (`?u=ROOMCODE`) with unforgeable local host sender verification.
- `sound.js` — Procedural Web Audio API sound synthesizer.
