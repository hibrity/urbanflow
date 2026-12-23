// Contratos usados pelo dashboard (api real + demo).

export interface Organization {
  id: string;
  name: string;
  type: string;
}

export interface Camera {
  id: string;
  name: string;
  rtspUrl: string;
  lat: string | null;
  lng: string | null;
  status: "active" | "offline" | "maintenance";
}

export interface TrafficEvent {
  id: string;
  cameraId: string;
  eventType: "accident" | "congestion" | "count";
  vehicleCount: number;
  severity: "low" | "medium" | "high";
  score: number;
  detectedAt: string;
}

export interface ParkingLocation {
  id: string;
  name: string;
  totalSpots: number;
  availableSpots: number;
  lat: string | null;
  lng: string | null;
  pricePerHour: number;
}

export interface Sensor {
  id: string;
  spotNumber: string;
  sensorId: string;
  status: "empty" | "occupied" | "reserved";
}

export interface Reservation {
  id: string;
  parkingLocationId: string;
  spotNumber: string;
  startTime: string;
  endTime: string;
  status: string;
  totalPrice: number;
  paymentStatus: string;
}

export interface Vehicle {
  id: string;
  licensePlate: string;
  vehicleType: string;
  driverName: string;
  status: string;
}

export interface RouteWithStops {
  id: string;
  vehicleId: string;
  routeName: string;
  status: "planned" | "active" | "completed";
  totalDistance: number;
  totalDuration: number;
  fuelCost: number;
  stops: Array<{ id: string; stopOrder: number; address: string; status: string; estimatedArrival: string | null }>;
}

export interface TrackedVehicle {
  vehicle: Vehicle;
  last: { lat: string; lng: string; speed: number } | null;
  trail: Array<{ lat: number; lng: number }>;
}

export interface DashboardData {
  traffic: {
    cameras: { total: number; active: number };
    events24h: number;
    accidents: number;
    congestionHigh: number;
    vehicleCounts: { car: number; moto: number; bus: number; truck: number; total: number };
    congestionTimeline: Array<{ hour: string; score: number; events: number }>;
  };
  parking: {
    locations: number;
    totalSpots: number;
    availableSpots: number;
    occupancyPct: number;
    activeReservations: number;
  };
  fleet: {
    vehicles: number;
    activeVehicles: number;
    routes: number;
    activeRoutes: number;
    totalDistanceMeters: number;
    fuelCost: number;
  };
}

export interface TrafficLight {
  lat: number;
  lng: number;
  source: string;
  realtime: boolean;
}

export interface RoutingRouteResult {
  distance_m: number;
  duration_s: number;
  has_toll: boolean;
  toll_cost: { value: number | null; currency: string; status: "ok" | "price_unavailable"; source: string | null; priceUpdatedAt: string | null };
  traffic_lights: TrafficLight[];
  geometry: { polyline: string; points: Array<{ lat: number; lng: number }> };
  instructions: Array<{ instruction: string; streetNames: string[]; lengthKm: number; timeS: number }>;
  data_sources: string[];
  traffic: { mode: string; realtime: boolean; estimated: boolean };
}

export interface PersonalRoute {
  distance_m: number;
  duration_s: number;
  geometryPoints: Array<{ lat: number; lng: number }>;
  instructions: string[];
  source: "valhalla" | "estimate";
  estimated: boolean;
}

export interface UrbanFlowApi {
  login(email: string, password: string): Promise<{ token: string; user: { name: string; email: string }; organization: Organization }>;
  logout(): void;

  listCameras(): Promise<Camera[]>;
  createCamera(c: { name: string; rtspUrl: string; lat?: string; lng?: string }): Promise<Camera>;
  ingestCameraEvent(e: { cameraId: string; eventType: "accident" | "congestion" | "count"; vehicleCount?: number; vehicleTypes?: Record<string, number>; occupancy?: number; speedRatio?: number }): Promise<TrafficEvent>;
  listEvents(query?: { severity?: string }): Promise<TrafficEvent[]>;

  listParkings(): Promise<ParkingLocation[]>;
  nearbyParkings(lat: number, lng: number): Promise<Array<ParkingLocation & { distanceMeters: number }>>;
  listSensors(parkingId: string): Promise<Sensor[]>;
  ingestSensor(sensorId: string, status: "empty" | "occupied"): Promise<{ ok: boolean; spot: string; status: string; availableSpots: number }>;
  createReservation(r: { parkingLocationId: string; spotNumber: string; startTime: string; endTime: string }): Promise<Reservation>;
  cancelReservation(id: string): Promise<{ ok: boolean }>;
  listReservations(): Promise<Reservation[]>;

  listVehicles(): Promise<Vehicle[]>;
  geocode(q: string): Promise<Array<{ lat: number; lng: number; label: string }>>;
  personalRoute(v: { origin: { lat: number; lng: number }; destination: { lat: number; lng: number }; mode: "auto" | "pedestrian" | "bicycle" }): Promise<PersonalRoute>;
  routingRoute(v: { origin: { lat: number; lng: number }; destination: { lat: number; lng: number }; waypoints?: Array<{ lat: number; lng: number }>; costing?: string; vehicleCategory?: string; perTrafficLightPenaltyS?: number }): Promise<RoutingRouteResult>;
  routingMapMatching(v: { shape: Array<{ lat: number; lng: number }>; costing?: string; vehicleId?: string }): Promise<RoutingRouteResult & { confidence: number | null }>;
  createVehicle(v: { licensePlate: string; vehicleType?: string; driverName?: string }): Promise<Vehicle>;
  ingestPosition(v: { vehicleId: string; lat: number; lng: number; speed?: number }): Promise<{ ok: boolean }>;
  optimizeRoute(r: { vehicleId: string; routeName: string; depot: { lat: number; lng: number }; stops: Array<{ id: string; lat: number; lng: number; address: string }>; congestionFactor?: number }): Promise<RouteWithStops>;
  listRoutes(): Promise<RouteWithStops[]>;
  listPositions(): Promise<TrackedVehicle[]>;
  listEfficiency(): Promise<Array<{ vehicle: { licensePlate: string; driverName: string }; routes: number; distanceMeters: number; fuelLiters: number; fuelCost: number }>>;

  dashboard(): Promise<DashboardData>;
}
