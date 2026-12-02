import type { Request } from 'express';
import type { z } from 'zod';

import { getAdminClient } from '../../config/supabase.js';
import { AppError } from '../../utils/app-error.js';
import { domainEvents } from '../../utils/events.js';
import { mapRpcError } from '../../utils/map-rpc-error.js';
import { paginatedResponse, parsePagination } from '../../utils/pagination.js';
import { parseTstzrange } from '../../utils/tstzrange.js';
import type {
  cancelVisitSchema,
  generateSlotsSchema,
  listVisitsQuerySchema,
  publicScheduleVisitSchema,
  publicWindowsQuerySchema,
  rescheduleVisitSchema,
  schedulingPolicySchema,
} from './scheduling.schemas.js';

type GenerateSlots = z.infer<typeof generateSlotsSchema>;
type ListVisits = z.infer<typeof listVisitsQuerySchema>;
type CancelVisit = z.infer<typeof cancelVisitSchema>;
type RescheduleVisit = z.infer<typeof rescheduleVisitSchema>;
type PublicWindows = z.infer<typeof publicWindowsQuerySchema>;
type PublicSchedule = z.infer<typeof publicScheduleVisitSchema>;
type PolicyInput = z.infer<typeof schedulingPolicySchema>;

function requireUser(req: Request) {
  if (!req.user || !req.supabase) throw AppError.unauthorized();
  return { user: req.user, supabase: req.supabase };
}

/**
 * A grade semanal só vira horário escolhível depois de materializada em `visit_slots`.
 * Sem isso, um mês novo (como dezembro, em teste) aparece vazio mesmo com
 * promotores e professores cadastrados. A função SQL grava todo slot como
 * promotor; aqui o papel do professor é corrigido em seguida.
 */
async function syncProfessorSlotRoles(tenantId: string) {
  const admin = getAdminClient();
  const { data: professors, error: profileError } = await admin
    .from('profiles')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('role', 'professor');
  if (profileError) throw AppError.badRequest(profileError.message);
  const professorIds = (professors ?? []).map((professor) => professor.id);
  if (!professorIds.length) return;

  const { error: roleError } = await admin
    .from('visit_slots')
    .update({ owner_role: 'professor' })
    .eq('tenant_id', tenantId)
    .in('owner_id', professorIds)
    .neq('owner_role', 'professor');
  if (roleError) throw AppError.badRequest(roleError.message);
}

async function materializeVisitSlots(tenantId: string, fromIso: string, toIso: string) {
  const admin = getAdminClient();
  const { error } = await admin.rpc('generate_visit_slots', {
    p_tenant_id: tenantId,
    p_from: fromIso.slice(0, 10),
    p_to: toIso.slice(0, 10),
    p_owner_id: null,
  });
  if (error) mapRpcError(error);
  await syncProfessorSlotRoles(tenantId);
}

async function assertCandidateAccess(candidateId: string, portalToken?: string) {
  const admin = getAdminClient();
  const { data, error } = await admin
    .from('candidates')
    .select('id, portal_token, tenant_id, course_id, campus_id, profile_completed_at')
    .eq('id', candidateId)
    .maybeSingle();
  if (error) throw AppError.badRequest(error.message);
  if (!data) throw AppError.notFound('Candidato não encontrado.');
  if (portalToken && data.portal_token !== portalToken) throw AppError.forbidden('Token do candidato inválido.');
  return data;
}

export async function generateSlots(req: Request, input: GenerateSlots) {
  const { user, supabase } = requireUser(req);
  const ownerId = user.role === 'promotor' || user.role === 'professor' ? user.id : input.ownerId ?? null;

  const { data, error } = await supabase.rpc('generate_visit_slots', {
    p_tenant_id: user.tenantId,
    p_from: input.from,
    p_to: input.to,
    p_owner_id: ownerId,
  });
  if (error) mapRpcError(error);
  await syncProfessorSlotRoles(user.tenantId);
  return { inserted: data as number };
}

export async function listVisits(req: Request, query: ListVisits) {
  const { user, supabase } = requireUser(req);
  const { page, pageSize, from, to } = parsePagination(query);

  let q = supabase
    .from('visits')
    .select('*, candidates(full_name, email, phone), visit_slots(starts_at, ends_at)', { count: 'exact' })
    .eq('tenant_id', user.tenantId)
    .order('created_at', { ascending: false })
    .range(from, to);

  if (user.role === 'promotor') q = q.eq('promoter_id', user.id);
  else if (user.role === 'professor') q = q.eq('professor_id', user.id);
  else if (query.promoterId) q = q.eq('promoter_id', query.promoterId);

  if (query.status) q = q.eq('status', query.status);
  if (query.campusId) q = q.eq('campus_id', query.campusId);
  if (query.candidateId) q = q.eq('candidate_id', query.candidateId);

  const { data, error, count } = await q;
  if (error) throw AppError.badRequest(error.message);
  return paginatedResponse(data ?? [], count ?? 0, page, pageSize);
}

