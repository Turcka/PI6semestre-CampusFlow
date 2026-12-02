-- =============================================================================
-- 0023_profile_match.sql
-- Match por perfil do chatbot: estilo de aprendizagem, pesos por audiência
-- e ranking de professor (não mais o primeiro nome com slot).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Perfil do professor e interesses (mesmo vocabulário do promotor)
-- -----------------------------------------------------------------------------
alter table public.professor_profiles
  add column if not exists traits jsonb not null default '{}'::jsonb,
  add column if not exists preferred_focus public.visit_focus[] not null default '{}',
  add column if not exists accepts_auto_match boolean not null default true,
  add column if not exists onboarding_completed_at timestamptz,
  add column if not exists onboarding_session_id uuid references public.chatbot_sessions(id) on delete set null;

comment on column public.professor_profiles.onboarding_completed_at is
  'Preenchido por build_professor_profile. Sem esta data o professor fica fora do match automático.';

create table if not exists public.professor_interests (
  professor_id  uuid not null references public.professor_profiles(profile_id) on delete cascade,
  category_id   uuid not null references public.interest_categories(id) on delete cascade,
  level         integer not null default 3 check (level between 1 and 5),
  primary key (professor_id, category_id)
);

-- -----------------------------------------------------------------------------
-- Pesos por audiência + critério de estilo de aprendizagem
-- -----------------------------------------------------------------------------
alter table public.match_weights drop constraint if exists match_weights_tenant_criterion_unique;
alter table public.match_weights drop constraint if exists match_weights_criterion_check;

alter table public.match_weights
  add column if not exists audience text not null default 'promotor';

alter table public.match_weights drop constraint if exists match_weights_audience_check;
alter table public.match_weights
  add constraint match_weights_audience_check check (audience in ('promotor', 'professor'));

alter table public.match_weights drop constraint if exists match_weights_criterion_check;
alter table public.match_weights
  add constraint match_weights_criterion_check check (criterion in (
    'course_affinity', 'interest_overlap', 'behavioral_similarity',
    'focus_alignment', 'service_experience', 'workload_balance', 'rating',
    'learning_style'
  ));

alter table public.match_weights drop constraint if exists match_weights_tenant_criterion_audience_unique;
alter table public.match_weights
  add constraint match_weights_tenant_criterion_audience_unique unique (tenant_id, criterion, audience);

create table if not exists public.match_settings (
  tenant_id          uuid not null references public.tenants(id) on delete cascade,
  audience           text not null check (audience in ('promotor', 'professor')),
  min_compatibility  numeric(4,3) not null default 0.50 check (min_compatibility >= 0 and min_compatibility <= 1),
  primary key (tenant_id, audience)
);

insert into public.match_settings (tenant_id, audience, min_compatibility)
select id, 'promotor', 0.50 from public.tenants
union all
select id, 'professor', 0.50 from public.tenants
on conflict (tenant_id, audience) do nothing;

insert into public.match_weights (tenant_id, criterion, weight, kind, min_score, is_active, audience)
select t.id, v.criterion, v.weight, v.kind::public.match_criterion_kind, v.min_score, true, 'promotor'
from public.tenants t
cross join (values
  ('learning_style', 20::numeric, 'complementary', null::numeric)
) as v(criterion, weight, kind, min_score)
on conflict (tenant_id, criterion, audience) do nothing;

update public.match_weights
set weight = 10
where audience = 'promotor'
  and criterion = 'behavioral_similarity'
  and weight = 20;

insert into public.match_weights (tenant_id, criterion, weight, kind, min_score, is_active, audience)
select t.id, v.criterion, v.weight, v.kind::public.match_criterion_kind, v.min_score, true, 'professor'
from public.tenants t
cross join (values
  ('learning_style',    30::numeric, 'complementary', null::numeric),
  ('interest_overlap',  25::numeric, 'complementary', null::numeric),
  ('course_affinity',   20::numeric, 'mandatory',     0.50::numeric),
  ('focus_alignment',   15::numeric, 'complementary', null::numeric),
  ('workload_balance',  10::numeric, 'tiebreaker',    null::numeric)
) as v(criterion, weight, kind, min_score)
on conflict (tenant_id, criterion, audience) do nothing;

-- -----------------------------------------------------------------------------
-- Resultados do ranking de professor, ligados à mesma match_run
-- -----------------------------------------------------------------------------
create table if not exists public.professor_match_results (
  id                    uuid primary key default gen_random_uuid(),
  run_id                uuid not null references public.match_runs(id) on delete cascade,
  professor_id          uuid not null references public.profiles(id) on delete cascade,
  score                 numeric(5,4) not null check (score >= 0 and score <= 1),
  rank                  integer not null,
  breakdown             jsonb not null default '{}'::jsonb,
  justification         text,
  is_eligible           boolean not null default true,
  ineligibility_reason  text,
  is_selected           boolean not null default false,
  reserve_position      integer,
  constraint professor_match_results_run_professor_unique unique (run_id, professor_id)
);

create index if not exists professor_match_results_run_rank_idx
  on public.professor_match_results (run_id, rank);

-- -----------------------------------------------------------------------------
-- Scoring compartilhado
-- -----------------------------------------------------------------------------
create or replace function public._match_behavioral_similarity(p_candidate_traits jsonb, p_promoter_traits jsonb)
returns numeric
language plpgsql
stable
as $$
declare
  v_key text;
  v_sum numeric := 0;
  v_n   integer := 0;
  v_a   numeric;
  v_b   numeric;
begin
  p_candidate_traits := coalesce(p_candidate_traits, '{}'::jsonb);
  p_promoter_traits := coalesce(p_promoter_traits, '{}'::jsonb);

  if p_candidate_traits = '{}'::jsonb and p_promoter_traits = '{}'::jsonb then
    return 0.5;
  end if;

  -- Chave que só um lado preencheu não entra: perfil incompleto fica neutro.
  for v_key in
    select key from (
      select jsonb_object_keys(p_candidate_traits) as key
      intersect
      select jsonb_object_keys(p_promoter_traits)
    ) shared
  loop
    v_a := (p_candidate_traits ->> v_key)::numeric;
    v_b := (p_promoter_traits ->> v_key)::numeric;
    v_sum := v_sum + (1 - abs(v_a - v_b));
    v_n := v_n + 1;
  end loop;

  if v_n = 0 then
    return 0.5;
  end if;
  return v_sum / v_n;
end;
$$;

create or replace function public._match_learning_style(p_candidate jsonb, p_staff jsonb)
returns numeric
language plpgsql
stable
as $$
declare
  v_keys text[] := array['aprendizagem_pratica', 'aprendizagem_teorica'];
  v_key text;
  v_sum numeric := 0;
  v_n integer := 0;
  v_has_candidate boolean := false;
begin
  p_candidate := coalesce(p_candidate, '{}'::jsonb);
  p_staff := coalesce(p_staff, '{}'::jsonb);

  foreach v_key in array v_keys loop
    if p_candidate ? v_key then
      v_has_candidate := true;
      if p_staff ? v_key then
        v_sum := v_sum + (1 - abs((p_candidate ->> v_key)::numeric - (p_staff ->> v_key)::numeric));
        v_n := v_n + 1;
      end if;
    end if;
  end loop;

  if not v_has_candidate or v_n = 0 then
    return 0.5;
  end if;
  return v_sum / v_n;
