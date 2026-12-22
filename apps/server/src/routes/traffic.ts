import { Router } from "express";
import type { DataSource } from "typeorm";
import { CameraEntity, TrafficEventEntity } from "../entities";
import { authRequired } from "../lib/auth";
import { congestionScore, predictCongestion, type Severity } from "@urbanflow/shared";

/** Ingestão simulada da IA de visão (Fase 1). Fase 2: Kafka + YOLO real via RTSP. */
export function trafficRouter(ds: DataSource): Router {
  const router = Router();
  const cameras = ds.getRepository(CameraEntity);
  const events = ds.getRepository(TrafficEventEntity);

  router.use(authRequired);

  // ── Câmeras ─────────────────────────────────────────────────────────────
  router.get("/cameras", async (req, res) => {
    res.json(await cameras.find({ where: { organizationId: req.auth!.organizationId }, order: { name: "ASC" } }));
  });

  router.post("/cameras", async (req, res) => {
    const { name, rtspUrl, lat, lng } = req.body ?? {};
    if (typeof name !== "string" || !name.trim() || typeof rtspUrl !== "string" || !rtspUrl.startsWith("rtsp://")) {
      res.status(400).json({ error: "invalid_input", message: "Nome e rtspUrl (rtsp://...) são obrigatórios." });
      return;
    }
    const created = await cameras.save(
      cameras.create({
        organizationId: req.auth!.organizationId,
        name: name.trim(),
        rtspUrl,
        lat: typeof lat === "string" ? lat : null,
        lng: typeof lng === "string" ? lng : null,
      })
    );
    res.status(201).json(created);
  });

  router.patch("/cameras/:id", async (req, res) => {
    const cam = await cameras.findOneBy({ id: req.params.id, organizationId: req.auth!.organizationId });
    if (!cam) {
      res.status(404).json({ error: "not_found", message: "Câmera não encontrada." });
      return;
    }
    const { status, name } = req.body ?? {};
    if (["active", "offline", "maintenance"].includes(status)) cam.status = status;
    if (typeof name === "string" && name.trim()) cam.name = name.trim();
    await cameras.save(cam);
    res.json(cam);
  });

  // ── Ingestão de eventos da IA ───────────────────────────────────────────
  router.post("/ingest", async (req, res) => {
    const { cameraId, eventType, vehicleCount, vehicleTypes, occupancy, speedRatio } = req.body ?? {};
    const camera = typeof cameraId === "string" ? await cameras.findOneBy({ id: cameraId, organizationId: req.auth!.organizationId }) : null;
    if (!camera) {
      res.status(404).json({ error: "camera_not_found", message: "Câmera não encontrada." });
      return;
    }
    if (!["accident", "congestion", "count"].includes(eventType)) {
      res.status(400).json({ error: "invalid_event_type", message: "eventType: accident | congestion | count." });
      return;
    }
    let severity: Severity = "low";
    let score = 0;
    if (eventType === "congestion") {
      const r = congestionScore(Number(occupancy ?? 0.5), Number(speedRatio ?? 0.5));
      severity = r.severity;
      score = r.score;
    } else if (eventType === "accident") {
      severity = "high";
      score = 100;
    }
    const created = await events.save(
      events.create({
        cameraId: camera.id,
        eventType,
        vehicleCount: typeof vehicleCount === "number" ? Math.round(vehicleCount) : 0,
        vehicleTypes: typeof vehicleTypes === "object" && vehicleTypes !== null ? JSON.stringify(vehicleTypes) : "{}",
        severity,
        score,
        lat: camera.lat,
        lng: camera.lng,
        detectedAt: new Date(),
      })
    );
    res.status(201).json(created);
  });

  router.get("/events", async (req, res) => {
    const where: Record<string, unknown> = { cameraId: undefined };
    const limit = Math.min(Number(req.query.limit ?? 100), 500);
    const type = typeof req.query.eventType === "string" ? req.query.eventType : null;
    const severity = typeof req.query.severity === "string" ? req.query.severity : null;
    const all = await events
      .createQueryBuilder("e")
      .innerJoin(CameraEntity, "c", "c.id = e.cameraId")
      .where("c.organizationId = :org", { org: req.auth!.organizationId })
      .orderBy("e.detectedAt", "DESC")
      .take(limit);
    if (type) all.andWhere("e.eventType = :type", { type });
    if (severity) all.andWhere("e.severity = :severity", { severity });
    const rows = await all.getMany();
    void where;
    res.json(rows);
  });

  router.get("/cameras/:id/events", async (req, res) => {
    const camera = await cameras.findOneBy({ id: req.params.id, organizationId: req.auth!.organizationId });
    if (!camera) {
      res.status(404).json({ error: "not_found", message: "Câmera não encontrada." });
      return;
    }
    res.json(await events.find({ where: { cameraId: camera.id }, order: { detectedAt: "DESC" }, take: 100 }));
  });

  /** Previsão de congestionamento por tendência de volume. */
  router.post("/predict", async (req, res) => {
    const { cameraId, volumes, capacity } = req.body ?? {};
    if (!Array.isArray(volumes) || typeof capacity !== "number" || capacity <= 0) {
      res.status(400).json({ error: "invalid_input", message: "Envie volumes (array) e capacity (> 0)." });
      return;
    }
    void cameraId;
    res.json({ forecast: predictCongestion(volumes.map(Number), Number(capacity)) });
  });

  return router;
}
