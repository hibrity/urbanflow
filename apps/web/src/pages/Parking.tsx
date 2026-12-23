import { useEffect, useState } from "react";
import type { ParkingLocation, Reservation, Sensor } from "../apiTypes";
import { api } from "../api";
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
        <h2 className="mb-3 font-semibold">Mapa dos estacionamentos</h2>
        <MapView
          markers={locations.filter((l) => l.lat && l.lng).map((l): MapMarker => ({ lat: Number(l.lat), lng: Number(l.lng), color: "#10b981", label: `${l.name} — ${l.availableSpots}/${l.totalSpots} vagas` }))}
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
