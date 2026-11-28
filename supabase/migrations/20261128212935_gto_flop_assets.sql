alter table public.gto_flop_solutions
  add column asset_bytes integer check (asset_bytes between 1 and 50000000),
  add column quality text check (quality in ('verified', 'exact-unverified', 'sampled')),
  add column solver_sha256 text check (solver_sha256 ~ '^[a-f0-9]{64}$');

create index gto_flop_strategy_path_idx on public.gto_flop_solutions(strategy_path);
create index gto_flop_action_ev_path_idx on public.gto_flop_solutions(action_ev_path) where action_ev_path is not null;

create table pokertools_private.gto_publishers (
  user_id uuid primary key references public.pokertools_members(user_id) on delete cascade
);
create table pokertools_private.gto_asset_uploads (
  path text primary key,
  owner_id uuid references auth.users(id) on delete set null,
  scope jsonb not null,
  sha text not null check (sha ~ '^[a-f0-9]{64}$'),
  bytes integer not null check (bytes between 1 and 50000000),
  prior_sha text,
  state text not null check (state in ('pending', 'published', 'retired')),
  created_at timestamptz not null default now()
);
create index gto_asset_owner_state_idx on pokertools_private.gto_asset_uploads(owner_id, state);
alter table pokertools_private.gto_publishers enable row level security;
alter table pokertools_private.gto_asset_uploads enable row level security;
revoke all on pokertools_private.gto_publishers, pokertools_private.gto_asset_uploads from public, anon, authenticated;

-- The pilot registration admits one verified preflop path on the original source revision.
insert into public.gto_preflop_nodes(library_key, revision, node_key, parent_key)
select library_key, revision, 'preflop/UTG-fold/MP-fold/CO-fold/BTN-raise-250/SB-fold/BB-call', 'preflop'
from public.gto_strategy_versions where library_key = 'gtow-simple-100bb' and revision = 1
on conflict do nothing;

insert into public.gto_postflop_matchups(library_key, revision, matchup_key, oop_position, ip_position, pot, effective_stack, config_sha256)
select library_key, revision, node_key, 'BB', 'BTN', 550, 9750, '3f9d3678a8921a060aa70ae6d48f2951ee90ec1a76ef4a6296325b686325718c'
from public.gto_preflop_nodes
where library_key = 'gtow-simple-100bb' and revision = 1 and node_key = 'preflop/UTG-fold/MP-fold/CO-fold/BTN-raise-250/SB-fold/BB-call'
on conflict do nothing;

create function pokertools_private.gto_member()
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce(not (auth.jwt()->>'is_anonymous')::boolean, true)
    and exists(select 1 from public.pokertools_members where user_id=auth.uid());
$$;

create function pokertools_private.gto_asset_right(p_path text, p_mode text, p_size text default null)
returns boolean language sql stable security definer set search_path = ''
as $$
  select pokertools_private.gto_member() and (
    (p_mode='select' and exists(select 1 from public.gto_flop_solutions where strategy_path=p_path or action_ev_path=p_path))
    or (exists(select 1 from pokertools_private.gto_publishers where user_id=auth.uid())
    and exists(select 1 from pokertools_private.gto_asset_uploads
      where path=p_path and (
        (p_mode='insert' and state='pending' and owner_id=auth.uid() and p_size=bytes::text)
        or (p_mode='delete' and state='retired')
        or (p_mode='select' and (state='retired' or (state='pending' and owner_id=auth.uid())))
      ))));
$$;

drop policy "GTO file creation requires an operator" on storage.objects;
drop policy "GTO file deletion requires an operator" on storage.objects;
create policy "GTO upload must be reserved" on storage.objects as restrictive for insert to authenticated
  with check (bucket_id is distinct from 'gto-strategy-files' or pokertools_private.gto_asset_right(name,'insert',metadata->>'size'));
create policy "GTO deletion must be retired" on storage.objects as restrictive for delete to authenticated
  using (bucket_id is distinct from 'gto-strategy-files' or pokertools_private.gto_asset_right(name,'delete'));
create policy "Anonymous cannot upload GTO files" on storage.objects as restrictive for insert to anon
  with check (bucket_id is distinct from 'gto-strategy-files');
create policy "Anonymous cannot delete GTO files" on storage.objects as restrictive for delete to anon
  using (bucket_id is distinct from 'gto-strategy-files');
create policy "GTO visibility requires a catalog entry or publisher reservation" on storage.objects as restrictive for select to authenticated
  using (bucket_id is distinct from 'gto-strategy-files' or pokertools_private.gto_asset_right(name,'select'));
