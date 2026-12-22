// Motor compartilhado do UrbanFlow — puro, determinístico, sem dependências.

// ── Geodésia ────────────────────────────────────────────────────────────────

export interface LatLng {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_M = 6_371_000;

/** Distância haversine em metros. */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/** Estimativa de duração (min) considerando velocidade média reduzida pelo tráfego. */
export function travelMinutes(distanceMeters: number, avgSpeedKmh: number, congestionFactor = 1): number {
  const effective = Math.max(avgSpeedKmh / congestionFactor, 5);
  return (distanceMeters / 1000 / effective) * 60;
}

// ── Roteirização (VRP simplificado: nearest neighbor + 2-opt) ──────────────

export interface Stop extends LatLng {
  id: string;
}

export interface RouteResult {
  order: string[];
  totalDistanceMeters: number;
  totalMinutes: number;
}

/** Rota a partir de um depot passando por todas as paradas (TSP aberto). */
export function optimizeRoute(
  depot: LatLng,
  stops: Stop[],
  options: { avgSpeedKmh?: number; congestionFactor?: number } = {}
): RouteResult {
  if (stops.length === 0) {
    return { order: [], totalDistanceMeters: 0, totalMinutes: 0 };
  }
  // nearest neighbor
  const remaining = [...stops];
  const order: Stop[] = [];
  let current = depot;
  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i += 1) {
      const d = haversineMeters(current, remaining[i]);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    const next = remaining.splice(bestIdx, 1)[0];
    current = next;
    order.push(next);
  }
  // 2-opt
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 0; i < order.length - 1; i += 1) {
      for (let j = i + 1; j < order.length; j += 1) {
        const before = legLength(depot, order, i, j);
        const candidate = [...order];
        const segment = candidate.slice(i, j + 1).reverse();
        candidate.splice(i, segment.length, ...segment);
        const after = legLength(depot, candidate, i, j);
        if (after < before - 1e-6) {
          order.splice(i, segment.length, ...segment);
          improved = true;
        }
      }
    }
  }
  const speed = options.avgSpeedKmh ?? 30;
  const congestion = options.congestionFactor ?? 1;
  let total = 0;
  let minutes = 0;
  let prev = depot;
  for (const stop of order) {
    const d = haversineMeters(prev, stop);
    total += d;
    minutes += travelMinutes(d, speed, congestion);
    prev = stop;
  }
  return { order: order.map((s) => s.id), totalDistanceMeters: Math.round(total), totalMinutes: Math.round(minutes) };
}

function legLength(depot: LatLng, order: Stop[], i: number, j: number): number {
  let sum = 0;
  let prev: LatLng = depot;
  for (let k = 0; k <= j; k += 1) {
    sum += haversineMeters(prev, order[k]);
    prev = order[k];
  }
  void i;
  return sum;
}

// ── Preço de estacionamento ────────────────────────────────────────────────

/** Preço em centavos: hora cheia inicial + frações de 15 min, teto diário opcional. */
export function parkingPrice(
  pricePerHourCents: number,
  minutes: number,
  options: { minimumMinutes?: number; dailyCapCents?: number } = {}
): number {
  const minimum = options.minimumMinutes ?? 15;
  const billed = Math.max(minutes, minimum);
  const hours = Math.ceil(billed / 60);
  let total = hours * pricePerHourCents;
  if (options.dailyCapCents) {
    const days = Math.ceil(billed / (24 * 60));
    const cap = options.dailyCapCents * Math.max(days, 1);
    total = Math.min(total, cap);
  }
  return total;
}

// ── Congestionamento ───────────────────────────────────────────────────────

export type Severity = "low" | "medium" | "high";

/**
 * Score de congestionamento (0–100) a partir da ocupação da via (0–1)
 * e da velocidade observada vs. livre. Limiar: score >= 70 → 'high'.
 */
export function congestionScore(occupancy: number, speedRatio: number): { score: number; severity: Severity } {
  const occ = clamp01(occupancy);
  const spd = clamp01(speedRatio);
  const score = Math.round(clamp01(0.6 * occ + 0.4 * (1 - spd)) * 100);
  const severity: Severity = score >= 70 ? "high" : score >= 40 ? "medium" : "low";
  return { score, severity };
}

function clamp01(v: number): number {
  return Math.min(Math.max(v, 0), 1);
}

/** Previsão simples: extrapola tendência linear dos últimos volumes (por intervalo). */
export function predictCongestion(volumesPerInterval: number[], capacityPerInterval: number): Severity {
  if (volumesPerInterval.length === 0) return "low";
  const n = volumesPerInterval.length;
  const last = volumesPerInterval[n - 1];
  const prev = volumesPerInterval.length > 1 ? volumesPerInterval[n - 2] : last;
  const trend = last - prev;
  const forecast = last + trend;
  const ratio = Math.min(forecast / Math.max(capacityPerInterval, 1), 1.5);
  return ratio >= 0.85 ? "high" : ratio >= 0.6 ? "medium" : "low";
}

// ── Utilitários ────────────────────────────────────────────────────────────

/** Id único com prefixo. */
export function newId(prefix: string): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let hex = "";
  for (const b of bytes) hex += b.toString(16).padStart(2, "0");
  return `${prefix}_${hex}`;
}

/** Placa Mercosul ou antiga (BR). */
export function validarPlaca(placa: string): boolean {
  return /^[A-Z]{3}-?\d[A-Z0-9]\d{2}$/.test(placa.toUpperCase().replace(/\s/g, "")) || /^[A-Z]{3}-?\d{4}$/.test(placa.toUpperCase().replace(/\s/g, ""));
}

/** Combustível estimado (litros) para uma distância, em centavos de litro de consumo... simples: km/L. */
export function fuelLiters(distanceMeters: number, kmPerLiter: number): number {
  return distanceMeters / 1000 / Math.max(kmPerLiter, 0.1);
}