end;
$$;

create or replace function public._match_professor_course_affinity(p_professor_id uuid, p_course_id uuid)
returns numeric
language sql
stable
as $$
  select case
    when p_course_id is null then 0.5
    else coalesce((
      select least(1::numeric, (case when pc.is_primary then 5 else 3 end) / 5.0)
      from public.professor_courses pc
      where pc.professor_id = p_professor_id and pc.course_id = p_course_id
    ), 0)
  end;
$$;

create or replace function public._match_professor_interest_overlap(p_candidate_id uuid, p_professor_id uuid)
returns numeric
language sql
stable
as $$
  with cand as (
    select category_id, score from public.candidate_interests where candidate_id = p_candidate_id
  ),
  prof as (
    select category_id, level / 5.0 as score from public.professor_interests where professor_id = p_professor_id
  ),
  joined as (
    select c.score as cs, p.score as ps
    from cand c join prof p on p.category_id = c.category_id
  )
  select case
    when (select count(*) from cand) = 0 and (select count(*) from prof) = 0 then 0.5
    when (select count(*) from cand) = 0 or (select count(*) from prof) = 0 then 0
    else coalesce(
      (select sum(least(cs, ps)) from joined)
      / nullif((select count(*) from cand)::numeric, 0),
      0
    )
  end;
$$;

create or replace function public._match_weighted_score(
  p_tenant_id uuid,
  p_audience text,
  p_raws jsonb,
  p_min_override numeric default null
)
returns jsonb
language plpgsql
stable
as $$
declare
  v_weights record;
  v_raw numeric;
  v_breakdown jsonb := '{}'::jsonb;
  v_weighted_sum numeric := 0;
  v_weight_sum numeric := 0;
  v_eligible boolean := true;
  v_reason text := null;
  v_score numeric;
  v_min numeric;
begin
  for v_weights in
    select * from public.match_weights
    where tenant_id = p_tenant_id
      and audience = p_audience
      and is_active
      and kind <> 'tiebreaker'
    order by criterion
  loop
    if p_raws ->> v_weights.criterion is null then
      continue;
    end if;
    v_raw := (p_raws ->> v_weights.criterion)::numeric;

    if v_weights.kind = 'mandatory'
       and v_weights.min_score is not null
       and v_raw < v_weights.min_score then
      v_eligible := false;
      v_reason := 'Critério obrigatório abaixo do mínimo: ' || v_weights.criterion;
    end if;

    v_breakdown := jsonb_set(
      v_breakdown,
      array[v_weights.criterion],
      jsonb_build_object('raw', v_raw, 'weight', v_weights.weight, 'weighted', v_raw * v_weights.weight)
    );
    v_weighted_sum := v_weighted_sum + (v_raw * v_weights.weight);
    v_weight_sum := v_weight_sum + v_weights.weight;
  end loop;

  v_score := case when v_weight_sum = 0 then 0 else v_weighted_sum / v_weight_sum end;

  select ms.min_compatibility into v_min
  from public.match_settings ms
  where ms.tenant_id = p_tenant_id and ms.audience = p_audience;
  v_min := coalesce(p_min_override, v_min, 0.50);

  if v_eligible and v_score < v_min then
    v_eligible := false;
    v_reason := 'Compatibilidade abaixo do mínimo (' || round(v_min * 100)::text || '%)';
  end if;

  return jsonb_build_object(
    'score', v_score,
    'breakdown', v_breakdown,
    'eligible', v_eligible,
    'reason', v_reason
  );
end;
$$;

create or replace function public._match_build_justification(
  p_score numeric,
  p_breakdown jsonb,
  p_shared_interests text[]
)
returns text
language plpgsql
immutable
as $$
declare
  v_parts text[] := '{}';
begin
  if coalesce((p_breakdown -> 'course_affinity' ->> 'raw')::numeric, 0) >= 0.6 then
    v_parts := array_append(v_parts, 'curso compatível');
  end if;
  if coalesce((p_breakdown -> 'learning_style' ->> 'raw')::numeric, 0) >= 0.75 then
    v_parts := array_append(v_parts, 'estilo de aprendizagem alinhado');
  end if;
  if p_shared_interests is not null and array_length(p_shared_interests, 1) > 0 then
    v_parts := array_append(
      v_parts,
      array_length(p_shared_interests, 1)::text || ' interesses em comum (' || array_to_string(p_shared_interests, ', ') || ')'
    );
  end if;
  if coalesce((p_breakdown -> 'focus_alignment' ->> 'raw')::numeric, 0) >= 0.8 then
    v_parts := array_append(v_parts, 'foco alinhado');
  end if;
  return round(p_score * 100)::text || '% - ' || coalesce(nullif(array_to_string(v_parts, ', '), ''), 'compatibilidade geral');
end;
$$;

create or replace function public._match_focus_alignment(
  p_candidate_focus public.visit_focus,
  p_staff_focus public.visit_focus[]
)
returns numeric
language sql
immutable
as $$
  select case
    when p_candidate_focus is null or coalesce(cardinality(p_staff_focus), 0) = 0 then 0.5
    when p_candidate_focus = any (p_staff_focus) then 1
    else 0.2
  end;
$$;

