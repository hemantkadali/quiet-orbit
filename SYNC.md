# Turn on Quiet Orbit sync

Quiet Orbit sync uses your own Supabase project. Your URL and public anon/publishable key are configured in `config.js`.

## 1. Create the table

Create a free project at https://supabase.com. Open **SQL Editor**, paste this SQL and run it:

```sql
create table public.study_data (
  user_id uuid primary key references auth.users on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.study_data enable row level security;
create policy "own row only" on public.study_data
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.study_data to authenticated;
```

## 2. Configure the app

1. In Supabase **Project Settings > API**, copy the **Project URL** and the **anon** (publishable) key into `config.js`.
2. Never use a `service_role` or secret key in `config.js`.
3. In Supabase Authentication URL settings, set the **Site URL** to your deployed site's address.
4. Deploy the updated `config.js`, open Quiet Orbit, go to **More > Sync**, and create your account.
5. Sign in with the same account on your other devices.
6. Optional: once your account exists, turn off new sign-ups in Supabase Authentication settings.

## 3. How conflict recovery works

Quiet Orbit 2.0 keeps a small deletion history (tombstones) for removed topics, task slots, completed items, events, exams and study sessions. When two snapshots are merged, deletion history is combined first and then applied to the merged records. This is designed to prevent deleted records from reappearing merely because an older device still has a copy.

After uploading a snapshot, the app checks the server row again. If another device updated it during that upload window, Quiet Orbit merges the newer row and schedules another sync attempt.

This is best-effort conflict recovery, not a fully transactional sync protocol. A long-offline device, simultaneous edits to the same item, or persistent network failures can still require a manual review. Keep periodic backups and use **Sync now** after reconnecting.

## 4. Account safety

- Each account has its own row, protected by Supabase Row Level Security.
- Signing into a different account replaces the current browser's local view with that account's cloud data; it does not merge accounts.
- Keep a downloaded backup before changing accounts or doing large imports.
- Do not share your Supabase password or project secret keys.
