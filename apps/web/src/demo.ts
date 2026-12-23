// Modo demo (VITE_DEMO=1): plataforma simulada em localStorage com simulador ao vivo.
import type {
  Camera,
  DashboardData,
  ParkingLocation,
  Reservation,
  RouteWithStops,
  Sensor,
  TrackedVehicle,
  UrbanFlowApi,
  Vehicle,
} from "./apiTypes";
import { congestionScore, haversineMeters, newId, optimizeRoute } from "@urbanflow/shared";
import { estimateNav } from "./nav";

const DB_KEY = "urbanflow-demo-db";
const TOKEN_KEY = "urbanflow-demo-token";

interface DemoDb {
  cameras: Camera[];
  events: Array<{ id: string; cameraId: string; eventType: string; vehicleCount: number; severity: string; score: number; detectedAt: string; vehicleTypes: Record<string, number> }>;
  parkings: ParkingLocation[];
  sensors: Sensor[];
  reservations: Reservation[];
  vehicles: Vehicle[];
  routes: RouteWithStops[];
  positions: Record<string, { lat: number; lng: number; speed: number }>;
  trails: Record<string, Array<{ lat: number; lng: number }>>;
}

function seed(): DemoDb {
  const cameras: Camera[] = [
    { id: newId("cam"), name: "Av. Paulista × Augusta", rtspUrl: "rtsp://demo:8554/paulista", lat: "-23.5613", lng: "-46.6565", status: "active" },
    { id: newId("cam"), name: "Marginal Pinheiros", rtspUrl: "rtsp://demo:8554/pinheiros", lat: "-23.6060", lng: "-46.6960", status: "active" },
    { id: newId("cam"), name: "Minhocão", rtspUrl: "rtsp://demo:8554/minhocao", lat: "-23.5568", lng: "-46.6631", status: "active" },
  ];
  const parkings: ParkingLocation[] = [
    { id: newId("prk"), name: "Estacionamento Central", totalSpots: 20, availableSpots: 16, lat: "-23.5629", lng: "-46.6544", pricePerHour: 1000 },
    { id: newId("prk"), name: "Shopping Demo P2", totalSpots: 30, availableSpots: 22, lat: "-23.5700", lng: "-46.6400", pricePerHour: 1500 },
  ];
  const sensors: Sensor[] = [];
  for (const loc of parkings) {
    for (let i = 0; i < loc.totalSpots; i += 1) {
      sensors.push({ id: newId("sen"), spotNumber: `V${String(i + 1).padStart(3, "0")}`, sensorId: `${loc.id}-${i}`, status: i < loc.totalSpots - loc.availableSpots ? "occupied" : "empty" });
    }
  }
  const vehicles: Vehicle[] = [
    { id: newId("veh"), licensePlate: "ABC1D23", vehicleType: "van", driverName: "Carlos Silva", status: "active" },
    { id: newId("veh"), licensePlate: "DEF4G56", vehicleType: "car", driverName: "Ana Souza", status: "active" },
    { id: newId("veh"), licensePlate: "GHI7J89", vehicleType: "truck", driverName: "Bruno Lima", status: "active" },
  ];
  const now = Date.now();
  const events = [] as DemoDb["events"];
  for (let h = 1; h <= 8; h += 1) {
    const cam = cameras[h % cameras.length];
    const occ = 0.3 + (h % 4) * 0.15;
    const score = congestionScore(occ, 1 - occ).score;
    events.push({
      id: newId("tev"),
      cameraId: cam.id,
      eventType: "congestion",
      vehicleCount: Math.round(occ * 80),
      severity: score >= 70 ? "high" : score >= 40 ? "medium" : "low",
      score,
      detectedAt: new Date(now - h * 3600000).toISOString(),
      vehicleTypes: { car: Math.round(occ * 60), moto: Math.round(occ * 12), bus: 2 },
    });
  }
  return {
    cameras,
    events,
    parkings,
    sensors,
    reservations: [],
    vehicles,
    routes: [],
    positions: Object.fromEntries(vehicles.map((v) => [v.id, { lat: -23.5613, lng: -46.6565, speed: 30 }])),
    trails: {},
  };
}

