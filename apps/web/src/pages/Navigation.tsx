import { useState } from "react";
import { api } from "../api";
import { MapView, type MapMarker } from "../components/Map";
import { NAV_MODES, type NavMode, type PersonalRoute } from "../nav";
import { useUi } from "../store";

interface Place {
  lat: number;
  lng: number;
  label: string;
}

export function NavigationPage() {
  const setToast = useUi((s) => s.setToast);
  const [origin, setOrigin] = useState<Place | null>(null);
  const [originText, setOriginText] = useState("");
  const [destQuery, setDestQuery] = useState("");
  const [results, setResults] = useState<Place[]>([]);
  const [destination, setDestination] = useState<Place | null>(null);
  const [mode, setMode] = useState<NavMode>("auto");
  const [route, setRoute] = useState<PersonalRoute | null>(null);
  const [busy, setBusy] = useState(false);

  function useMyLocation() {
    if (!navigator.geolocation) {
      setToast("Geolocalização indisponível neste navegador.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const p: Place = { lat: pos.coords.latitude, lng: pos.coords.longitude, label: "Minha localização" };
        setOrigin(p);
        setOriginText(`${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`);
        setToast("Localização capturada.");
      },
      () => setToast("Permissão de localização negada."),
      { timeout: 5000 }
    );
  }

  async function searchDestination() {
    if (!destQuery.trim()) return;
    setBusy(true);
    try {
      const found = await api.geocode(destQuery.trim());
      setResults(found);
      if (found.length === 0) setToast("Nenhum endereço encontrado.");
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Erro no geocoding");
    } finally {
      setBusy(false);
    }
  }

  async function traceRoute() {
    const o = origin ?? parseCoords(originText);
    if (!o) {
      setToast("Defina a origem: 📍 ou 'lat, lng'.");
      return;
    }
    if (!destination) {
      setToast("Escolha um destino pela busca.");
      return;
    }
    setBusy(true);
    try {
      const r = await api.personalRoute({ origin: o, destination, mode });
      setRoute(r);
      setToast(r.source === "valhalla" ? "Rota real (Valhalla)." : "Estimativa local (linha reta) — Valhalla indisponível.");
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Erro ao traçar rota");
    } finally {
      setBusy(false);
    }
  }

  const markers: MapMarker[] = [];
  const o = origin ?? parseCoords(originText);
  if (o) markers.push({ lat: o.lat, lng: o.lng, color: "#0ea5e9", label: "Origem" });
  if (destination) markers.push({ lat: destination.lat, lng: destination.lng, color: "#ef4444", label: "Destino" });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Navegação pessoal</h1>

      <section className="rounded-xl bg-white p-4 shadow">
        <h2 className="mb-3 font-semibold">Para onde você vai?</h2>
        <div className="space-y-4">
          <div>
            <p className="mb-1 text-xs font-semibold text-slate-500">1. Origem</p>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <button onClick={useMyLocation} className="rounded bg-sky-100 px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-200">
                📍 Minha localização
              </button>
              <input
                value={originText}
                onChange={(e) => setOriginText(e.target.value)}
                placeholder="ou 'lat, lng'"
                className="w-44 rounded border border-slate-300 px-2 py-1.5"
              />
              {origin && <span className="text-xs text-slate-500">{origin.label}</span>}
            </div>
          </div>

          <div>
            <p className="mb-1 text-xs font-semibold text-slate-500">2. Destino (endereço, cidade, praia…)</p>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <input
                value={destQuery}
                onChange={(e) => setDestQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void searchDestination()}
                placeholder="ex.: Praia do Gonzaga, Santos"
                className="w-72 rounded border border-slate-300 px-2 py-1.5"
              />
              <button onClick={() => void searchDestination()} disabled={busy} className="rounded bg-slate-800 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-50">
                Buscar endereço
              </button>
            </div>
            {results.length > 0 && (
              <ul className="mt-2 max-w-2xl space-y-1">
                {results.map((r, k) => (
                  <li key={k}>
                    <button
                      onClick={() => {
                        setDestination(r);
                        setResults([]);
                      }}
                      className={`w-full rounded border px-3 py-2 text-left text-xs hover:bg-slate-50 ${destination?.label === r.label ? "border-indigo-400 bg-indigo-50" : "border-slate-200"}`}
                    >
                      {r.label}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {destination && <p className="mt-1 text-xs text-emerald-700">Destino: {destination.label}</p>}
          </div>

          <div>
            <p className="mb-1 text-xs font-semibold text-slate-500">3. Como você vai</p>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <select value={mode} onChange={(e) => setMode(e.target.value as NavMode)} className="rounded border border-slate-300 px-2 py-1.5">
                {Object.entries(NAV_MODES).map(([k, m]) => (
                  <option key={k} value={k}>
                    {m.label}
                  </option>
                ))}
              </select>
              <button onClick={() => void traceRoute()} disabled={busy} className="rounded bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
                Traçar rota
              </button>
            </div>
          </div>
        </div>
      </section>

      {route && (
        <section className="rounded-xl bg-white p-4 shadow">
          <div className="mb-2 flex flex-wrap gap-4 text-sm">
            <span>
              <b>{(route.distance_m / 1000).toFixed(1)} km</b>
            </span>
            <span>~{Math.max(1, Math.round(route.duration_s / 60))} min</span>
            <span className={route.source === "valhalla" ? "text-emerald-700" : "text-amber-700"}>
              {route.source === "valhalla" ? (route.estimated ? "Rota real (Valhalla, tráfego estimado)" : "Rota real (Valhalla, tráfego ao vivo)") : "Estimativa (linha reta) — ligue o Valhalla para rota por ruas"}
            </span>
          </div>
          <MapView
            height={420}
            markers={markers}
            trail={route.geometryPoints}
            center={[destination?.lng ?? -46.65, destination?.lat ?? -23.56]}
            zoom={9}
          />
          <ul className="mt-3 space-y-1 text-xs text-slate-600">
            {route.instructions.slice(0, 8).map((i, k) => (
              <li key={k}>• {i}</li>
            ))}
          </ul>
        </section>
      )}

      {!route && (
        <section className="rounded-xl bg-white p-4 shadow">
          <MapView height={280} markers={markers} center={[destination?.lng ?? o?.lng ?? -46.65, destination?.lat ?? o?.lat ?? -23.56]} zoom={o || destination ? 9 : 11} />
        </section>
      )}
    </div>
  );
}

function parseCoords(text: string): { lat: number; lng: number; label: string } | null {
  const [lat, lng] = text.split(",").map((x) => Number(x.trim()));
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng, label: `${lat}, ${lng}` } : null;
}
