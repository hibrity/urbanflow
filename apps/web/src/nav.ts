import { haversineMeters, travelMinutes } from "@urbanflow/shared";

export interface PersonalRoute {
  distance_m: number;
  duration_s: number;
  geometryPoints: Array<{ lat: number; lng: number }>;
  instructions: string[];
  source: "valhalla" | "estimate";
  estimated: boolean;
}

export type NavMode = "auto" | "pedestrian" | "bicycle";

export const NAV_MODES: Record<NavMode, { costing: string; kmh: number; label: string }> = {
  auto: { costing: "auto", kmh: 30, label: "Carro" },
  pedestrian: { costing: "pedestrian", kmh: 5, label: "A pé" },
  bicycle: { costing: "bicycle", kmh: 15, label: "Bicicleta" },
};

/** Estimativa local honesta: linha reta, distância haversine e velocidade média por modo. */
export function estimateNav(origin: { lat: number; lng: number }, destination: { lat: number; lng: number }, mode: NavMode): PersonalRoute {
  const distance = haversineMeters(origin, destination);
  const minutes = travelMinutes(distance, NAV_MODES[mode].kmh);
  const steps = 24;
  const points = Array.from({ length: steps + 1 }, (_, i) => ({
    lat: origin.lat + ((destination.lat - origin.lat) * i) / steps,
    lng: origin.lng + ((destination.lng - origin.lng) * i) / steps,
  }));
  return {
    distance_m: Math.round(distance),
    duration_s: Math.round(minutes * 60),
    geometryPoints: points,
    instructions: ["Estimativa local (linha reta, sem rota por ruas): siga na direção do destino no mapa."],
    source: "estimate",
    estimated: true,
  };
}
