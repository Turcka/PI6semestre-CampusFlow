import { Outlet } from 'react-router-dom';

export function AuthLayout() {
  return (
    <div className="relative min-h-screen bg-canvas">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-gradient-to-b from-brand-100 to-transparent" />
      <div className="relative">
        <Outlet />
      </div>
    </div>
  );
}
