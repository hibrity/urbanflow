// Adaptador de roteirização avançada (Valhalla self-hosted) para o FleetOptimize:
// rotas reais, matriz tempo-distância, map matching de GPS, pedágios
// (indicadores do Valhalla + camada própria de preços) e semáforos do OSM.
// Rotas NÃO são simuladas: sem VALHALLA_URL ou com o serviço fora, erro claro.
import { Router } from "express";
import type { DataSource } from "typeorm";
import { LessThanOrEqual } from "typeorm";
import { haversineMeters } from "@urbanflow/shared";
import { TollPriceEntity, PositionEntity, VehicleEntity } from "../entities";
import { authRequired } from "../lib/auth";
import { ValhallaUnavailableError, valhallaConfigFromEnv, valhallaMatrix, valhallaRoute, valhallaTraceAttributes, valhallaTraceRoute, VALHALLA_COSTINGS, type LatLng, type ValhallaCosting, type ValhallaManeuver, type ValhallaTrip } from "../lib/valhalla";
import { decodeValhallaPolyline } from "../lib/polyline";

interface PointBody {
  lat?: unknown;
  lng?: unknown;
}

function parsePoint(p: PointBody): LatLng | null {
  return typeof p?.lat === "number" && typeof p?.lng === "number" && Number.isFinite(p.lat) && Number.isFinite(p.lng) ? { lat: p.lat, lng: p.lng } : null;
}

function parsePoints(raw: unknown, min: number): LatLng[] | null {
  if (!Array.isArray(raw)) return null;
  const pts = raw.map((p) => parsePoint(p as PointBody));
  if (pts.length < min || pts.some((p) => p === null)) return null;
  return pts as LatLng[];
}

function parseCosting(raw: unknown): ValhallaCosting {
  return (VALHALLA_COSTINGS as readonly string[]).includes(String(raw)) ? (raw as ValhallaCosting) : "auto";
}

