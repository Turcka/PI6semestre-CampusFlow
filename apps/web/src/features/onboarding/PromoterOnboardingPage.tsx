import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { Button, Card, PageHeader, Skeleton, StackSkeleton, Stepper } from '@/components/ui';
import { ONBOARDING_LABELS, homeForRole, useAuth } from '@/features/auth/AuthProvider';
import { ChatbotConversation } from '@/features/chatbot/ChatbotConversation';
import { PersonalDataCard } from '@/features/profiles/PersonalDataCard';
import { ApiError, v1Api } from '@/lib/api';

type StartResponse = { sessionId: string; resumed: boolean };
type ReviewResponse = {
  answers: Array<{
    id: string;
    value: { value?: string | number; values?: string[] };
    chatbot_questions?: { prompt?: string; options?: Array<{ value: string | number; label?: string }> } | null;
  }>;
};

const PROMOTER_STEPS = ['Dados pessoais', 'Questionário', 'Revisão', 'Concluído'];
// professor não tem o passo de foto/nascimento: o questionário é a única trava
const PROFESSOR_STEPS = ['Questionário', 'Revisão', 'Concluído'];

function answerLabel(answer: ReviewResponse['answers'][number]) {
  const options = answer.chatbot_questions?.options ?? [];
  const labelFor = (v: string | number) => options.find((o) => String(o.value) === String(v))?.label ?? String(v);
  if (answer.value.values) return answer.value.values.map(labelFor).join(', ');
  if (answer.value.value !== undefined) return labelFor(answer.value.value);
  return '—';
}

