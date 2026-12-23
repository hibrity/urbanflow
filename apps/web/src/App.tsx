import React, { useEffect, useState } from "react";
import { api } from "./api";
import { useUi } from "./store";
import { DashboardPage } from "./pages/Dashboard";
import { TrafficPage } from "./pages/Traffic";
import { NavigationPage } from "./pages/Navigation";
import { ParkingPage } from "./pages/Parking";
import { FleetPage } from "./pages/Fleet";

interface Session {
  name: string;
  email: string;
  org: string;
}

const DEMO = import.meta.env.VITE_DEMO === "1";

export function App() {
  const { route, setRoute, toast, setToast } = useUi();
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    const handler = () => useUi.setState({ route: hashRoute() });
    window.addEventListener("hashchange", handler);
    return () => window.removeEventListener("hashchange", handler);
  }, []);

  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => setToast(null), 3500);
      return () => clearTimeout(t);
    }
  }, [toast, setToast]);

  if (!session) {
    return <LoginScreen onLogin={setSession} />;
  }

  return (
    <div className="min-h-screen">
      <header className="bg-slate-900 text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="text-xl font-bold tracking-tight">UrbanFlow</span>
            <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-xs text-emerald-300">mobilidade</span>
          </div>
          <nav className="-mx-1 flex flex-wrap gap-1">
            {(
              [
                ["dashboard", "Dashboard"],
                ["traffic", "Tráfego"],
                ["parking", "Estacionamento"],
                ["fleet", "Frota"],
                ["nav", "Navegação"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setRoute(key)}
                className={`rounded px-3 py-1.5 text-sm ${route === key ? "bg-white/15 font-semibold" : "hover:bg-white/10"}`}
              >
                {label}
              </button>
            ))}
          </nav>
          <div className="ml-auto flex flex-wrap items-center gap-3 text-sm">
            <span className="hidden text-slate-300 sm:inline">{session.org} · {session.name}</span>
            <button
              onClick={() => {
                api.logout();
                setSession(null);
              }}
              className="rounded bg-white/10 px-3 py-1.5 hover:bg-white/20"
            >
              Sair
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6">
        {route === "dashboard" && <DashboardPage />}
        {route === "traffic" && <TrafficPage />}
        {route === "parking" && <ParkingPage />}
        {route === "fleet" && <FleetPage />}
        {route === "nav" && <NavigationPage />}
      </main>
      {toast && (
        <div className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-slate-900 px-4 py-2 text-sm text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}

function hashRoute() {
  const h = window.location.hash.replace(/^#\/?/, "");
  return h === "traffic" || h === "parking" || h === "fleet" || h === "nav" ? h : "dashboard";
}

function LoginScreen({ onLogin }: { onLogin: (s: Session) => void }) {
  const [email, setEmail] = useState(DEMO ? "admin@urbanflow.local" : "");
  const [password, setPassword] = useState(DEMO ? "urbanflow" : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setToast = useUi((s) => s.setToast);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api.login(email, password);
      onLogin({ name: r.user.name, email: r.user.email, org: r.organization.name });
      setToast(`Bem-vindo, ${r.user.name.split(" ")[0]}!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha no login");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-900 p-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-xl bg-white p-6 shadow-xl">
        <h1 className="text-2xl font-bold">UrbanFlow</h1>
        <p className="mt-1 text-sm text-slate-500">Mobilidade urbana inteligente — tráfego, estacionamento e frota.</p>
        {DEMO && (
          <div className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            Modo demo: dados simulados, qualquer e-mail/senha entra.
          </div>
        )}
        <label className="mt-4 block text-sm font-medium">
          E-mail
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full rounded border border-slate-300 px-3 py-2 focus:border-emerald-500 focus:outline-none"
          />
        </label>
        <label className="mt-3 block text-sm font-medium">
          Senha
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full rounded border border-slate-300 px-3 py-2 focus:border-emerald-500 focus:outline-none"
          />
        </label>
        {error && <p className="mt-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="mt-4 w-full rounded-lg bg-emerald-600 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {busy ? "Entrando…" : "Entrar"}
        </button>
      </form>
    </div>
  );
}
