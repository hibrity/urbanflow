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
import type { Camera, DashboardData, ParkingLocation, TrackedVehicle } from "../apiTypes";
import { useUi } from "../store";
import { api } from "../api";
import { MapView, type MapMarker } from "../components/Map";

export function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [parkings, setParkings] = useState<ParkingLocation[]>([]);
  const [tracked, setTracked] = useState<TrackedVehicle[]>([]);
  const [error, setError] = useState<string | null>(null);
  const setRoute = useUi((st) => st.setRoute);

  useEffect(() => {
    Promise.all([api.dashboard(), api.listCameras(), api.listParkings(), api.listPositions()])
      .then(([d, cams, prks, pos]) => {
        setData(d);
        setCameras(cams);
        setParkings(prks);
        setTracked(pos);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Erro ao carregar"));
  }, []);

  if (error) return <p className="rounded bg-red-50 px-4 py-3 text-red-700">{error}</p>;
  if (!data) return <p className="text-slate-500">Carregando…</p>;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Visão geral</h1>
      <section>
        <h2 className="mb-3 font-semibold text-sm">Módulos</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {(
            [
              { key: "traffic", icon: "🎥", title: "TrafficVision AI", desc: "Câmeras RTSP, contagem de veículos, acidentes e congestionamento em tempo real", accent: "hover:border-sky-400", badge: "bg-sky-100 text-sky-800" },
              { key: "parking", icon: "🅿️", title: "ParkSense", desc: "Sensores IoT, vagas livres ao vivo, busca por proximidade e reservas com pagamento", accent: "hover:border-emerald-400", badge: "bg-emerald-100 text-emerald-800" },
              { key: "fleet", icon: "🚚", title: "FleetOptimize", desc: "Rotas Valhalla/VRP, tracking GPS, map matching e custo de combustível", accent: "hover:border-violet-400", badge: "bg-violet-100 text-violet-800" },
              { key: "nav", icon: "🧭", title: "Navegação pessoal", desc: "Origem → qualquer destino (capital, praia…), por endereço ou GPS, a pé/carro/bike", accent: "hover:border-indigo-400", badge: "bg-indigo-100 text-indigo-800" },
            ] as const
          ).map((m) => (
            <button
              key={m.key}
              onClick={() => setRoute(m.key)}
              className={`rounded-xl border-2 border-slate-200 bg-white p-5 text-left shadow transition hover:shadow-md ${m.accent}`}
            >
              <div className="flex items-center justify-between">
                <span className="text-3xl">{m.icon}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${m.badge}`}>abrir →</span>
              </div>
              <h3 className="mt-3 font-bold">{m.title}</h3>
              <p className="mt-1 text-sm text-slate-500">{m.desc}</p>
            </button>
          ))}
        </div>
      </section>
      <section className="rounded-xl bg-white p-4 shadow">
        <div className="mb-3 flex flex-wrap gap-4 text-xs text-slate-600">
          <h2 className="font-semibold text-sm">Mapa operacional</h2>
          <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-sky-500" />Câmeras</span>
          <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-emerald-500" />Estacionamentos</span>
          <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-violet-500" />Veículos</span>
        </div>
        <MapView
          height={360}
          markers={[
            ...cameras.filter((c) => c.lat && c.lng).map((c): MapMarker => ({ lat: Number(c.lat), lng: Number(c.lng), color: "#0ea5e9", label: `Câmera: ${c.name}` })),
            ...parkings.filter((p) => p.lat && p.lng).map((p): MapMarker => ({ lat: Number(p.lat), lng: Number(p.lng), color: "#10b981", label: `${p.name} — ${p.availableSpots}/${p.totalSpots} vagas` })),
            ...tracked.filter((t) => t.last).map((t): MapMarker => ({ lat: Number(t.last!.lat), lng: Number(t.last!.lng), color: "#7c3aed", label: `Veículo ${t.vehicle.licensePlate}` })),
          ]}
        />
      </section>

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
