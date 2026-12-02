import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { Link } from 'react-router-dom';

import { Button, Card, Input, Label, PageHeader, StackSkeleton, Textarea } from '@/components/ui';
import { ONBOARDING_LABELS, useAuth } from '@/features/auth/AuthProvider';
import { v1Api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

import { PersonalDataCard } from './PersonalDataCard';

/** Checklist de aptidão. Promotor exige foto e idade; professor, o questionário de perfil. */
export function EligibilityChecklist() {
  const { me } = useAuth();
  const onboarding = me?.onboarding;
  if (!onboarding) return null;

  const isProfessor = me?.profile.role === 'professor';
  const items: Array<{ key: string; ok: boolean; label: string }> = isProfessor
    ? [
        {
          key: 'onboarding',
          ok: !onboarding.missing.includes('onboarding'),
          label: 'Questionário de perfil concluído',
        },
      ]
    : [
        {
          key: 'birth_date',
          ok: !onboarding.missing.includes('birth_date') && !onboarding.missing.includes('underage'),
          label: 'Data de nascimento informada (18+)',
        },
        { key: 'avatar', ok: !onboarding.missing.includes('avatar'), label: 'Foto de perfil enviada' },
        {
          key: 'onboarding',
          ok:
            !onboarding.missing.includes('onboarding') &&
            !onboarding.missing.includes('behavioral_test') &&
            !onboarding.missing.includes('behavioral_test_expired'),
          label: 'Questionário de onboarding concluído',
        },
      ];

  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight text-ink">Aptidão para visitas</h2>
        <span
          className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
            onboarding.completed ? 'bg-success-100 text-success-800' : 'bg-warm-100 text-warm-800'
          }`}
        >
          {onboarding.completed ? 'Apto' : 'Pendente'}
        </span>
      </div>
      <ul className="space-y-1.5 text-sm">
        {items.map((item) => (
          <li key={item.key} className="flex items-center gap-2">
            <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] ${item.ok ? 'bg-success-100 text-success-700' : 'bg-warm-100 text-warm-700'}`} aria-hidden="true">
              {item.ok ? '✓' : '•'}
            </span>
            <span className={item.ok ? 'text-ink-muted' : 'text-ink'}>{item.label}</span>
          </li>
        ))}
      </ul>
      {onboarding.missing.includes('underage') ? <p className="text-sm text-danger-700">{ONBOARDING_LABELS.underage}</p> : null}
      {onboarding.testExpiresAt ? (
        <p className="text-xs text-ink-muted">
          Teste comportamental válido até {formatDateTime(onboarding.testExpiresAt)}.
        </p>
      ) : null}
      {!onboarding.completed ? (
        <Link to="/app/onboarding">
          <Button variant="secondary">Completar onboarding</Button>
        </Link>
      ) : (
        <Link to="/app/onboarding?refazer=1">
          <Button variant="ghost">Refazer questionário</Button>
        </Link>
      )}
    </Card>
  );
}