function load(): DemoDb {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) {
      const db = JSON.parse(raw) as DemoDb;
      db.positions ??= {};
      db.trails ??= {};
      return db;
    }
  } catch {
    // re-semeia
  }
  const fresh = seed();
  save(fresh);
  return fresh;
}

function save(db: DemoDb) {
  localStorage.setItem(DB_KEY, JSON.stringify(db));
}

function fail(status: number, code: string, message: string): never {
  throw Object.assign(new Error(message), { status, code });
}

export function makeDemoApi(): UrbanFlowApi {
  return {
    async login(email) {
      const db = load();
      const token = `demo-${newId("tk")}`;
      localStorage.setItem(TOKEN_KEY, token);
      return { token, user: { name: "Demo Admin", email: email || "demo@urbanflow.local" }, organization: { id: "demo", name: "Prefeitura Demo", type: "city" } };
    },
    logout() {
      localStorage.removeItem(TOKEN_KEY);
    },

    async listCameras() {
      return load().cameras;
    },
    async createCamera(c) {
      const db = load();
      const cam: Camera = { id: newId("cam"), name: c.name, rtspUrl: c.rtspUrl, lat: c.lat ?? null, lng: c.lng ?? null, status: "active" };
      db.cameras.push(cam);
      save(db);
      return cam;
    },
    async ingestCameraEvent(e) {
      const db = load();
      const cam = db.cameras.find((c) => c.id === e.cameraId);
      if (!cam) fail(404, "camera_not_found", "Câmera não encontrada.");
      let severity = "low";
      let score = 0;
      if (e.eventType === "congestion") {
        const r = congestionScore(e.occupancy ?? 0.5, e.speedRatio ?? 0.5);
        severity = r.severity;
        score = r.score;
      } else if (e.eventType === "accident") {
        severity = "high";
        score = 100;
      }
      const event = { id: newId("tev"), cameraId: cam.id, eventType: e.eventType, vehicleCount: e.vehicleCount ?? 0, severity, score, detectedAt: new Date().toISOString(), vehicleTypes: e.vehicleTypes ?? {} };
      db.events.unshift(event);
      save(db);
      return event as never;
    },
    async listEvents(query) {
      let list = load().events;
      if (query?.severity) list = list.filter((e) => e.severity === query.severity);
      return list as never;
    },

    async listParkings() {
      return load().parkings;
    },
    async nearbyParkings(lat, lng) {
      return load()
        .parkings.filter((p) => p.lat !== null && p.lng !== null)
        .map((p) => ({ ...p, distanceMeters: Math.round(haversineMeters({ lat, lng }, { lat: Number(p.lat), lng: Number(p.lng) })) }))
        .sort((a, b) => a.distanceMeters - b.distanceMeters);
    },
    async listSensors(parkingId) {
      return load().sensors.filter((s) => s.sensorId.startsWith(parkingId));
    },
    async ingestSensor(sensorId, status) {
      const db = load();
      const sensor = db.sensors.find((s) => s.sensorId === sensorId);
      if (!sensor) fail(404, "sensor_not_found", "Sensor não encontrado.");
      sensor.status = status;
      const parkingId = sensorId.split("-")[0];
      const loc = db.parkings.find((p) => p.id === parkingId);
      if (loc) {
        loc.availableSpots = db.sensors.filter((s) => s.sensorId.startsWith(parkingId) && s.status === "empty").length;
      }
      save(db);
      return { ok: true, spot: sensor.spotNumber, status, availableSpots: loc?.availableSpots ?? 0 };
    },
    async createReservation(r) {
      const db = load();
      const start = new Date(r.startTime);
      const end = new Date(r.endTime);
      const minutes = Math.max(Math.round((end.getTime() - start.getTime()) / 60000), 15);
      const loc = db.parkings.find((p) => p.id === r.parkingLocationId);
      if (!loc) fail(404, "not_found", "Estacionamento não encontrado.");
      const conflict = db.reservations.some((x) => x.parkingLocationId === r.parkingLocationId && x.spotNumber === r.spotNumber && x.status === "active" && new Date(x.startTime) < end && new Date(x.endTime) > start);
      if (conflict) fail(409, "spot_conflict", "Vaga já reservada nesse intervalo.");
      const total = Math.ceil(minutes / 60) * loc.pricePerHour;
      const reservation: Reservation = { id: newId("res"), parkingLocationId: r.parkingLocationId, spotNumber: r.spotNumber, startTime: start.toISOString(), endTime: end.toISOString(), status: "active", totalPrice: total, paymentStatus: "paid" };
      db.reservations.unshift(reservation);
      const sensor = db.sensors.find((s) => s.spotNumber === r.spotNumber && s.sensorId.startsWith(r.parkingLocationId));
      if (sensor) sensor.status = "reserved";
      save(db);
      return reservation;
    },
    async cancelReservation(id) {
      const db = load();
      const r = db.reservations.find((x) => x.id === id);
      if (!r) fail(404, "not_found", "Reserva não encontrada.");
      r.status = "cancelled";
      const sensor = db.sensors.find((s) => s.spotNumber === r.spotNumber && s.status === "reserved");
      if (sensor) sensor.status = "empty";
      save(db);
      return { ok: true };
    },
    async listReservations() {
      return load().reservations;
    },

    async geocode(q) {
      const base = (import.meta.env.VITE_NOMINATIM_URL as string | undefined) ?? "https://nominatim.openstreetmap.org";
      const res = await fetch(`${base}/search?format=json&limit=5&accept-language=pt-BR&q=${encodeURIComponent(q)}`);
      if (!res.ok) throw new Error(`Geocoding HTTP ${res.status}`);
      const data = (await res.json()) as Array<{ lat: string; lon: string; display_name: string }>;
      return data.map((r) => ({ lat: Number(r.lat), lng: Number(r.lon), label: r.display_name }));
    },
    async personalRoute(v) {
      return estimateNav(v.origin, v.destination, v.mode);
    },
    async routingRoute() {
      fail(503, "valhalla_unavailable", "Rotas reais requerem backend com VALHALLA_URL — indisponível no modo demo.");
    },
    async routingMapMatching() {
      fail(503, "valhalla_unavailable", "Map matching requer backend com VALHALLA_URL — indisponível no modo demo.");
    },
    async listVehicles() {
      return load().vehicles;
    },
    async createVehicle(v) {
      const db = load();
      const created: Vehicle = { id: newId("veh"), licensePlate: v.licensePlate.toUpperCase(), vehicleType: v.vehicleType ?? "car", driverName: v.driverName ?? "", status: "active" };
      db.vehicles.push(created);
      save(db);
      return created;
    },
    async optimizeRoute(r) {
      const db = load();
      const result = optimizeRoute(r.depot, r.stops, { congestionFactor: r.congestionFactor ?? 1 });
      const route: RouteWithStops = {
        id: newId("rte"),
        vehicleId: r.vehicleId,
        routeName: r.routeName,
        status: "planned",
        totalDistance: result.totalDistanceMeters,
        totalDuration: result.totalMinutes,
        fuelCost: Math.round((result.totalDistanceMeters / 1000 / 9) * 600),
        stops: result.order.map((id, i) => {
          const s = r.stops.find((x) => x.id === id)!;
          return { id: newId("stp"), stopOrder: i + 1, address: s.address, status: "pending", estimatedArrival: new Date(Date.now() + ((i + 1) * result.totalMinutes) / result.order.length * 60000).toISOString() };
        }),
      };
      db.routes.unshift(route);
      save(db);
      return route;
    },
    async listRoutes() {
      return load().routes;
    },
    async listPositions() {
      const db = load();
      return db.vehicles.map((v) => {
        const pos = db.positions[v.id] ?? { lat: -23.5613, lng: -46.6565, speed: 0 };
        const trail = db.trails[v.id] ?? [{ lat: pos.lat, lng: pos.lng }];
        return { vehicle: v, last: { lat: String(pos.lat), lng: String(pos.lng), speed: pos.speed }, trail };
      });
    },
    async ingestPosition(v) {
      const db = load();
      const vehicle = db.vehicles.find((x) => x.id === v.vehicleId);
      if (!vehicle) fail(404, "not_found", "Veículo não encontrado.");
      db.positions[v.vehicleId] = { lat: v.lat, lng: v.lng, speed: v.speed ?? 30 + Math.round(Math.random() * 20) };
      const trail = db.trails[v.vehicleId] ?? [];
      trail.push({ lat: v.lat, lng: v.lng });
      db.trails[v.vehicleId] = trail.slice(-20);
      save(db);
      return { ok: true };
    },
    async listEfficiency() {
      const db = load();
      return db.vehicles.map((v) => {
        const routes = db.routes.filter((r) => r.vehicleId === v.id);
        const distance = routes.reduce((s, r) => s + r.totalDistance, 0);
        return { vehicle: { licensePlate: v.licensePlate, driverName: v.driverName }, routes: routes.length, distanceMeters: distance, fuelLiters: Math.round((distance / 1000 / 9) * 100) / 100, fuelCost: routes.reduce((s, r) => s + r.fuelCost, 0) };
      });
    },

    async dashboard() {
      const db = load();
      const last24h = db.events.filter((e) => Date.now() - new Date(e.detectedAt).getTime() < 86400000);
      const counts = { car: 0, moto: 0, bus: 0, truck: 0, total: 0 };
      for (const e of db.events) {
        counts.car += e.vehicleTypes.car ?? 0;
        counts.moto += e.vehicleTypes.moto ?? 0;
        counts.bus += e.vehicleTypes.bus ?? 0;
        counts.truck += e.vehicleTypes.truck ?? 0;
        counts.total += e.vehicleCount;
      }
      const totalSpots = db.parkings.reduce((s, p) => s + p.totalSpots, 0);
      const availableSpots = db.parkings.reduce((s, p) => s + p.availableSpots, 0);
      return {
        traffic: {
          cameras: { total: db.cameras.length, active: db.cameras.filter((c) => c.status === "active").length },
          events24h: last24h.length,
          accidents: db.events.filter((e) => e.eventType === "accident").length,
          congestionHigh: db.events.filter((e) => e.eventType === "congestion" && e.severity === "high").length,
          vehicleCounts: counts,
          congestionTimeline: [...new Set(db.events.filter((e) => e.eventType === "congestion").map((e) => e.detectedAt.slice(11, 13)))].map((hour) => {
            const inHour = db.events.filter((e) => e.eventType === "congestion" && e.detectedAt.slice(11, 13) === hour);
            return { hour, score: Math.round(inHour.reduce((s, e) => s + e.score, 0) / inHour.length), events: inHour.length };
          }),
        },
        parking: {
          locations: db.parkings.length,
          totalSpots,
          availableSpots,
          occupancyPct: totalSpots ? Math.round(((totalSpots - availableSpots) / totalSpots) * 100) : 0,
          activeReservations: db.reservations.filter((r) => r.status === "active").length,
        },
        fleet: {
          vehicles: db.vehicles.length,
          activeVehicles: db.vehicles.filter((v) => v.status === "active").length,
          routes: db.routes.length,
          activeRoutes: db.routes.filter((r) => r.status === "active").length,
          totalDistanceMeters: db.routes.reduce((s, r) => s + r.totalDistance, 0),
          fuelCost: db.routes.reduce((s, r) => s + r.fuelCost, 0),
        },
      };
    },
  };
}
