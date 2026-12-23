// Roteirização de FleetOptimize com motores reais:
//   1. Valhalla self-hosted (VALHALLA_URL) — matriz tempo-distância real da
//      malha viária (tiles Mjolnir/OSM); ordem resolvida localmente sobre a matriz.
//   2. OSRM (OSRM_URL) — /trip com ordem otimizada.
//   3. Fallback haversine + 2-opt local — sempre disponível.
// Rotas nunca são simuladas: sem serviço configurado, usa o fallback honesto.
import { optimizeRoute, type RouteResult, type Stop } from "@urbanflow/shared";
import { valhallaConfigFromEnv, valhallaMatrix, ValhallaUnavailableError, type ValhallaCosting } from "./valhalla";

export interface RoutingOutcome extends RouteResult {
  engine: "valhalla" | "osrm" | "haversine";
}

interface OsrmTripResponse {
  code: string;
  trips?: Array<{ distance: number; duration: number }>;
  waypoints?: Array<{ location: [number, number] }>;
}

export async function planRoute(depot: { lat: number; lng: number }, stops: Stop[], options: { congestionFactor?: number; osrmUrl?: string } = {}): Promise<RoutingOutcome> {
  const valhalla = valhallaConfigFromEnv();
  if (valhalla.baseUrl) {
    try {
      return await valhallaPlan(valhalla, depot, stops, options.congestionFactor ?? 1);
    } catch (err) {
      console.error("[routing] valhalla indisponível para otimização:", err instanceof ValhallaUnavailableError ? err.message : err);
    }
  }
  const base = (options.osrmUrl ?? "").trim() || undefined;
  if (base) {
    try {
      return await osrmTrip(base, depot, stops, options.congestionFactor ?? 1);
    } catch {
      // OSRM indisponível: fallback abaixo
    }
  }
  const fallback = optimizeRoute(depot, stops, { congestionFactor: options.congestionFactor });
  return { ...fallback, engine: "haversine" };
}

/** Ordem via 2-opt local sobre a matriz real de tempos do Valhalla. */
async function valhallaPlan(cfg: ReturnType<typeof valhallaConfigFromEnv>, depot: { lat: number; lng: number }, stops: Stop[], congestionFactor: number): Promise<RoutingOutcome> {
  const all = [depot, ...stops];
  const costing: ValhallaCosting = "auto";
  const matrix = await valhallaMatrix(cfg, all, all, costing);
  const sec = matrix.sources_to_targets.map((row) => row.map((cell) => (cell ? cell.time : null)));
  const meters = matrix.sources_to_targets.map((row) => row.map((cell) => (cell ? cell.distance * 1000 : null)));
  if (sec.length !== all.length || sec.some((row) => row.some((c) => c === null))) {
    throw new ValhallaUnavailableError("Valhalla matrix incompleta (alguns pares sem rota).");
  }
  // nearest neighbor a partir do depot + 2-opt
  const n = stops.length;
  const visited = new Array<boolean>(n).fill(false);
  const order: number[] = [];
  let current = 0;
  for (let k = 0; k < n; k += 1) {
    let best = -1;
    let bestT = Infinity;
    for (let j = 0; j < n; j += 1) {
      if (visited[j]) continue;
      const t = sec[current][j + 1] as number;
      if (t < bestT) {
        bestT = t;
        best = j;
      }
    }
    visited[best] = true;
    order.push(best);
    current = best + 1;
  }
  const twoOpt = (route: number[]): number[] => {
    let improved = true;
    while (improved) {
      improved = false;
      for (let i = 0; i < route.length - 1; i += 1) {
        for (let k = i + 1; k < route.length; k += 1) {
          const a = i === 0 ? 0 : route[i - 1] + 1;
          const b = route[i] + 1;
          const c = route[k] + 1;
          const d = k + 1 < route.length ? route[k + 1] + 1 : null;
          const before = (sec[a][b] as number) + (d !== null ? (sec[c][d] as number) : 0);
          const after = (sec[a][c] as number) + (d !== null ? (sec[b][d] as number) : 0);
          if (after + 1e-9 < before) {
            const seg = route.slice(i, k + 1).reverse();
            route = [...route.slice(0, i), ...seg, ...route.slice(k + 1)];
            improved = true;
          }
        }
      }
    }
    return route;
  };
  const optimized = twoOpt(order);
  const idx = (stopIdx: number, prev: number | null) => (prev === null ? 0 : stopIdx + 1);
  let totalS = 0;
  let totalM = 0;
  let prev = 0;
  for (const s of optimized) {
    totalS += sec[prev][s + 1] as number;
    totalM += meters[prev][s + 1] as number;
    prev = s + 1;
  }
  return {
    order: optimized.map((i) => stops[i].id),
    totalDistanceMeters: Math.round(totalM),
    totalMinutes: Math.max(1, Math.round((totalS / 60) * congestionFactor)),
    engine: "valhalla",
  };
}

async function osrmTrip(base: string, depot: { lat: number; lng: number }, stops: Stop[], congestionFactor: number): Promise<RoutingOutcome> {
  const coords = [depot, ...stops].map((p) => `${p.lng},${p.lat}`).join(";");
  const url = `${base.replace(/\/$/, "")}/trip/v1/driving/${coords}?source=first&roundtrip=false`;
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`OSRM HTTP ${res.status}`);
  const data = (await res.json()) as OsrmTripResponse;
  if (data.code !== "Ok" || !data.trips?.[0] || !data.waypoints) throw new Error(`OSRM code=${data.code}`);

  const trip = data.trips[0];
  const order: string[] = [];
  for (const wp of data.waypoints.slice(1)) {
    const [lng, lat] = wp.location;
    const match = stops.find((s) => !order.includes(s.id) && Math.abs(s.lat - lat) < 1e-6 && Math.abs(s.lng - lng) < 1e-6);
    if (match) order.push(match.id);
  }
  const durationMinutes = Math.round((trip.duration / 60) * congestionFactor);
  return {
    order: order.length === stops.length ? order : stops.map((s) => s.id),
    totalDistanceMeters: Math.round(trip.distance),
    totalMinutes: durationMinutes,
    engine: "osrm",
  };
}

