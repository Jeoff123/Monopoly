# Classic 3D Monopoly — Vercel + Supabase Cloud Multiplayer Edition

Full 3D isometric Monopoly web game with **Vercel Serverless Functions**, **Supabase PostgreSQL Room & Session Persistence**, and automatic **PeerJS / BroadcastChannel** fallback.

## Features
- **Cloud Server Rooms (Vercel + Supabase):** Every room (`room_id`) is persisted in Supabase (`monopoly_rooms`), and player actions (`monopoly_room_actions`) are queued and synchronized across devices.
- **Seamless Reload & Disconnect Recovery:** If a host or remote player accidentally reloads or closes their browser mid-match, their `sessionToken` and `hostToken` automatically rebind their seat, cash, owned properties, houses/hotels, jail status, and active trades from Supabase + `localStorage` (with a 5-second resume prompt).
- **Bankruptcy Storage Isolation:** When a player goes bankrupt, only that player's local session is cleared so they do not automatically rejoin the active round.
- **Zero-Config Fallback:** If deployed without Supabase environment variables, the client automatically falls back to PeerJS WebRTC + same-browser `BroadcastChannel`.

## Setup & Deployment (Vercel + Supabase)

### 1. Create Supabase Tables
1. Open your project in the [Supabase Dashboard](https://supabase.com/dashboard) → **SQL Editor**.
2. Paste and run the contents of `supabase-schema.sql`.
3. Copy your **Project URL** (`SUPABASE_URL`) and **service_role secret key** (`SUPABASE_SERVICE_ROLE_KEY`) from **Project Settings → API**.

### 2. Deploy to Vercel
1. Push this repository to GitHub (or deploy directly with `npx vercel`).
2. In **Vercel Project Settings → Environment Variables**, add:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
3. Deploy (`vercel --prod`). `/api/health` will report `"supabaseConfigured": true`.