export function routingRouter(ds: DataSource): Router {
  const router = Router();
  const tolls = ds.getRepository(TollPriceEntity);
  const positions = ds.getRepository(PositionEntity);
  const vehicles = ds.getRepository(VehicleEntity);

  router.use(authRequired);
  // Config lida por request: liga/troca o Valhalla sem reiniciar o servidor.
  const cfg = () => valhallaConfigFromEnv();

  function sendError(res: import("express").Response, err: unknown) {
    if (err instanceof ValhallaUnavailableError) {
      console.error("[routing]", err.message);
      res.status(503).json({ error: "valhalla_unavailable", message: err.message });
      return;
    }
    console.error("[routing] erro inesperado:", err);
    res.status(500).json({ error: "internal_error", message: err instanceof Error ? err.message : "erro" });
  }

  // ── Pedágios: camada própria de preços ──────────────────────────────────
  router.get("/tolls", async (req, res) => {
    res.json(await tolls.find({ where: { organizationId: req.auth!.organizationId }, order: { plazaId: "ASC" } }));
  });

  router.post("/tolls", async (req, res) => {
    const { plazaId, name, lat, lng, vehicleCategory, priceCents, currency, validFrom, validUntil, source, license } = req.body ?? {};
    if (typeof plazaId !== "string" || !plazaId.trim() || typeof name !== "string" || !name.trim() || typeof lat !== "number" || typeof lng !== "number" || typeof priceCents !== "number" || priceCents < 0 || typeof source !== "string" || !source.trim()) {
      res.status(400).json({ error: "invalid_input", message: "plazaId, name, lat, lng, priceCents >= 0 e source são obrigatórios." });
      return;
    }
    const created = await tolls.save(
      tolls.create({
        organizationId: req.auth!.organizationId,
        plazaId: plazaId.trim(),
        name: name.trim(),
        lat: String(lat),
        lng: String(lng),
        vehicleCategory: typeof vehicleCategory === "string" ? vehicleCategory : "car",
        priceCents,
        currency: typeof currency === "string" ? currency : "BRL",
        validFrom: validFrom ? new Date(validFrom) : new Date(),
        validUntil: validUntil ? new Date(validUntil) : null,
        source: source.trim(),
        license: typeof license === "string" ? license : null,
      })
    );
    res.status(201).json(created);
  });

  router.delete("/tolls/:id", async (req, res) => {
    const found = await tolls.findOneBy({ id: req.params.id, organizationId: req.auth!.organizationId });
    if (!found) {
      res.status(404).json({ error: "not_found", message: "Preço de pedágio não encontrado." });
      return;
    }
    await tolls.remove(found);
    res.json({ ok: true });
  });

  /** Preço válido mais próximo do ponto do pedágio (categoria + janela de validade). */
  async function matchTollPrice(organizationId: string, point: LatLng, vehicleCategory: string, now: Date) {
    const candidates = await tolls.find({
      where: {
        organizationId,
        vehicleCategory,
        validFrom: LessThanOrEqual(now),
      },
    });
    const valid = candidates.filter((c) => !c.validUntil || c.validUntil >= now);
    let best: TollPriceEntity | null = null;
    let bestDist = Infinity;
    for (const c of valid) {
      const d = haversineMeters(point, { lat: Number(c.lat), lng: Number(c.lng) });
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    if (!best || bestDist > 300) return null;
    return { price: best, distanceMeters: Math.round(bestDist) };
  }

  // ── Rota real entre origem e destino ────────────────────────────────────
  router.post("/route", async (req, res) => {
    const { origin, destination, waypoints, costing: rawCosting, vehicleCategory: rawCategory, perTrafficLightPenaltyS } = req.body ?? {};
    const from = parsePoint((origin ?? {}) as PointBody);
    const to = parsePoint((destination ?? {}) as PointBody);
    const via = waypoints ? parsePoints(waypoints, 1) : [];
    if (!from || !to || via === null) {
      res.status(400).json({ error: "invalid_input", message: "origin e destination {lat,lng} são obrigatórios; waypoints é lista opcional de {lat,lng}." });
      return;
    }
    const costing = parseCosting(rawCosting);
    const vehicleCategory = typeof rawCategory === "string" ? rawCategory : "car";
    const penaltyS = typeof perTrafficLightPenaltyS === "number" && perTrafficLightPenaltyS >= 0 ? perTrafficLightPenaltyS : 0;
    try {
    const trip = await valhallaRoute(cfg(), [from, ...via!, to], costing);
    const shapeEncoded = trip.trip.legs.map((l) => l.shape).join("");
    const shape = decodeValhallaPolyline(shapeEncoded);
    const maneuvers: ValhallaManeuver[] = trip.trip.legs.flatMap((l) => l.maneuvers);
    const baseDurationS = trip.trip.summary.time;
    const baseDistanceM = Math.round(trip.trip.summary.length * 1000);

    let hasToll = maneuvers.some((m) => m.has_toll === true);
    let trafficLights: Array<{ lat: number; lng: number; source: string; realtime: boolean }> = maneuvers
      .filter((m) => m.traffic_signal === true && m.begin_shape_index !== undefined && shape[m.begin_shape_index])
      .map((m) => ({ ...shape[m.begin_shape_index!], source: "OpenStreetMap", realtime: false }));

    try {
      const attrs = await valhallaTraceAttributes(cfg(), shape, costing);
      const tollEdges = attrs.edges.filter((e) => e.has_toll === true);
      hasToll = hasToll || tollEdges.length > 0;
      const seen = new Set<number>();
      for (const e of attrs.edges) {
        if (e.traffic_signal !== true || e.begin_shape_index === undefined) continue;
        if (seen.has(e.begin_shape_index)) continue;
        seen.add(e.begin_shape_index);
        const p = shape[e.begin_shape_index];
        if (p) trafficLights.push({ lat: p.lat, lng: p.lng, source: "OpenStreetMap", realtime: false });
      }
    } catch (err) {
      // Sem atributos por aresta, segue com o que /route informou.
      console.error("[routing] trace_attributes indisponível para semáforos/pedágio:", err instanceof Error ? err.message : err);
    }

    const durationS = Math.round(baseDurationS + trafficLights.length * penaltyS);

    let tollCost: { value: number | null; currency: string; status: "ok" | "price_unavailable"; source: string | null; priceUpdatedAt: string | null } = {
      value: null,
      currency: "BRL",
      status: "price_unavailable",
      source: null,
      priceUpdatedAt: null,
    };
    if (hasToll) {
      const now = new Date();
      for (const p of shape) {
        const match = await matchTollPrice(req.auth!.organizationId, p, vehicleCategory, now);
        if (match) {
          tollCost = {
            value: match.price.priceCents,
            currency: match.price.currency,
            status: "ok",
            source: match.price.source,
            priceUpdatedAt: match.price.createdAt ? new Date(match.price.createdAt).toISOString() : null,
          };
          break;
        }
      }
    }

    res.json({
      distance_m: baseDistanceM,
      duration_s: durationS,
      has_toll: hasToll,
      toll_cost: tollCost,
      traffic_lights: trafficLights,
      geometry: { polyline: shapeEncoded, points: shape },
      instructions: maneuvers.map((m) => ({ instruction: m.instruction ?? "", streetNames: m.street_names ?? [], lengthKm: m.length, timeS: m.time })),
      data_sources: dataSources(),
      traffic: trafficInfo(),
    });
    } catch (err) {
      sendError(res, err);
    }
  });

  // ── Matriz tempo-distância ──────────────────────────────────────────────
  router.post("/matrix", async (req, res) => {
    const { sources, targets, costing: rawCosting } = req.body ?? {};
    const src = parsePoints(sources, 1);
    const tgt = parsePoints(targets, 1);
    if (!src || !tgt) {
      res.status(400).json({ error: "invalid_input", message: "sources e targets são listas de {lat,lng}." });
      return;
    }
    try {
      const matrix = await valhallaMatrix(cfg(), src, tgt, parseCosting(rawCosting));
      res.json({
        seconds: matrix.sources_to_targets.map((row) => row.map((cell) => (cell ? cell.time : null))),
        meters: matrix.sources_to_targets.map((row) => row.map((cell) => (cell ? Math.round(cell.distance * 1000) : null))),
        data_sources: dataSources(),
        traffic: trafficInfo(),
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  // ── Map matching de traces GPS ──────────────────────────────────────────
  router.post("/map-matching", async (req, res) => {
    const { shape: rawShape, costing: rawCosting, vehicleId } = req.body ?? {};
    const shape = parsePoints(rawShape, 2);
    if (!shape) {
      res.status(400).json({ error: "invalid_input", message: "shape é uma lista de pelo menos 2 {lat,lng} (trace GPS)." });
      return;
    }
    const costing = parseCosting(rawCosting);
    try {
    const trace = await valhallaTraceRoute(cfg(), shape, costing);
    const shapeEncoded = trace.trip.legs.map((l) => l.shape).join("");
    const decoded = decodeValhallaPolyline(shapeEncoded);
    const maneuvers: ValhallaManeuver[] = trace.trip.legs.flatMap((l) => l.maneuvers);

    let trafficLights: Array<{ lat: number; lng: number; source: string; realtime: boolean }> = [];
    let hasToll = false;
    try {
      const attrs = await valhallaTraceAttributes(cfg(), shape, costing);
      hasToll = attrs.edges.some((e) => e.has_toll === true);
      trafficLights = attrs.edges
        .filter((e) => e.traffic_signal === true && e.begin_shape_index !== undefined && decoded[e.begin_shape_index])
        .map((e) => ({ ...decoded[e.begin_shape_index!], source: "OpenStreetMap", realtime: false }));
    } catch (err) {
      console.error("[routing] trace_attributes indisponível no matching:", err instanceof Error ? err.message : err);
    }

    if (typeof vehicleId === "string" && vehicleId.trim()) {
      const vehicle = await vehicles.findOneBy({ id: vehicleId, organizationId: req.auth!.organizationId });
      if (!vehicle) {
        res.status(404).json({ error: "not_found", message: "Veículo não encontrado." });
        return;
      }
      const last = decoded[decoded.length - 1];
      if (last) {
        await positions.save(
          positions.create({
            vehicleId: vehicle.id,
            lat: String(last.lat),
            lng: String(last.lng),
            speed: 0,
            heading: 0,
            recordedAt: new Date(),
          })
        );
      }
    }

    res.json({
      distance_m: Math.round(trace.trip.summary.length * 1000),
      duration_s: Math.round(trace.trip.summary.time),
      confidence: trace.confidence_score ?? null,
      has_toll: hasToll,
      traffic_lights: trafficLights,
      geometry: { polyline: shapeEncoded, points: decoded },
      instructions: maneuvers.map((m) => ({ instruction: m.instruction ?? "", streetNames: m.street_names ?? [], lengthKm: m.length, timeS: m.time })),
      data_sources: dataSources(),
      traffic: trafficInfo(),
    });
    } catch (err) {
      sendError(res, err);
    }
  });

  function dataSources(): string[] {
    return ["Valhalla (self-hosted, tiles Mjolnir)", "OpenStreetMap", "UrbanFlow — camada própria de preços de pedágio"];
  }

  function trafficInfo() {
    const c = cfg();
    return { mode: c.traffic ?? "none", realtime: c.traffic === "live", estimated: c.traffic !== "live" };
  }

  return router;
}