create policy "GTO publisher upload" on storage.objects for insert to authenticated
  with check (bucket_id='gto-strategy-files' and pokertools_private.gto_asset_right(name,'insert',metadata->>'size'));
create policy "GTO publisher cleanup" on storage.objects for delete to authenticated
  using (bucket_id='gto-strategy-files' and pokertools_private.gto_asset_right(name,'delete'));

create function pokertools_private.gto_asset_command(p_mode text, p jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  operator boolean;
  a pokertools_private.gto_asset_uploads%rowtype;
  current_row public.gto_flop_solutions%rowtype;
  asset_scope jsonb;
  library text;
  preflop_revision integer;
  matchup text;
  cards smallint[];
  byte_count integer;
  used_bytes bigint;
  project_bytes bigint;
  reserved_bytes bigint;
  current_sha text;
  path text;
begin
  if not pokertools_private.gto_member() then raise exception 'PokerTools membership is required' using errcode='42501'; end if;
  operator := exists(select 1 from pokertools_private.gto_publishers where user_id=caller);
  if p_mode in ('status','begin') then
    -- Serialize reservation sizing, publication and retirement across operators.
    if p_mode='begin' then
      if not operator then raise exception 'GTO publisher access is required' using errcode='42501'; end if;
      perform pg_advisory_xact_lock(8732965);
    end if;
    select coalesce(sum((metadata->>'size')::bigint) filter (where bucket_id='gto-strategy-files'),0),
      coalesce(sum((metadata->>'size')::bigint),0) into used_bytes, project_bytes from storage.objects;
    select coalesce(sum(u.bytes),0) into reserved_bytes from pokertools_private.gto_asset_uploads u
      where u.state='pending' and not exists(select 1 from storage.objects o where o.bucket_id='gto-strategy-files' and o.name=u.path);
    if p_mode='status' then
      return jsonb_build_object('publisher',operator,'used',used_bytes,'projectBytes',project_bytes,'reserved',reserved_bytes,
        'budget',500000000,'projectHeadroom',greatest(0,1000000000-project_bytes-reserved_bytes));
    end if;
  end if;
  if not operator then raise exception 'GTO publisher access is required' using errcode='42501'; end if;
  if p_mode is null or p_mode not in ('begin','finish','retire','forget','cleanup') then
    raise exception 'Unknown GTO asset command' using errcode='22023';
  end if;
  if p_mode <> 'begin' then perform pg_advisory_xact_lock(8732965); end if;
  if p_mode='cleanup' then
    -- Allow interrupted uploads to be resumed for a day. Cleanup releases
    -- abandoned reservations, including uploaded objects never published.
    update pokertools_private.gto_asset_uploads set state='retired'
      where state='pending' and created_at < now() - interval '1 day';
    return coalesce((select jsonb_agg(u.path order by u.created_at) from pokertools_private.gto_asset_uploads u where u.state='retired'),'[]'::jsonb);
  end if;
  if p_mode in ('finish','retire','forget') then
    select u.* into a from pokertools_private.gto_asset_uploads u where u.path=p->>'path' for update;
    if not found and p_mode='forget' then return '{}'::jsonb; end if;
    if not found then raise exception 'Unknown GTO upload'; end if;
    if p_mode='forget' then
      if a.state<>'retired' or exists(select 1 from storage.objects where bucket_id='gto-strategy-files' and name=a.path)
        then raise exception 'This object still requires cleanup'; end if;
      delete from pokertools_private.gto_asset_uploads u where u.path=a.path;
      return '{}'::jsonb;
    end if;
    if p_mode='retire' then
      if a.state='pending' and a.owner_id is distinct from caller then raise exception 'This upload belongs to another publisher' using errcode='42501'; end if;
      delete from public.gto_flop_solutions where strategy_path=a.path;
      update pokertools_private.gto_asset_uploads u set state='retired' where u.path=a.path;
      return '{}'::jsonb;
    end if;
    if a.state<>'pending' or a.owner_id is distinct from caller then raise exception 'This upload cannot be published' using errcode='42501'; end if;
    asset_scope:=a.scope;
  else
    asset_scope:=p - 'bytes' - 'sha' - 'prior';
    byte_count:=(p->>'bytes')::integer;
    if byte_count is null or byte_count not between 1 and 50000000 or coalesce(p->>'sha','') !~ '^[a-f0-9]{64}$' then
      raise exception 'Invalid GTO file size or digest';
    end if;
  end if;

  library:=asset_scope->>'library';
  preflop_revision:=(asset_scope->>'revision')::integer;
  matchup:=asset_scope->>'matchup';
  select array_agg(value::smallint order by ordinality) into cards from jsonb_array_elements_text(asset_scope->'cards') with ordinality;
  if cardinality(cards) is distinct from 3 or not coalesce(0<=cards[1] and cards[1]<cards[2] and cards[2]<cards[3] and cards[3]<=51,false)
    or coalesce(asset_scope->>'quality','') not in ('verified','exact-unverified','sampled')
    or coalesce(asset_scope->>'solverSha','') !~ '^[a-f0-9]{64}$'
    or not exists(select 1 from public.gto_postflop_matchups m join public.gto_strategy_versions v using(library_key, revision)
      where m.library_key=library and m.revision=preflop_revision and m.matchup_key=matchup
        and m.config_sha256=asset_scope->>'config' and v.source_sha256=asset_scope->>'source'
        and m.pot=(asset_scope->>'pot')::integer and m.effective_stack=(asset_scope->>'stack')::integer
        and m.oop_position=asset_scope->>'oop' and m.ip_position=asset_scope->>'ip') then
    raise exception 'This preflop configuration is not registered for cloud publishing';
  end if;
  select f.* into current_row from public.gto_flop_solutions f
    where f.library_key=library and f.revision=preflop_revision and f.matchup_key=matchup
    and f.card0=cards[1] and f.card1=cards[2] and f.card2=cards[3];
  current_sha:=current_row.strategy_sha256;
  if p_mode='begin' then
    if current_sha=p->>'sha' then return jsonb_build_object('duplicate',true); end if;
    if current_sha is distinct from p->>'prior' then raise exception 'The stored flop changed. Refresh before replacing it.' using errcode='40001'; end if;
    select u.* into a from pokertools_private.gto_asset_uploads u where state='pending' and owner_id=caller
      and scope=asset_scope and sha=p->>'sha' and bytes=byte_count and prior_sha is not distinct from current_sha limit 1;
    if found then
      update pokertools_private.gto_asset_uploads u set created_at=now() where u.path=a.path;
      return jsonb_build_object('path',a.path);
    end if;
    if used_bytes+reserved_bytes+byte_count>500000000 or project_bytes+reserved_bytes+byte_count>1000000000 then
      raise exception 'The GTO library or project Storage allowance would be exceeded';
    end if;
    path:=library||'/'||preflop_revision||'/flops/'||gen_random_uuid()||'.ptf.gz';
    insert into pokertools_private.gto_asset_uploads values(path,caller,asset_scope,p->>'sha',byte_count,current_sha,'pending',now());
    return jsonb_build_object('path',path);
  end if;

  if not exists(select 1 from storage.objects where bucket_id='gto-strategy-files' and name=a.path and metadata->>'size'=a.bytes::text)
    then raise exception 'The complete Storage object has not been uploaded'; end if;
  if current_sha is distinct from a.prior_sha then raise exception 'The stored flop changed. Refresh before replacing it.' using errcode='40001'; end if;
  insert into public.gto_flop_solutions(library_key,revision,matchup_key,card0,card1,card2,format_version,strategy_path,strategy_sha256,asset_bytes,quality,solver_sha256)
  values(library,preflop_revision,matchup,cards[1],cards[2],cards[3],1,a.path,a.sha,a.bytes,asset_scope->>'quality',asset_scope->>'solverSha')
  on conflict(library_key,revision,matchup_key,card0,card1,card2) do update set
    format_version=excluded.format_version, strategy_path=excluded.strategy_path, strategy_sha256=excluded.strategy_sha256,
    asset_bytes=excluded.asset_bytes, quality=excluded.quality, solver_sha256=excluded.solver_sha256,
    action_ev_path=null, action_ev_sha256=null, created_at=now();
  update pokertools_private.gto_asset_uploads u set state='retired' where u.path=current_row.strategy_path;
  update pokertools_private.gto_asset_uploads u set state='published' where u.path=a.path;
  return jsonb_build_object('retired',current_row.strategy_path);
end;
$$;

create function public.gto_asset_command(p_mode text, p jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path = ''
as $$ select pokertools_private.gto_asset_command(p_mode,p); $$;

revoke all on function pokertools_private.gto_member(), pokertools_private.gto_asset_right(text,text,text),
  pokertools_private.gto_asset_command(text,jsonb), public.gto_asset_command(text,jsonb) from public, anon, authenticated;
grant execute on function pokertools_private.gto_asset_right(text,text,text) to authenticated;
grant execute on function pokertools_private.gto_asset_command(text,jsonb), public.gto_asset_command(text,jsonb) to authenticated;
