# gidd.poly 3D — Serverless Online Monopoly for GitHub Pages

A 3D-isometric Monopoly web game built with **HTML5, CSS3, Three.js, and PeerJS (WebRTC)**—requiring **zero backend server**.

## Project Structure
- `index.html` — Clean semantic layout, HUD overlays, and game modals.
- `style.css` — Glassmorphic dark-slate UI, responsive player cards, and animations.
- `board-data.js` — All 36 international tiles, rents, Lucky Wheel / Happy Birthday cards, and avatars.
- `sound.js` — Procedural Web Audio API synthesizer for dice rolls, token steps, cash chimes, and construction.
- `network.js` — PeerJS WebRTC P2P + `BroadcastChannel` synchronization for GitHub Pages.
- `graphics3d.js` — Three.js 3D board, dynamic canvas flags, 3D houses & skyscraper hotels, tumbling 3D dice, and orbiting camera.
- `game.js` — Full Monopoly engine: buying, live auctions, trading, bank loans, jail/pardon cards, mortgaging, bankruptcy, and smart AI bots.

## Deploying to GitHub Pages
1. Push all files (`index.html`, `style.css`, `board-data.js`, `sound.js`, `network.js`, `graphics3d.js`, `game.js`) to a GitHub repository.
2. Go to **Settings → Pages** and select the `main` branch (`/root`).
3. Open your GitHub Pages URL, click **Copy Invite Link**, and send it to friends on your local network or online!
