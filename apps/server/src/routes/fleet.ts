import { Router } from "express";
import type { DataSource } from "typeorm";
import { PositionEntity, RouteEntity, RouteStopEntity, VehicleEntity } from "../entities";
import { authRequired } from "../lib/auth";
import { fuelLiters, optimizeRoute, travelMinutes, validarPlaca, type Stop } from "@urbanflow/shared";
import { planRoute } from "../lib/routing";

const DEFAULT_FUEL_PRICE_CENTS = 600; // R$ 6,00/L
const KM_PER_LITER = 9;

export function fleetRouter(ds: DataSource): Router {
  const router = Router();
  const vehicles = ds.getRepository(VehicleEntity);
  const routes = ds.getRepository(RouteEntity);
  const stops = ds.getRepository(RouteStopEntity);
  const positions = ds.getRepository(PositionEntity);

  router.use(authRequired);

  // ── Veículos ────────────────────────────────────────────────────────────
  router.get("/vehicles", async (req, res) => {
    res.json(await vehicles.find({ where: { organizationId: req.auth!.organizationId }, order: { licensePlate: "ASC" } }));
  });

  router.post("/vehicles", async (req, res) => {
    const { licensePlate, vehicleType, driverName, gpsDeviceId } = req.body ?? {};
    const plate = typeof licensePlate === "string" ? licensePlate.toUpperCase().replace(/\s/g, "") : "";
    if (!validarPlaca(plate)) {
      res.status(400).json({ error: "invalid_plate", message: "Placa inválida (use Mercosul ABC1D23 ou antiga ABC1234)." });
      return;
    }
    if (await vehicles.findOneBy({ licensePlate: plate })) {
      res.status(409).json({ error: "plate_taken", message: "Placa já cadastrada." });
      return;
    }
    const created = await vehicles.save(
      vehicles.create({
        organizationId: req.auth!.organizationId,
        licensePlate: plate,
        vehicleType: ["car", "truck", "motorcycle", "van"].includes(vehicleType) ? vehicleType : "car",
        driverName: typeof driverName === "string" ? driverName : "",
        gpsDeviceId: typeof gpsDeviceId === "string" ? gpsDeviceId : null,
      })
    );
    res.status(201).json(created);
  });

  router.patch("/vehicles/:id", async (req, res) => {
    const veh = await vehicles.findOneBy({ id: req.params.id, organizationId: req.auth!.organizationId });
    if (!veh) {
      res.status(404).json({ error: "not_found", message: "Veículo não encontrado." });
      return;
    }
    const { status, driverName } = req.body ?? {};
    if (["active", "maintenance", "inactive"].includes(status)) veh.status = status;
    if (typeof driverName === "string") veh.driverName = driverName;
    await vehicles.save(veh);
    res.json(veh);
  });

  // ── Roteirização (VRP) ─────────────────────────────────────────────────
  /** Otimiza e cria uma rota com paradas na melhor ordem. */
  router.post("/routes/optimize", async (req, res) => {
    const { vehicleId, routeName, depot, stops: rawStops, congestionFactor } = req.body ?? {};
    const vehicle = typeof vehicleId === "string" ? await vehicles.findOneBy({ id: vehicleId, organizationId: req.auth!.organizationId }) : null;
    if (!vehicle || typeof routeName !== "string" || !routeName.trim()) {
      res.status(400).json({ error: "invalid_input", message: "vehicleId e routeName são obrigatórios." });
      return;
    }
    const inputStops: Stop[] = Array.isArray(rawStops)
      ? rawStops
          .filter((s: { lat?: unknown; lng?: unknown }) => typeof s?.lat === "number" && typeof s?.lng === "number")
          .map((s: { id?: string; lat: number; lng: number; address?: string }, i: number) => ({ id: typeof s.id === "string" ? s.id : `s${i}`, lat: s.lat, lng: s.lng, address: s.address ?? `Parada ${i + 1}` }))
      : [];
    if (typeof depot?.lat !== "number" || typeof depot?.lng !== "number" || inputStops.length === 0) {
      res.status(400).json({ error: "invalid_input", message: "Envie depot {lat,lng} e stops [{id?,lat,lng,address?}]." });
      return;
    }
    const congestion = typeof congestionFactor === "number" && congestionFactor >= 1 ? congestionFactor : 1;
    const result = await planRoute({ lat: depot.lat, lng: depot.lng }, inputStops, { congestionFactor: congestion, osrmUrl: process.env.OSRM_URL });
    const fuel = fuelLiters(result.totalDistanceMeters, KM_PER_LITER);
    const route = await routes.save(
      routes.create({
        organizationId: req.auth!.organizationId,
        vehicleId: vehicle.id,
        routeName: routeName.trim(),
        totalDistance: result.totalDistanceMeters,
        totalDuration: result.totalMinutes,
        fuelCost: Math.round(fuel * DEFAULT_FUEL_PRICE_CENTS),
      })
    );
    const orderedStops = result.order
      .map((id) => inputStops.find((s) => s.id === id)!)
      .filter(Boolean);
    let elapsed = 0;
    const createdStops = [];
    for (let i = 0; i < orderedStops.length; i += 1) {
      const s = orderedStops[i];
      const d = i === 0
        ? 0
        : 0; // distância real já somada no total; ETA acumula minutos por parada
      void d;
      const legMinutes = Math.round(result.totalMinutes / orderedStops.length);
      elapsed += legMinutes;
      createdStops.push(
        await stops.save(
          stops.create({
            routeId: route.id,
            stopOrder: i + 1,
            address: (s as { address?: string }).address ?? `Parada ${i + 1}`,
            lat: String(s.lat),
            lng: String(s.lng),
            estimatedArrival: new Date(Date.now() + elapsed * 60000),
          })
        )
      );
    }
    res.status(201).json({ route, stops: createdStops, optimization: result });
  });

  router.get("/routes", async (req, res) => {
    const list = await routes.find({ where: { organizationId: req.auth!.organizationId }, order: { createdAt: "DESC" } });
    const withStops = await Promise.all(list.map(async (r) => ({ ...r, stops: await stops.find({ where: { routeId: r.id }, order: { stopOrder: "ASC" } }) })));
    res.json(withStops);
  });

  router.post("/routes/:id/start", async (req, res) => {
    const route = await routes.findOneBy({ id: req.params.id, organizationId: req.auth!.organizationId });
    if (!route) {
      res.status(404).json({ error: "not_found", message: "Rota não encontrada." });
      return;
    }
    if (route.status !== "planned") {
      res.status(409).json({ error: "invalid_status", message: `Rota está ${route.status}.` });
      return;
    }
    route.status = "active";
    await routes.save(route);
    res.json(route);
  });

  router.post("/routes/:id/stops/:stopId/complete", async (req, res) => {
    const stop = await stops.findOneBy({ id: req.params.stopId, routeId: req.params.id });
    if (!stop) {
      res.status(404).json({ error: "not_found", message: "Parada não encontrada." });
      return;
    }
    stop.status = "done";
    stop.actualArrival = new Date();
    await stops.save(stop);
    const pending = await stops.count({ where: { routeId: stop.routeId, status: "pending" } });
    if (pending === 0) {
      const route = await routes.findOneByOrFail({ id: stop.routeId });
      route.status = "completed";
      await routes.save(route);
    }
    res.json(stop);
  });

  // ── Tracking GPS ────────────────────────────────────────────────────────
  /** Ingestão de posição do rastreador. */
  router.post("/positions", async (req, res) => {
    const { vehicleId, lat, lng, speed, heading } = req.body ?? {};
    const vehicle = typeof vehicleId === "string" ? await vehicles.findOneBy({ id: vehicleId, organizationId: req.auth!.organizationId }) : null;
    if (!vehicle || typeof lat !== "number" || typeof lng !== "number") {
      res.status(400).json({ error: "invalid_input", message: "vehicleId, lat e lng (números) são obrigatórios." });
      return;
    }
    const created = await positions.save(
      positions.create({
        vehicleId: vehicle.id,
        lat: String(lat),
        lng: String(lng),
        speed: typeof speed === "number" ? Math.round(speed) : 0,
        heading: typeof heading === "number" ? Math.round(heading) : 0,
        recordedAt: new Date(),
      })
    );
    res.status(201).json(created);
  });

  /** Última posição de cada veículo + trilha recente. */
  router.get("/positions", async (req, res) => {
    const orgVehicles = await vehicles.find({ where: { organizationId: req.auth!.organizationId } });
    const latest = [];
    for (const v of orgVehicles) {
      const trail = await positions.find({ where: { vehicleId: v.id }, order: { recordedAt: "DESC" }, take: 20 });
      latest.push({
        vehicle: { id: v.id, licensePlate: v.licensePlate, driverName: v.driverName, status: v.status },
        last: trail[0] ?? null,
        trail: trail.reverse().map((p) => ({ lat: Number(p.lat), lng: Number(p.lng) })),
      });
    }
    res.json(latest);
  });

  /** Eficiência por veículo: km rodados (por rotas), litros e custo. */
  router.get("/efficiency", async (req, res) => {
    const orgVehicles = await vehicles.find({ where: { organizationId: req.auth!.organizationId } });
    const rows = [];
    for (const v of orgVehicles) {
      const vr = await routes.find({ where: { vehicleId: v.id } });
      const distance = vr.reduce((s, r) => s + r.totalDistance, 0);
      const liters = fuelLiters(distance, KM_PER_LITER);
      rows.push({
        vehicle: { id: v.id, licensePlate: v.licensePlate, driverName: v.driverName },
        routes: vr.length,
        distanceMeters: distance,
        fuelLiters: Math.round(liters * 100) / 100,
        fuelCost: vr.reduce((s, r) => s + r.fuelCost, 0),
      });
    }
    rows.sort((a, b) => b.distanceMeters - a.distanceMeters);
    res.json(rows);
  });

  return router;
}
