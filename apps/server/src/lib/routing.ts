// Roteirização por ruas reais via OSRM (http://project-osrm.org).
// Com OSRM_URL configurado, usa o serviço /trip (ordem otimizada + distância
// e duração reais da malha viária). Sem OSRM (ou em erro), cai para o
// haversine 2-opt do @urbanflow/shared — comportamento sempre disponível.
import { optimizeRoute, type RouteResult, type Stop } from "@urbanflow/shared";

export interface RoutingOutcome extends RouteResult {
  engine: "osrm" | "haversine";
}

interface OsrmTripResponse {
  code: string;
  trips?: Array<{ distance: number; duration: number }>;
  waypoints?: Array<{ location: [number, number] }>;
}

export async function planRoute(depot: { lat: number; lng: number }, stops: Stop[], options: { congestionFactor?: number; osrmUrl?: string } = {}): Promise<RoutingOutcome> {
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

async function osrmTrip(base: string, depot: { lat: number; lng: number }, stops: Stop[], congestionFactor: number): Promise<RoutingOutcome> {
  const coords = [depot, ...stops].map((p) => `${p.lng},${p.lat}`).join(";");
  const url = `${base.replace(/\/$/, "")}/trip/v1/driving/${coords}?source=first&roundtrip=false`;
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`OSRM HTTP ${res.status}`);
  const data = (await res.json()) as OsrmTripResponse;
  if (data.code !== "Ok" || !data.trips?.[0] || !data.waypoints) throw new Error(`OSRM code=${data.code}`);

  const trip = data.trips[0];
  // waypoints[0] é o depot; os demais seguem na ordem otimizada — casa cada
  // coordenada de volta ao stop pelo par (lng,lat).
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
