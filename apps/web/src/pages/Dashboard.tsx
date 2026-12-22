import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DashboardData } from "../apiTypes";
import { api } from "../api";

export function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .dashboard()
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : "Erro ao carregar"));
  }, []);

  if (error) return <p className="rounded bg-red-50 px-4 py-3 text-red-700">{error}</p>;
  if (!data) return <p className="text-slate-500">Carregando…</p>;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Visão geral</h1>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi label="Câmeras ativas" value={`${data.traffic.cameras.active}/${data.traffic.cameras.total}`} accent="bg-sky-50 text-sky-700" />
        <Kpi label="Eventos 24h" value={String(data.traffic.events24h)} accent="bg-amber-50 text-amber-700" />
        <Kpi label="Acidentes" value={String(data.traffic.accidents)} accent="bg-red-50 text-red-700" />
        <Kpi label="Congestionamentos altos" value={String(data.traffic.congestionHigh)} accent="bg-orange-50 text-orange-700" />
        <Kpi label="Vagas livres" value={`${data.parking.availableSpots}/${data.parking.totalSpots}`} accent="bg-emerald-50 text-emerald-700" />
        <Kpi label="Ocupação parking" value={`${data.parking.occupancyPct}%`} accent="bg-emerald-50 text-emerald-700" />
        <Kpi label="Rotas ativas" value={`${data.fleet.activeRoutes}/${data.fleet.routes}`} accent="bg-violet-50 text-violet-700" />
        <Kpi label="Custo combustível" value={`R$ ${(data.fleet.fuelCost / 100).toFixed(2)}`} accent="bg-violet-50 text-violet-700" />
      </div>

      <section className="rounded-xl bg-white p-4 shadow">
        <h2 className="mb-3 font-semibold">Congestionamento por hora (score médio)</h2>
        {data.traffic.congestionTimeline.length === 0 ? (
          <p className="text-sm text-slate-500">Sem eventos de congestionamento ainda. Ingestione eventos na aba Tráfego.</p>
        ) : (
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={data.traffic.congestionTimeline}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="hour" />
              <YAxis domain={[0, 100]} />
              <Tooltip />
              <Bar dataKey="score" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </section>

      <section className="rounded-xl bg-white p-4 shadow">
        <h2 className="mb-3 font-semibold">Veículos detectados (acumulado)</h2>
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={Object.entries(data.traffic.vehicleCounts).filter(([k]) => k !== "total").map(([type, count]) => ({ type, count }))}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="type" />
            <YAxis allowDecimals={false} />
            <Tooltip />
            <Bar dataKey="count" fill="#10b981" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </section>
    </div>
  );
}

export function Kpi({ label, value, accent }: { label: string; value: string; accent: string }) {
  return (
    <div className={`rounded-xl p-4 shadow-sm ${accent}`}>
      <p className="text-xs font-medium uppercase tracking-wide opacity-80">{label}</p>
      <p className="mt-1 text-2xl font-bold">{value}</p>
    </div>
  );
}
