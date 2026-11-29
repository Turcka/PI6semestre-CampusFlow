import { Link, Outlet } from 'react-router-dom';

export function PublicLayout() {
  return (
    <div className="relative min-h-screen bg-canvas">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-gradient-to-b from-brand-100 to-transparent" />
      <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <Link to="/" className="rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-300" aria-label="CampusFlow — página inicial">
            <p className="text-lg font-bold tracking-tight text-brand-800">CampusFlow</p>
            <p className="text-xs text-ink-muted">Agendamento inteligente de visitas</p>
          </Link>
          <Link
            to="/login"
            className="lift inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-brand-700 hover:bg-brand-50"
          >
            Área da equipe
          </Link>
        </div>
      </header>
      <main className="page-enter relative mx-auto w-full max-w-3xl px-4 py-8 pb-16">
        <Outlet />
      </main>
    </div>
  );
}
