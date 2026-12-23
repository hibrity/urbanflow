import { useEffect, useState } from "react";
import type { RouteWithStops, RoutingRouteResult, TrackedVehicle, Vehicle } from "../apiTypes";
import { api } from "../api";
import { MapView, type MapMarker } from "../components/Map";
import { useUi } from "../store";

const BRL = (cents: number) => `R$ ${(cents / 100).toFixed(2)}`;

export function FleetPage() {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [routes, setRoutes] = useState<RouteWithStops[]>([]);
  const [tracked, setTracked] = useState<TrackedVehicle[]>([]);
  const [efficiency, setEfficiency] = useState<Array<{ vehicle: { licensePlate: string; driverName: string }; routes: number; distanceMeters: number; fuelLiters: number; fuelCost: number }>>([]);
  const setToast = useUi((s) => s.setToast);

  const [plate, setPlate] = useState("");
  const [driver, setDriver] = useState("");
  const [routeVehicle, setRouteVehicle] = useState("");
  const [vhOrigin, setVhOrigin] = useState("-23.5613, -46.6565");
  const [vhDest, setVhDest] = useState("-23.5960, -46.6870");
  const [vhCosting, setVhCosting] = useState("auto");
  const [vhPenalty, setVhPenalty] = useState("30");
  const [vhResult, setVhResult] = useState<RoutingRouteResult | null>(null);
  const [vhError, setVhError] = useState<string | null>(null);
  const [stopsText, setStopsText] = useState("Av. Paulista 1000\nRua Augusta 500\nAv. Rebouças 2000");

  async function refresh() {
    const [vs, rs, ps, eff] = await Promise.all([api.listVehicles(), api.listRoutes(), api.listPositions(), api.listEfficiency()]);
    setVehicles(vs);
    setRoutes(rs);
    setTracked(ps);
    setEfficiency(eff);
    if (!routeVehicle && vs[0]) setRouteVehicle(vs[0].id);
  }

  useEffect(() => {
    refresh().catch((e) => setToast(e instanceof Error ? e.message : "Erro"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function addVehicle(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.createVehicle({ licensePlate: plate, driverName: driver });
      setToast("Veículo cadastrado.");
      setPlate("");
      setDriver("");
      await refresh();
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Erro ao cadastrar veículo");
    }
  }

  async function optimize(e: React.FormEvent) {
    e.preventDefault();
    if (!routeVehicle) return;
    const stops = stopsText
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((address, i) => ({
        id: `stop-${i}`,
        address,
        lat: -23.5613 + (Math.random() - 0.5) * 0.05,
        lng: -46.6565 + (Math.random() - 0.5) * 0.05,
      }));
    if (stops.length < 2) {
      setToast("Informe pelo menos 2 endereços (um por linha).");
      return;
    }
    try {
      const r = await api.optimizeRoute({
        vehicleId: routeVehicle,
        routeName: `Rota ${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`,
        depot: { lat: -23.5613, lng: -46.6565 },
        stops,
      });
      setToast(`Rota otimizada: ${(r.totalDistance / 1000).toFixed(1)} km, ${r.totalDuration} min, combustível ${BRL(r.fuelCost)}.`);
      await refresh();
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Erro ao otimizar rota");
    }
  }

  async function calcValhalla() {
    setVhError(null);
    setVhResult(null);
    const parse = (t: string) => {
      const [lat, lng] = t.split(",").map((x) => Number(x.trim()));
      return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
    };
    const origin = parse(vhOrigin);
    const destination = parse(vhDest);
    if (!origin || !destination) {
      setVhError("Informe origem e destino como 'lat, lng'.");
      return;
    }
    try {
      const r = await api.routingRoute({
        origin,
        destination,
        costing: vhCosting,
        perTrafficLightPenaltyS: Number(vhPenalty) || 0,
      });
      setVhResult(r);
    } catch (err) {
      setVhError(err instanceof Error ? err.message : "Erro no roteamento.");
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">FleetOptimize — Frota</h1>
      <section className="rounded-xl bg-white p-4 shadow">
        <h2 className="mb-1 font-semibold">Rota real (Valhalla self-hosted)</h2>
        <p className="mb-3 text-xs text-slate-500">
          Motor de rotas real sobre os tiles OpenStreetMap/Mjolnir: distância, duração, pedágios (has_toll), semáforos (traffic_signal) e map matching. Sem VALHALLA_URL configurado, o backend responde 503 — nada é simulado.
        </p>
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500">Origem (lat, lng)</span>
            <input value={vhOrigin} onChange={(e) => setVhOrigin(e.target.value)} className="w-40 rounded border border-slate-300 px-2 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500">Destino (lat, lng)</span>
            <input value={vhDest} onChange={(e) => setVhDest(e.target.value)} className="w-40 rounded border border-slate-300 px-2 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500">Modo</span>
            <select value={vhCosting} onChange={(e) => setVhCosting(e.target.value)} className="rounded border border-slate-300 px-2 py-1.5">
              <option value="auto">auto</option>
              <option value="truck">truck</option>
              <option value="bus">bus</option>
              <option value="motorcycle">motorcycle</option>
              <option value="bicycle">bicycle</option>
              <option value="pedestrian">pedestrian</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500">Penalidade/semáforo (s)</span>
            <input value={vhPenalty} onChange={(e) => setVhPenalty(e.target.value)} className="w-16 rounded border border-slate-300 px-2 py-1.5" />
          </label>
          <button onClick={() => void calcValhalla()} className="rounded bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700">
            Calcular rota real
          </button>
        </div>
        {vhError && (
          <p className="mt-3 rounded bg-amber-50 px-3 py-2 text-xs text-amber-800">
            {vhError} — em produção: <code>docker compose --profile routing up valhalla</code> e <code>VALHALLA_URL=http://localhost:8002</code>.
          </p>
        )}
        {vhResult && (
          <div className="mt-4 space-y-2 text-sm">
            <div className="flex flex-wrap gap-4">
              <span><b>{(vhResult.distance_m / 1000).toFixed(1)} km</b></span>
              <span>{Math.floor(vhResult.duration_s / 60)} min {vhResult.duration_s % 60}s</span>
              <span>
                Pedágio: {vhResult.has_toll ? (vhResult.toll_cost.status === "ok" ? `R$ ${(vhResult.toll_cost.value! / 100).toFixed(2)} (${vhResult.toll_cost.currency}, fonte: ${vhResult.toll_cost.source})` : <em>presente na via — preço indisponível</em>) : "sem pedágio na rota"}
              </span>
              <span>{vhResult.traffic_lights.length} semáforo(s) no traçado (OSM)</span>
              <span className={vhResult.traffic.realtime ? "text-emerald-700" : "text-amber-700"}>
                Tráfego: {vhResult.traffic.estimated ? "estimado" : "tempo real"} ({vhResult.traffic.mode})
              </span>
            </div>
            <p className="text-xs text-slate-500">Fontes: {vhResult.data_sources.join(" · ")}</p>
            <ul className="space-y-1 text-xs text-slate-600">
              {vhResult.instructions.slice(0, 6).map((i, k) => (
                <li key={k}>• {i.instruction || i.streetNames.join(", ") || "manobra"} — {(i.lengthKm || 0).toFixed(1)} km</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="rounded-xl bg-white p-4 shadow">
        <h2 className="mb-3 font-semibold">Veículos</h2>
        <form onSubmit={addVehicle} className="mb-4 flex flex-wrap gap-2">
          <input value={plate} onChange={(e) => setPlate(e.target.value)} placeholder="Placa (ABC1D23)" required className="w-40 rounded border border-slate-300 px-3 py-2 text-sm" />
          <input value={driver} onChange={(e) => setDriver(e.target.value)} placeholder="Motorista" className="flex-1 rounded border border-slate-300 px-3 py-2 text-sm" />
          <button className="rounded bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-700">Adicionar</button>
        </form>
        <div className="flex flex-wrap gap-2">
          {vehicles.map((v) => (
            <span key={v.id} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
              <span className="font-mono font-semibold">{v.licensePlate}</span> · {v.driverName || "—"} · {v.status}
            </span>
          ))}
          {vehicles.length === 0 && <p className="text-sm text-slate-500">Nenhum veículo.</p>}
        </div>
      </section>

      <section className="rounded-xl bg-white p-4 shadow">
        <h2 className="mb-3 font-semibold">Otimizar rota (VRP)</h2>
        <form onSubmit={optimize} className="flex flex-wrap items-end gap-2">
          <label className="text-sm font-medium">
            Veículo
            <select value={routeVehicle} onChange={(e) => setRouteVehicle(e.target.value)} className="mt-1 block rounded border border-slate-300 px-2 py-1.5">
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>{v.licensePlate}</option>
              ))}
            </select>
          </label>
          <label className="flex-1 text-sm font-medium">
            Paradas (uma por linha; coordenadas simuladas)
            <textarea value={stopsText} onChange={(e) => setStopsText(e.target.value)} rows={3} className="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5" />
          </label>
          <button className="rounded bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-700">Otimizar</button>
        </form>
      </section>

      <section className="rounded-xl bg-white p-4 shadow">
        <h2 className="mb-3 font-semibold">Rotas</h2>
        <div className="space-y-3">
          {routes.map((r) => (
            <div key={r.id} className="rounded-lg border border-slate-200 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{r.routeName}</span>
                <span className={`rounded px-2 py-0.5 text-xs ${r.status === "completed" ? "bg-emerald-100 text-emerald-800" : r.status === "active" ? "bg-sky-100 text-sky-800" : "bg-slate-100"}`}>{r.status}</span>
                <span className="text-sm text-slate-500">
                  {(r.totalDistance / 1000).toFixed(1)} km · {r.totalDuration} min · combustível {BRL(r.fuelCost)}
                </span>
              </div>
              <ol className="mt-2 list-decimal pl-5 text-sm text-slate-600">
                {r.stops.map((s) => (
                  <li key={s.id}>
                    {s.address} {s.status !== "pending" && <span className="text-xs text-emerald-700">({s.status})</span>}
                  </li>
                ))}
              </ol>
            </div>
          ))}
          {routes.length === 0 && <p className="text-sm text-slate-500">Nenhuma rota. Otimize uma acima.</p>}
        </div>
      </section>

      <section className="rounded-xl bg-white p-4 shadow">
        <div className="mb-3 flex items-center gap-3">
          <h2 className="font-semibold">Tracking GPS</h2>
          <button
            onClick={async () => {
              for (const t of tracked) {
                const base = t.last ? { lat: Number(t.last.lat), lng: Number(t.last.lng) } : { lat: -23.5613, lng: -46.6565 };
                await api.ingestPosition({ vehicleId: t.vehicle.id, lat: base.lat + (Math.random() - 0.5) * 0.01, lng: base.lng + (Math.random() - 0.5) * 0.01 });
              }
              setToast("Posições GPS atualizadas.");
              await refresh();
            }}
            className="ml-auto rounded bg-violet-100 px-3 py-1.5 text-xs font-semibold text-violet-800 hover:bg-violet-200"
          >
            Simular movimento GPS
          </button>
        </div>
        <MapView
          height={300}
          markers={tracked.filter((t) => t.last).map((t): MapMarker => ({ lat: Number(t.last!.lat), lng: Number(t.last!.lng), color: "#7c3aed", label: `${t.vehicle.licensePlate} — ${Number(t.last!.speed).toFixed(0)} km/h` }))}
          trail={tracked.find((t) => t.trail.length >= 2)?.trail}
        />
        <div className="mt-3 space-y-2">
          {tracked.map((t) => (
            <div key={t.vehicle.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm">
              <span className="font-mono font-semibold">{t.vehicle.licensePlate}</span>
              <span>{t.vehicle.driverName || "—"}</span>
              {t.last ? (
                <span className="text-slate-500">
                  {Number(t.last.lat).toFixed(5)}, {Number(t.last.lng).toFixed(5)} · {Number(t.last.speed).toFixed(0)} km/h
                </span>
              ) : (
                <span className="text-slate-400">sem posição</span>
              )}
            </div>
          ))}
          {tracked.length === 0 && <p className="text-sm text-slate-500">Nenhum veículo com posição.</p>}
        </div>
      </section>

      <section className="rounded-xl bg-white p-4 shadow">
        <h2 className="mb-3 font-semibold">Eficiência por veículo</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="pb-2">Placa</th>
                <th className="pb-2">Motorista</th>
                <th className="pb-2">Rotas</th>
                <th className="pb-2">Distância</th>
                <th className="pb-2">Combustível</th>
                <th className="pb-2">Custo</th>
              </tr>
            </thead>
            <tbody>
              {efficiency.map((e) => (
                <tr key={e.vehicle.licensePlate} className="border-t border-slate-100">
                  <td className="py-2 font-mono">{e.vehicle.licensePlate}</td>
                  <td className="py-2">{e.vehicle.driverName || "—"}</td>
                  <td className="py-2">{e.routes}</td>
                  <td className="py-2">{(e.distanceMeters / 1000).toFixed(1)} km</td>
                  <td className="py-2">{e.fuelLiters.toFixed(2)} L</td>
                  <td className="py-2">{BRL(e.fuelCost)}</td>
                </tr>
              ))}
              {efficiency.length === 0 && (
                <tr><td colSpan={6} className="py-4 text-center text-slate-500">Sem dados.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
