# gidd.io 3D Clone — Serverless Online Board Game for GitHub Pages

Built with **HTML5, CSS3, Three.js, and PeerJS (WebRTC)**—zero backend server required.

## Files
- `index.html` — Exact gidd.io HUD, 3-column live auction window, split-pane trade & negotiation modal, and lobby.
- `style.css` — Dark-slate styling, octagonal `?` player avatars, angled cyan auction timer bar, and responsive layout.
- `board-data.js` — Authentic 40-tile Balkan/European board (`Peja`, `Pristina`, `Tetovo`, `Skopje`, `Bar`, `Nikšić`, `Podgorica`, `Berat`, `Fier`, `Tirana`, `Tuzla`, `Banja Luka`, `Sarajevo`, `Odessa`, `Kharkiv`, `Kyiv`, `Niš`, `Novi Sad`, `Belgrade`, `Mykonos`, `Athens`, railroads & utilities).
- `graphics3d.js` — Three.js 3D isometric board with center character watermark, glowing colored property rent bars, 3D houses & skyscrapers, blue 3D dice, full-board `Reset camera`, and cursor-targeted zoom anywhere.
- `game.js` — Full rules engine, live auctions (`+$2` to `+$200`), split-pane cash-slider trading & counter-negotiation, jail buyout/pardon cards, bank loans, and AI bots.
- `network.js` — PeerJS WebRTC P2P (`?u=ROOMCODE`) + `BroadcastChannel` multi-tab sync.
- `sound.js` — Procedural Web Audio API sound effects.
