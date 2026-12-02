import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';

import { Badge, Button, Card, EmptyState, PageHeader, ScoreBar, StackSkeleton } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { InsightsPanel, type CandidateInsights } from '@/features/chatbot/InsightsPanel';
import { ApiError, v1Api } from '@/lib/api';
import { formatDateTime, parseTstzrange } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

import { PresenceToggle } from './PresenceToggle';

type InterestRow = {
  score?: number;
  interest_categories?: { name?: string; slug?: string } | null;
};

type MatchPayload = {
  match_results?: Array<{ score?: number; is_selected?: boolean }>;
} | null;

function interestRows(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const row = item as InterestRow;
    const label = row.interest_categories?.name ?? row.interest_categories?.slug;
    if (!label) return [];
    return [{ label, score: typeof row.score === 'number' ? row.score : null }];
  });
}

function InterestBlock({ interests }: { interests: unknown }) {
  const rows = interestRows(interests);
  if (!rows.length) return null;
  return (
    <Card className="space-y-3">
      <h3 className="text-sm font-semibold tracking-tight text-ink">Interesses</h3>
      <ul className="flex flex-wrap gap-2">
        {rows.map((row) => (
          <li key={row.label} className="rounded-full bg-support-50 px-3 py-1 text-xs font-medium text-support-800 ring-1 ring-support-100">
            {row.label}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function MatchScore({ match }: { match?: MatchPayload }) {
  const results = match?.match_results ?? [];
  const selected = results.find((item) => item.is_selected) ?? results[0];
  if (selected?.score == null) return null;
  return (
    <Card className="space-y-3 border-insight-100">
      <h3 className="text-sm font-semibold tracking-tight text-insight-800">Match</h3>
      <ScoreBar score={Number(selected.score)} label="Match" />
    </Card>
  );
}

type VisitRow = {
  id: string;
  status: string;
  focus: string | null;
  period: string;
  promoter_id: string | null;
  professor_id: string | null;
  candidates?: { full_name?: string; email?: string; cpf?: string } | null;
  pendingIssues?: string[];
  match_runs?: { match_results?: Array<{ score?: number; justification?: string; is_selected?: boolean }> } | null;
};

type Paginated<T> = { data: T[]; page: number; pageSize: number; total: number };

export function MyVisitsPage() {
  const { role } = useAuth();
  const queryClient = useQueryClient();

  const visitsQuery = useQuery({
    queryKey: queryKeys.visits({ scope: 'mine' }),
    queryFn: () => v1Api<Paginated<VisitRow>>('/visits?pageSize=50'),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      v1Api(`/visits/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.visits({ scope: 'mine' }) });
    },
  });

  if (visitsQuery.isLoading) {
    return (
      <div>
        <PageHeader
          title="Minhas visitas"
          description={role === 'professor' ? 'Visitas em que você participa como professor.' : 'Visitas atribuídas a você.'}
        />
        <StackSkeleton rows={3} />
      </div>
    );
  }
  const rows = visitsQuery.data?.data ?? [];

  return (
    <div>
      <PageHeader
        title="Minhas visitas"
        description={role === 'professor' ? 'Visitas em que você participa como professor.' : 'Visitas atribuídas a você.'}
      />
      {!rows.length ? (
        <EmptyState title="Nenhuma visita" description="Assim que aceitar um convite, a visita aparecerá aqui." />
      ) : (
        <div className="stagger space-y-3">
          {rows.map((visit) => {
            const range = parseTstzrange(visit.period);
            return (
              <Card key={visit.id} className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold tracking-tight text-ink">{visit.candidates?.full_name ?? 'Candidato'}</p>
                    <p className="text-sm text-ink-muted">{range ? formatDateTime(range.start) : '—'}</p>
                  </div>
                  <Badge status={visit.status} />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link to={`/app/minhas-visitas/${visit.id}`}>
                    <Button variant="secondary">Abrir briefing</Button>
                  </Link>
                  {role === 'promotor' && visit.status === 'confirmada' ? (
                    <Button onClick={() => statusMutation.mutate({ id: visit.id, status: 'em_atendimento' })}>
                      Iniciar atendimento
                    </Button>
                  ) : null}
                  {role === 'promotor' && visit.status === 'em_atendimento' ? (
                    <Button onClick={() => statusMutation.mutate({ id: visit.id, status: 'realizada' })}>
                      Concluir
                    </Button>
                  ) : null}
                  {role === 'promotor' && ['confirmada', 'em_atendimento'].includes(visit.status) ? (
                    <Button
                      variant="danger"
                      onClick={() => statusMutation.mutate({ id: visit.id, status: 'ausente' })}
                    >
                      Marcar ausência
                    </Button>
                  ) : null}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function VisitBriefingPage({ visitId }: { visitId: string }) {
  const briefingQuery = useQuery({
    queryKey: [...queryKeys.visit(visitId), 'briefing'],
    queryFn: () =>
      v1Api<{
        visitId: string;
        status: string;
        focus: string | null;
        candidate: {
          firstName?: string;
          preferredFocus?: string | null;
          profileSummary?: string | null;
          interests?: unknown;
          /** Insights da conversa com o secretário virtual; `null` quando o candidato respondeu por botões. */
          aiInsights?: CandidateInsights | null;
        } | null;
        itinerary: unknown[];
        professorId: string | null;
        match?: MatchPayload;
      }>(`/visits/${visitId}/briefing`),
  });

  if (briefingQuery.isLoading) {
    return (
      <div className="space-y-4">
        <PageHeader title="Preparação da visita" description="Use este painel no celular durante o tour." />
        <StackSkeleton rows={3} label="Carregando briefing…" />
      </div>
    );
  }
  if (!briefingQuery.data) return <p className="text-sm text-danger-700">Briefing indisponível.</p>;
  const data = briefingQuery.data;

  return (
    <div className="stagger space-y-4">
      <PageHeader title="Preparação da visita" description="Use este painel no celular durante o tour." />
      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold tracking-tight text-ink">{data.candidate?.firstName ?? 'Candidato'}</h2>
          <Badge status={data.status} />
        </div>
        {data.candidate?.profileSummary ? (
          <p className="text-sm leading-relaxed text-ink">{data.candidate.profileSummary}</p>
        ) : null}
        {data.professorId ? <p className="text-sm text-ink-muted">Professor vinculado a esta visita.</p> : null}
      </Card>
      {data.focus ? (
        <Card className="space-y-2">
          <h3 className="text-sm font-semibold tracking-tight text-ink">Foco</h3>
          <p className="text-sm text-ink">{data.focus}</p>
        </Card>
      ) : null}
      <InterestBlock interests={data.candidate?.interests} />
      <MatchScore match={data.match} />
      {data.candidate?.aiInsights ? <InsightsPanel insights={data.candidate.aiInsights} /> : null}
      <Card>
        <h3 className="mb-2 font-semibold tracking-tight text-ink">Roteiro</h3>
        {(data.itinerary as unknown[]).length ? (
          <p className="text-sm text-ink-muted">{(data.itinerary as unknown[]).length} item(ns) no roteiro.</p>
        ) : (
          <p className="text-sm text-ink-muted">Roteiro ainda não gerado para esta visita.</p>
        )}
      </Card>
    </div>
  );
}

export function AdminVisitsPage() {
  const visitsQuery = useQuery({
    queryKey: queryKeys.visits({ scope: 'admin' }),
    queryFn: () => v1Api<Paginated<VisitRow>>('/visits?pageSize=50'),
  });

  if (visitsQuery.isLoading) {
    return (
      <div>
        <PageHeader title="Visitas" description="Visão operacional com status e pendências." />
        <StackSkeleton rows={4} />
      </div>
    );
  }
  const rows = visitsQuery.data?.data ?? [];

  return (
    <div>
      <PageHeader title="Visitas" description="Visão operacional com status e pendências." />
      {!rows.length ? (
        <EmptyState title="Sem visitas" description="Quando houver agendamentos, eles aparecerão nesta lista." />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200/80 bg-white shadow-card">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-slate-100 bg-canvas text-xs uppercase tracking-wide text-ink-muted">
              <tr>
                <th className="px-4 py-3 font-medium">Candidato</th>
                <th className="px-4 py-3 font-medium">Horário</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Presença</th>
                <th className="px-4 py-3 font-medium">Pendências</th>
                <th className="px-4 py-3 font-medium">Match</th>
              </tr>
            </thead>
            <tbody className="stagger">
              {rows.map((visit) => {
                const range = parseTstzrange(visit.period);
                const selected = visit.match_runs?.match_results?.find((r) => r.is_selected);
                return (
                  <tr key={visit.id} className="lift border-b border-slate-100 hover:bg-brand-50/70">
                    <td className="px-4 py-3.5">
                      <Link className="font-medium text-brand-700 hover:underline" to={`/app/visitas/${visit.id}`}>
                        {visit.candidates?.full_name ?? '—'}
                      </Link>
                    </td>
                    <td className="px-4 py-3.5 tabular-nums text-ink">{range ? formatDateTime(range.start) : '—'}</td>
                    <td className="px-4 py-3.5">
                      <Badge status={visit.status} />
                    </td>
                    <td className="px-4 py-3.5">
                      <PresenceToggle visitId={visit.id} status={visit.status} compact />
                    </td>
                    <td className="px-4 py-3.5 text-xs text-ink-muted">
                      {(visit.pendingIssues ?? []).join(', ') || '—'}
                    </td>
                    <td className="min-w-[8rem] px-4 py-3.5">
                      {selected?.score != null ? <ScoreBar score={Number(selected.score)} /> : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function VisitDetailPage({ visitId }: { visitId: string }) {
  const detailQuery = useQuery({
    queryKey: queryKeys.visit(visitId),
    queryFn: () => v1Api<Record<string, unknown>>(`/visits/${visitId}`),
  });

  if (detailQuery.isLoading) {
    return (
      <div>
        <PageHeader title="Detalhe da visita" backTo="/app/visitas" />
        <StackSkeleton rows={2} />
      </div>
    );
  }
  if (detailQuery.isError) {
    const message = detailQuery.error instanceof ApiError ? detailQuery.error.message : 'Visita não encontrada.';
    return <p className="text-sm text-danger-700">{message}</p>;
  }
  if (!detailQuery.data) return <p className="text-sm text-danger-700">Visita não encontrada.</p>;

  const visit = detailQuery.data;
  const candidate = visit.candidates as { full_name?: string; profile_summary?: string } | null;
  const matchRun = visit.match_runs as
    | { match_results?: Array<{ score: number; justification?: string; is_selected?: boolean; promoter_id?: string }> }
    | null;

  return (
    <div className="space-y-4">
      <PageHeader
        title={candidate?.full_name ?? 'Detalhe da visita'}
        description={`Status: ${String(visit.status)}`}
        backTo="/app/visitas"
        actions={<PresenceToggle visitId={visitId} status={String(visit.status)} />}
      />
      <Card className="space-y-2">
        <h2 className="font-semibold tracking-tight text-ink">Resumo</h2>
        <p className="text-sm text-ink-muted">{candidate?.profile_summary ?? 'Sem resumo.'}</p>
        <Badge status={String(visit.status)} />
      </Card>
      <Card className="space-y-3 border-insight-100">
        <h2 className="font-semibold tracking-tight text-ink">Match</h2>
        {(matchRun?.match_results ?? []).map((result, index) => (
          <div key={`${result.promoter_id}-${index}`} className="space-y-1 rounded-xl border border-insight-100 bg-insight-50/40 p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium text-ink">Promotor {result.promoter_id?.slice(0, 8)}</p>
              {result.is_selected ? <Badge status="confirmada">Selecionado</Badge> : null}
            </div>
            <ScoreBar score={Number(result.score)} />
            <p className="text-xs text-ink-muted">{result.justification}</p>
          </div>
        ))}
        {!(matchRun?.match_results ?? []).length ? (
          <p className="text-sm text-ink-muted">Sem ranking de match persistido.</p>
        ) : null}
      </Card>
    </div>
  );
}