export async function cancelVisit(req: Request, visitId: string, input: CancelVisit) {
  const { user, supabase } = requireUser(req);
  const { data, error } = await supabase.rpc('cancel_visit', {
    p_visit_id: visitId,
    p_actor: user.id,
    p_reason: input.reason ?? null,
    p_override: true,
  });
  if (error) mapRpcError(error);
  domainEvents.emit('visit.cancelled', { visitId, tenantId: user.tenantId, reason: input.reason });
  return data;
}

export async function rescheduleVisit(req: Request, visitId: string, input: RescheduleVisit) {
  const { user, supabase } = requireUser(req);
  const { data, error } = await supabase.rpc('reschedule_visit', {
    p_visit_id: visitId,
    p_new_window: `[${input.windowStart},${input.windowEnd})`,
    p_actor: user.id,
    p_override: true,
  });
  if (error) mapRpcError(error);
  return data;
}

export async function listPublicWindows(query: PublicWindows) {
  const candidate = await assertCandidateAccess(query.candidateId, query.portalToken);
  const admin = getAdminClient();
  if (candidate.tenant_id) {
    await materializeVisitSlots(candidate.tenant_id, query.from, query.to);
  }
  const horizonStart = new Date(Math.max(Date.now(), Date.parse(query.from))).toISOString();

  let slotsQuery = admin
    .from('visit_slots')
    .select('id, owner_id, campus_id, starts_at, ends_at, capacity, booked_count, owner_role')
    .eq('is_open', true)
    .eq('owner_role', 'promotor')
    .gte('starts_at', horizonStart)
    .lte('starts_at', query.to)
    .order('starts_at');
  if (candidate.campus_id) slotsQuery = slotsQuery.eq('campus_id', candidate.campus_id);

  const { data: slots, error } = await slotsQuery;
  if (error) throw AppError.badRequest(error.message);

  const openSlots = (slots ?? []).filter((s) => s.booked_count < s.capacity);
  let eligibleOwnerIds: Set<string> | null = null;
  if (candidate.course_id) {
    const { data: links, error: linkError } = await admin
      .from('promoter_courses')
      .select('promoter_id')
      .eq('course_id', candidate.course_id);
    if (linkError) throw AppError.badRequest(linkError.message);
    eligibleOwnerIds = new Set((links ?? []).map((link) => link.promoter_id));
  }
  const courseSlots = eligibleOwnerIds
    ? openSlots.filter((slot) => eligibleOwnerIds.has(slot.owner_id))
    : openSlots;

  // E5: só promotores aptos (18+, foto, onboarding, teste válido, ativo, não banido)
  // e que ainda não atingiram o limite diário de visitas.
  const candidateOwnerIds = [...new Set(courseSlots.map((slot) => slot.owner_id))];
  const dayKey = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(iso));

  const eligibleSet = new Set<string>();
  const maxPerDay = new Map<string, number>();
  if (candidateOwnerIds.length) {
    const { data: eligibilityRows, error: eligibilityError } = await admin
      .from('vw_promoter_eligibility')
      .select('profile_id, eligible, max_visits_per_day')
      .in('profile_id', candidateOwnerIds);
    if (eligibilityError) throw AppError.badRequest(eligibilityError.message);
    for (const row of eligibilityRows ?? []) {
      if (row.eligible) eligibleSet.add(row.profile_id);
      maxPerDay.set(row.profile_id, row.max_visits_per_day ?? 1);
    }
  }

  const dailyCount = new Map<string, number>();
  if (eligibleSet.size) {
    const { data: activeVisits, error: visitsError } = await admin
      .from('visits')
      .select('promoter_id, period')
      .in('promoter_id', [...eligibleSet])
      .in('status', ['agendada', 'aguardando_promotor', 'aguardando_professor', 'confirmada', 'em_atendimento']);
    if (visitsError) throw AppError.badRequest(visitsError.message);
    for (const visit of activeVisits ?? []) {
      const range = parseTstzrange(visit.period as string);
      if (!visit.promoter_id || !range) continue;
      const key = `${visit.promoter_id}|${dayKey(range.start.toISOString())}`;
      dailyCount.set(key, (dailyCount.get(key) ?? 0) + 1);
    }
  }

  const bookableSlots = courseSlots.filter((slot) => {
    if (!eligibleSet.has(slot.owner_id)) return false;
    const used = dailyCount.get(`${slot.owner_id}|${dayKey(slot.starts_at)}`) ?? 0;
    return used < (maxPerDay.get(slot.owner_id) ?? 1);
  });

  const ownerIds = [...new Set(bookableSlots.map((slot) => slot.owner_id))];
  const { data: owners } = ownerIds.length
    ? await admin.from('profiles').select('id, full_name, avatar_url').in('id', ownerIds)
    : { data: [] as Array<{ id: string; full_name: string; avatar_url: string | null }> };
  const ownerName = new Map((owners ?? []).map((owner) => [owner.id, owner.full_name]));
  const ownerAvatar = new Map((owners ?? []).map((owner) => [owner.id, owner.avatar_url]));

  let professorSlots: Array<{ owner_id: string; starts_at: string; ends_at: string }> = [];
  if (candidate.campus_id) {
    const { data: professorRows, error: professorError } = await admin
      .from('visit_slots')
      .select('owner_id, starts_at, ends_at, booked_count, capacity')
      .eq('is_open', true)
      .eq('owner_role', 'professor')
      .eq('campus_id', candidate.campus_id)
      .gte('starts_at', horizonStart)
      .lte('starts_at', query.to);
    if (professorError) throw AppError.badRequest(professorError.message);
    professorSlots = (professorRows ?? []).filter((slot) => slot.booked_count < slot.capacity);
  }

  const professorIds = [...new Set(professorSlots.map((slot) => slot.owner_id))];
  let eligibleProfessors = new Set(professorIds);
  if (professorIds.length && candidate.course_id) {
    const { data: links, error: linkError } = await admin
      .from('professor_courses')
      .select('professor_id')
      .eq('course_id', candidate.course_id)
      .in('professor_id', professorIds);
    if (linkError) throw AppError.badRequest(linkError.message);
    eligibleProfessors = new Set((links ?? []).map((link) => link.professor_id));
  }

  if (eligibleProfessors.size) {
    const { data: readyProfiles, error: readyError } = await admin
      .from('professor_profiles')
      .select('profile_id, onboarding_completed_at, accepts_visits, accepts_auto_match')
      .in('profile_id', [...eligibleProfessors]);
    if (readyError) throw AppError.badRequest(readyError.message);
    eligibleProfessors = new Set(
      (readyProfiles ?? [])
        .filter(
          (profile) =>
            profile.onboarding_completed_at &&
            profile.accepts_visits !== false &&
            profile.accepts_auto_match !== false,
        )
        .map((profile) => profile.profile_id),
    );
  }

  const professorAvailable = (startsAt: string, endsAt: string) =>
    professorSlots.some(
      (slot) => slot.starts_at === startsAt && slot.ends_at === endsAt && eligibleProfessors.has(slot.owner_id),
    );

  const byDay = new Map<string, typeof bookableSlots>();
  for (const slot of bookableSlots) {
    const day = dayKey(slot.starts_at);
    const list = byDay.get(day) ?? [];
    list.push(slot);
    byDay.set(day, list);
  }

  return {
    candidateId: candidate.id,
    campusId: candidate.campus_id,
    courseId: candidate.course_id,
    profileCompleted: Boolean(candidate.profile_completed_at),
    days: [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, windows]) => ({
        date,
        windows: windows.map((window) => ({
          startsAt: window.starts_at,
          endsAt: window.ends_at,
          capacity: window.capacity,
          bookedCount: window.booked_count,
          promoter: {
            id: window.owner_id,
            name: ownerName.get(window.owner_id) ?? 'Promotor',
            avatarUrl: ownerAvatar.get(window.owner_id) ?? null,
          },
          professor: professorAvailable(window.starts_at, window.ends_at) ? { available: true as const } : null,
        })),
      })),
  };
}