export function PromoterProfilePage() {
  const { me } = useAuth();
  const queryClient = useQueryClient();
  const [bio, setBio] = useState('');
  const [maxVisits, setMaxVisits] = useState(1);
  const [acceptsAutoMatch, setAcceptsAutoMatch] = useState(true);

  const profileQuery = useQuery({
    queryKey: ['promoter', 'me', me?.profile.id],
    queryFn: () => v1Api<{ promoter_profiles?: { bio?: string; max_visits_per_day?: number; accepts_auto_match?: boolean } | Array<{ bio?: string; max_visits_per_day?: number; accepts_auto_match?: boolean }> }>(`/promoters/${me!.profile.id}`),
    enabled: Boolean(me?.profile.id),
  });

  useEffect(() => {
    const raw = profileQuery.data?.promoter_profiles;
    const profile = Array.isArray(raw) ? raw[0] : raw;
    if (!profile) return;
    setBio(profile.bio ?? '');
    setMaxVisits(profile.max_visits_per_day ?? 1);
    setAcceptsAutoMatch(profile.accepts_auto_match !== false);
  }, [profileQuery.data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      v1Api('/promoters/me/profile', {
        method: 'PUT',
        body: JSON.stringify({
          bio,
          maxVisitsPerDay: maxVisits,
          acceptsAutoMatch,
        }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['promoter', 'me'] });
    },
  });

  if (profileQuery.isLoading) {
    return (
      <div className="stagger space-y-4">
        <PageHeader title="Meu perfil de promotor" description="Foto, dados pessoais e preferências usadas pelo motor de match." />
        <StackSkeleton rows={3} />
      </div>
    );
  }

  return (
    <div className="stagger space-y-4">
      <PageHeader title="Meu perfil de promotor" description="Foto, dados pessoais e preferências usadas pelo motor de match." />
      <EligibilityChecklist />
      <PersonalDataCard requireAdult description="Foto e data de nascimento são obrigatórias para receber visitas." />
      <Card className="space-y-3">
        <h2 className="text-base font-semibold tracking-tight text-ink">Preferências de atendimento</h2>
        <div>
          <Label>Bio</Label>
          <Textarea value={bio} onChange={(e) => setBio(e.target.value)} />
        </div>
        <div>
          <Label>Máximo de visitas por dia</Label>
          <Input type="number" min={1} max={20} value={maxVisits} onChange={(e) => setMaxVisits(Number(e.target.value))} />
          <p className="mt-1 text-xs text-ink-muted">Padrão da instituição: 1 visita por dia.</p>
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm text-ink">
          <input type="checkbox" className="h-5 w-5 accent-brand-700" checked={acceptsAutoMatch} onChange={(e) => setAcceptsAutoMatch(e.target.checked)} />
          Aceitar match automático
        </label>
        <Button disabled={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
          Salvar
        </Button>
      </Card>
    </div>
  );
}

export function ProfessorProfilePage() {
  const { me, refresh } = useAuth();
  const [courseIds, setCourseIds] = useState<string[]>([]);
  const [topics, setTopics] = useState('');
  const [acceptsVisits, setAcceptsVisits] = useState(true);
  const [isSubstitute, setIsSubstitute] = useState(false);

  const coursesQuery = useQuery({
    queryKey: queryKeys.courses(),
    queryFn: () => v1Api<Array<{ id: string; name: string }>>('/courses'),
  });

  useEffect(() => {
    setCourseIds(me?.courseIds ?? []);
  }, [me?.courseIds]);

  const courses = coursesQuery.data ?? [];

  function toggleCourse(id: string) {
    setCourseIds((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const selected = courses.filter((course) => courseIds.includes(course.id));
      return v1Api('/professors/me/profile', {
        method: 'PUT',
        body: JSON.stringify({
          area: selected.map((course) => course.name).join(', ') || null,
          courseIds,
          topics: topics
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean),
          acceptsVisits,
          isSubstitute,
        }),
      });
    },
    onSuccess: () => {
      void refresh();
    },
  });

  if (coursesQuery.isLoading) {
    return (
      <div className="stagger space-y-4">
        <PageHeader title="Meu perfil de professor" description="Quando e como você pode participar das visitas." />
        <StackSkeleton rows={2} />
      </div>
    );
  }

  return (
    <div className="stagger space-y-4">
      <PageHeader title="Meu perfil de professor" description="O questionário de perfil define com quais visitantes você combina." />
      <PersonalDataCard />
      <EligibilityChecklist />
      <Card className="space-y-3">
        <div>
          <Label>Área</Label>
          <div className="mt-2 flex flex-wrap gap-2">
            {courses.map((course) => {
              const active = courseIds.includes(course.id);
              return (
                <button
                  key={course.id}
                  type="button"
                  onClick={() => toggleCourse(course.id)}
                  className={`lift min-h-11 rounded-full px-3 py-1.5 text-sm font-medium ${
                    active ? 'bg-brand-700 text-white' : 'bg-canvas text-ink ring-1 ring-slate-200'
                  }`}
                >
                  {course.name}
                </button>
              );
            })}
            {!courses.length ? <p className="text-sm text-ink-muted">Nenhum curso cadastrado.</p> : null}
          </div>
        </div>
        <div>
          <Label>Temas (separados por vírgula)</Label>
          <Input value={topics} onChange={(e) => setTopics(e.target.value)} />
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm text-ink">
          <input type="checkbox" className="h-5 w-5 accent-brand-700" checked={acceptsVisits} onChange={(e) => setAcceptsVisits(e.target.checked)} />
          Aceita visitas
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm text-ink">
          <input type="checkbox" className="h-5 w-5 accent-brand-700" checked={isSubstitute} onChange={(e) => setIsSubstitute(e.target.checked)} />
          Pode atuar como substituto
        </label>
        <Button disabled={saveMutation.isPending || !courseIds.length} onClick={() => saveMutation.mutate()}>
          Salvar
        </Button>
        {saveMutation.isSuccess ? <p className="text-sm text-success-700">Perfil atualizado.</p> : null}
        {saveMutation.isError ? <p className="text-sm text-danger-700">{(saveMutation.error as Error).message}</p> : null}
      </Card>
    </div>
  );
}