function AnswerList({ answers }: { answers: ReviewResponse['answers'] }) {
  if (!answers.length) return <p className="text-sm text-ink-muted">Nenhuma resposta registrada.</p>;
  return (
    <dl className="divide-y divide-slate-100">
      {answers.map((answer) => (
        <div key={answer.id} className="py-2">
          <dt className="text-xs uppercase tracking-wide text-ink-muted">{answer.chatbot_questions?.prompt}</dt>
          <dd className="text-sm text-ink">{answerLabel(answer)}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Questionário obrigatório de quem recebe visitas.
 * Promotor: dados pessoais (foto + nascimento) → questionário comportamental → revisão → conclusão.
 * Professor: questionário de perfil → revisão → conclusão; depois de concluído, a mesma tela
 * (aba "Questionário") mostra as respostas atuais e permite refazer.
 * Enquanto não concluir, o guard bloqueia o restante do app.
 */
export function PromoterOnboardingPage() {
  const { me, refresh } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const redo = searchParams.get('refazer') === '1';

  const onboarding = me?.onboarding;
  const isProfessor = me?.profile.role === 'professor';
  const basePath = isProfessor ? '/professors/me/onboarding' : '/promoters/me/onboarding';
  const personalDone =
    isProfessor ||
    (Boolean(onboarding) && !['birth_date', 'underage', 'avatar'].some((k) => onboarding!.missing.includes(k)));
  const testDone = isProfessor
    ? Boolean(onboarding) && !onboarding!.missing.includes('onboarding')
    : Boolean(onboarding) && !['onboarding', 'behavioral_test', 'behavioral_test_expired'].some((k) => onboarding!.missing.includes(k));

  const [step, setStep] = useState<0 | 1 | 2 | 3>(0);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // posiciona o passo inicial conforme o que já está pronto
  useEffect(() => {
    if (!onboarding) return;
    if (onboarding.completed && !redo) setStep(3);
    else if (personalDone) setStep((s) => (s === 0 ? 1 : s));
  }, [onboarding, personalDone, redo]);

  const startMutation = useMutation({
    mutationFn: () => v1Api<StartResponse>(`${basePath}/session`, { method: 'POST' }),
    onSuccess: (data) => {
      setError(null);
      setSessionId(data.sessionId);
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Não foi possível iniciar o questionário.'),
  });

  useEffect(() => {
    if (step === 1 && !sessionId && !startMutation.isPending && !startMutation.isError) startMutation.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, sessionId]);

  const reviewQuery = useQuery({
    queryKey: ['staff-onboarding', 'review', sessionId],
    queryFn: () => v1Api<ReviewResponse>(`${basePath}/session/${sessionId}/review`),
    enabled: step === 2 && Boolean(sessionId),
  });

  // respostas que estão valendo hoje no match (última sessão concluída do professor)
  const currentSessionId = onboarding?.sessionId ?? null;
  const currentAnswersQuery = useQuery({
    queryKey: ['staff-onboarding', 'current', currentSessionId],
    queryFn: () => v1Api<ReviewResponse>(`${basePath}/session/${currentSessionId}/review`),
    enabled: isProfessor && step === 3 && Boolean(currentSessionId),
  });

  const completeMutation = useMutation({
    mutationFn: () => v1Api(`${basePath}/session/${sessionId}/complete`, { method: 'POST' }),
    onSuccess: async () => {
      setError(null);
      await refresh();
      await queryClient.invalidateQueries({ queryKey: ['promoter', 'me'] });
      setStep(3);
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Não foi possível concluir o onboarding.'),
  });

  function restartQuestionnaire() {
    setSessionId(null);
    setError(null);
    startMutation.reset();
    completeMutation.reset();
    setStep(1);
  }

  if (!me) return <StackSkeleton rows={3} />;
  if (me.profile.role !== 'promotor' && me.profile.role !== 'professor') {
    navigate(homeForRole(me.profile.role), { replace: true });
    return null;
  }

  const stepOffset = isProfessor ? 1 : 0;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        title={isProfessor ? 'Questionário de perfil' : 'Onboarding do promotor'}
        description={
          isProfessor
            ? 'Suas respostas dizem ao match com quais visitantes você combina. Leva cerca de 3 minutos e pode ser refeito quando quiser.'
            : 'Antes de receber visitas precisamos da sua foto, data de nascimento e do questionário comportamental (válido por 6 meses).'
        }
      />

      <Stepper steps={isProfessor ? PROFESSOR_STEPS : PROMOTER_STEPS} current={Math.max(step - stepOffset, 0)} />

      <div key={step} className="step-swap space-y-5">
      {onboarding && !onboarding.completed ? (
        <Card className="border-warm-200 bg-warm-50">
          <p className="text-sm font-medium text-warm-900">
            {isProfessor ? 'Antes de usar a plataforma, responda o questionário:' : 'Pendências para ficar apto:'}
          </p>
          <ul className="mt-1 list-disc pl-5 text-sm text-warm-900">
            {onboarding.missing.map((key) => (
              <li key={key}>{ONBOARDING_LABELS[key] ?? key}</li>
            ))}
          </ul>
        </Card>
      ) : null}

      {error ? <p className="text-sm text-danger-700">{error}</p> : null}

      {step === 0 && !isProfessor ? (
        <div className="space-y-3">
          <PersonalDataCard
            title="Passo 1 — Foto e dados pessoais"
            description="Sua foto aparece para o visitante no agendamento. Promotores precisam ter 18 anos ou mais."
            requireAdult
          />
          <div className="flex justify-end">
            <Button disabled={!personalDone} onClick={() => setStep(1)}>
              Continuar para o questionário
            </Button>
          </div>
          {!personalDone ? <p className="text-right text-xs text-ink-muted">Envie a foto e informe a data de nascimento para continuar.</p> : null}
        </div>
      ) : null}

      {step === 1 ? (
        <div className="space-y-3">
          <Card>
            <h2 className="text-base font-semibold tracking-tight text-ink">
              Passo {2 - stepOffset} — {isProfessor ? 'Questionário de perfil' : 'Questionário comportamental'}
            </h2>
            <p className="text-sm text-ink-muted">
              Suas respostas alimentam o perfil usado pelo match com os visitantes. Leva cerca de 3 minutos.
            </p>
          </Card>
          {sessionId ? (
            <ChatbotConversation
              sessionId={sessionId}
              endpoint={{ basePath: `${basePath}/session/${sessionId}`, mode: 'authenticated' }}
              finishLabel="Revisar respostas"
              onFinished={() => setStep(2)}
            />
          ) : startMutation.isError ? (
            <Button variant="secondary" onClick={() => startMutation.mutate()}>
              Tentar novamente
            </Button>
          ) : (
            <div role="status" aria-live="polite">
              <span className="sr-only">Preparando questionário…</span>
              <Skeleton className="h-28 w-full" />
            </div>
          )}
          {isProfessor ? (
            onboarding?.completed ? (
              <Button variant="ghost" onClick={() => setStep(3)}>
                ‹ Manter as respostas atuais
              </Button>
            ) : null
          ) : (
            <Button variant="ghost" onClick={() => setStep(0)}>
              ‹ Voltar aos dados pessoais
            </Button>
          )}
        </div>
      ) : null}

      {step === 2 ? (
        <div className="space-y-3">
          <Card className="space-y-3">
            <h2 className="text-base font-semibold tracking-tight text-ink">Passo {3 - stepOffset} — Revise suas respostas</h2>
            {reviewQuery.isLoading ? <Skeleton className="h-24 w-full" /> : null}
            {reviewQuery.data ? <AnswerList answers={reviewQuery.data.answers} /> : null}
          </Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant="ghost" onClick={() => setStep(1)}>
              ‹ Voltar
            </Button>
            <Button disabled={completeMutation.isPending || !reviewQuery.data?.answers.length} onClick={() => completeMutation.mutate()}>
              {completeMutation.isPending ? 'Concluindo…' : isProfessor ? 'Salvar respostas' : 'Concluir onboarding'}
            </Button>
          </div>
        </div>
      ) : null}

      {step === 3 && isProfessor && onboarding?.completed ? (
        <Card className="space-y-4">
          {completeMutation.isSuccess ? (
            <p className="rounded-xl bg-success-50 px-3 py-2 text-sm font-medium text-success-800">
              Respostas salvas. Seu perfil de match foi atualizado.
            </p>
          ) : null}
          <div>
            <h2 className="text-base font-semibold tracking-tight text-ink">Suas respostas atuais</h2>
            <p className="text-sm text-ink-muted">
              É com este perfil que o match escolhe os visitantes para você. Ao refazer, as respostas novas só passam a valer
              quando você salvar.
            </p>
          </div>
          {currentAnswersQuery.isLoading ? <Skeleton className="h-24 w-full" /> : null}
          {currentAnswersQuery.isError ? (
            <p className="text-sm text-danger-700">Não foi possível carregar suas respostas.</p>
          ) : null}
          {currentAnswersQuery.data ? <AnswerList answers={currentAnswersQuery.data.answers} /> : null}
          {!currentSessionId ? (
            <p className="text-sm text-ink-muted">Seu perfil foi cadastrado pela administração, sem respostas registradas aqui.</p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button onClick={restartQuestionnaire}>Refazer questionário</Button>
            <Link to={homeForRole('professor')}>
              <Button variant="secondary">Ir para solicitações</Button>
            </Link>
          </div>
        </Card>
      ) : null}

      {step === 3 && !(isProfessor && onboarding?.completed) ? (
        <Card className="space-y-3 border-success-200 bg-success-50 text-center">
          <h2 className="text-lg font-semibold tracking-tight text-success-800">
            {onboarding?.completed ? 'Você está apto a receber visitas!' : 'Onboarding registrado'}
          </h2>
          <p className="text-sm text-success-800">
            {onboarding?.completed
              ? 'A partir de agora você entra no match automático e pode ser escalado pela administração.'
              : 'Ainda há pendências listadas acima. Resolva-as para ficar apto.'}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <Link to={homeForRole(me.profile.role)}>
              <Button disabled={!onboarding?.completed}>{isProfessor ? 'Ir para solicitações' : 'Ir para convocações'}</Button>
            </Link>
            <Link to="/app/meu-perfil">
              <Button variant="secondary">Ver meu perfil</Button>
            </Link>
            {testDone ? (
              <Button variant="ghost" onClick={restartQuestionnaire}>
                Refazer questionário
              </Button>
            ) : null}
          </div>
        </Card>
      ) : null}
      </div>
    </div>
  );
}
