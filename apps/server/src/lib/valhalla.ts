// Cliente HTTP do Valhalla self-hosted (tiles Mjolnir gerados de OSM).
// Sem simulação: se VALHALLA_URL não estiver configurado ou o serviço falhar,
// o erro é registrado e propagado com mensagem clara.
//
// Setup dos tiles (extract menor que o planeta):
//   docker run --rm -v ./data/valhalla:/custom_files \
//     -e tile_urls="https://download.geofabrik.de/south-america/brazil/sudeste-latest.osm.pbf" \
//     -e build_tar=false ghcr.io/valhalla/valhalla /bin/bash /data/valhalla/run_docker.sh build_tiles
// O build_tiles roda o Mjolnir (osm.pbf → tiles) incluindo atributos
// traffic_signal / has_toll extraídos do OpenStreetMap.
export type ValhallaTraffic = "live" | "historical" | "none";

export class ValhallaUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValhallaUnavailableError";
  }
}

export const VALHALLA_COSTINGS = ["auto", "bicycle", "pedestrian", "motor_scooter", "motorcycle", "bus", "truck", "taxicab"] as const;
export type ValhallaCosting = (typeof VALHALLA_COSTINGS)[number];

export interface LatLng {
  lat: number;
  lng: number;
}

export interface ValhallaClientConfig {
  baseUrl?: string;
  timeoutMs?: number;
  /** "live" exige tiles com tráfego ao vivo; "historical" usa speed_types do Mjolnir. */
  traffic?: ValhallaTraffic;
}

export function valhallaConfigFromEnv(): ValhallaClientConfig {
  return {
    baseUrl: (process.env.VALHALLA_URL ?? "").trim() || undefined,
    timeoutMs: Number(process.env.VALHALLA_TIMEOUT_MS ?? 10000),
    traffic: (process.env.VALHALLA_TRAFFIC as ValhallaTraffic) || "none",
  };
}

export function requireValhalla(cfg: ValhallaClientConfig): { baseUrl: string; timeoutMs: number } {
  if (!cfg.baseUrl) {
    throw new ValhallaUnavailableError("VALHALLA_URL não configurado — suba o serviço (docker compose --profile routing up) e exporte VALHALLA_URL.");
  }
  return { baseUrl: cfg.baseUrl.replace(/\/$/, ""), timeoutMs: cfg.timeoutMs ?? 10000 };
}

async function callAction<T>(cfg: ValhallaClientConfig, action: "route" | "sources_to_targets" | "trace_route" | "trace_attributes", payload: Record<string, unknown>): Promise<T> {
  const { baseUrl, timeoutMs } = requireValhalla(cfg);
  let res: Response;
  try {
    res = await fetch(`${baseUrl}/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    console.error(`[valhalla] ${action} falhou:`, err instanceof Error ? err.message : err);
    throw new ValhallaUnavailableError(`Valhalla indisponível em ${baseUrl} (${action}).`);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    console.error(`[valhalla] ${action} HTTP ${res.status}: ${body.slice(0, 500)}`);
    throw new ValhallaUnavailableError(`Valhalla ${action} respondeu HTTP ${res.status}.`);
  }
  const data = (await res.json()) as T & { error_code?: string; error?: string };
  if (data.error) {
    console.error(`[valhalla] ${action} erro da API: ${data.error_code ?? ""} ${data.error}`);
    throw new ValhallaUnavailableError(`Valhalla ${action}: ${data.error}`);
  }
  return data;
}

function speedOptions(cfg: ValhallaClientConfig): Record<string, unknown> {
  // Tráfego histórico (freeflow/constrained/predicted) vem dos tiles do
  // Mjolnir; tráfego ao vivo exige tiles customizados. "none" = tempo estimado.
  if (cfg.traffic === "live" || cfg.traffic === "historical") {
    return { speed_types: cfg.traffic === "live" ? ["freeflow", "constrained", "predicted", "live"] : ["freeflow", "constrained", "predicted"] };
  }
  return {};
}

export interface ValhallaLocation {
  lat: number;
  lng: number;
  type?: "break" | "through" | "via";
}

/** Rota real entre pontos. Retorna o `trip` do Valhalla (legs, maneuvers, shape). */
export async function valhallaRoute(cfg: ValhallaClientConfig, locations: ValhallaLocation[], costing: ValhallaCosting): Promise<ValhallaTrip> {
  return callAction<ValhallaTrip>(cfg, "route", {
    locations: locations.map((l) => ({ lat: l.lat, lng: l.lng, type: l.type ?? "break" })),
    costing,
    costing_options: { [costing]: speedOptions(cfg) },
    directions_options: { units: "kilometers" },
  });
}

/** Matriz tempo-distância (tempo em segundos, distância em km). */
export async function valhallaMatrix(cfg: ValhallaClientConfig, sources: LatLng[], targets: LatLng[], costing: ValhallaCosting): Promise<ValhallaMatrix> {
  return callAction<ValhallaMatrix>(cfg, "sources_to_targets", {
    sources: sources.map((s) => ({ lat: s.lat, lng: s.lng })),
    targets: targets.map((t) => ({ lat: t.lat, lng: t.lng })),
    costing,
    costing_options: { [costing]: speedOptions(cfg) },
  });
}

/** Map matching: ajusta o trace GPS à malha viária. */
export async function valhallaTraceRoute(cfg: ValhallaClientConfig, shape: LatLng[], costing: ValhallaCosting): Promise<ValhallaTraceRoute> {
  return callAction<ValhallaTraceRoute>(cfg, "trace_route", {
    shape: shape.map((p) => ({ lat: p.lat, lng: p.lng })),
    costing,
    shape_match: "map_snap",
    directions_options: { units: "kilometers" },
  });
}

/** Atributos por aresta do trace (has_toll, traffic_signal, velocidades). */
export async function valhallaTraceAttributes(cfg: ValhallaClientConfig, shape: LatLng[], costing: ValhallaCosting): Promise<ValhallaTraceAttributes> {
  return callAction<ValhallaTraceAttributes>(cfg, "trace_attributes", {
    shape: shape.map((p) => ({ lat: p.lat, lng: p.lng })),
    costing,
    shape_match: "map_snap",
    filter_attributes: ["edge.id", "edge.speed", "edge.has_toll", "edge.traffic_signal", "edge.begin_shape_index", "edge.end_shape_index"],
  });
}

// ── Formas de resposta (subset usado) ────────────────────────────────────

export interface ValhallaManeuver {
  type: number;
  length: number;
  time: number;
  has_toll?: boolean;
  traffic_signal?: boolean;
  street_names?: string[];
  instruction?: string;
  begin_shape_index?: number;
}

export interface ValhallaTrip {
  trip: {
    summary: { length: number; time: number };
    legs: Array<{
      summary: { length: number; time: number };
      shape: string;
      maneuvers: ValhallaManeuver[];
    }>;
  };
}

export interface ValhallaMatrix {
  sources_to_targets: Array<Array<{ time: number; distance: number } | null>>;
}

export interface ValhallaTraceRoute {
  trip: ValhallaTrip["trip"];
  confidence_score?: number;
}

export interface ValhallaTraceAttributes {
  shape: string;
  edges: Array<{
    id?: number;
    speed?: number;
    has_toll?: boolean;
    traffic_signal?: boolean;
    begin_shape_index?: number;
    end_shape_index?: number;
  }>;
}
