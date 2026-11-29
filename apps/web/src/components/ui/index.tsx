import type { VisitStatus } from '@campusflow/shared';
import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { useNavigate } from 'react-router-dom';

export { Drawer } from './Drawer';

function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' ');
}

const control =
  'min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-ink shadow-sm transition-[color,border-color,box-shadow] duration-200 placeholder:text-slate-400 focus:border-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-100 motion-reduce:transition-none';

export function Button({
  variant = 'primary',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline-danger' | 'outline-alert';
}) {
  const styles = {
    primary: 'bg-brand-700 text-white shadow-sm hover:bg-brand-800 hover:shadow-md focus:ring-brand-300',
    secondary: 'border border-slate-200 bg-white text-ink shadow-sm hover:border-slate-300 hover:bg-canvas hover:shadow-md focus:ring-brand-200',
    ghost: 'bg-transparent text-ink-muted hover:bg-brand-50 hover:text-ink hover:shadow-none focus:ring-brand-200',
    danger: 'bg-danger-600 text-white shadow-sm hover:bg-danger-700 hover:shadow-md focus:ring-danger-300',
    'outline-danger': 'border border-danger-300 bg-white text-danger-700 shadow-sm hover:bg-danger-50 hover:shadow-md focus:ring-danger-200',
    'outline-alert': 'border border-alert-300 bg-white text-alert-800 shadow-sm hover:bg-alert-50 hover:shadow-md focus:ring-alert-200',
  }[variant];
  return (
    <button
      className={cx(
        'lift inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-canvas disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:scale-100 disabled:hover:shadow-none',
        styles,
        className,
      )}
      {...props}
    />
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...props },
  ref,
) {
  return <input ref={ref} className={cx(control, className)} {...props} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea(
  { className, ...props },
  ref,
) {
  return (
    <textarea
      ref={ref}
      className={cx(control, 'min-h-24', className)}
      {...props}
    />
  );
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select(
  { className, children, ...props },
  ref,
) {
  return (
    <select ref={ref} className={cx(control, className)} {...props}>
      {children}
    </select>
  );
});

export function Label({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium text-ink">
      {children}
    </label>
  );
}

export function FieldError({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return <p className="mt-1 text-sm text-danger-700">{children}</p>;
}

export const Card = forwardRef<HTMLDivElement, { children: ReactNode; className?: string }>(function Card(
  { children, className },
  ref,
) {
  return (
    <div ref={ref} className={cx('rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card', className)}>
      {children}
    </div>
  );
});

export function Badge({ status, children }: { status?: VisitStatus | string; children?: ReactNode }) {
  const map: Record<string, string> = {
    agendada: 'bg-brand-100 text-brand-800',
    aguardando_promotor: 'bg-warm-100 text-warm-800',
    aguardando_professor: 'bg-alert-100 text-alert-800',
    confirmada: 'bg-success-100 text-success-800',
    em_atendimento: 'bg-support-100 text-support-800',
    realizada: 'bg-success-100 text-success-800',
    ausente: 'bg-alert-100 text-alert-800',
    cancelada: 'bg-danger-100 text-danger-800',
    reagendada: 'bg-insight-100 text-insight-800',
  };
  const label =
    children ??
    ({
      agendada: 'Agendada',
      aguardando_promotor: 'Aguardando promotor',
      aguardando_professor: 'Aguardando professor',
      confirmada: 'Confirmada',
      em_atendimento: 'Em atendimento',
      realizada: 'Realizada',
      ausente: 'Ausente',
      cancelada: 'Cancelada',
      reagendada: 'Reagendada',
    }[status ?? ''] ?? status);

  return (
    <span
      className={cx(
        'lift inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold',
        map[status ?? ''] ?? 'bg-slate-100 text-ink-muted',
      )}
    >
      {label}
    </span>
  );
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-14 text-center shadow-card">
      <span className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-100 text-brand-700" aria-hidden="true">
        <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M5 7.5h14v11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 18.5v-11Z" strokeLinejoin="round" />
          <path d="M8 7.5V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v1.5" strokeLinecap="round" />
        </svg>
      </span>
      <h3 className="text-lg font-semibold tracking-tight text-ink">{title}</h3>
      {description ? <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-muted">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('skeleton rounded-xl', className)} />;
}

export function StackSkeleton({ rows = 3, label = 'Carregando…' }: { rows?: number; label?: string }) {
  const count = Math.min(Math.max(rows, 1), 8);
  return (
    <div className="stagger space-y-3" role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }, (_, index) => (
        <Skeleton key={index} className="h-28 w-full" />
      ))}
    </div>
  );
}

export function ScoreBar({ score, label }: { score: number; label?: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, score)) * 100);
  return (
    <div className="space-y-1">
      {label ? (
        <div className="flex justify-between text-xs text-ink-muted">
          <span>{label}</span>
          <span className="tabular-nums text-insight-700">{pct}%</span>
        </div>
      ) : null}
      <div className="h-2 overflow-hidden rounded-full bg-insight-100">
        <div className="h-full rounded-full bg-insight-600 transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function Stepper({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="stepper flex gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible">
      {steps.map((step, index) => {
        const active = index === current;
        const done = index < current;
        return (
          <li
            key={step}
            className={cx(
              'inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full px-3 text-xs font-semibold',
              active && 'bg-brand-700 text-white shadow-sm',
              done && 'bg-brand-100 text-brand-800',
              !active && !done && 'bg-white text-ink-muted ring-1 ring-slate-200',
            )}
            aria-current={active ? 'step' : undefined}
          >
            <span
              className={cx(
                'inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px]',
                active && 'bg-white/20',
                done && 'bg-brand-700 text-white',
                !active && !done && 'bg-slate-100 text-ink-muted',
              )}
            >
              {index + 1}
            </span>
            {step}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Botão "Voltar": usa o histórico quando há página anterior nesta aba;
 * caso contrário navega para `fallback` (útil quando a tela foi aberta direto pela URL).
 */
export function BackButton({ fallback, label = 'Voltar', className }: { fallback: string; label?: string; className?: string }) {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      aria-label={label}
      onClick={() => {
        const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
        if (idx > 0) navigate(-1);
        else navigate(fallback);
      }}
      className={cx(
        'lift inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2 text-sm font-medium text-ink-muted hover:bg-brand-50 hover:text-ink focus:outline-none focus:ring-2 focus:ring-brand-300',
        className,
      )}
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M12 4l-6 6 6 6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {label}
    </button>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  backTo,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  /** Quando informado, exibe o botão Voltar acima do título com este destino de fallback. */
  backTo?: string;
}) {
  return (
    <div className="mb-6 space-y-3">
      {backTo ? <BackButton fallback={backTo} className="-ml-2" /> : null}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">{title}</h1>
          {description ? <p className="mt-1 max-w-2xl text-sm leading-relaxed text-ink-muted">{description}</p> : null}
        </div>
        {actions ? <div className="shrink-0">{actions}</div> : null}
      </div>
    </div>
  );
}

export function Spinner({ label = 'Carregando…' }: { label?: string }) {
  return (
    <div className="flex min-h-11 items-center gap-3 text-sm text-ink-muted" role="status" aria-live="polite">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand-700 border-t-transparent motion-reduce:animate-none motion-reduce:border-t-brand-700" />
      {label}
    </div>
  );
}
