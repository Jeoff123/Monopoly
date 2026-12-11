# Classic 3D Monopoly — Server-Hosted (Vercel + Supabase)

## Architecture
- **Server-Authoritative Engine (`server-engine.js`):** Executes 100% of game rules, dice rolls, Chance/Community Chest cards, property purchases, timestamp-based auctions, trades, bankruptcy, win conditions, and AI bot turns on the server.
- **Root Serverless API (`health.js`, `room-create.js`, `room-state.js`, `room-action.js`, `room-resume.js`):** Persists authoritative room snapshots in Supabase PostgreSQL (`monopoly_rooms`) with optimistic version locking and automatic 10-hour stale room cleanup.
- **Browser 3D Client (`index.html`, `graphics3d.js`, `game.js`, `network.js`):** Renders the Three.js WebGL 3D board, smooth 330ms/tile pawn animations, card flip reveals, mobile haptics, and real-time sync via Supabase WebSockets.

## Setup
1. Run `supabase-schema.sql` in your Supabase SQL Editor.
2. Configure `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_ANON_KEY` in Vercel Environment Variables (see `.env.example`).
3. Deploy with `vercel --prod`. `/health` reports `"supabaseConfigured": true`.
