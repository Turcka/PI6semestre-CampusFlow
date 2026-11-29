import { useQuery } from '@tanstack/react-query';
import { addDays, format, startOfDay } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { Card, EmptyState, PageHeader, Select, Skeleton } from '@/components/ui';
import { ApiError, v1Api } from '@/lib/api';
import { formatPercent } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

type KpiRow = {
  course_id: string | null;
  promoter_id: string | null;
  day: string;
  agendadas: number | string;
  confirmadas: number | string;
  realizadas: number | string;
  ausentes: number | string;
  canceladas: number | string;
  reagendadas: number | string;
};

type VisitRow = { status: string };
type Course = { id: string; name: string };
type Staff = { id: string; full_name: string; role: string };

const COUNT_KEYS = ['agendadas', 'confirmadas', 'realizadas', 'ausentes', 'canceladas', 'reagendadas'] as const;

function num(value: number | string | null | undefined) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function messageOf(error: unknown) {
  return error instanceof ApiError ? error.message : 'Não foi possível carregar os indicadores.';
}

type PrioritiesPayload = {
  respondents: number;
  items: Array<{ key: string; label: string; mentions: number; top1: number; avgRank: number }>;
};

const KPI_TONE: Record<string, string> = {
  Agendadas: 'text-brand-700',
  Confirmadas: 'text-success-700',
  Realizadas: 'text-success-700',
  Ausentes: 'text-alert-700',
  Canceladas: 'text-danger-700',
  Reagendadas: 'text-insight-700',
  'Aguardando promotor': 'text-warm-700',
  'Aguardando professor': 'text-alert-700',
};

const RATE_TONE: Record<string, string> = {
  Comparecimento: 'bg-success-600',
  Cancelamento: 'bg-danger-600',
  Reagendamento: 'bg-insight-600',
};

/**
 * "O que pesa na matrícula": prioridades citadas pelos visitantes na conversa com o assistente virtual.
 * Fica oculto enquanto não há nenhuma conversa concluída (e nenhum filtro de curso aplicado).
 */
