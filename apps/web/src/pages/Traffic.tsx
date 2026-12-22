import { useEffect, useState } from "react";
import type { Camera, TrafficEvent } from "../apiTypes";
import { api } from "../api";
import { useUi } from "../store";

const severityStyle: Record<string, string> = {
  high: "bg-red-100 text-red-800",
  medium: "bg-amber-100 text-amber-800",
  low: "bg-emerald-100 text-emerald-800",
};

const typeLabel: Record<string, string> = {
  accident: "Acidente",
  congestion: "Congestionamento",
  count: "Contagem",
};

export function TrafficPage() {
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [events, setEvents] = useState<TrafficEvent[]>([]);
  const [filter, setFilter] = useState("");
  const setToast = useUi((s) => s.setToast);

  const [name, setName] = useState("");
  const [rtsp, setRtsp] = useState("");

  async function refresh() {
    const [cams, evts] = await Promise.all([api.listCameras(), api.listEvents(filter ? { severity: filter } : undefined)]);
    setCameras(cams);
    setEvents(evts);
  }

  useEffect(() => {
    refresh().catch((e) => setToast(e instanceof Error ? e.message : "Erro"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

  async function addCamera(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.createCamera({ name, rtspUrl: rtsp });
      setName("");
      setRtsp("");
      setToast("Câmera cadastrada.");
      await refresh();
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Erro ao cadastrar câmera");
    }
  }

  async function simulate(cam: Camera, eventType: "count" | "congestion" | "accident") {
    try {
      const occupancy = 0.2 + Math.random() * 0.7;
      const ev = await api.ingestCameraEvent({
        cameraId: cam.id,
        eventType,
        vehicleCount: Math.round(occupancy * 80),
        vehicleTypes: { car: Math.round(occupancy * 60), moto: Math.round(occupancy * 10), bus: 2, truck: 1 },
        occupancy,
        speedRatio: 1 - occupancy,
      });
      setToast(`Evento ${typeLabel[eventType]} registrado (${ev.severity}, score ${ev.score}).`);
      await refresh();
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Erro ao ingerir evento");
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">TrafficVision AI — Tráfego</h1>

      <section className="rounded-xl bg-white p-4 shadow">
        <h2 className="mb-3 font-semibold">Câmeras</h2>
        <form onSubmit={addCamera} className="mb-4 flex flex-wrap gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome (ex: Av. Brasil, km 12)" required className="flex-1 rounded border border-slate-300 px-3 py-2 text-sm" />
          <input value={rtsp} onChange={(e) => setRtsp(e.target.value)} placeholder="rtsp://servidor/stream" required className="w-64 rounded border border-slate-300 px-3 py-2 text-sm" />
          <button className="rounded bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700">Adicionar</button>
        </form>
        <div className="space-y-2">
          {cameras.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 px-3 py-2">
              <span className="font-medium">{c.name}</span>
              <span className="text-xs text-slate-400">{c.rtspUrl}</span>
              <span className={`rounded px-2 py-0.5 text-xs ${c.status === "active" ? "bg-emerald-100 text-emerald-800" : "bg-slate-100"}`}>{c.status}</span>
              <div className="ml-auto flex gap-1">
                <button onClick={() => simulate(c, "count")} className="rounded bg-slate-100 px-2 py-1 text-xs hover:bg-slate-200">Simular contagem</button>
                <button onClick={() => simulate(c, "congestion")} className="rounded bg-amber-100 px-2 py-1 text-xs text-amber-800 hover:bg-amber-200">Congestionamento</button>
                <button onClick={() => simulate(c, "accident")} className="rounded bg-red-100 px-2 py-1 text-xs text-red-800 hover:bg-red-200">Acidente</button>
              </div>
            </div>
          ))}
          {cameras.length === 0 && <p className="text-sm text-slate-500">Nenhuma câmera cadastrada.</p>}
        </div>
      </section>

      <section className="rounded-xl bg-white p-4 shadow">
        <div className="mb-3 flex items-center gap-3">
          <h2 className="font-semibold">Eventos detectados</h2>
          <select value={filter} onChange={(e) => setFilter(e.target.value)} className="ml-auto rounded border border-slate-300 px-2 py-1 text-sm">
            <option value="">Todas severidades</option>
            <option value="high">Alta</option>
            <option value="medium">Média</option>
            <option value="low">Baixa</option>
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="pb-2">Tipo</th>
                <th className="pb-2">Severidade</th>
                <th className="pb-2">Score</th>
                <th className="pb-2">Veículos</th>
                <th className="pb-2">Detectado em</th>
              </tr>
            </thead>
            <tbody>
              {events.map((ev) => (
                <tr key={ev.id} className="border-t border-slate-100">
                  <td className="py-2">{typeLabel[ev.eventType] ?? ev.eventType}</td>
                  <td className="py-2"><span className={`rounded px-2 py-0.5 text-xs ${severityStyle[ev.severity] ?? ""}`}>{ev.severity}</span></td>
                  <td className="py-2">{ev.score}</td>
                  <td className="py-2">{ev.vehicleCount}</td>
                  <td className="py-2 text-slate-500">{new Date(ev.detectedAt).toLocaleString("pt-BR")}</td>
                </tr>
              ))}
              {events.length === 0 && (
                <tr><td colSpan={5} className="py-4 text-center text-slate-500">Nenhum evento.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