-- -----------------------------------------------------------------------------
-- Rankings (sem gravar visita nem match_run)
-- -----------------------------------------------------------------------------
create or replace function public._rank_promoters(
  p_candidate_id uuid,
  p_window tstzrange,
  p_exclude uuid[] default '{}',
  p_min_compatibility numeric default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_candidate public.candidates%rowtype;
  v_promoter record;
  v_raws jsonb;
  v_scored jsonb;
  v_results jsonb := '[]'::jsonb;
  v_shared text[];
  v_tz text;
  v_day date;
  v_workload numeric;
  v_visits_day integer;
begin
  select * into v_candidate from public.candidates where id = p_candidate_id;
  if not found then
    raise exception 'CANDIDATE_NOT_FOUND' using errcode = 'P0002';
  end if;

  select coalesce(t.timezone, 'America/Sao_Paulo') into v_tz
  from public.tenants t where t.id = v_candidate.tenant_id;
  v_day := (lower(p_window) at time zone v_tz)::date;

  for v_promoter in
    select
      p.id as promoter_id, pp.traits, pp.preferred_focus,
      pp.experience_level, pp.max_visits_per_day, pp.rating_avg
    from public.profiles p
    join public.promoter_profiles pp on pp.profile_id = p.id
    where p.tenant_id = v_candidate.tenant_id
      and p.role = 'promotor'
      and p.is_active
      and not p.is_banned
      and pp.accepts_auto_match
      and public.promoter_is_eligible(p.id)
      and not (p.id = any (p_exclude))
      and exists (
        select 1 from public.visit_slots s
        where s.owner_id = p.id
          and s.is_open
          and s.booked_count < s.capacity
          and s.starts_at = lower(p_window)
          and s.ends_at = upper(p_window)
          and (v_candidate.campus_id is null or s.campus_id = v_candidate.campus_id)
      )
      and not exists (
        select 1 from public.visits v
        where v.promoter_id = p.id
          and v.status in ('agendada', 'aguardando_promotor', 'aguardando_professor', 'confirmada', 'em_atendimento')
          and v.period && p_window
      )
      and (
        select count(*) from public.visits v
        where v.promoter_id = p.id
          and v.status in ('agendada', 'aguardando_promotor', 'aguardando_professor', 'confirmada', 'em_atendimento')
          and (lower(v.period) at time zone v_tz)::date = v_day
      ) < pp.max_visits_per_day
      and (
        v_candidate.course_id is null
        or exists (
          select 1 from public.promoter_courses pc
          where pc.promoter_id = p.id and pc.course_id = v_candidate.course_id
        )
      )
  loop
    select count(*) into v_visits_day
    from public.visits v
    where v.promoter_id = v_promoter.promoter_id
      and v.status in ('agendada', 'aguardando_promotor', 'aguardando_professor', 'confirmada', 'em_atendimento')
      and (lower(v.period) at time zone v_tz)::date = v_day;

    v_workload := greatest(0::numeric, 1 - (v_visits_day::numeric / nullif(v_promoter.max_visits_per_day, 0)));

    v_raws := jsonb_build_object(
      'course_affinity', public._match_course_affinity(v_promoter.promoter_id, v_candidate.course_id),
      'interest_overlap', public._match_interest_overlap(p_candidate_id, v_promoter.promoter_id),
      'behavioral_similarity', public._match_behavioral_similarity(v_candidate.behavioral_profile, v_promoter.traits),
      'focus_alignment', public._match_focus_alignment(v_candidate.preferred_focus, v_promoter.preferred_focus),
      'service_experience', v_promoter.experience_level / 5.0,
      'workload_balance', coalesce(v_workload, 0.5),
      'learning_style', public._match_learning_style(v_candidate.behavioral_profile, v_promoter.traits)
    );
    if v_promoter.rating_avg is not null then
      v_raws := v_raws || jsonb_build_object('rating', least(1::numeric, v_promoter.rating_avg / 5.0));
    end if;

    v_scored := public._match_weighted_score(v_candidate.tenant_id, 'promotor', v_raws, p_min_compatibility);

    select array_agg(ic.slug) into v_shared
    from public.candidate_interests ci
    join public.promoter_interests pi
      on pi.category_id = ci.category_id and pi.promoter_id = v_promoter.promoter_id
    join public.interest_categories ic on ic.id = ci.category_id
    where ci.candidate_id = p_candidate_id;

    v_results := v_results || jsonb_build_array(jsonb_build_object(
      'promoter_id', v_promoter.promoter_id,
      'score', v_scored -> 'score',
      'breakdown', v_scored -> 'breakdown',
      'is_eligible', v_scored -> 'eligible',
      'ineligibility_reason', v_scored -> 'reason',
      'justification', public._match_build_justification((v_scored ->> 'score')::numeric, v_scored -> 'breakdown', v_shared),
      'workload', v_workload,
      'experience', v_promoter.experience_level
    ));
  end loop;

  return v_results;
end;
$$;

create or replace function public._rank_professors(
  p_candidate_id uuid,
  p_window tstzrange,
  p_exclude uuid[] default '{}',
  p_min_compatibility numeric default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_candidate public.candidates%rowtype;
  v_professor record;
  v_raws jsonb;
  v_scored jsonb;
  v_results jsonb := '[]'::jsonb;
  v_shared text[];
  v_tz text;
  v_day date;
  v_workload numeric;
  v_visits_day integer;
  v_max_day integer := 4;
  v_score numeric;
  v_sort numeric;
begin
  select * into v_candidate from public.candidates where id = p_candidate_id;
  if not found then
    raise exception 'CANDIDATE_NOT_FOUND' using errcode = 'P0002';
  end if;

  select coalesce(t.timezone, 'America/Sao_Paulo') into v_tz
  from public.tenants t where t.id = v_candidate.tenant_id;
  v_day := (lower(p_window) at time zone v_tz)::date;

  for v_professor in
    select p.id as professor_id, pp.traits, pp.preferred_focus, pp.is_substitute
    from public.profiles p
    join public.professor_profiles pp on pp.profile_id = p.id
    where p.tenant_id = v_candidate.tenant_id
      and p.role = 'professor'
      and p.is_active
      and not p.is_banned
      and pp.accepts_visits
      and pp.accepts_auto_match
      and pp.onboarding_completed_at is not null
      and not (p.id = any (p_exclude))
      and exists (
        select 1 from public.visit_slots s
        where s.owner_id = p.id
          and s.is_open
          and s.booked_count < s.capacity
          and s.starts_at = lower(p_window)
          and s.ends_at = upper(p_window)
          and (v_candidate.campus_id is null or s.campus_id = v_candidate.campus_id)
      )
      and not exists (
        select 1 from public.visits v
        where v.professor_id = p.id
          and v.status in ('agendada', 'aguardando_promotor', 'aguardando_professor', 'confirmada', 'em_atendimento')
          and v.period && p_window
      )
      and (
        v_candidate.course_id is null
        or exists (
          select 1 from public.professor_courses pc
          where pc.professor_id = p.id and pc.course_id = v_candidate.course_id
        )
      )
  loop
    select count(*) into v_visits_day
    from public.visits v
    where v.professor_id = v_professor.professor_id
      and v.status in ('agendada', 'aguardando_promotor', 'aguardando_professor', 'confirmada', 'em_atendimento')
      and (lower(v.period) at time zone v_tz)::date = v_day;

    v_workload := greatest(0::numeric, 1 - (v_visits_day::numeric / v_max_day));

    v_raws := jsonb_build_object(
      'course_affinity', public._match_professor_course_affinity(v_professor.professor_id, v_candidate.course_id),
      'interest_overlap', public._match_professor_interest_overlap(p_candidate_id, v_professor.professor_id),
      'behavioral_similarity', public._match_behavioral_similarity(v_candidate.behavioral_profile, v_professor.traits),
      'focus_alignment', public._match_focus_alignment(v_candidate.preferred_focus, v_professor.preferred_focus),
      'workload_balance', v_workload,
      'learning_style', public._match_learning_style(v_candidate.behavioral_profile, v_professor.traits)
    );

    v_scored := public._match_weighted_score(v_candidate.tenant_id, 'professor', v_raws, p_min_compatibility);
    v_score := (v_scored ->> 'score')::numeric;
    -- Desconto leve: titular ganha de substituto parecido; um substituto bem mais aderente ainda passa na frente.
    v_sort := greatest(0::numeric, v_score - (case when v_professor.is_substitute then 0.03 else 0 end));

    select array_agg(ic.slug) into v_shared
    from public.candidate_interests ci
    join public.professor_interests pi
      on pi.category_id = ci.category_id and pi.professor_id = v_professor.professor_id
    join public.interest_categories ic on ic.id = ci.category_id
    where ci.candidate_id = p_candidate_id;

    v_results := v_results || jsonb_build_array(jsonb_build_object(
      'professor_id', v_professor.professor_id,
      'score', v_score,
      'sort_score', v_sort,
      'breakdown', v_scored -> 'breakdown',
      'is_eligible', v_scored -> 'eligible',
      'ineligibility_reason', v_scored -> 'reason',
      'justification', public._match_build_justification(v_score, v_scored -> 'breakdown', v_shared),
      'workload', v_workload,
      'is_substitute', v_professor.is_substitute
    ));
  end loop;

  return v_results;
end;
$$;

create or replace function public.preview_visit_match(
  p_candidate_id uuid,
  p_window tstzrange
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.candidates where id = p_candidate_id) then
    raise exception 'CANDIDATE_NOT_FOUND' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'promoters', public._rank_promoters(p_candidate_id, p_window, '{}', null),
    'professors', public._rank_professors(p_candidate_id, p_window, '{}', null)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Persistência dos rankings
-- -----------------------------------------------------------------------------
create or replace function public.run_promoter_match(
  p_candidate_id uuid,
  p_window tstzrange,
  p_trigger text default 'initial',
  p_exclude_promoters uuid[] default '{}',
  p_requested_by uuid default null,
  p_min_compatibility numeric default null
)
returns public.match_runs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_candidate public.candidates%rowtype;
  v_run public.match_runs%rowtype;
  v_results jsonb;
  v_rank integer := 0;
  v_min_compat numeric;
  v_item jsonb;
begin
  select * into v_candidate from public.candidates where id = p_candidate_id;
  if not found then
    raise exception 'CANDIDATE_NOT_FOUND' using errcode = 'P0002';
  end if;

  select ms.min_compatibility into v_min_compat
  from public.match_settings ms
  where ms.tenant_id = v_candidate.tenant_id and ms.audience = 'promotor';
  v_min_compat := coalesce(p_min_compatibility, v_min_compat, 0.50);

  insert into public.match_runs (
    tenant_id, candidate_id, requested_window, course_id, trigger, requested_by, min_compatibility
  ) values (
    v_candidate.tenant_id, p_candidate_id, p_window, v_candidate.course_id,
    p_trigger::public.match_run_trigger, p_requested_by, v_min_compat
  )
  returning * into v_run;

  v_results := public._rank_promoters(p_candidate_id, p_window, p_exclude_promoters, v_min_compat);

  for v_item in
    select value
    from jsonb_array_elements(v_results) value
    where (value ->> 'is_eligible')::boolean
    order by (value ->> 'score')::numeric desc,
             (value ->> 'workload')::numeric desc,
             (value ->> 'experience')::int desc
  loop
    v_rank := v_rank + 1;
    insert into public.match_results (
      run_id, promoter_id, score, rank, breakdown, justification,
      is_eligible, is_selected, reserve_position
    ) values (
      v_run.id,
      (v_item ->> 'promoter_id')::uuid,
      (v_item ->> 'score')::numeric,
      v_rank,
      v_item -> 'breakdown',
      v_item ->> 'justification',
      true,
      v_rank = 1,
      case when v_rank = 1 then null else v_rank - 1 end
    );
  end loop;

  for v_item in
    select value from jsonb_array_elements(v_results) value
    where not (value ->> 'is_eligible')::boolean
  loop
    insert into public.match_results (
      run_id, promoter_id, score, rank, breakdown, justification,
      is_eligible, ineligibility_reason, is_selected
    ) values (
      v_run.id,
      (v_item ->> 'promoter_id')::uuid,
      (v_item ->> 'score')::numeric,
      9999,
      v_item -> 'breakdown',
      v_item ->> 'justification',
      false,
      v_item ->> 'ineligibility_reason',
      false
    );
  end loop;

  if v_rank = 0 then
    update public.match_runs set status = 'no_candidates' where id = v_run.id returning * into v_run;
    insert into public.admin_alerts (tenant_id, kind, severity, message)
    values (
      v_candidate.tenant_id, 'no_substitute', 'critical',
      'Nenhum promotor elegível para o candidato ' || v_candidate.full_name || ' na janela solicitada.'
    );
  else
    select * into v_run from public.match_runs where id = v_run.id;
  end if;

  insert into public.audit_logs (tenant_id, actor_id, action, entity, entity_id, diff)
  values (
    v_candidate.tenant_id, p_requested_by, 'match.run', 'match_runs', v_run.id::text,
    jsonb_build_object('status', v_run.status, 'eligible_count', v_rank, 'trigger', p_trigger)
  );

  return v_run;
end;
$$;

create or replace function public.run_professor_match(
  p_candidate_id uuid,
  p_window tstzrange,
  p_run_id uuid,
  p_exclude uuid[] default '{}'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_candidate public.candidates%rowtype;
  v_results jsonb;
  v_rank integer := 0;
  v_item jsonb;
  v_selected uuid;
begin
  select * into v_candidate from public.candidates where id = p_candidate_id;
  if not found then
    raise exception 'CANDIDATE_NOT_FOUND' using errcode = 'P0002';
  end if;
  if p_run_id is null or not exists (select 1 from public.match_runs where id = p_run_id) then
    raise exception 'MATCH_RUN_NOT_FOUND' using errcode = 'P0002';
  end if;

  delete from public.professor_match_results where run_id = p_run_id;

  v_results := public._rank_professors(p_candidate_id, p_window, p_exclude, null);

  for v_item in
    select value
    from jsonb_array_elements(v_results) value
    where (value ->> 'is_eligible')::boolean
    order by (value ->> 'sort_score')::numeric desc,
             (value ->> 'workload')::numeric desc
  loop
    v_rank := v_rank + 1;
    insert into public.professor_match_results (
      run_id, professor_id, score, rank, breakdown, justification,
      is_eligible, is_selected, reserve_position
    ) values (
      p_run_id,
      (v_item ->> 'professor_id')::uuid,
      (v_item ->> 'score')::numeric,
      v_rank,
      v_item -> 'breakdown',
      v_item ->> 'justification',
      true,
      v_rank = 1,
      case when v_rank = 1 then null else v_rank - 1 end
    );
    if v_rank = 1 then
      v_selected := (v_item ->> 'professor_id')::uuid;
    end if;
  end loop;

  for v_item in
    select value from jsonb_array_elements(v_results) value
    where not (value ->> 'is_eligible')::boolean
  loop
    insert into public.professor_match_results (
      run_id, professor_id, score, rank, breakdown, justification,
      is_eligible, ineligibility_reason, is_selected
    ) values (
      p_run_id,
      (v_item ->> 'professor_id')::uuid,
      (v_item ->> 'score')::numeric,
      9999,
      v_item -> 'breakdown',
      v_item ->> 'justification',
      false,
      v_item ->> 'ineligibility_reason',
      false
    );
  end loop;

  return v_selected;
end;
$$;

create or replace function public.professor_can_take(
  p_professor_id uuid,
  p_course_id uuid,
  p_window tstzrange,
  p_campus_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    join public.professor_profiles pp on pp.profile_id = p.id
    where p.id = p_professor_id
      and p.role = 'professor'
      and p.is_active
      and not p.is_banned
      and pp.accepts_visits
      and pp.accepts_auto_match
      and pp.onboarding_completed_at is not null
      and (
        p_course_id is null
        or exists (
          select 1 from public.professor_courses pc
          where pc.professor_id = p.id and pc.course_id = p_course_id
        )
      )
      and exists (
        select 1 from public.visit_slots s
        where s.owner_id = p.id
          and s.is_open
          and s.booked_count < s.capacity
          and s.starts_at = lower(p_window)
          and s.ends_at = upper(p_window)
          and (p_campus_id is null or s.campus_id = p_campus_id)
      )
      and not exists (
        select 1 from public.visits v
        where v.professor_id = p.id
          and v.status in ('agendada','aguardando_promotor','aguardando_professor','confirmada','em_atendimento')
          and v.period && p_window
      )
  );
$$;

-- -----------------------------------------------------------------------------
-- Agendamento: promotor e professor pelo score
-- -----------------------------------------------------------------------------
create or replace function public.schedule_visit_with_match(
  p_candidate_id uuid,
  p_window tstzrange,
  p_requested_by uuid default null,
  p_prefer_promoter_id uuid default null
)
returns public.visits
language plpgsql
security definer
set search_path = public
as $$
declare
  v_candidate public.candidates%rowtype;
  v_slot      public.visit_slots%rowtype;
  v_run       public.match_runs%rowtype;
  v_result    public.match_results%rowtype;
  v_visit     public.visits%rowtype;
  v_policy    public.scheduling_policies%rowtype;
  v_req       public.professor_requirement;
  v_professor uuid;
  v_timeout   integer;
  v_status    public.visit_status;
begin
  select * into v_candidate from public.candidates where id = p_candidate_id for update;
  if not found then
    raise exception 'CANDIDATE_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_candidate.profile_completed_at is null then
    raise exception 'PROFILE_INCOMPLETE' using errcode = 'P0001';
  end if;

  select * into v_slot
  from public.visit_slots
  where is_open
    and booked_count < capacity
    and starts_at = lower(p_window)
    and ends_at = upper(p_window)
    and (
      p_prefer_promoter_id is null
      or owner_id = p_prefer_promoter_id
      or exists (
        select 1 from public.promoter_courses pc
        where pc.promoter_id = owner_id and pc.course_id = v_candidate.course_id
      )
    )
  order by case when owner_id = p_prefer_promoter_id then 0 else 1 end
  limit 1
  for update;

  if not found then
    select * into v_slot
    from public.visit_slots
    where is_open and booked_count < capacity
      and starts_at = lower(p_window) and ends_at = upper(p_window)
    limit 1
    for update;
  end if;

  if not found then
    raise exception 'SLOT_NOT_FOUND' using errcode = 'P0002';
  end if;

  v_run := public.run_promoter_match(
    p_candidate_id,
    p_window,
    'initial',
    '{}',
    p_requested_by
  );

  if v_run.status = 'no_candidates' then
    raise exception 'NO_ELIGIBLE_PROMOTER' using errcode = 'P0001';
  end if;

  select * into v_result
  from public.match_results
  where run_id = v_run.id and is_selected
  limit 1;

  select * into v_slot
  from public.visit_slots
  where owner_id = v_result.promoter_id
    and is_open and booked_count < capacity
    and starts_at = lower(p_window) and ends_at = upper(p_window)
  for update;

  if not found then
    raise exception 'SLOT_UNAVAILABLE' using errcode = 'P0001';
  end if;

  v_req := public.resolve_professor_requirement(
    v_candidate.tenant_id, v_candidate.course_id, v_candidate.preferred_focus, p_candidate_id
  );
  if v_req in ('required', 'recommended') then
    v_professor := public.run_professor_match(p_candidate_id, p_window, v_run.id, '{}');
  end if;

  if v_req = 'required' and v_professor is null then
    insert into public.admin_alerts (tenant_id, kind, severity, message)
    values (
      v_candidate.tenant_id, 'professor_required_missing', 'critical',
      'Professor obrigatório sem perfil compatível para ' || v_candidate.full_name || ' na janela solicitada.'
    );
  end if;

  v_policy := public.get_scheduling_policy(v_candidate.tenant_id, v_candidate.preferred_focus);
  v_timeout := coalesce(v_policy.invitation_timeout_minutes, 120);
  -- O promotor ainda precisa aceitar. Se o professor obrigatório não apareceu,
  -- a visita só confirma depois que essa pendência existir (respond_invitation).
  v_status := 'aguardando_promotor';

  insert into public.visits (
    tenant_id, candidate_id, slot_id, promoter_id, professor_id, campus_id, course_id,
    type, group_size, status, period, is_exclusive, focus, professor_requirement, match_run_id
  ) values (
    v_candidate.tenant_id, p_candidate_id, v_slot.id, v_result.promoter_id, v_professor,
    v_slot.campus_id, v_candidate.course_id,
    'individual', 1, v_status, p_window, true,
    v_candidate.preferred_focus, v_req, v_run.id
  )
  returning * into v_visit;

  update public.match_runs set visit_id = v_visit.id where id = v_run.id;
  update public.visit_slots set booked_count = booked_count + 1 where id = v_slot.id;

  update public.calendar_events
  set promoter_id = v_result.promoter_id, professor_id = v_professor
  where visit_id = v_visit.id;

  insert into public.visit_invitations (
    tenant_id, visit_id, profile_id, role, match_result_id, rank, expires_at
  ) values (
    v_visit.tenant_id, v_visit.id, v_result.promoter_id, 'promotor',
    v_result.id, 1, now() + make_interval(mins => v_timeout)
  );

  if v_professor is not null then
    insert into public.visit_invitations (
      tenant_id, visit_id, profile_id, role, expires_at
    ) values (
      v_visit.tenant_id, v_visit.id, v_professor, 'professor',
      now() + make_interval(mins => v_timeout)
    );
  end if;

  perform public.schedule_visit_communications(v_visit.id, 'promoter.invited');
  if v_professor is not null then
    perform public.schedule_visit_communications(v_visit.id, 'professor.requested');
  end if;

  return v_visit;
end;
$$;

create or replace function public.reassign_visit(
  p_visit_id uuid,
  p_role public.participant_role,
  p_reason public.reassignment_reason,
  p_actor uuid default null
)
returns public.visits
language plpgsql
security definer
set search_path = public
as $$
declare
  v_visit     public.visits%rowtype;
  v_policy    public.scheduling_policies%rowtype;
  v_count     integer;
  v_next      public.match_results%rowtype;
  v_run       public.match_runs%rowtype;
  v_from      uuid;
  v_to        uuid;
  v_timeout   integer;
  v_notified  boolean := false;
  v_exclude   uuid[];
begin
  select * into v_visit from public.visits where id = p_visit_id for update;
  if not found then
    raise exception 'VISIT_NOT_FOUND' using errcode = 'P0002';
  end if;

  v_policy := public.get_scheduling_policy(v_visit.tenant_id, v_visit.focus);
  select count(*) into v_count from public.visit_reassignments where visit_id = p_visit_id and role = p_role;
  if v_count >= coalesce(v_policy.max_reassignments, 3) then
    insert into public.admin_alerts (tenant_id, kind, visit_id, severity, message)
    values (v_visit.tenant_id, 'no_substitute', p_visit_id, 'critical',
            'Máximo de remanejamentos atingido para a visita ' || p_visit_id::text);
    perform public.schedule_visit_communications(p_visit_id, 'admin.no_substitute');
    return v_visit;
  end if;

  v_timeout := coalesce(v_policy.invitation_timeout_minutes, 120);

  if p_role = 'promotor' then
    v_from := v_visit.promoter_id;
    update public.visit_invitations set status = 'cancelled'
    where visit_id = p_visit_id and role = 'promotor' and status = 'pending';

    select * into v_next
    from public.match_results
    where run_id = v_visit.match_run_id
      and is_eligible
      and not is_selected
      and reserve_position is not null
      and promoter_id is distinct from v_from
      and not exists (
        select 1 from public.visits v
        where v.promoter_id = match_results.promoter_id
          and v.status in ('agendada','aguardando_professor','confirmada','em_atendimento')
          and v.period && v_visit.period
      )
    order by reserve_position
    limit 1;

    if not found then
      v_run := public.run_promoter_match(
        v_visit.candidate_id,
        v_visit.period,
        'reassignment',
        array(select coalesce(from_profile_id, to_profile_id) from public.visit_reassignments where visit_id = p_visit_id)
          || array[v_from],
        p_actor
      );
      update public.match_runs set visit_id = p_visit_id where id = v_run.id;
      update public.visits set match_run_id = v_run.id where id = p_visit_id;
      select * into v_next from public.match_results where run_id = v_run.id and is_selected limit 1;
    end if;

    if v_next.promoter_id is null then
      update public.visits set promoter_id = null, status = 'aguardando_promotor' where id = p_visit_id returning * into v_visit;
      insert into public.visit_reassignments (
        tenant_id, visit_id, role, from_profile_id, to_profile_id, reason, triggered_by
      ) values (v_visit.tenant_id, p_visit_id, 'promotor', v_from, null, p_reason, p_actor);
      insert into public.admin_alerts (tenant_id, kind, visit_id, severity, message)
      values (v_visit.tenant_id, 'no_substitute', p_visit_id, 'critical', 'Sem promotor substituto disponível.');
      perform public.schedule_visit_communications(p_visit_id, 'admin.no_substitute');
      return v_visit;
    end if;

    v_to := v_next.promoter_id;
    update public.visits
    set promoter_id = v_to, status = 'aguardando_promotor'
    where id = p_visit_id
    returning * into v_visit;

    update public.calendar_events set promoter_id = v_to where visit_id = p_visit_id;

    insert into public.visit_invitations (
      tenant_id, visit_id, profile_id, role, match_result_id, rank, expires_at
    ) values (
      v_visit.tenant_id, p_visit_id, v_to, 'promotor', v_next.id, coalesce(v_next.rank, 1),
      now() + make_interval(mins => v_timeout)
    );

    v_notified := true;
    perform public.schedule_visit_communications(p_visit_id, 'promoter.invited');
    perform public.schedule_visit_communications(p_visit_id, 'promoter.reassigned');

  else
    v_from := v_visit.professor_id;
    update public.visit_invitations set status = 'cancelled'
    where visit_id = p_visit_id and role = 'professor' and status = 'pending';

    if v_visit.match_run_id is null then
      insert into public.match_runs (
        tenant_id, candidate_id, requested_window, course_id, trigger, requested_by, min_compatibility, visit_id
      ) values (
        v_visit.tenant_id, v_visit.candidate_id, v_visit.period, v_visit.course_id,
        'reassignment', p_actor, 0.50, p_visit_id
      )
      returning * into v_run;
      update public.visits set match_run_id = v_run.id where id = p_visit_id;
      v_visit.match_run_id := v_run.id;
    end if;

    v_to := null;
    select professor_id into v_to
    from public.professor_match_results r
    where r.run_id = v_visit.match_run_id
      and r.is_eligible
      and not r.is_selected
      and r.reserve_position is not null
      and r.professor_id is distinct from v_from
      and public.professor_can_take(r.professor_id, v_visit.course_id, v_visit.period, v_visit.campus_id)
    order by r.reserve_position
    limit 1;

    if v_to is null then
      select coalesce(array_agg(profile_id), '{}'::uuid[]) into v_exclude
      from (
        select from_profile_id as profile_id from public.visit_reassignments
        where visit_id = p_visit_id and role = 'professor' and from_profile_id is not null
        union
        select v_from
      ) gone
      where profile_id is not null;

      v_to := public.run_professor_match(v_visit.candidate_id, v_visit.period, v_visit.match_run_id, v_exclude);
      if v_to is null or not public.professor_can_take(v_to, v_visit.course_id, v_visit.period, v_visit.campus_id) then
        v_to := null;
      end if;
    end if;

    if v_to is null then
      update public.visits set professor_id = null where id = p_visit_id returning * into v_visit;
      if v_visit.professor_requirement = 'required' then
        update public.visits
        set status = case
          when status = 'aguardando_promotor' then status
          else 'aguardando_professor'
        end
        where id = p_visit_id
        returning * into v_visit;
        insert into public.admin_alerts (tenant_id, kind, visit_id, severity, message)
        values (v_visit.tenant_id, 'professor_required_missing', p_visit_id, 'critical',
                'Professor obrigatório indisponível e sem substituto compatível.');
      end if;
      insert into public.visit_reassignments (
        tenant_id, visit_id, role, from_profile_id, to_profile_id, reason, triggered_by
      ) values (v_visit.tenant_id, p_visit_id, 'professor', v_from, null, p_reason, p_actor);
      return v_visit;
    end if;

    update public.visits set professor_id = v_to where id = p_visit_id returning * into v_visit;
    update public.calendar_events set professor_id = v_to where visit_id = p_visit_id;
    insert into public.visit_invitations (
      tenant_id, visit_id, profile_id, role, expires_at
    ) values (
      v_visit.tenant_id, p_visit_id, v_to, 'professor', now() + make_interval(mins => v_timeout)
    );
    perform public.schedule_visit_communications(p_visit_id, 'professor.requested');
  end if;

  insert into public.visit_reassignments (
    tenant_id, visit_id, role, from_profile_id, to_profile_id, reason, match_run_id, triggered_by, notified_candidate
  ) values (
    v_visit.tenant_id, p_visit_id, p_role, v_from, v_to, p_reason, v_visit.match_run_id, p_actor, v_notified
  );

  return v_visit;
end;
$$;

create or replace function public.respond_invitation(
  p_invitation_id uuid,
  p_accept boolean,
  p_reason text default null,
  p_actor_id uuid default auth.uid()
)
returns public.visits
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inv   public.visit_invitations%rowtype;
  v_visit public.visits%rowtype;
  v_pending_prof boolean;
begin
  select * into v_inv from public.visit_invitations where id = p_invitation_id for update;
  if not found then
    raise exception 'INVITATION_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_inv.status <> 'pending' then
    raise exception 'INVITATION_NOT_PENDING' using errcode = 'P0001';
  end if;
  if p_actor_id is not null
     and p_actor_id <> v_inv.profile_id
     and not public.has_role('admin') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  if not p_accept then
    update public.visit_invitations
    set status = case when p_reason = 'expired' then 'expired'::public.invitation_status else 'declined'::public.invitation_status end,
        responded_at = now(),
        decline_reason = p_reason
    where id = p_invitation_id;
    return public.reassign_visit(
      v_inv.visit_id,
      v_inv.role,
      case when p_reason = 'expired' then 'expired'::public.reassignment_reason else 'declined'::public.reassignment_reason end,
      p_actor_id
    );
  end if;

  update public.visit_invitations
  set status = 'accepted', responded_at = now()
  where id = p_invitation_id;

  select * into v_visit from public.visits where id = v_inv.visit_id for update;

  if v_inv.role = 'promotor' then
    select exists (
      select 1 from public.visit_invitations
      where visit_id = v_inv.visit_id and role = 'professor' and status = 'pending'
    ) into v_pending_prof;

    if v_pending_prof or (v_visit.professor_requirement = 'required' and v_visit.professor_id is null) then
      update public.visits set status = 'aguardando_professor' where id = v_visit.id returning * into v_visit;
    else
      update public.visits set status = 'confirmada' where id = v_visit.id returning * into v_visit;
      update public.calendar_events
      set confirmed_at = now(), confirmed_by = p_actor_id
      where visit_id = v_visit.id;
    end if;
  else
    if exists (
      select 1 from public.visit_invitations
      where visit_id = v_inv.visit_id and role = 'promotor' and status = 'accepted'
    ) then
      update public.visits set status = 'confirmada' where id = v_visit.id returning * into v_visit;
      update public.calendar_events
      set confirmed_at = now(), confirmed_by = p_actor_id
      where visit_id = v_visit.id;
    end if;
  end if;

  return v_visit;
end;
$$;

-- -----------------------------------------------------------------------------
-- Questionário do professor
-- -----------------------------------------------------------------------------
create or replace function public.build_professor_profile(p_session_id uuid)
returns public.professor_profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session  public.chatbot_sessions%rowtype;
  v_profile  public.professor_profiles%rowtype;
  v_answer   record;
  v_option   jsonb;
  v_traits   jsonb := '{}'::jsonb;
  v_selected jsonb;
  v_trait_key text;
  v_delta     numeric;
  v_interest  text;
  v_cat_id    uuid;
  v_focus     public.visit_focus[] := '{}';
  v_focus_txt text;
begin
  select * into v_session from public.chatbot_sessions where id = p_session_id;
  if not found or v_session.audience <> 'professor' or v_session.profile_id is null then
    raise exception 'SESSION_NOT_PROFESSOR' using errcode = 'P0001';
  end if;

  insert into public.professor_profiles (profile_id)
  values (v_session.profile_id)
  on conflict do nothing;

  delete from public.professor_interests where professor_id = v_session.profile_id;

  for v_answer in
    select a.value, q.options, q.kind
    from public.chatbot_answers a
    join public.chatbot_questions q on q.id = a.question_id
    where a.session_id = p_session_id
  loop
    if v_answer.kind = 'multi_choice' then
      v_selected := coalesce(v_answer.value -> 'values', v_answer.value);
      if jsonb_typeof(v_selected) <> 'array' then
        v_selected := jsonb_build_array(v_answer.value ->> 'value');
      end if;
    else
      v_selected := jsonb_build_array(coalesce(v_answer.value ->> 'value', v_answer.value #>> '{}'));
    end if;

    for v_option in
      select opt from jsonb_array_elements(v_answer.options) opt
      where opt ->> 'value' in (select jsonb_array_elements_text(v_selected))
    loop
      if v_option ? 'traits' then
        for v_trait_key, v_delta in
          select key, value::text::numeric from jsonb_each_text(v_option -> 'traits')
        loop
          v_traits := jsonb_set(
            v_traits,
            array[v_trait_key],
            to_jsonb(least(1::numeric, greatest(0::numeric,
              coalesce((v_traits ->> v_trait_key)::numeric, 0) + v_delta
            )))
          );
        end loop;
      end if;

      if v_option ? 'interests' then
        for v_interest in select jsonb_array_elements_text(v_option -> 'interests')
        loop
          select id into v_cat_id from public.interest_categories
          where tenant_id = v_session.tenant_id and slug = v_interest limit 1;
          if v_cat_id is not null then
            insert into public.professor_interests (professor_id, category_id, level)
            values (v_session.profile_id, v_cat_id, 3)
            on conflict (professor_id, category_id) do update set level = least(5, public.professor_interests.level + 1);
          end if;
        end loop;
      end if;

      if v_option ? 'focus' then
        v_focus_txt := v_option ->> 'focus';
        if v_focus_txt is not null
           and v_focus_txt = any (enum_range(null::public.visit_focus)::text[])
           and not (v_focus_txt::public.visit_focus = any (v_focus)) then
          v_focus := v_focus || v_focus_txt::public.visit_focus;
        end if;
      end if;
    end loop;
  end loop;

  update public.professor_profiles
  set traits = v_traits,
      preferred_focus = case when cardinality(v_focus) > 0 then v_focus else preferred_focus end,
      onboarding_completed_at = coalesce(onboarding_completed_at, now()),
      onboarding_session_id = p_session_id,
      updated_at = now()
  where profile_id = v_session.profile_id
  returning * into v_profile;

  update public.chatbot_sessions
  set status = 'completed', completed_at = now()
  where id = p_session_id;

  insert into public.audit_logs (tenant_id, actor_id, action, entity, entity_id, diff)
  values (
    v_session.tenant_id, v_session.profile_id, 'professor.onboarding_completed', 'professor_profiles',
    v_session.profile_id::text,
    jsonb_build_object('session_id', p_session_id)
  );

  return v_profile;
end;
$$;

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.professor_interests enable row level security;
alter table public.professor_match_results enable row level security;
alter table public.match_settings enable row level security;

drop policy if exists professor_interests_all on public.professor_interests;
create policy professor_interests_all on public.professor_interests for all
  using (professor_id = auth.uid() or public.has_role('admin'))
  with check (professor_id = auth.uid() or public.has_role('admin'));

drop policy if exists professor_match_results_select on public.professor_match_results;
create policy professor_match_results_select on public.professor_match_results for select
  using (exists (
    select 1 from public.match_runs r
    where r.id = run_id and public.is_tenant_member(r.tenant_id)
  ));

drop policy if exists match_settings_select on public.match_settings;
create policy match_settings_select on public.match_settings for select
  using (public.is_tenant_member(tenant_id));

drop policy if exists match_settings_write on public.match_settings;
create policy match_settings_write on public.match_settings for all
  using (public.is_tenant_member(tenant_id) and public.has_role('admin'))
  with check (public.is_tenant_member(tenant_id) and public.has_role('admin'));

-- Perguntas novas e traits de estilo em bancos que já rodaram o seed.
update public.chatbot_questions
set options = '[
  {"value":"pratica","label":"De forma prática, com demonstrações","traits":{"comunicacao":0.2,"perfil_tecnico":0.2,"aprendizagem_pratica":0.7}},
  {"value":"conversa","label":"Conversando e tirando dúvidas","traits":{"comunicacao":0.4}},
  {"value":"roteiro","label":"Com um roteiro estruturado","traits":{"comunicacao":0.1}}
]'::jsonb
where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb03';

update public.chatbot_questions
set options = '[
  {"value":"custo_bolsas","label":"Mensalidade, bolsas e financiamento"},
  {"value":"empregabilidade","label":"Empregabilidade e estágios","focus":"profissional","traits":{"comunicacao":0.1}},
  {"value":"infraestrutura","label":"Laboratórios e infraestrutura","focus":"tecnico","interests":["laboratorios"],"traits":{"aprendizagem_pratica":0.4,"perfil_tecnico":0.2}},
  {"value":"reputacao","label":"Reputação e qualidade do ensino","focus":"academico","traits":{"aprendizagem_teorica":0.4}},
  {"value":"localizacao","label":"Localização e deslocamento"},
  {"value":"vida_campus","label":"Vida no campus (atléticas, eventos, convivência)","focus":"institucional"},
  {"value":"intercambio","label":"Intercâmbio e dupla titulação","focus":"academico"}
]'::jsonb
where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb10';

update public.chatbot_questions
set options = '[
  {"value":"pratica","label":"Mostrando na prática, com exemplos e demonstrações","traits":{"comunicacao":0.2,"perfil_tecnico":0.2,"aprendizagem_pratica":0.7}},
  {"value":"conversa","label":"Numa conversa aberta, respondendo às dúvidas","traits":{"comunicacao":0.4}},
  {"value":"roteiro","label":"Seguindo um roteiro bem estruturado","traits":{"comunicacao":0.1}}
]'::jsonb
where id = 'cccccccc-cccc-cccc-cccc-cccccccccc03';

insert into public.chatbot_questions (id, tenant_id, audience, key, prompt, kind, options, order_index)
select
  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb14',
  '11111111-1111-1111-1111-111111111111',
  'candidato',
  'estilo_aprendizagem',
  'Como você prefere aprender um assunto novo?',
  'single_choice',
  '[
    {"value":"pratica","label":"Na prática, fazendo e experimentando","traits":{"aprendizagem_pratica":0.85,"perfil_tecnico":0.15}},
    {"value":"teoria","label":"Na teoria, entendendo o conceito antes","traits":{"aprendizagem_teorica":0.85}},
    {"value":"misto","label":"Um pouco de cada","traits":{"aprendizagem_pratica":0.45,"aprendizagem_teorica":0.45}}
  ]'::jsonb,
  3
where exists (select 1 from public.tenants where id = '11111111-1111-1111-1111-111111111111')
on conflict (id) do update set options = excluded.options, prompt = excluded.prompt, is_active = true;

insert into public.chatbot_questions (id, tenant_id, audience, key, prompt, kind, options, order_index)
select *
from (values
  (
    'dddddddd-dddd-dddd-dddd-dddddddddd01'::uuid,
    '11111111-1111-1111-1111-111111111111'::uuid,
    'professor'::public.chatbot_audience,
    'pf_estilo',
    'Como você costuma conduzir uma aula ou uma conversa com visitantes?',
    'single_choice'::public.question_kind,
    '[
      {"value":"pratica","label":"Na prática, com demonstração e laboratório","focus":"tecnico","traits":{"aprendizagem_pratica":0.85,"perfil_tecnico":0.2},"interests":["laboratorios"]},
      {"value":"teoria","label":"Na teoria, explicando o conceito com calma","focus":"academico","traits":{"aprendizagem_teorica":0.85}},
      {"value":"misto","label":"Misturo teoria e prática","traits":{"aprendizagem_pratica":0.45,"aprendizagem_teorica":0.45}}
    ]'::jsonb,
    1
  ),
  (
    'dddddddd-dddd-dddd-dddd-dddddddddd02'::uuid,
    '11111111-1111-1111-1111-111111111111'::uuid,
    'professor'::public.chatbot_audience,
    'pf_temas',
    'Quais temas você gosta de mostrar para quem está conhecendo o curso?',
    'multi_choice'::public.question_kind,
    '[
      {"value":"tec","label":"Tecnologia","interests":["tecnologia"],"traits":{"perfil_tecnico":0.3}},
      {"value":"pes","label":"Pesquisa científica","interests":["pesquisa","laboratorios"],"traits":{"aprendizagem_teorica":0.2}},
      {"value":"lab","label":"Laboratórios e projetos","interests":["laboratorios","tecnologia"],"traits":{"aprendizagem_pratica":0.3}},
      {"value":"emp","label":"Carreira e mercado","interests":["empreendedorismo"],"focus":"profissional","traits":{"comunicacao":0.2}},
      {"value":"sus","label":"Sustentabilidade","interests":["sustentabilidade"]},
      {"value":"sau","label":"Saúde","interests":["saude"]}
    ]'::jsonb,
    2
  ),
  (
    'dddddddd-dddd-dddd-dddd-dddddddddd03'::uuid,
    '11111111-1111-1111-1111-111111111111'::uuid,
    'professor'::public.chatbot_audience,
    'pf_foco',
    'Que tipo de visita combina mais com você?',
    'multi_choice'::public.question_kind,
    '[
      {"value":"tecnico","label":"Técnica, dentro do laboratório","focus":"tecnico","traits":{"aprendizagem_pratica":0.2}},
      {"value":"academico","label":"Acadêmica, grade e pesquisa","focus":"academico","traits":{"aprendizagem_teorica":0.2}},
      {"value":"profissional","label":"Profissional, mercado e estágio","focus":"profissional"},
      {"value":"institucional","label":"Institucional, a vida do campus","focus":"institucional"}
    ]'::jsonb,
    3
  ),
  (
    'dddddddd-dddd-dddd-dddd-dddddddddd04'::uuid,
    '11111111-1111-1111-1111-111111111111'::uuid,
    'professor'::public.chatbot_audience,
    'pf_tecnico',
    'Quão confortável você fica entrando em detalhe técnico com um visitante?',
    'scale'::public.question_kind,
    '[
      {"value":"1","label":"Prefiro ficar no panorama","traits":{"perfil_tecnico":0.0}},
      {"value":"2","label":"Consigo o básico","traits":{"perfil_tecnico":0.1}},
      {"value":"3","label":"Confortável","traits":{"perfil_tecnico":0.2}},
      {"value":"4","label":"Muito confortável","traits":{"perfil_tecnico":0.3}},
      {"value":"5","label":"É o meu forte","traits":{"perfil_tecnico":0.4}}
    ]'::jsonb,
    4
  )
) as q(id, tenant_id, audience, key, prompt, kind, options, order_index)
where exists (select 1 from public.tenants where id = '11111111-1111-1111-1111-111111111111')
on conflict (id) do update set options = excluded.options, prompt = excluded.prompt, is_active = true;

