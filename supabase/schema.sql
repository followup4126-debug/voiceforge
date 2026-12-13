-- VoiceForge Database Schema
-- Run this in your Supabase project's SQL editor.

-- ─────────────────────────────────────────
-- Tables
-- ─────────────────────────────────────────

create table if not exists public.user_voices (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references auth.users on delete cascade,
  name                text not null,
  sample_storage_path text not null,
  sonex_voice_id      text,
  created_at          timestamptz not null default now()
);

create table if not exists public.scripts (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references auth.users on delete cascade,
  title               text not null default 'Untitled Script',
  english_text        text not null default '',
  hausa_text          text not null default '',
  fulfulde_text       text not null default '',
  english_audio_url   text,
  hausa_audio_url     text,
  fulfulde_audio_url  text,
  updated_at          timestamptz not null default now()
);

-- ─────────────────────────────────────────
-- updated_at trigger
-- ─────────────────────────────────────────

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace trigger scripts_updated_at
  before update on public.scripts
  for each row execute procedure public.set_updated_at();

-- ─────────────────────────────────────────
-- Row Level Security
-- ─────────────────────────────────────────

alter table public.user_voices enable row level security;
alter table public.scripts     enable row level security;

-- user_voices policies
create policy "users can select their own voices"
  on public.user_voices for select
  using (auth.uid() = user_id);

create policy "users can insert their own voices"
  on public.user_voices for insert
  with check (auth.uid() = user_id);

create policy "users can update their own voices"
  on public.user_voices for update
  using (auth.uid() = user_id);

create policy "users can delete their own voices"
  on public.user_voices for delete
  using (auth.uid() = user_id);

-- scripts policies
create policy "users can select their own scripts"
  on public.scripts for select
  using (auth.uid() = user_id);

create policy "users can insert their own scripts"
  on public.scripts for insert
  with check (auth.uid() = user_id);

create policy "users can update their own scripts"
  on public.scripts for update
  using (auth.uid() = user_id);

create policy "users can delete their own scripts"
  on public.scripts for delete
  using (auth.uid() = user_id);

-- ─────────────────────────────────────────
-- Storage Buckets
-- ─────────────────────────────────────────

-- Create voice-samples bucket (private)
insert into storage.buckets (id, name, public, file_size_limit)
values ('voice-samples', 'voice-samples', false, 52428800)  -- 50 MB
on conflict (id) do nothing;

-- Create voiceovers bucket (public)
insert into storage.buckets (id, name, public, file_size_limit)
values ('voiceovers', 'voiceovers', true, 52428800)  -- 50 MB
on conflict (id) do nothing;

-- ─────────────────────────────────────────
-- Storage Policies
-- ─────────────────────────────────────────

-- voice-samples: authenticated users can manage files under their own user_id prefix
create policy "voice-samples: insert own files"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'voice-samples'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "voice-samples: select own files"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'voice-samples'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "voice-samples: delete own files"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'voice-samples'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- voiceovers: authenticated users can manage files under their own user_id prefix
create policy "voiceovers: insert own files"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'voiceovers'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "voiceovers: select own files"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'voiceovers'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "voiceovers: delete own files"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'voiceovers'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Public read for voiceovers (audio players need to load without auth)
create policy "voiceovers: public read"
  on storage.objects for select
  to anon
  using (bucket_id = 'voiceovers');

-- ─────────────────────────────────────────
-- Base Table Grants
-- ─────────────────────────────────────────
-- Required alongside RLS policies — Supabase revokes default privileges
-- on new projects. Without these, authenticated users get 403 even with
-- valid RLS policies in place.

grant usage on schema public to authenticated;
grant usage on schema public to anon;
grant select, insert, update, delete on public.scripts to authenticated;
grant select, insert, update, delete on public.user_voices to authenticated;
