import { Link } from 'react-router-dom';

import { Badge, Button, Card } from '@/components/ui';
import { parseTstzrange, formatDateTime } from '@/lib/format';

type Props = {
  visitId: string;
  status: string;
  period: string;
  professorRequested?: boolean;
  promoterName?: string | null;
  professorName?: string | null;
  portalToken: string;
};

export function ScheduledStep({
  visitId,
  status,
  period,
  professorRequested,
  promoterName,
  professorName,
  portalToken,
}: Props) {
  const range = parseTstzrange(period);

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-success-200 bg-success-50 px-4 py-4">
        <h2 className="text-2xl font-bold tracking-tight text-success-800">Visita solicitada!</h2>
        <p className="mt-1 text-sm text-success-800">
          Agora um promotor precisa aceitar o convite. Você receberá um e-mail quando a visita for confirmada.
        </p>
      </div>

      <Card className="space-y-3">
        <Badge status={status} />
        {range ? (
          <p className="text-lg font-semibold tracking-tight text-ink">{formatDateTime(range.start)}</p>
        ) : (
          <p className="text-sm text-ink-muted">Horário registrado.</p>
        )}
        {promoterName ? <p className="text-sm text-ink">Promotor: {promoterName}</p> : null}
        {professorName ? (
          <p className="text-sm text-ink">Professor: {professorName}</p>
        ) : professorRequested ? (
          <p className="text-sm text-ink-muted">Um professor também foi solicitado para esta visita.</p>
        ) : null}
        <p className="text-xs text-ink-muted">Código da visita: {visitId}</p>
      </Card>

      <div className="flex flex-col gap-2">
        <Link to={`/minha-visita?token=${portalToken}`}>
          <Button className="w-full">Acompanhar minha visita</Button>
        </Link>
        <Link to="/">
          <Button variant="secondary" className="w-full">
            Voltar ao início
          </Button>
        </Link>
      </div>
    </div>
  );
}
