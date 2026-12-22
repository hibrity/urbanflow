import { Router } from "express";
import type { DataSource } from "typeorm";
import {
  CameraEntity,
  ParkingLocationEntity,
  ReservationEntity,
  RouteEntity,
  TrafficEventEntity,
  VehicleEntity,
} from "../entities";
import { authRequired } from "../lib/auth";

export function dashboardRouter(ds: DataSource): Router {
  const router = Router();
  router.use(authRequired);
  const cameras = ds.getRepository(CameraEntity);
  const events = ds.getRepository(TrafficEventEntity);
  const parkings = ds.getRepository(ParkingLocationEntity);
  const reservations = ds.getRepository(ReservationEntity);
  const routes = ds.getRepository(RouteEntity);
  const vehicles = ds.getRepository(VehicleEntity);

  router.get("/", async (req, res) => {
    const org = req.auth!.organizationId;
    const orgCameras = await cameras.find({ where: { organizationId: org } });
    const cameraIds = new Set(orgCameras.map((c) => c.id));
    const allEvents = await events.find({ order: { detectedAt: "DESC" }, take: 500 });
    const orgEvents = allEvents.filter((e) => cameraIds.has(e.cameraId));
    const last24h = orgEvents.filter((e) => Date.now() - new Date(e.detectedAt).getTime() < 86_400_000);
    const vehicleCounts = orgEvents.reduce(
      (acc, e) => {
        const types = JSON.parse(e.vehicleTypes || "{}") as Record<string, number>;
        acc.car += types.car ?? 0;
        acc.moto += types.moto ?? 0;
        acc.bus += types.bus ?? 0;
        acc.truck += types.truck ?? 0;
        acc.total += e.vehicleCount;
        return acc;
      },
      { car: 0, moto: 0, bus: 0, truck: 0, total: 0 }
    );

    const parkingList = await parkings.find({ where: { organizationId: org } });
    const totalSpots = parkingList.reduce((s, p) => s + p.totalSpots, 0);
    const availableSpots = parkingList.reduce((s, p) => s + p.availableSpots, 0);
    const activeReservations = await reservations.count({ where: { status: "active" } });

    const orgVehicles = await vehicles.find({ where: { organizationId: org } });
    const vehicleIds = new Set(orgVehicles.map((v) => v.id));
    const orgRoutes = (await routes.find({ where: { organizationId: org } }));
    const activeRoutes = orgRoutes.filter((r) => r.status === "active").length;
    const totalDistance = orgRoutes.reduce((s, r) => s + r.totalDistance, 0);
    const fuelCost = orgRoutes.reduce((s, r) => s + r.fuelCost, 0);
    const stoppedVehicles = orgVehicles.filter((v) => v.status !== "active").length;

    // ocupação média das últimas horas (eventos congestion por hora)
    const byHour = new Map<string, { count: number; avgScore: number; sum: number }>();
    for (const e of orgEvents) {
      if (e.eventType !== "congestion") continue;
      const hour = new Date(e.detectedAt).toISOString().slice(0, 13);
      const cur = byHour.get(hour) ?? { count: 0, avgScore: 0, sum: 0 };
      cur.count += 1;
      cur.sum += e.score;
      cur.avgScore = Math.round(cur.sum / cur.count);
      byHour.set(hour, cur);
    }
    const congestionTimeline = [...byHour.entries()].sort().slice(-12).map(([hour, v]) => ({ hour: hour.slice(11), score: v.avgScore, events: v.count }));

    res.json({
      traffic: {
        cameras: { total: orgCameras.length, active: orgCameras.filter((c) => c.status === "active").length },
        events24h: last24h.length,
        accidents: orgEvents.filter((e) => e.eventType === "accident").length,
        congestionHigh: orgEvents.filter((e) => e.eventType === "congestion" && e.severity === "high").length,
        vehicleCounts,
        congestionTimeline,
      },
      parking: {
        locations: parkingList.length,
        totalSpots,
        availableSpots,
        occupancyPct: totalSpots > 0 ? Math.round(((totalSpots - availableSpots) / totalSpots) * 100) : 0,
        activeReservations,
      },
      fleet: {
        vehicles: orgVehicles.length,
        activeVehicles: orgVehicles.length - stoppedVehicles,
        routes: orgRoutes.length,
        activeRoutes,
        totalDistanceMeters: totalDistance,
        fuelCost,
      },
    });
  });

  return router;
}
