-- =============================================================================
-- 0025_slot_owner_role.sql
-- generate_visit_slots gravava todo horário como promotor (default da coluna).
-- Slots de professor sumiam da agenda do candidato. A função passa a usar o
-- papel do perfil, e os horários já materializados são corrigidos.
-- =============================================================================

create or replace function public.generate_visit_slots(
  p_tenant_id uuid,
  p_from      date,
  p_to        date,
  p_owner_id  uuid default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tz        text;
  v_rule      public.availability_rules%rowtype;
  v_role      public.participant_role;
  v_day       date;
  v_start     timestamptz;
  v_end       timestamptz;
  v_slot_end  timestamptz;
  v_inserted  integer := 0;
begin
  select timezone into v_tz from public.tenants where id = p_tenant_id;
  if v_tz is null then
    raise exception 'TENANT_NOT_FOUND' using errcode = 'P0002';
  end if;

  for v_rule in
    select * from public.availability_rules
    where tenant_id = p_tenant_id
      and is_active
      and (p_owner_id is null or owner_id = p_owner_id)
  loop
    select case when p.role::text = 'professor'
      then 'professor'::public.participant_role
      else 'promotor'::public.participant_role
    end
    into v_role
    from public.profiles p
    where p.id = v_rule.owner_id;
    v_role := coalesce(v_role, 'promotor');

    v_day := p_from;
    while v_day <= p_to loop
      if extract(dow from v_day)::int = v_rule.weekday
         and (v_rule.valid_from is null or v_day >= v_rule.valid_from)
         and (v_rule.valid_until is null or v_day <= v_rule.valid_until)
      then
        v_start := (v_day + v_rule.start_time) at time zone v_tz;
        v_end   := (v_day + v_rule.end_time) at time zone v_tz;

        while v_start + make_interval(mins => v_rule.slot_duration_minutes) <= v_end loop
          v_slot_end := v_start + make_interval(mins => v_rule.slot_duration_minutes);

          if not exists (
            select 1 from public.availability_exceptions e
            where e.owner_id = v_rule.owner_id
              and e.kind in ('block', 'last_minute')
              and e.period && tstzrange(v_start, v_slot_end, '[)')
          ) then
            begin
              insert into public.visit_slots (
                tenant_id, campus_id, owner_id, owner_role, starts_at, ends_at, capacity, generated_from_rule
              )
              values (
                v_rule.tenant_id, v_rule.campus_id, v_rule.owner_id, v_role, v_start, v_slot_end,
                v_rule.capacity, v_rule.id
              );
              v_inserted := v_inserted + 1;
            exception
              when unique_violation or exclusion_violation then
                null;
            end;
          end if;

          v_start := v_slot_end;
        end loop;
      end if;
      v_day := v_day + 1;
    end loop;
  end loop;

  return v_inserted;
end;
$$;

update public.visit_slots s
set owner_role = 'professor'
from public.profiles p
where p.id = s.owner_id
  and p.role::text = 'professor'
  and s.owner_role is distinct from 'professor';
