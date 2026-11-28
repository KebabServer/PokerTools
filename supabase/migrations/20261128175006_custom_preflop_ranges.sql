create table pokertools_private.preflop_presets (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  revision integer not null check (revision > 0),
  metadata jsonb not null,
  configuration_fingerprint text not null check (configuration_fingerprint ~ '^[0-9a-f]{64}$'),
  strategy_fingerprint text not null check (strategy_fingerprint ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  check ((
    jsonb_typeof(metadata) = 'object' and jsonb_typeof(metadata->'name') = 'string'
    and length(btrim(metadata->>'name')) between 1 and 120
    and jsonb_typeof(metadata->'config') = 'object' and metadata#>'{config,players}' = '6'::jsonb
  ) is true)
);
create index preflop_presets_owner_page_idx on pokertools_private.preflop_presets(owner_id, id);

create table pokertools_private.preflop_decisions (
  preset_id uuid not null,
  owner_id uuid not null,
  id uuid not null,
  decision_key text not null check (length(decision_key) > 0),
  label text not null check (length(btrim(label)) between 1 and 160),
  actor text not null check (actor in ('UTG', 'MP', 'CO', 'BTN', 'SB', 'BB')),
  history jsonb,
  legacy jsonb,
  basis text not null check (basis in ('conditional', 'absolute', 'unknown')),
  actions jsonb not null check (jsonb_typeof(actions) = 'array' and jsonb_array_length(actions) > 0),
  primary key (preset_id, id),
  unique (preset_id, id, owner_id),
  foreign key (preset_id, owner_id) references pokertools_private.preflop_presets(id, owner_id) on delete cascade,
  check (history is null or jsonb_typeof(history) = 'array'),
  check (legacy is null or jsonb_typeof(legacy) = 'object')
);
create unique index preflop_decisions_history_idx on pokertools_private.preflop_decisions(preset_id, md5(decision_key));

create table pokertools_private.preflop_vectors (
  preset_id uuid not null,
  decision_id uuid not null,
  owner_id uuid not null,
  vectors jsonb not null check (jsonb_typeof(vectors) = 'array'),
  decision_fingerprint text not null check (decision_fingerprint ~ '^[0-9a-f]{64}$'),
  primary key (preset_id, decision_id),
  foreign key (preset_id, decision_id, owner_id)
    references pokertools_private.preflop_decisions(preset_id, id, owner_id) on delete cascade
);

-- The tables live in the existing unexposed schema. The invoker RPCs also run under RLS.
do $policies$
declare
  relation text;
begin
  foreach relation in array array['preflop_presets', 'preflop_decisions', 'preflop_vectors'] loop
    execute format('alter table pokertools_private.%I enable row level security', relation);
    execute format('revoke all on pokertools_private.%I from public, anon, authenticated', relation);
    execute format('grant select, insert, update, delete on pokertools_private.%I to authenticated', relation);
    execute format($policy$
      create policy "PokerTools members manage their own presets" on pokertools_private.%I
      for all to authenticated
      using (
        owner_id = (select auth.uid())
        and (select not coalesce((auth.jwt()->>'is_anonymous')::boolean, false)
          and exists (select 1 from public.pokertools_members where user_id = (select auth.uid())))
      )
      with check (
        owner_id = (select auth.uid())
        and (select not coalesce((auth.jwt()->>'is_anonymous')::boolean, false)
          and exists (select 1 from public.pokertools_members where user_id = (select auth.uid())))
      )
    $policy$, relation);
  end loop;
end
$policies$;

create function pokertools_private.preflop_fingerprint(payload jsonb)
returns text language sql immutable security invoker set search_path = ''
as $$
  select encode(sha256(convert_to(payload::text, 'UTF8')), 'hex');
$$;

create function pokertools_private.validate_preflop_vectors(strategy jsonb, action_count integer, basis text)
returns void language plpgsql stable security invoker set search_path = ''
as $$
declare
  vector jsonb;
begin
  if jsonb_typeof(strategy) is distinct from 'array' or jsonb_array_length(strategy) <> action_count then
    raise exception 'Each action must have one frequency vector' using errcode = '22023';
  end if;
  for vector in select value from jsonb_array_elements(strategy) loop
    if jsonb_typeof(vector) is distinct from 'array' or jsonb_array_length(vector) <> 1326 then
      raise exception 'Expected 1,326 exact combo frequencies per action' using errcode = '22023';
    end if;
    if vector @? '$[*] ? (@.type() != "number" || @ < 0 || @ > 1)' then
      raise exception 'Frequency values must be numbers between 0 and 1' using errcode = '22023';
    end if;
  end loop;
  if basis <> 'unknown' and exists (
    select 1 from jsonb_array_elements(strategy) as action(vector)
    cross join lateral jsonb_array_elements(action.vector) with ordinality as combo(value, index)
    group by combo.index having sum(combo.value::numeric) > 1.000000001
  ) then
    raise exception 'The action total for a combo exceeds 100%%' using errcode = '22023';
  end if;
end;
$$;

create function public.preflop_preset_list(p_after uuid default null, p_limit integer default 50)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(page) order by page.id), '[]'::jsonb)
  from (select id, revision, metadata, configuration_fingerprint, strategy_fingerprint
    from pokertools_private.preflop_presets
    where p_after is null or id > p_after
    order by id limit coalesce(least(greatest(p_limit, 1), 100), 50)) page;
$$;

