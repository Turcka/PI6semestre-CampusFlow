import { NavLink, Outlet } from 'react-router-dom';

import { useAuth } from '@/features/auth/AuthProvider';

import { NAV, TopNav } from './TopNav';

export function AppLayout() {
  const { me } = useAuth();
  const role = me?.profile.role;
  const items = NAV.filter((item) => role && item.roles.includes(role));

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <TopNav />

      <main className="page-enter mx-auto w-full max-w-7xl flex-1 px-4 py-8 pb-28 md:px-8 md:pb-10">
        <Outlet />
      </main>

      {/* Atalhos rápidos no mobile; o menu completo fica no botão ☰ do topo. */}
      <nav
        aria-label="Atalhos"
        className="fixed inset-x-0 bottom-0 z-20 flex gap-1 overflow-x-auto border-t border-slate-200/80 bg-white/90 px-2 py-2 shadow-card backdrop-blur-md md:hidden"
      >
        {items.slice(0, 5).map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              `lift relative flex min-h-11 min-w-[4.5rem] flex-1 flex-col items-center justify-center rounded-xl px-2 text-center text-[11px] font-semibold ${
                isActive ? 'bg-brand-100 text-brand-800' : 'text-ink-muted'
              }`
            }
          >
            {({ isActive }) => (
              <>
                {isActive ? <span className="absolute inset-x-3 top-1 h-0.5 rounded-full bg-brand-700" /> : null}
                {item.label}
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
