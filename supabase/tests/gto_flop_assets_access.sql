begin;
select '1..1';

insert into auth.users (id) values
  ('a2000000-0000-0000-0000-000000000001'),
  ('a2000000-0000-0000-0000-000000000002'),
  ('a2000000-0000-0000-0000-000000000003');
insert into public.pokertools_members (user_id) values
  ('a2000000-0000-0000-0000-000000000001'),
  ('a2000000-0000-0000-0000-000000000002');
insert into pokertools_private.gto_publishers values ('a2000000-0000-0000-0000-000000000001');

grant usage on schema storage to authenticated, anon;
grant select, insert, update, delete on storage.objects to authenticated, anon;
create policy "GTO archive fixture broad access" on storage.objects for all to authenticated, anon using (true) with check (true);

do $test$
declare
  payload jsonb;
  first_path text;
  second_path text;
  pilot constant text := 'preflop/UTG-fold/MP-fold/CO-fold/BTN-raise-250/SB-fold/BB-call';
  publisher constant text := 'a2000000-0000-0000-0000-000000000001';
  member constant text := 'a2000000-0000-0000-0000-000000000002';
  nonmember constant text := 'a2000000-0000-0000-0000-000000000003';
begin
  select jsonb_build_object('library', m.library_key, 'revision', m.revision, 'matchup', m.matchup_key,
    'config', m.config_sha256, 'source', v.source_sha256, 'oop', m.oop_position, 'ip', m.ip_position,
    'pot', m.pot, 'stack', m.effective_stack, 'cards', jsonb_build_array(4,28,51), 'bytes', 64,
    'sha', repeat('a',64), 'solverSha', repeat('b',64), 'quality', 'verified') into payload
  from public.gto_postflop_matchups m join public.gto_strategy_versions v using (library_key, revision)
  where m.matchup_key=pilot;
  if payload is null then raise exception 'Missing verified pilot scope'; end if;

  set local role authenticated;
  perform set_config('request.jwt.claims', '{"is_anonymous":false}', true);
  perform set_config('request.jwt.claim.sub', nonmember, true);
  begin
    perform public.gto_asset_command('status');
    raise exception 'Nonmember read Storage accounting';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', member, true);
  if (public.gto_asset_command('status')->>'publisher')::boolean then raise exception 'Member received publisher rights'; end if;
  begin
    perform public.gto_asset_command('begin', payload);
    raise exception 'Member reserved a cloud upload';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', publisher, true);
  begin
    insert into storage.objects(bucket_id,name,metadata) values ('gto-strategy-files','unreserved.gz','{"size":64}');
    raise exception 'Publisher skipped the reservation';
  exception when insufficient_privilege then null;
  end;
  first_path := public.gto_asset_command('begin', payload)->>'path';
  if public.gto_asset_command('begin', payload)->>'path' is distinct from first_path then
    raise exception 'Retry created a second reservation'; end if;
  begin
    perform public.gto_asset_command('finish', jsonb_build_object('path',first_path));
    raise exception 'Missing object published';
  exception when others then
    if sqlerrm <> 'The complete Storage object has not been uploaded' then raise; end if;
  end;
  begin
    insert into storage.objects(bucket_id,name,metadata) values ('gto-strategy-files',first_path,'{"size":63}');
    raise exception 'A mismatched upload size was accepted';
  exception when insufficient_privilege then null;
  end;
  insert into storage.objects(bucket_id,name,metadata) values ('gto-strategy-files',first_path,'{"size":64}');
  if not exists(select 1 from storage.objects where name=first_path) then raise exception 'Publisher could not verify their upload'; end if;
  perform set_config('request.jwt.claim.sub', member, true);
  if exists(select 1 from storage.objects where name=first_path) then raise exception 'Member saw unfinished upload'; end if;
  perform set_config('request.jwt.claim.sub', publisher, true);
  perform public.gto_asset_command('finish', jsonb_build_object('path',first_path));
  if not (public.gto_asset_command('begin', payload)->>'duplicate')::boolean then raise exception 'Duplicate was reserved'; end if;
  perform set_config('request.jwt.claim.sub', member, true);
  if not exists(select 1 from storage.objects where name=first_path) then raise exception 'Member could not download published file'; end if;

  perform set_config('request.jwt.claim.sub', publisher, true);
  payload := payload || jsonb_build_object('sha',repeat('c',64));
  begin
    perform public.gto_asset_command('begin', payload);
    raise exception 'Overwrote without expected version';
  exception when serialization_failure then null;
  end;
  second_path := public.gto_asset_command('begin',payload || jsonb_build_object('prior',repeat('a',64)))->>'path';
  insert into storage.objects(bucket_id,name,metadata) values ('gto-strategy-files',second_path,'{"size":64}');
  delete from storage.objects where name=first_path;
  if found then raise exception 'Publisher deleted an active file'; end if;
  if public.gto_asset_command('finish',jsonb_build_object('path',second_path))->>'retired' is distinct from first_path
    then raise exception 'Replacement did not retire the old version'; end if;
  delete from storage.objects where name=first_path;
  if not found then raise exception 'A retired file could not be cleaned'; end if;
  perform public.gto_asset_command('forget',jsonb_build_object('path',first_path));
  if (public.gto_asset_command('status')->>'used')::integer <> 64 then raise exception 'Incorrect usage after cleanup'; end if;

  reset role;
  set local role anon;
  perform set_config('request.jwt.claim.sub', '', true);
  if exists(select 1 from storage.objects where name=second_path) then raise exception 'Anonymous file read'; end if;
  begin
    perform public.gto_asset_command('status');
    raise exception 'Anonymous catalog RPC access';
  exception when insufficient_privilege then null;
  end;
  reset role;
end
$test$;

select 'ok 1 - GTO assets reserve, verify, publish, replace and clean up privately';
rollback;
