// API real (fetch) e seleção do modo demo.
import type { UrbanFlowApi } from "./apiTypes";
import { makeDemoApi } from "./demo";

const TOKEN_KEY = "uf_token";

function token(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

function headers(json = true): Record<string, string> {
  const h: Record<string, string> = {};
  if (json) h["Content-Type"] = "application/json";
  const t = token();
  if (t) h["Authorization"] = `Bearer ${t}`;
  return h;
}

async function handle<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
    throw Object.assign(new Error(data.message ?? `HTTP ${res.status}`), { status: res.status, code: data.error });
  }
  return (await res.json()) as T;
}

async function get<T>(path: string): Promise<T> {
  return handle<T>(await fetch(path, { headers: headers(false) }));
}

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  return handle<T>(await fetch(path, { method, headers: headers(), body: body === undefined ? undefined : JSON.stringify(body) }));
}

const realApi: UrbanFlowApi = {
  async login(email, password) {
    return send("POST", "/api/auth/login", { email, password });
  },
  logout() {
    localStorage.removeItem(TOKEN_KEY);
  },

  listCameras: () => get("/api/traffic/cameras"),
  createCamera: (c) => send("POST", "/api/traffic/cameras", c),
  ingestCameraEvent: (e) => send("POST", "/api/traffic/ingest", e),
  listEvents: (query) => get(`/api/traffic/events${query?.severity ? `?severity=${query.severity}` : ""}`),

  listParkings: () => get("/api/parking/locations"),
  nearbyParkings: (lat, lng) => get(`/api/parking/nearby?lat=${lat}&lng=${lng}`),
  listSensors: (id) => get(`/api/parking/locations/${id}/sensors`),
  ingestSensor: (sensorId, status) => send("POST", "/api/parking/ingest", { sensorId, status }),
  createReservation: (r) => send("POST", "/api/parking/reservations", r),
  cancelReservation: (id) => send("POST", `/api/parking/reservations/${id}/cancel`),
  listReservations: () => get("/api/parking/reservations"),

  listVehicles: () => get("/api/fleet/vehicles"),
  routingRoute: (v) => send("POST", "/api/routing/route", v),
  routingMapMatching: (v) => send("POST", "/api/routing/map-matching", v),
  createVehicle: (v) => send("POST", "/api/fleet/vehicles", v),
  ingestPosition: (v) => send("POST", "/api/fleet/positions", v),
  optimizeRoute: (r) => send("POST", "/api/fleet/routes/optimize", r),
  listRoutes: () => get("/api/fleet/routes"),
  listPositions: () => get("/api/fleet/positions"),
  listEfficiency: () => get("/api/fleet/efficiency"),

  dashboard: () => get("/api/dashboard"),
};

const demo = import.meta.env.VITE_DEMO === "1";

export const api: UrbanFlowApi = demo ? makeDemoApi() : realApi;

export function storedToken(): string | null {
  return demo ? localStorage.getItem("urbanflow-demo-token") : token();
}