function PrioritiesCard({ courses }: { courses: Course[] }) {
  const [courseId, setCourseId] = useState('');

  const prioritiesQuery = useQuery({
    queryKey: queryKeys.analyticsPriorities(courseId || undefined),
    queryFn: () => v1Api<PrioritiesPayload>(`/analytics/priorities${courseId ? `?courseId=${courseId}` : ''}`),
  });

  const items = prioritiesQuery.data?.items ?? [];
  const respondents = prioritiesQuery.data?.respondents ?? 0;
  if (!courseId && !items.length) return null;

  return (
    <Card>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="font-semibold tracking-tight text-ink">O que pesa na matrícula</h2>
          <p className="text-sm text-ink-muted">
            Prioridades citadas na conversa com o assistente virtual
            {respondents ? ` · ${respondents} ${respondents === 1 ? 'visitante' : 'visitantes'}` : ''}.
          </p>
        </div>
        <div className="sm:w-64">
          <label htmlFor="priorities-course" className="sr-only">
            Filtrar por curso
          </label>
          <Select id="priorities-course" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
            <option value="">Todos os cursos</option>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {prioritiesQuery.isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : prioritiesQuery.isError ? (
        <p className="text-sm text-danger-700">{messageOf(prioritiesQuery.error)}</p>
      ) : !items.length ? (
        <p className="text-sm text-ink-muted">Nenhuma prioridade registrada para este curso.</p>
      ) : (
        <div className="text-ink-muted" style={{ height: Math.max(180, items.length * 52) }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={items} layout="vertical" margin={{ left: 8, right: 16 }}>
              <CartesianGrid className="text-slate-200" stroke="currentColor" horizontal={false} />
              <XAxis type="number" allowDecimals={false} tick={{ fill: 'currentColor', fontSize: 12 }} axisLine={false} tickLine={false} />
              <YAxis className="text-ink" type="category" dataKey="label" width={210} tick={{ fill: 'currentColor', fontSize: 12 }} axisLine={false} tickLine={false} />
              <Tooltip />
              <Legend />
              <Bar dataKey="mentions" name="Citaram" fill="currentColor" className="text-support-600" radius={[0, 6, 6, 0]} />
              <Bar dataKey="top1" name="1ª prioridade" fill="currentColor" className="text-insight-600" radius={[0, 6, 6, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

export function DashboardPage() {
  const range = useMemo(() => {
    const start = startOfDay(addDays(new Date(), -30));
    const end = startOfDay(addDays(new Date(), 90));
    return {
      from: format(start, 'yyyy-MM-dd'),
      to: format(end, 'yyyy-MM-dd'),
      label: `${format(start, "dd 'de' MMMM", { locale: ptBR })} a ${format(end, "dd 'de' MMMM", { locale: ptBR })}`,
    };
  }, []);

  const overviewQuery = useQuery({
    queryKey: queryKeys.analyticsOverview({ from: range.from, to: range.to }),
    queryFn: () => v1Api<KpiRow[]>(`/analytics/overview?from=${range.from}&to=${range.to}`),
  });

  const visitsQuery = useQuery({
    queryKey: queryKeys.visits({ dash: '1' }),
    queryFn: () => v1Api<{ data: VisitRow[]; total: number }>('/visits?pageSize=100'),
  });

  const coursesQuery = useQuery({
    queryKey: queryKeys.courses(),
    queryFn: () => v1Api<Course[]>('/courses'),
  });

  const staffQuery = useQuery({
    queryKey: queryKeys.users(),
    queryFn: () => v1Api<{ data: Staff[] }>('/users?pageSize=100'),
  });

  const rows = overviewQuery.data ?? [];
  const totals = useMemo(() => {
    const sum = { agendadas: 0, confirmadas: 0, realizadas: 0, ausentes: 0, canceladas: 0, reagendadas: 0 };
    for (const row of rows) {
      for (const key of COUNT_KEYS) sum[key] += num(row[key]);
    }
    const attended = sum.realizadas + sum.ausentes;
    return {
      ...sum,
      comparecimento: attended > 0 ? sum.realizadas / attended : null,
      cancelamento: sum.agendadas + sum.canceladas > 0 ? sum.canceladas / (sum.agendadas + sum.canceladas) : null,
      reagendamento: sum.agendadas + sum.canceladas > 0 ? sum.reagendadas / (sum.agendadas + sum.canceladas) : null,
    };
  }, [rows]);

  const byDay = useMemo(() => {
    const map = new Map<string, { day: string; label: string; agendadas: number; confirmadas: number; realizadas: number }>();
    for (const row of rows) {
      const current = map.get(row.day) ?? {
        day: row.day,
        label: format(new Date(`${row.day}T12:00:00`), 'dd/MM', { locale: ptBR }),
        agendadas: 0,
        confirmadas: 0,
        realizadas: 0,
      };
      current.agendadas += num(row.agendadas);
      current.confirmadas += num(row.confirmadas);
      current.realizadas += num(row.realizadas);
      map.set(row.day, current);
    }
    return [...map.values()].sort((a, b) => a.day.localeCompare(b.day));
  }, [rows]);

  const courseName = useMemo(() => {
    const map = new Map((coursesQuery.data ?? []).map((course) => [course.id, course.name]));
    return (id: string | null) => (id ? map.get(id) ?? 'Curso' : 'Sem curso');
  }, [coursesQuery.data]);

  const promoterName = useMemo(() => {
    const map = new Map((staffQuery.data?.data ?? []).map((user) => [user.id, user.full_name]));
    return (id: string | null) => (id ? map.get(id) ?? 'Promotor' : 'Sem promotor');
  }, [staffQuery.data]);

  const byCourse = useMemo(() => {
    const map = new Map<string, { id: string; name: string; agendadas: number; confirmadas: number; realizadas: number }>();
    for (const row of rows) {
      const id = row.course_id ?? 'none';
      const current = map.get(id) ?? { id, name: courseName(row.course_id), agendadas: 0, confirmadas: 0, realizadas: 0 };
      current.agendadas += num(row.agendadas);
      current.confirmadas += num(row.confirmadas);
      current.realizadas += num(row.realizadas);
      map.set(id, current);
    }
    return [...map.values()].sort((a, b) => b.agendadas - a.agendadas);
  }, [rows, courseName]);

  const byPromoter = useMemo(() => {
    const map = new Map<string, { id: string; name: string; agendadas: number; confirmadas: number; realizadas: number; ausentes: number }>();
    for (const row of rows) {
      const id = row.promoter_id ?? 'none';
      const current = map.get(id) ?? {
        id,
        name: promoterName(row.promoter_id),
        agendadas: 0,
        confirmadas: 0,
        realizadas: 0,
        ausentes: 0,
      };
      current.agendadas += num(row.agendadas);
      current.confirmadas += num(row.confirmadas);
      current.realizadas += num(row.realizadas);
      current.ausentes += num(row.ausentes);
      map.set(id, current);
    }
    return [...map.values()].sort((a, b) => b.agendadas - a.agendadas);
  }, [rows, promoterName]);

  const queue = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const visit of visitsQuery.data?.data ?? []) {
      counts[visit.status] = (counts[visit.status] ?? 0) + 1;
    }
    return counts;
  }, [visitsQuery.data]);

  const cards = [
    { label: 'Agendadas', value: totals.agendadas, hint: 'Visitas no período, exceto canceladas' },
    { label: 'Confirmadas', value: totals.confirmadas, hint: 'Equipe definida' },
    { label: 'Realizadas', value: totals.realizadas, hint: 'Tour concluído' },
    { label: 'Ausentes', value: totals.ausentes, hint: 'Candidato não compareceu' },
    { label: 'Canceladas', value: totals.canceladas, hint: 'Fora da operação' },
    { label: 'Reagendadas', value: totals.reagendadas, hint: 'Mudaram de horário' },
    { label: 'Aguardando promotor', value: queue.aguardando_promotor ?? 0, hint: 'Fila atual' },
    { label: 'Aguardando professor', value: queue.aguardando_professor ?? 0, hint: 'Fila atual' },
  ];

  const rates = [
    { label: 'Comparecimento', value: totals.comparecimento },
    { label: 'Cancelamento', value: totals.cancelamento },
    { label: 'Reagendamento', value: totals.reagendamento },
  ];

  const hasData = rows.length > 0 || (visitsQuery.data?.total ?? 0) > 0;

  return (
    <div className="space-y-6">
      <PageHeader title="Dashboard" description={`Indicadores de ${range.label}.`} />

      {overviewQuery.isLoading && visitsQuery.isLoading ? (
        <div className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-4" role="status" aria-live="polite" aria-busy="true">
          <span className="sr-only">Carregando…</span>
          {Array.from({ length: 8 }, (_, index) => (
            <Skeleton key={index} className="h-28" />
          ))}
        </div>
      ) : (
        <>
          {overviewQuery.isError ? <p className="text-sm text-danger-700">{messageOf(overviewQuery.error)}</p> : null}
          {visitsQuery.isError ? <p className="text-sm text-danger-700">{messageOf(visitsQuery.error)}</p> : null}

          <div className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {cards.map((card) => (
              <Card key={card.label} className="space-y-1">
                <p className="text-sm text-ink-muted">{card.label}</p>
                <p className={`text-4xl font-bold tabular-nums tracking-tight ${KPI_TONE[card.label] ?? 'text-ink'}`}>{card.value}</p>
                <p className="text-xs text-ink-muted">{card.hint}</p>
              </Card>
            ))}
          </div>
        </>
      )}

      {!hasData && !overviewQuery.isLoading ? (
        <EmptyState title="Sem visitas no período" description="Quando houver agendamentos, os indicadores aparecem aqui." />
      ) : overviewQuery.isLoading ? null : (
        <div className="grid gap-4 xl:grid-cols-3">
          <Card className="xl:col-span-2">
            <h2 className="font-semibold tracking-tight text-ink">Visitas por dia</h2>
            <p className="mb-4 text-sm text-ink-muted">Agendadas, confirmadas e realizadas.</p>
            {byDay.length ? (
              <div className="h-72 text-ink-muted">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={byDay}>
                    <CartesianGrid className="text-slate-200" stroke="currentColor" vertical={false} />
                    <XAxis dataKey="label" tick={{ fill: 'currentColor', fontSize: 12 }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fill: 'currentColor', fontSize: 12 }} axisLine={false} tickLine={false} />
                    <Tooltip />
                    <Bar dataKey="agendadas" name="Agendadas" fill="currentColor" className="text-brand-300" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="confirmadas" name="Confirmadas" fill="currentColor" className="text-success-600" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="realizadas" name="Realizadas" fill="currentColor" className="text-success-700" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="text-sm text-ink-muted">Nenhum dia com visita neste intervalo.</p>
            )}
          </Card>

          <Card className="space-y-5">
            <div>
              <h2 className="font-semibold tracking-tight text-ink">Taxas</h2>
              <p className="text-sm text-ink-muted">Calculadas sobre o período.</p>
            </div>
            {rates.map((rate) => (
              <div key={rate.label} className="space-y-1">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-ink-muted">{rate.label}</span>
                  <span className="font-semibold tabular-nums text-ink">{formatPercent(rate.value)}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full ${RATE_TONE[rate.label] ?? 'bg-brand-700'}`}
                    style={{ width: `${Math.round((rate.value ?? 0) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
            <div className="border-t border-slate-100 pt-4 text-sm text-ink-muted">
              <p>
                Em atendimento agora: <span className="font-semibold text-support-700">{queue.em_atendimento ?? 0}</span>
              </p>
              <p>Total listado na operação: {visitsQuery.data?.total ?? 0}</p>
            </div>
          </Card>
        </div>
      )}

      <PrioritiesCard courses={coursesQuery.data ?? []} />

      {byCourse.length ? (
        <Card>
          <h2 className="mb-4 font-semibold tracking-tight text-ink">Por curso</h2>
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-ink-muted">
                <tr>
                  <th className="py-2 pr-4 font-medium">Curso</th>
                  <th className="py-2 pr-4 font-medium">Agendadas</th>
                  <th className="py-2 pr-4 font-medium">Confirmadas</th>
                  <th className="py-2 font-medium">Realizadas</th>
                </tr>
              </thead>
              <tbody className="stagger">
                {byCourse.map((row) => (
                  <tr key={row.id} className="border-t border-slate-100">
                    <td className="py-3.5 pr-4 font-medium text-ink">{row.name}</td>
                    <td className="py-3.5 pr-4 tabular-nums text-brand-800">{row.agendadas}</td>
                    <td className="py-3.5 pr-4 tabular-nums text-success-800">{row.confirmadas}</td>
                    <td className="py-3.5 tabular-nums text-success-800">{row.realizadas}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {byPromoter.length ? (
        <Card>
          <h2 className="mb-4 font-semibold tracking-tight text-ink">Por promotor</h2>
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-ink-muted">
                <tr>
                  <th className="py-2 pr-4 font-medium">Promotor</th>
                  <th className="py-2 pr-4 font-medium">Agendadas</th>
                  <th className="py-2 pr-4 font-medium">Confirmadas</th>
                  <th className="py-2 pr-4 font-medium">Realizadas</th>
                  <th className="py-2 font-medium">Ausentes</th>
                </tr>
              </thead>
              <tbody className="stagger">
                {byPromoter.map((row) => (
                  <tr key={row.id} className="border-t border-slate-100">
                    <td className="py-3.5 pr-4 font-medium text-ink">{row.name}</td>
                    <td className="py-3.5 pr-4 tabular-nums">{row.agendadas}</td>
                    <td className="py-3.5 pr-4 tabular-nums">{row.confirmadas}</td>
                    <td className="py-3.5 pr-4 tabular-nums">{row.realizadas}</td>
                    <td className="py-3.5 tabular-nums text-alert-800">{row.ausentes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
