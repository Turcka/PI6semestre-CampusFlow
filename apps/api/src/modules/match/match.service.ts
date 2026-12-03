import type { Request } from 'express';
import type { z } from 'zod';

import { AppError } from '../../utils/app-error.js';
import { mapRpcError } from '../../utils/map-rpc-error.js';
import type { assignVisitSchema, previewMatchSchema, putWeightsSchema } from './match.schemas.js';

type PutWeights = z.infer<typeof putWeightsSchema>;
type Preview = z.infer<typeof previewMatchSchema>;
type Assign = z.infer<typeof assignVisitSchema>;

function requireUser(req: Request) {
  if (!req.user || !req.supabase) throw AppError.unauthorized();
  return { user: req.user, supabase: req.supabase };
}

export async function listWeights(req: Request) {
  const { user, supabase } = requireUser(req);
  const { data, error } = await supabase
    .from('match_weights')
    .select('*')
    .eq('tenant_id', user.tenantId)
    .order('criterion');
  if (error) throw AppError.badRequest(error.message);
  return data ?? [];
}

export async function putWeights(req: Request, input: PutWeights) {
  const { user, supabase } = requireUser(req);
  const rows = input.weights.map((w) => ({
    tenant_id: user.tenantId,
    criterion: w.criterion,
    weight: w.weight,
    kind: w.kind,
    min_score: w.minScore ?? null,
    is_active: w.isActive,
    audience: w.audience,
  }));

  const audiences = [...new Set(rows.map((row) => row.audience))];
  const { error: delError } = await supabase.from('match_weights').delete().eq('tenant_id', user.tenantId).in('audience', audiences);
  if (delError) throw AppError.badRequest(delError.message);

  const { data, error } = await supabase.from('match_weights').insert(rows).select();
  if (error) throw AppError.badRequest(error.message);

  await supabase.from('audit_logs').insert({
    tenant_id: user.tenantId,
    actor_id: user.id,
    action: 'match.weights.update',
    entity: 'match_weights',
    diff: { count: rows.length },
  });

  return data ?? [];
}

type RankedRow = {
  promoter_id?: string;
  professor_id?: string;
  score: number;
  sort_score?: number;
  is_eligible: boolean;
  ineligibility_reason?: string | null;
  breakdown?: Record<string, unknown>;
  justification?: string | null;
};

function mapRanking(rows: RankedRow[], idKey: 'promoter_id' | 'professor_id') {
  return rows
    .map((row) => ({
      promoterId: idKey === 'promoter_id' ? row.promoter_id : undefined,
      professorId: idKey === 'professor_id' ? row.professor_id : undefined,
      score: Number(row.score),
      sortScore: row.sort_score != null ? Number(row.sort_score) : Number(row.score),
      eligible: Boolean(row.is_eligible),
      reasons: row.ineligibility_reason ? [row.ineligibility_reason] : [],
      breakdown: row.breakdown ?? {},
      justification: row.justification ?? '',
    }))
    .sort((a, b) => {
      if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
      return b.sortScore - a.sortScore;
    })
    .map(({ sortScore: _sort, promoterId, professorId, ...row }) =>
      idKey === 'promoter_id' ? { promoterId, ...row } : { professorId, ...row },
    );
}

export async function previewMatch(req: Request, input: Preview) {
  const { user, supabase } = requireUser(req);

  const { data: candidate, error: candError } = await supabase
    .from('candidates')
    .select('id')
    .eq('id', input.candidateId)
    .eq('tenant_id', user.tenantId)
    .maybeSingle();
  if (candError || !candidate) throw AppError.notFound('Candidato não encontrado.');

  const { data, error } = await supabase.rpc('preview_visit_match', {
    p_candidate_id: input.candidateId,
    p_window: `[${input.windowStart},${input.windowEnd})`,
  });
  if (error) mapRpcError(error);

  const payload = (data ?? {}) as { promoters?: RankedRow[]; professors?: RankedRow[] };
  const ranking = mapRanking(payload.promoters ?? [], 'promoter_id');
  const professors = mapRanking(payload.professors ?? [], 'professor_id');

  return {
    candidateId: input.candidateId,
    window: { start: input.windowStart, end: input.windowEnd },
    ranking,
    professors,
  };
}

export async function getMatchRun(req: Request, runId: string) {
  const { user, supabase } = requireUser(req);
  const { data: run, error } = await supabase
    .from('match_runs')
    .select('*, match_results(*), professor_match_results(*)')
    .eq('id', runId)
    .eq('tenant_id', user.tenantId)
    .single();
  if (error || !run) throw AppError.notFound('Execução de match não encontrada.');
  return run;
}

export async function assignVisitManually(req: Request, visitId: string, input: Assign) {
  const { user, supabase } = requireUser(req);
  const { data, error } = await supabase.rpc('assign_visit_manually', {
    p_visit_id: visitId,
    p_role: 'promotor',
    p_profile_id: input.promoterId,
    p_actor: user.id,
  });
  if (error) mapRpcError(error);

  if (input.professorId) {
    const { data: profData, error: profError } = await supabase.rpc('assign_visit_manually', {
      p_visit_id: visitId,
      p_role: 'professor',
      p_profile_id: input.professorId,
      p_actor: user.id,
    });
    if (profError) mapRpcError(profError);
    return profData;
  }

  return data;
}