export async function createPublicVisit(input: PublicSchedule) {
  await assertCandidateAccess(input.candidateId, input.portalToken);
  const admin = getAdminClient();
  const { data, error } = await admin.rpc('schedule_visit_with_match', {
    p_candidate_id: input.candidateId,
    p_window: `[${input.windowStart},${input.windowEnd})`,
    p_requested_by: null,
    p_prefer_promoter_id: null,
  });
  if (error) mapRpcError(error);

  const visit = data as {
    id: string;
    status: string;
    period: string;
    promoter_id: string | null;
    professor_id: string | null;
    professor_requirement?: string | null;
  };

  const personIds = [visit.promoter_id, visit.professor_id].filter((id): id is string => Boolean(id));
  const { data: people } = personIds.length
    ? await admin.from('profiles').select('id, full_name').in('id', personIds)
    : { data: [] as Array<{ id: string; full_name: string }> };
  const names = new Map((people ?? []).map((person) => [person.id, person.full_name]));

  return {
    visitId: visit.id,
    status: visit.status,
    period: visit.period,
    professorRequested: Boolean(visit.professor_id) || visit.professor_requirement === 'required',
    promoterName: visit.promoter_id ? (names.get(visit.promoter_id) ?? null) : null,
    professorName: visit.professor_id ? (names.get(visit.professor_id) ?? null) : null,
  };
}

