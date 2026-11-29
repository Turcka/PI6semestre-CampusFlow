import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';

import { Button, Card, Skeleton, Textarea } from '@/components/ui';
import { ApiError, publicApi, v1Api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';

type Question = {
  id: string;
  key: string;
  prompt: string;
  kind: 'single_choice' | 'multi_choice' | 'scale' | 'free_text';
  options: Array<{
    value: string | number;
    label?: string;
    interests?: string[];
    traits?: Record<string, number>;
    focus?: string;
  }>;
  order_index?: number;
};

type NextResponse = {
  question: Question | null;
  progress: number;
  isLast: boolean;
};

type Endpoint = {
  /** Caminho base da sessão (sem `/next` ou `/answers`). */
  basePath: string;
  /** `public` usa /api/v1/public (candidato); `authenticated` usa /api/v1 com JWT (promotor). */
  mode: 'public' | 'authenticated';
};

type Props = {
  sessionId: string;
  onFinished: () => void;
  /** Padrão: sessão pública do candidato em /chatbot/sessions/:id. */
  endpoint?: Endpoint;
  finishLabel?: string;
  /** Token do portal do candidato (sessão pública): enviado em `X-Candidate-Token`. */
  candidateToken?: string;
};

export function ChatbotConversation({ sessionId, onFinished, endpoint, finishLabel = 'Ir para revisão', candidateToken }: Props) {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Array<string | number>>([]);
  const [text, setText] = useState('');
  const [history, setHistory] = useState<Array<{ prompt: string; answer: string }>>([]);
  const [error, setError] = useState<string | null>(null);

  const basePath = endpoint?.basePath ?? `/chatbot/sessions/${sessionId}`;
  const request = endpoint?.mode === 'authenticated' ? v1Api : publicApi;

  const nextQuery = useQuery({
    queryKey: [...queryKeys.chatbotNext(sessionId), basePath],
    queryFn: () => request<NextResponse>(`${basePath}/next`, { candidateToken }),
  });

  const answerMutation = useMutation({
    mutationFn: async (payload: { questionId: string; value: unknown; prompt: string; answerLabel: string }) => {
      await request(`${basePath}/answers`, {
        method: 'POST',
        candidateToken,
        body: JSON.stringify({ questionId: payload.questionId, value: payload.value }),
      });
      return payload;
    },
    onSuccess: async (payload) => {
      setError(null);
      setHistory((prev) => [...prev, { prompt: payload.prompt, answer: payload.answerLabel }]);
      setSelected([]);
      setText('');
      await queryClient.invalidateQueries({ queryKey: queryKeys.chatbotNext(sessionId) });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Não foi possível salvar a resposta.'),
  });

  const question = nextQuery.data?.question ?? null;
  const progress = nextQuery.data?.progress ?? 0;

  const options = useMemo(() => question?.options ?? [], [question]);

  async function submitCurrent() {
    if (!question) {
      onFinished();
      return;
    }

    let value: unknown;
    let answerLabel = '';

    if (question.kind === 'single_choice') {
      if (!selected[0]) return;
      value = { value: selected[0] };
      answerLabel = options.find((o) => String(o.value) === String(selected[0]))?.label ?? String(selected[0]);
    } else if (question.kind === 'multi_choice') {
      if (!selected.length) return;
      value = { values: selected.map(String) };
      answerLabel = selected
        .map((v) => options.find((o) => String(o.value) === String(v))?.label ?? String(v))
        .join(', ');
    } else if (question.kind === 'scale') {
      if (!selected[0]) return;
      value = { value: Number(selected[0]) };
      answerLabel = String(selected[0]);
    } else {
      if (!text.trim()) return;
      value = { value: text.trim() };
      answerLabel = text.trim();
    }

    try {
      await answerMutation.mutateAsync({
        questionId: question.id,
        value,
        prompt: question.prompt,
        answerLabel,
      });
    } catch {
      // erro já exibido via estado `error`
    }
  }

  if (nextQuery.isLoading) {
    return (
      <div className="space-y-3" role="status" aria-live="polite" aria-busy="true">
        <span className="sr-only">Preparando perguntas…</span>
        <Skeleton className="h-2 w-full" />
        <Skeleton className="h-16 w-4/5" />
        <Skeleton className="ml-auto h-12 w-2/3" />
        <Skeleton className="h-28 w-full" />
      </div>
    );
  }

  if (nextQuery.isError) {
    return (
      <Card className="space-y-2">
        <p className="text-sm text-danger-700">
          {nextQuery.error instanceof ApiError ? nextQuery.error.message : 'Não foi possível carregar as perguntas.'}
        </p>
        <Button variant="secondary" onClick={() => void nextQuery.refetch()}>
          Tentar novamente
        </Button>
      </Card>
    );
  }

  if (!question) {
    return (
      <Card className="space-y-4">
        <p className="text-sm text-ink-muted">Questionário concluído. Vamos revisar suas respostas.</p>
        <Button onClick={onFinished}>{finishLabel}</Button>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="h-2 overflow-hidden rounded-full bg-brand-100">
        <div className="h-full rounded-full bg-brand-700 transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${Math.round(progress * 100)}%` }} />
      </div>

      <div className="space-y-3" aria-live="polite">
        {history.slice(-4).map((item, index) => (
          <div key={`${item.prompt}-${index}`} className="space-y-2">
            <div className="max-w-[90%] rounded-2xl rounded-bl-md bg-brand-700 px-4 py-3 text-sm text-white shadow-sm">
              {item.prompt}
            </div>
            <div className="ml-auto max-w-[85%] rounded-2xl rounded-br-md border border-support-400 bg-white px-4 py-3 text-sm text-ink">
              {item.answer}
            </div>
          </div>
        ))}

        <div className="max-w-[90%] rounded-2xl rounded-bl-md bg-brand-700 px-4 py-3 text-sm font-medium text-white shadow-sm">
          {question.prompt}
        </div>
      </div>

      <Card className="space-y-3">
        {question.kind === 'single_choice' || question.kind === 'multi_choice' ? (
          <div className="flex flex-col gap-2">
            {options.map((option) => {
              const active = selected.some((v) => String(v) === String(option.value));
              return (
                <button
                  key={String(option.value)}
                  type="button"
                  className={`lift min-h-11 rounded-xl border px-3 py-3 text-left text-sm ${
                    active ? 'border-brand-700 bg-brand-100 text-brand-900' : 'border-slate-200 bg-white text-ink'
                  }`}
                  onClick={() => {
                    if (question.kind === 'single_choice') setSelected([option.value]);
                    else {
                      setSelected((prev) =>
                        active ? prev.filter((v) => String(v) !== String(option.value)) : [...prev, option.value],
                      );
                    }
                  }}
                >
                  {option.label ?? String(option.value)}
                </button>
              );
            })}
          </div>
        ) : null}

        {question.kind === 'scale' ? (
          <div className="flex justify-between gap-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                className={`lift h-12 min-h-11 flex-1 rounded-xl border text-sm font-semibold ${
                  selected[0] === n ? 'border-brand-700 bg-brand-100 text-brand-900' : 'border-slate-200 bg-white text-ink'
                }`}
                onClick={() => setSelected([n])}
              >
                {n}
              </button>
            ))}
          </div>
        ) : null}

        {question.kind === 'free_text' ? (
          <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Digite sua resposta" />
        ) : null}

        {error ? <p className="text-sm text-danger-700">{error}</p> : null}
        <Button className="w-full" onClick={() => void submitCurrent()} disabled={answerMutation.isPending}>
          {answerMutation.isPending ? 'Enviando…' : nextQuery.data?.isLast ? 'Finalizar perguntas' : 'Próxima'}
        </Button>
      </Card>
    </div>
  );
}
