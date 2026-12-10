-- ============================================================================
-- Classic 3D Monopoly — Supabase PostgreSQL Schema & Realtime Setup
-- Run this in your Supabase SQL Editor (https://supabase.com/dashboard)
-- ============================================================================

create table if not exists public.monopoly_rooms (
  room_id text primary key,
  host_token text not null,
  status text not null default 'lobby' check (status in ('lobby', 'active', 'finished')),
  version bigint not null default 1,
  state jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.monopoly_room_actions (
  id bigserial primary key,
  room_id text not null references public.monopoly_rooms(room_id) on delete cascade,
  sender_id text not null,
  session_token text,
  action jsonb not null,
  processed boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_monopoly_actions_room_unprocessed
  on public.monopoly_room_actions (room_id, processed, id);

create index if not exists idx_monopoly_rooms_updated_at
  on public.monopoly_rooms (updated_at desc);

alter table public.monopoly_rooms enable row level security;
alter table public.monopoly_room_actions enable row level security;

drop policy if exists "Public read rooms" on public.monopoly_rooms;
create policy "Public read rooms"
  on public.monopoly_rooms for select
  using (true);
