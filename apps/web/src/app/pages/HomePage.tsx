import { Link } from 'react-router-dom';

import { Button, Card } from '@/components/ui';
import { homeForRole, useAuth } from '@/features/auth/AuthProvider';

export function HomePage() {
  const { me, loading } = useAuth();

  return (
    <div className="flex flex-col justify-center gap-10 py-6 sm:py-14">
      <div className="max-w-2xl">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-brand-700">CampusFlow</p>
        <h1 className="mt-3 text-4xl font-bold tracking-tight text-ink sm:text-5xl">
          Visitas ao campus com match inteligente
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-ink-muted">
          Candidatos passam por um questionário guiado; a plataforma encontra o promotor certo e organiza o aceite
          com a equipe.
        </p>
      </div>

      <div className="stagger grid gap-4 sm:grid-cols-2">
        <Card className="relative space-y-4 overflow-hidden">
          <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1 bg-brand-700" />
          <h2 className="text-lg font-semibold tracking-tight text-ink">Sou candidato</h2>
          <p className="text-sm leading-relaxed text-ink-muted">Cadastre-se, responda o chatbot e escolha um horário.</p>
          <Link to="/visita/sao-caetano">
            <Button className="w-full">Agendar visita · São Caetano</Button>
          </Link>
          <Link to="/minha-visita" className="block text-center text-sm font-medium text-brand-700 hover:underline">
            Já agendei — acompanhar visita
          </Link>
        </Card>

        <Card className="relative space-y-4 overflow-hidden">
          <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1 bg-support-600" />
          <h2 className="text-lg font-semibold tracking-tight text-ink">Sou da instituição</h2>
          <p className="text-sm leading-relaxed text-ink-muted">Admin, promotor ou professor.</p>
          {loading ? (
            <Button className="w-full" disabled>
              Verificando sessão…
            </Button>
          ) : me ? (
            <Link to={homeForRole(me.profile.role)}>
              <Button className="w-full">Ir para o painel</Button>
            </Link>
          ) : (
            <Link to="/login">
              <Button className="w-full">Entrar</Button>
            </Link>
          )}
        </Card>
      </div>
    </div>
  );
}
