import { useEffect, useRef, useState } from "react";
import type { ParkingLocation, Reservation, Sensor } from "../apiTypes";
import { api, storedToken } from "../api";
import { NAV_MODES, type NavMode, type PersonalRoute } from "../nav";
import { MapView, type MapMarker } from "../components/Map";
import { useUi } from "../store";

const sensorStyle: Record<string, string> = {
  empty: "bg-emerald-100 text-emerald-800 border-emerald-300",
  occupied: "bg-red-100 text-red-800 border-red-300",
  reserved: "bg-amber-100 text-amber-800 border-amber-300",
};

function localInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ParkingPage() {
  const [locations, setLocations] = useState<ParkingLocation[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [sensors, setSensors] = useState<Sensor[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [spot, setSpot] = useState("");
  const [start, setStart] = useState(localInput(new Date().toISOString()));
  const [end, setEnd] = useState(localInput(new Date(Date.now() + 3600000).toISOString()));
  const [nearby, setNearby] = useState<Array<ParkingLocation & { distanceMeters: number }>>([]);
  const [navOrigin, setNavOrigin] = useState("-23.5613, -46.6565");
  const [navMode, setNavMode] = useState<NavMode>("auto");
  const [navResult, setNavResult] = useState<PersonalRoute | null>(null);

  async function traceNavigation() {
    const sel = locations.find((l) => l.id === selected);
    if (!sel || sel.lat === null || sel.lng === null) {
      setToast("Selecione um estacionamento como destino.");
      return;
    }
    const [lat, lng] = navOrigin.split(",").map((x) => Number(x.trim()));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      setToast("Origem inválida — use 'lat, lng' ou 📍.");
      return;
    }
    try {
      const r = await api.personalRoute({ origin: { lat, lng }, destination: { lat: Number(sel.lat), lng: Number(sel.lng) }, mode: navMode });
      setNavResult(r);
      setToast(r.source === "valhalla" ? "Rota real (Valhalla)." : "Estimativa local (linha reta) — Valhalla indisponível.");
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Erro ao traçar rota");
    }
  }

  function useMyLocation() {
    if (!navigator.geolocation) {
      setToast("Geolocalização indisponível neste navegador.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setNavOrigin(`${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`);
        setToast("Localização capturada.");
      },
      () => setToast("Permissão de localização negada."),
      { timeout: 5000 }
    );
  }

  async function findNearby(lat: number, lng: number) {
    const list = await api.nearbyParkings(lat, lng);
    setNearby(list);
    setSelected(list[0]?.id ?? selected);
    setToast(`${list.length} estacionamento(s) encontrados — mais perto: ${(list[0]?.distanceMeters ?? 0) / 1000 < 1 ? `${list[0]?.distanceMeters} m` : `${(list[0]?.distanceMeters / 1000).toFixed(1)} km`}.`);
  }

  async function quickReserve(n: ParkingLocation) {
    try {
      const sensorsList = await api.listSensors(n.id);
      const free = sensorsList.find((s) => s.status === "empty");
      if (!free) {
        setToast("Sem vaga livre nesse momento.");
        return;
      }
      const now = new Date();
      const r = await api.createReservation({
        parkingLocationId: n.id,
        spotNumber: free.spotNumber,
        startTime: now.toISOString(),
        endTime: new Date(now.getTime() + 3600000).toISOString(),
      });
      setToast(`✅ Vaga ${r.spotNumber} em ${n.name} — R$ ${(r.totalPrice / 100).toFixed(2)} (pagamento aprovado).`);
      await refresh();
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Erro ao reservar");
    }
  }
  const setToast = useUi((s) => s.setToast);

  async function refresh() {
    const [locs, ress] = await Promise.all([api.listParkings(), api.listReservations()]);
    setLocations(locs);
    setReservations(ress);
    const sel = selected ?? locs[0]?.id ?? null;
    setSelected(sel);
    if (sel) setSensors(await api.listSensors(sel));
  }

  useEffect(() => {
    refresh().catch((e) => setToast(e instanceof Error ? e.message : "Erro"));
    const timer = setInterval(() => {
      refresh().catch(() => undefined);
    }, 5000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  const DEMO = import.meta.env.VITE_DEMO === "1";
  const prevStatus = useRef<Record<string, string>>({});

  useEffect(() => {
    if (DEMO) {
      prevStatus.current = Object.fromEntries(sensors.map((s) => [s.id, s.status]));
      return;
    }
    const token = storedToken();
    if (!token || !selected) return;
    const es = new EventSource(`/api/parking/stream?token=${encodeURIComponent(token)}&locationId=${encodeURIComponent(selected)}`);
    es.addEventListener("spot", (ev) => {
      try {
        const e = JSON.parse((ev as MessageEvent).data) as { spotNumber: string; status: string; parkingName: string; availableSpots: number };
        if (e.status === "empty") setToast(`🔔 Vaga ${e.spotNumber} liberada em ${e.parkingName}! (${e.availableSpots} livres)`);
        refresh().catch(() => undefined);
      } catch {
        // evento inválido: ignora
      }
    });
    return () => es.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [DEMO, selected, sensors]);

  useEffect(() => {
    if (!DEMO) return;
    const freed = sensors.filter((s) => prevStatus.current[s.id] && prevStatus.current[s.id] !== "empty" && s.status === "empty");
    prevStatus.current = Object.fromEntries(sensors.map((s) => [s.id, s.status]));
    if (freed.length > 0) setToast(`🔔 Vaga ${freed[0].spotNumber} liberada! (${sensors.filter((s) => s.status === "empty").length} livres)`);
  }, [DEMO, sensors, setToast]);

  async function reserve(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    try {
      const r = await api.createReservation({
        parkingLocationId: selected,
        spotNumber: spot,
        startTime: new Date(start).toISOString(),
        endTime: new Date(end).toISOString(),
      });
      setToast(`Vaga ${r.spotNumber} reservada — R$ ${(r.totalPrice / 100).toFixed(2)} (pagamento aprovado).`);
      setSpot("");
      await refresh();
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Erro ao reservar");
    }
  }

  async function cancel(id: string) {
    try {
      await api.cancelReservation(id);
      setToast("Reserva cancelada, vaga liberada.");
      await refresh();
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Erro ao cancelar");
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">ParkSense — Estacionamentos</h1>

      <section className="rounded-xl bg-white p-4 shadow">
        <h2 className="mb-3 font-semibold">Locais</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {locations.map((l) => {
            const occ = l.totalSpots ? Math.round(((l.totalSpots - l.availableSpots) / l.totalSpots) * 100) : 0;
            return (
              <button
                key={l.id}
                onClick={() => setSelected(l.id)}
                className={`rounded-lg border p-3 text-left transition ${selected === l.id ? "border-emerald-500 ring-2 ring-emerald-200" : "border-slate-200 hover:border-slate-400"}`}
              >
                <p className="font-semibold">{l.name}</p>
                <p className="text-sm text-slate-500">{l.availableSpots}/{l.totalSpots} vagas livres · R$ {(l.pricePerHour / 100).toFixed(2)}/h</p>
                <div className="mt-2 h-2 rounded bg-slate-100">
                  <div className={`h-2 rounded ${occ > 80 ? "bg-red-500" : occ > 50 ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${occ}%` }} />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {selected && (
        <section className="rounded-xl bg-white p-4 shadow">
          <h2 className="mb-3 font-semibold">Vagas (sensores IoT) — clique na vaga para simular entrada/saída de carro</h2>
          <div className="flex flex-wrap gap-2">
            {sensors.map((s) => {
              const toggle = async () => {
                if (s.status === "reserved") return;
                const next = s.status === "empty" ? "occupied" : "empty";
                try {
                  const r = await api.ingestSensor(s.sensorId, next);
                  setToast(`Sensor ${s.sensorId}: vaga ${r.spot} → ${r.status} (${r.availableSpots} livres).`);
                  await refresh();
                } catch (err) {
                  setToast(err instanceof Error ? err.message : "Erro no sensor");
                }
              };
              return (
                <button
                  key={s.id}
                  onClick={toggle}
                  title={`Sensor ${s.sensorId}`}
                  className={`rounded border px-3 py-2 text-xs font-mono ${sensorStyle[s.status] ?? "border-slate-200"}`}
                >
                  {s.spotNumber}
                </button>
              );
            })}
            {sensors.length === 0 && <p className="text-sm text-slate-500">Nenhum sensor.</p>}
          </div>
          <form onSubmit={reserve} className="mt-4 flex flex-wrap items-end gap-2">
            <label className="text-sm font-medium">
              Vaga
              <input value={spot} onChange={(e) => setSpot(e.target.value)} required placeholder="V001" className="mt-1 block w-24 rounded border border-slate-300 px-2 py-1.5" />
            </label>
            <label className="text-sm font-medium">
              Início
              <input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} required className="mt-1 block rounded border border-slate-300 px-2 py-1.5" />
            </label>
            <label className="text-sm font-medium">
              Fim
              <input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} required className="mt-1 block rounded border border-slate-300 px-2 py-1.5" />
            </label>
            <button className="rounded bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700">Reservar e pagar</button>
          </form>
        </section>
      )}

      <section className="rounded-xl bg-white p-4 shadow">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">Encontrar vaga livre</h2>
          <button
            onClick={() => {
              if (!navigator.geolocation) {
                setToast("Geolocalização não disponível — usando centro de SP.");
                void findNearby(-23.5613, -46.6565);
                return;
              }
              navigator.geolocation.getCurrentPosition(
                (pos) => void findNearby(pos.coords.latitude, pos.coords.longitude),
                () => {
                  setToast("Não foi possível obter sua localização — usando centro de SP.");
                  void findNearby(-23.5613, -46.6565);
                },
                { timeout: 5000 }
              );
            }}
            className="ml-auto rounded bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700"
          >
            📍 Buscar perto de mim
          </button>
        </div>
        <p className="mb-3 text-xs text-slate-500">Ordena os estacionamentos pela distância real (haversine) e reserva a primeira vaga livre em 1 clique.</p>
        <div className="space-y-2">
          {nearby.map((n) => (
            <div key={n.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm">
              <span className="font-semibold">{n.name}</span>
              <span className="text-slate-500">{(n.distanceMeters / 1000).toFixed(1)} km</span>
              <span className={n.availableSpots > 0 ? "text-emerald-700" : "text-red-600"}>
                {n.availableSpots}/{n.totalSpots} livres
              </span>
              <span className="text-slate-500">R$ {(n.pricePerHour / 100).toFixed(2)}/h</span>
              <button
                disabled={n.availableSpots === 0}
                onClick={() => void quickReserve(n)}
                className="ml-auto rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
              >
                Reservar 1h agora
              </button>
            </div>
          ))}
          {nearby.length === 0 && <p className="text-sm text-slate-500">Clique em “Buscar perto de mim” para localizar vagas.</p>}
        </div>
      </section>

      <section className="rounded-xl bg-white p-4 shadow">
        <h2 className="mb-1 font-semibold">Navegação pessoal</h2>
        <p className="mb-3 text-xs text-slate-500">Do seu ponto atual até o estacionamento selecionado — com backend Valhalla é rota por ruas; sem, é estimativa de linha reta.</p>
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500">Origem (lat, lng)</span>
            <input value={navOrigin} onChange={(e) => setNavOrigin(e.target.value)} className="w-40 rounded border border-slate-300 px-2 py-1.5" />
          </label>
          <button onClick={useMyLocation} className="rounded bg-sky-100 px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-200">📍 Minha localização</button>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500">Modo</span>
            <select value={navMode} onChange={(e) => setNavMode(e.target.value as NavMode)} className="rounded border border-slate-300 px-2 py-1.5">
              {Object.entries(NAV_MODES).map(([k, m]) => (
                <option key={k} value={k}>{m.label}</option>
              ))}
            </select>
          </label>
          <button onClick={() => void traceNavigation()} className="rounded bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700">Traçar rota</button>
        </div>
        {navResult && (
          <div className="mt-4 space-y-2 text-sm">
            <div className="flex flex-wrap gap-4">
              <span><b>{(navResult.distance_m / 1000).toFixed(1)} km</b></span>
              <span>{Math.round(navResult.duration_s / 60)} min</span>
              <span className={navResult.source === "valhalla" ? "text-emerald-700" : "text-amber-700"}>
                {navResult.source === "valhalla" ? "Rota real (Valhalla)" : "Estimativa (linha reta)"}
              </span>
            </div>
            <ul className="space-y-1 text-xs text-slate-600">
              {navResult.instructions.slice(0, 6).map((i, k) => (
                <li key={k}>• {i}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="rounded-xl bg-white p-4 shadow">
        <h2 className="mb-3 font-semibold">Mapa dos estacionamentos</h2>
        <MapView
          markers={locations.filter((l) => l.lat && l.lng).map((l): MapMarker => ({ lat: Number(l.lat), lng: Number(l.lng), color: "#10b981", label: `${l.name} — ${l.availableSpots}/${l.totalSpots} vagas` }))}
          trail={navResult?.geometryPoints}
        />
      </section>

      <section className="rounded-xl bg-white p-4 shadow">
        <h2 className="mb-3 font-semibold">Reservas</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="pb-2">Vaga</th>
                <th className="pb-2">Período</th>
                <th className="pb-2">Valor</th>
                <th className="pb-2">Pagamento</th>
                <th className="pb-2">Status</th>
                <th className="pb-2"></th>
              </tr>
            </thead>
            <tbody>
              {reservations.map((r) => (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="py-2 font-mono">{r.spotNumber}</td>
                  <td className="py-2">{new Date(r.startTime).toLocaleString("pt-BR")} → {new Date(r.endTime).toLocaleString("pt-BR")}</td>
                  <td className="py-2">R$ {(r.totalPrice / 100).toFixed(2)}</td>
                  <td className="py-2">{r.paymentStatus}</td>
                  <td className="py-2">{r.status}</td>
                  <td className="py-2 text-right">
                    {r.status === "active" && (
                      <button onClick={() => cancel(r.id)} className="rounded bg-red-100 px-2 py-1 text-xs text-red-800 hover:bg-red-200">Cancelar</button>
                    )}
                  </td>
                </tr>
              ))}
              {reservations.length === 0 && (
                <tr><td colSpan={6} className="py-4 text-center text-slate-500">Nenhuma reserva.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
