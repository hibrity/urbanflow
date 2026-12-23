import { Router } from "express";
import type { DataSource } from "typeorm";
import { ParkingLocationEntity, ReservationEntity, SensorEntity } from "../entities";
import { authRequired } from "../lib/auth";
import { haversineMeters, parkingPrice } from "@urbanflow/shared";
import { bus } from "../lib/bus";

export function parkingRouter(ds: DataSource): Router {
  const router = Router();
  const locations = ds.getRepository(ParkingLocationEntity);
  const sensors = ds.getRepository(SensorEntity);
  const reservations = ds.getRepository(ReservationEntity);

  router.use(authRequired);

  // ── Estacionamentos ─────────────────────────────────────────────────────
  router.get("/locations", async (req, res) => {
    const list = await locations.find({ where: { organizationId: req.auth!.organizationId }, order: { name: "ASC" } });
    res.json(list);
  });

  /** Busca de vaga: locais ordenados pela distância do ponto informado. */
  router.get("/nearby", async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      res.status(400).json({ error: "invalid_input", message: "lat e lng numéricos são obrigatórios." });
      return;
    }
    const list = await locations.find({ where: { organizationId: req.auth!.organizationId } });
    const freeOnly = req.query.freeOnly === "1";
    const ranked = list
      .filter((l) => (freeOnly ? l.availableSpots > 0 : true))
      .filter((l) => l.lat !== null && l.lng !== null)
      .map((l) => ({
        ...l,
        distanceMeters: Math.round(haversineMeters({ lat, lng }, { lat: Number(l.lat), lng: Number(l.lng) })),
      }))
      .sort((a, b) => a.distanceMeters - b.distanceMeters);
    res.json(ranked);
  });

  router.post("/locations", async (req, res) => {
    const { name, totalSpots, pricePerHour, lat, lng } = req.body ?? {};
    if (typeof name !== "string" || !name.trim() || typeof totalSpots !== "number" || totalSpots <= 0 || typeof pricePerHour !== "number" || pricePerHour <= 0) {
      res.status(400).json({ error: "invalid_input", message: "name, totalSpots > 0 e pricePerHour (centavos) > 0 são obrigatórios." });
      return;
    }
    const created = await locations.save(
      locations.create({
        organizationId: req.auth!.organizationId,
        name: name.trim(),
        totalSpots: Math.round(totalSpots),
        pricePerHour: Math.round(pricePerHour),
        lat: typeof lat === "string" ? lat : null,
        lng: typeof lng === "string" ? lng : null,
        availableSpots: 0,
      })
    );
    res.status(201).json(created);
  });

  /** Cria vagas com sensores LoRaWAN simulados. */
  router.post("/locations/:id/sensors", async (req, res) => {
    const loc = await locations.findOneBy({ id: req.params.id, organizationId: req.auth!.organizationId });
    if (!loc) {
      res.status(404).json({ error: "not_found", message: "Estacionamento não encontrado." });
      return;
    }
    const count = Math.min(Number(req.body?.count ?? loc.totalSpots), loc.totalSpots);
    const start = await sensors.count({ where: { parkingLocationId: loc.id } });
    const created = [];
    for (let i = start; i < start + count; i += 1) {
      created.push(
        await sensors.save(
          sensors.create({
            parkingLocationId: loc.id,
            spotNumber: `V${String(i + 1).padStart(3, "0")}`,
            sensorId: `lora-${loc.id.slice(4, 8)}-${i + 1}`,
          })
        )
      );
    }
    loc.availableSpots = await sensors.count({ where: { parkingLocationId: loc.id, status: "empty" } });
    await locations.save(loc);
    res.status(201).json({ created: created.length, availableSpots: loc.availableSpots });
  });

  router.get("/locations/:id/sensors", async (req, res) => {
    res.json(await sensors.find({ where: { parkingLocationId: req.params.id }, order: { spotNumber: "ASC" } }));
  });

  /** Heartbeat do sensor via gateway (MQTT/LoRaWAN na Fase 2). */
  router.post("/ingest", async (req, res) => {
    const { sensorId, status } = req.body ?? {};
    if (!["empty", "occupied"].includes(status)) {
      res.status(400).json({ error: "invalid_status", message: "status: empty | occupied." });
      return;
    }
    try {
      res.json(await applySensorHeartbeat(ds, sensorId, status));
    } catch (err) {
      res.status(404).json({ error: "sensor_not_found", message: err instanceof Error ? err.message : "Sensor não encontrado." });
    }
  });

  /** Disponibilidade instantânea por vaga (snapshot para apps/mapas). */
  router.get("/locations/:id/availability", async (req, res) => {
    const loc = await locations.findOneBy({ id: req.params.id, organizationId: req.auth!.organizationId });
    if (!loc) {
      res.status(404).json({ error: "not_found", message: "Estacionamento não encontrado." });
      return;
    }
    const spots = await sensors.find({ where: { parkingLocationId: loc.id }, order: { spotNumber: "ASC" } });
    res.json({
      parkingLocationId: loc.id,
      name: loc.name,
      totalSpots: loc.totalSpots,
      availableSpots: loc.availableSpots,
      updatedAt: new Date().toISOString(),
      spots: spots.map((sp) => ({ spotNumber: sp.spotNumber, sensorId: sp.sensorId, status: sp.status, lastUpdate: sp.lastUpdate })),
    });
  });

  /** Stream SSE de eventos de vaga (ocupou/liberou) — infra para apps e alertas. */
  router.get("/stream", async (req, res) => {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    res.write(`event: ready\ndata: {"ok":true}\n\n`);
    const locationId = typeof req.query.locationId === "string" ? req.query.locationId : null;
    const unsubscribe = bus.subscribe((event) => {
      if (event.organizationId !== req.auth!.organizationId) return;
      if (locationId && event.parkingLocationId !== locationId) return;
      res.write(`event: spot\ndata: ${JSON.stringify(event)}\n\n`);
    });
    const ping = setInterval(() => res.write(`: ping\n\n`), 25000);
    req.on("close", () => {
      clearInterval(ping);
      unsubscribe();
    });
  });

  // ── Reservas ────────────────────────────────────────────────────────────
  router.post("/reservations", async (req, res) => {
    const { parkingLocationId, spotNumber, startTime, endTime } = req.body ?? {};
    const loc = typeof parkingLocationId === "string" ? await locations.findOneBy({ id: parkingLocationId, organizationId: req.auth!.organizationId }) : null;
    if (!loc || typeof spotNumber !== "string" || !startTime || !endTime) {
      res.status(400).json({ error: "invalid_input", message: "parkingLocationId, spotNumber, startTime e endTime são obrigatórios." });
      return;
    }
    const start = new Date(startTime);
    const end = new Date(endTime);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) {
      res.status(400).json({ error: "invalid_time", message: "endTime precisa ser depois de startTime." });
      return;
    }
    const sensor = await sensors.findOneBy({ parkingLocationId: loc.id, spotNumber });
    if (!sensor) {
      res.status(404).json({ error: "spot_not_found", message: "Vaga não existe neste estacionamento." });
      return;
    }
    // conflito: vaga já reservada no intervalo
    const conflict = await reservations
      .createQueryBuilder("r")
      .where("r.parkingLocationId = :loc", { loc: loc.id })
      .andWhere("r.spotNumber = :spot", { spot: spotNumber })
      .andWhere("r.status = :status", { status: "active" })
      .andWhere("r.startTime < :end AND r.endTime > :start", { end, start })
      .getOne();
    if (conflict) {
      res.status(409).json({ error: "spot_conflict", message: `Vaga ${spotNumber} já reservada nesse intervalo.` });
      return;
    }
    const minutes = Math.round((end.getTime() - start.getTime()) / 60000);
    const total = parkingPrice(loc.pricePerHour, minutes);
    // pagamento simulado: recusa se descrição contém "fail"
    const paymentStatus = typeof req.body?.card === "string" && req.body.card.includes("fail") ? "failed" : "paid";
    const created = await reservations.save(
      reservations.create({
        userId: req.auth!.userId,
        parkingLocationId: loc.id,
        spotNumber,
        startTime: start,
        endTime: end,
        totalPrice: total,
        paymentStatus,
      })
    );
    if (paymentStatus === "paid") {
      sensor.status = "reserved";
      sensor.lastUpdate = new Date();
      await sensors.save(sensor);
      loc.availableSpots = Math.max(await sensors.count({ where: { parkingLocationId: loc.id, status: "empty" } }), 0);
      await locations.save(loc);
    }
    res.status(201).json({ ...created, minutes, paymentStatus });
  });

  router.get("/reservations", async (req, res) => {
    res.json(await reservations.find({ where: { userId: req.auth!.userId }, order: { createdAt: "DESC" } }));
  });

  router.post("/reservations/:id/cancel", async (req, res) => {
    const r = await reservations.findOneBy({ id: req.params.id, userId: req.auth!.userId });
    if (!r) {
      res.status(404).json({ error: "not_found", message: "Reserva não encontrada." });
      return;
    }
    if (r.status !== "active") {
      res.status(409).json({ error: "invalid_status", message: `Reserva está ${r.status}.` });
      return;
    }
    r.status = "cancelled";
    await reservations.save(r);
    const sensor = await sensors.findOneBy({ parkingLocationId: r.parkingLocationId, spotNumber: r.spotNumber });
    if (sensor && sensor.status === "reserved") {
      sensor.status = "empty";
      await sensors.save(sensor);
      const loc = await locations.findOneByOrFail({ id: r.parkingLocationId });
      loc.availableSpots = await sensors.count({ where: { parkingLocationId: loc.id, status: "empty" } });
      await locations.save(loc);
    }
    res.json({ ok: true });
  });

  return router;
}

