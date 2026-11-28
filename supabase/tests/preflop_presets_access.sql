begin;
select '1..1';

insert into auth.users (id) values
  ('ad000000-0000-0000-0000-000000000001'),
  ('ad000000-0000-0000-0000-000000000002'),
  ('ad000000-0000-0000-0000-000000000003');
insert into public.pokertools_members (user_id) values
  ('ad000000-0000-0000-0000-000000000001'), ('ad000000-0000-0000-0000-000000000002');

do $test$
declare
  preset_id uuid := 'ad000000-0000-0000-0001-000000000001';
  metadata jsonb := '{"name":"Private fixture","description":"","source":"","config":{"players":6,"stackBb":100}}';
  row jsonb;
  original jsonb;
  changed jsonb;
  vector jsonb := (select jsonb_agg(case when i = 1326 then 0.625 else 0 end order by i) from generate_series(1,1326) i);
  node jsonb;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-000000000001', true);
  perform set_config('request.jwt.claims', '{"sub":"ad000000-0000-0000-0000-000000000001","is_anonymous":false}', true);
  node := jsonb_build_object('id','ad000000-0000-0000-0002-000000000001','key','preflop:UTG','actor','UTG','label','RFI',
    'history','[]'::jsonb,'basis','conditional','actions','[{"move":{"kind":"raise","toBb":2.5},"label":"Raise"}]'::jsonb,
    'vectors',jsonb_build_array(vector));
  original := public.preflop_preset_write(preset_id, null, metadata, jsonb_build_array(node));
  if original->>'revision' <> '1' or jsonb_array_length(public.preflop_preset_list()) <> 1
    or jsonb_array_length(public.preflop_preset_list(preset_id)) <> 0
    or public.preflop_preset_get(preset_id)#>'{decisions,0,vectors,0}' is distinct from vector then
    raise exception 'The initial read should return the exact vector and revision';
  end if;

  changed := public.preflop_preset_write(preset_id, 1, jsonb_set(metadata, '{name}', '"Renamed"'));
  if changed->>'revision' <> '2' or changed->>'configuration_fingerprint' <> original->>'configuration_fingerprint'
    or changed->>'strategy_fingerprint' <> original->>'strategy_fingerprint' then
    raise exception 'Renaming should retain both fingerprints';
  end if;

  row := public.preflop_preset_write(preset_id, 2, null,
    jsonb_build_array(jsonb_set(node, '{vectors,0,0}', '0.4')));
  if row->>'revision' <> '3' or row->>'configuration_fingerprint' <> original->>'configuration_fingerprint'
    or row->>'strategy_fingerprint' = original->>'strategy_fingerprint' then
    raise exception 'Editing a weight should change only the strategy fingerprint';
  end if;
  changed := public.preflop_preset_write(preset_id, 3, jsonb_set(metadata, '{config,stackBb}', '200'));
  if changed->>'revision' <> '4' or changed->>'configuration_fingerprint' = row->>'configuration_fingerprint'
    or changed->>'strategy_fingerprint' = row->>'strategy_fingerprint' then
    raise exception 'Editing the game configuration should invalidate the strategy identity';
  end if;

  begin
    perform public.preflop_preset_write(preset_id, 1, metadata);
    raise exception 'A stale update should be denied';
  exception when serialization_failure then null;
  end;
  begin
    perform public.preflop_preset_write(preset_id, 4, null, jsonb_build_array(jsonb_set(node, '{vectors}', '[[0.5]]')));
    raise exception 'A truncated vector should be rejected';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.preflop_preset_write(preset_id, 4, null, jsonb_build_array(jsonb_set(node, '{vectors,0,0}', '"0.4"')));
    raise exception 'A nonnumeric frequency should be rejected';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.preflop_preset_write(preset_id, 4, null, jsonb_build_array(
      node || jsonb_build_object('vectors', jsonb_build_array(vector, vector),
        'actions', '[{"move":{"kind":"raise","toBb":2.5},"label":"Raise"},{"move":{"kind":"fold"},"label":"Fold"}]'::jsonb)));
    raise exception 'A combo whose probabilities exceed 100%% should be rejected';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.preflop_preset_write(preset_id, 4, null,
      jsonb_build_array(jsonb_set(node, '{id}', '"ad000000-0000-0000-0002-000000000002"')));
    raise exception 'A duplicate history should be rejected';
  exception when unique_violation then null;
  end;
  if public.preflop_preset_get(preset_id)->>'revision' <> '4' or
    public.preflop_preset_get(preset_id)#>'{decisions,0,vectors,0,0}' <> '0.4'::jsonb then
    raise exception 'Invalid writes should roll back both revision and decisions';
  end if;

  perform set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-000000000002', true);
  perform set_config('request.jwt.claims', '{"sub":"ad000000-0000-0000-0000-000000000002","is_anonymous":false}', true);
  if public.preflop_preset_get(preset_id) is not null or jsonb_array_length(public.preflop_preset_list()) <> 0
    or exists (select 1 from pokertools_private.preflop_vectors) or public.preflop_preset_delete(preset_id, 4) then
    raise exception 'Another member must not read or delete a preset';
  end if;
  begin
    perform public.preflop_preset_write(preset_id, 4, metadata);
    raise exception 'Another member must not edit a preset';
  exception when serialization_failure then null;
  end;

  perform set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-000000000003', true);
  perform set_config('request.jwt.claims', '{"sub":"ad000000-0000-0000-0000-000000000003","is_anonymous":false}', true);
  begin
    perform public.preflop_preset_write('ad000000-0000-0000-0001-000000000003', null, metadata);
    raise exception 'Nonmembers must not create presets';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', 'ad000000-0000-0000-0000-000000000001', true);
  perform set_config('request.jwt.claims', '{"sub":"ad000000-0000-0000-0000-000000000001","is_anonymous":true}', true);
  if public.preflop_preset_get(preset_id) is not null or jsonb_array_length(public.preflop_preset_list()) <> 0 then
    raise exception 'An anonymous session must not read even with a membership ID';
  end if;
  perform set_config('request.jwt.claims', '{"sub":"ad000000-0000-0000-0000-000000000001","is_anonymous":false}', true);
  if public.preflop_preset_delete(preset_id, 1) then
    raise exception 'A stale delete should be refused';
  end if;
  if not public.preflop_preset_delete(preset_id, 4) then
    raise exception 'The owner should be able to delete the expected revision';
  end if;
  if exists (select 1 from pokertools_private.preflop_decisions)
    or exists (select 1 from pokertools_private.preflop_vectors) then
    raise exception 'Deleting the expected revision should cascade to metadata and vectors';
  end if;
  if has_function_privilege('anon', 'public.preflop_preset_list(uuid, integer)', 'execute') then
    raise exception 'The anonymous role must not have RPC access';
  end if;
  reset role;
end
$test$;

select 'ok 1 - preflop preset ownership, vector validation, and revision checks';
rollback;