export async function getPublicVisit(visitId: string, portalToken?: string) {
  const admin = getAdminClient();
  const { data: visit, error } = await admin
    .from('visits')
    .select(
      'id, status, period, campus_id, course_id, promoter_id, professor_id, focus, candidates(full_name, portal_token), campuses(name, address), profiles!visits_promoter_id_fkey(full_name)',
    )
    .eq('id', visitId)
    .maybeSingle();
  if (error) throw AppError.badRequest(error.message);
  if (!visit) throw AppError.notFound('Visita não encontrada.');

  const candidate = visit.candidates as { full_name?: string; portal_token?: string } | null;
  if (portalToken && candidate?.portal_token !== portalToken) throw AppError.forbidden();

  const promoter = visit.profiles as { full_name?: string } | null;
  const firstName = (promoter?.full_name ?? '').split(/\s+/)[0] || null;
  const campus = visit.campuses as { name?: string; address?: string } | null;

  return {
    id: visit.id,
    status: visit.status,
    period: visit.period,
    focus: visit.focus,
    campus,
    promoterFirstName: firstName,
    hasProfessor: Boolean(visit.professor_id),
  };
}

export async function cancelPublicVisit(visitId: string, input: CancelVisit) {
  const admin = getAdminClient();
  const { data: visit } = await admin
    .from('visits')
    .select('id, candidates(portal_token)')
    .eq('id', visitId)
    .maybeSingle();
  if (!visit) throw AppError.notFound('Visita não encontrada.');
  const candidate = visit.candidates as { portal_token?: string } | null;
  if (input.portalToken && candidate?.portal_token !== input.portalToken) throw AppError.forbidden();

  const { data, error } = await admin.rpc('cancel_visit', {
    p_visit_id: visitId,
    p_actor: null,
    p_reason: input.reason ?? null,
    p_override: false,
  });
  if (error) mapRpcError(error);
  return data;
}

export async function reschedulePublicVisit(visitId: string, input: RescheduleVisit) {
  const admin = getAdminClient();
  const { data: visit } = await admin
    .from('visits')
    .select('id, candidates(portal_token)')
    .eq('id', visitId)
    .maybeSingle();
  if (!visit) throw AppError.notFound('Visita não encontrada.');
  const candidate = visit.candidates as { portal_token?: string } | null;
  if (input.portalToken && candidate?.portal_token !== input.portalToken) throw AppError.forbidden();

  const { data, error } = await admin.rpc('reschedule_visit', {
    p_visit_id: visitId,
    p_new_window: `[${input.windowStart},${input.windowEnd})`,
    p_actor: null,
    p_override: false,
  });
  if (error) mapRpcError(error);
  return data;
}

export async function getPolicies(req: Request) {
  const { user, supabase } = requireUser(req);
  const { data, error } = await supabase
    .from('scheduling_policies')
    .select('*')
    .eq('tenant_id', user.tenantId)
    .order('focus');
  if (error) throw AppError.badRequest(error.message);
  return data ?? [];
}

export async function putPolicy(req: Request, input: PolicyInput) {
  const { user, supabase } = requireUser(req);
  const row = {
    tenant_id: user.tenantId,
    focus: input.focus ?? null,
    min_hours_to_cancel: input.minHoursToCancel,
    min_hours_to_reschedule: input.minHoursToReschedule,
    invitation_timeout_minutes: input.invitationTimeoutMinutes,
    max_reassignments: input.maxReassignments,
    default_duration_minutes: input.defaultDurationMinutes,
  };
  const { data, error } = await supabase.from('scheduling_policies').upsert(row).select().single();
  if (error) throw AppError.badRequest(error.message);
  return data;
}