/** Aplica um heartbeat de sensor (HTTP ou MQTT): atualiza vaga e reconta livres. */
export async function applySensorHeartbeat(
  ds: DataSource,
  sensorId: unknown,
  status: unknown
): Promise<{ ok: boolean; spot: string; status: string; availableSpots: number }> {
  if (typeof sensorId !== "string" || !["empty", "occupied"].includes(status as string)) {
    throw new Error("sensorId e status (empty|occupied) obrigatórios.");
  }
  const sensors = ds.getRepository(SensorEntity);
  const locations = ds.getRepository(ParkingLocationEntity);
  const sensor = await sensors.findOneBy({ sensorId });
  if (!sensor) throw new Error("Sensor não encontrado.");
  sensor.status = status as "empty" | "occupied";
  sensor.lastUpdate = new Date();
  await sensors.save(sensor);
  const loc = await locations.findOneByOrFail({ id: sensor.parkingLocationId });
  const free = await sensors.count({ where: { parkingLocationId: loc.id, status: "empty" } });
  loc.availableSpots = free;
  await locations.save(loc);
  bus.publish({
    type: "spot",
    organizationId: loc.organizationId,
    parkingLocationId: loc.id,
    parkingName: loc.name,
    sensorId: sensor.sensorId,
    spotNumber: sensor.spotNumber,
    status: sensor.status,
    availableSpots: free,
    at: new Date().toISOString(),
  });
  return { ok: true, spot: sensor.spotNumber, status: String(status), availableSpots: free };
}