create function public.preflop_preset_get(p_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select (to_jsonb(p) - 'owner_id' - 'created_at' - 'updated_at') || jsonb_build_object('decisions', coalesce((
    select jsonb_agg(jsonb_build_object('id', d.id, 'label', d.label, 'actor', d.actor,
      'history', d.history, 'legacy', d.legacy, 'basis', d.basis,
      'actions', d.actions, 'vectors', v.vectors) order by d.decision_key)
    from pokertools_private.preflop_decisions d
    join pokertools_private.preflop_vectors v on v.preset_id = d.preset_id and v.decision_id = d.id
    where d.preset_id = p.id
  ), '[]'::jsonb))
  from pokertools_private.preflop_presets p where p.id = p_id;
$$;

create function public.preflop_preset_write(
  p_id uuid,
  p_expected_revision integer,
  p_metadata jsonb default null,
  p_upserts jsonb default '[]'::jsonb,
  p_remove uuid[] default '{}'::uuid[]
)
returns jsonb language plpgsql volatile security invoker set search_path = ''
as $$
declare
  owner uuid := auth.uid();
  preset pokertools_private.preflop_presets%rowtype;
  decision jsonb;
  node_id uuid;
  node_hash text;
  config_hash text;
begin
  if jsonb_typeof(p_upserts) is distinct from 'array' or p_remove is null then
    raise exception 'Invalid preset patch' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_upserts) as d(value) group by d.value->>'id' having count(*) > 1)
    or exists (select 1 from jsonb_array_elements(p_upserts) as d(value) where (d.value->>'id')::uuid = any(p_remove)) then
    raise exception 'Duplicate or conflicting decision edits' using errcode = '22023';
  end if;

  if p_expected_revision is null then
    config_hash := pokertools_private.preflop_fingerprint(p_metadata->'config');
    insert into pokertools_private.preflop_presets(id, owner_id, revision, metadata, configuration_fingerprint, strategy_fingerprint)
      values (p_id, owner, 1, p_metadata, config_hash, config_hash) returning * into preset;
  else
    update pokertools_private.preflop_presets
      set metadata = coalesce(p_metadata, metadata), revision = revision + 1, updated_at = now()
      where id = p_id and owner_id = owner and revision = p_expected_revision
      returning * into preset;
    if not found then
      raise exception 'The preset changed or is unavailable. Reopen it before saving.' using errcode = '40001';
    end if;
    config_hash := pokertools_private.preflop_fingerprint(preset.metadata->'config');
  end if;

  delete from pokertools_private.preflop_decisions where preset_id = p_id and id = any(p_remove);
  for decision in select value from jsonb_array_elements(p_upserts) loop
    node_id := (decision->>'id')::uuid;
    if jsonb_typeof(decision->'actions') is distinct from 'array' then
      raise exception 'A decision needs an action list' using errcode = '22023';
    end if;
    perform pokertools_private.validate_preflop_vectors(decision->'vectors', jsonb_array_length(decision->'actions'), decision->>'basis');
    insert into pokertools_private.preflop_decisions as d
      (preset_id, owner_id, id, decision_key, label, actor, history, legacy, basis, actions)
    values (p_id, owner, node_id, decision->>'key', decision->>'label', decision->>'actor',
      nullif(decision->'history', 'null'::jsonb), nullif(decision->'legacy', 'null'::jsonb), decision->>'basis', decision->'actions')
    on conflict (preset_id, id) do update set decision_key = excluded.decision_key,
      label = excluded.label, actor = excluded.actor, history = excluded.history,
      legacy = excluded.legacy, basis = excluded.basis, actions = excluded.actions;
    node_hash := pokertools_private.preflop_fingerprint(decision - 'id' - 'label');
    insert into pokertools_private.preflop_vectors(preset_id, owner_id, decision_id, vectors, decision_fingerprint)
      values (p_id, owner, node_id, decision->'vectors', node_hash)
      on conflict (preset_id, decision_id) do update set
        vectors = excluded.vectors, decision_fingerprint = excluded.decision_fingerprint;
  end loop;

  update pokertools_private.preflop_presets
    set configuration_fingerprint = config_hash,
      strategy_fingerprint = pokertools_private.preflop_fingerprint(jsonb_build_object(
        'configuration', config_hash, 'combo_order', 'cdhs-low-major-v1', 'decisions', coalesce((
          select jsonb_agg(v.decision_fingerprint order by d.decision_key)
          from pokertools_private.preflop_decisions d join pokertools_private.preflop_vectors v
            on v.preset_id = d.preset_id and v.decision_id = d.id where d.preset_id = p_id
        ), '[]'::jsonb)))
    where id = p_id and owner_id = owner returning * into preset;
  return to_jsonb(preset) - 'owner_id' - 'created_at' - 'updated_at';
end;
$$;

create function public.preflop_preset_delete(p_id uuid, p_expected_revision integer)
returns boolean language plpgsql volatile security invoker set search_path = ''
as $$
begin
  delete from pokertools_private.preflop_presets where id = p_id and revision = p_expected_revision;
  return found;
end;
$$;

revoke all on function pokertools_private.preflop_fingerprint(jsonb),
  pokertools_private.validate_preflop_vectors(jsonb, integer, text),
  public.preflop_preset_list(uuid, integer), public.preflop_preset_get(uuid),
  public.preflop_preset_write(uuid, integer, jsonb, jsonb, uuid[]), public.preflop_preset_delete(uuid, integer)
  from public, anon, authenticated;
grant execute on function pokertools_private.preflop_fingerprint(jsonb),
  pokertools_private.validate_preflop_vectors(jsonb, integer, text),
  public.preflop_preset_list(uuid, integer), public.preflop_preset_get(uuid),
  public.preflop_preset_write(uuid, integer, jsonb, jsonb, uuid[]), public.preflop_preset_delete(uuid, integer)
  to authenticated;
