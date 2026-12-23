import { describe, expect, it, beforeAll, afterAll } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { createApp } from "../src/app";

// Stub do Valhalla com respostas de fixture (formato real da API) — usado
// APENAS nos testes; em produção o adapter exige o serviço de verdade.
const SHAPE = "wzjmHqcvbCqCaEaIoD{E"; // polyline 1e6 de ~5 pontos
function stubValhalla() {
  return http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const json = (obj: unknown) => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(obj));
      };
      if (req.url === "/route") {
        json({
          trip: {
            summary: { length: 12.5, time: 900 },
            legs: [
              {
                summary: { length: 12.5, time: 900 },
                shape: SHAPE,
                maneuvers: [
                  { type: 1, instruction: "Siga norte na Rod. dos Bandeirantes", length: 10, time: 700, has_toll: true, begin_shape_index: 0, street_names: ["Rodovia dos Bandeirantes"] },
                  { type: 4, instruction: "Chegada", length: 2.5, time: 200, begin_shape_index: 3, street_names: [] },
                ],
              },
            ],
          },
        });
        return;
      }
      if (req.url === "/trace_attributes") {
        json({
          shape: SHAPE,
          edges: [
            { id: 101, speed: 90, has_toll: true, traffic_signal: false, begin_shape_index: 0, end_shape_index: 2 },
            { id: 102, speed: 40, has_toll: false, traffic_signal: true, begin_shape_index: 3, end_shape_index: 4 },
          ],
        });
        return;
      }
      if (req.url === "/sources_to_targets") {
        const t = [
          [{ time: 0, distance: 0 }, { time: 600, distance: 9.5 }],
          [{ time: 600, distance: 9.5 }, { time: 0, distance: 0 }],
        ];
        json({ sources_to_targets: req.url.includes("x=1") ? t : t });
        return;
      }
      if (req.url === "/trace_route") {
        json({
          confidence_score: 0.96,
          trip: {
            summary: { length: 8.3, time: 640 },
            legs: [
              {
                summary: { length: 8.3, time: 640 },
                shape: SHAPE,
                maneuvers: [{ type: 1, instruction: "Siga na Av. Paulista", length: 8.3, time: 640, begin_shape_index: 0, street_names: ["Avenida Paulista"] }],
              },
            ],
          },
        });
        return;
      }
      res.writeHead(404);
      res.end('{"error":"not found"}');
    });
  });
}

describe("integração Valhalla (rotas, matriz, matching, pedágios, semáforos)", () => {
  let app: Awaited<ReturnType<typeof createApp>>["app"];
  let server: http.Server;
  let stub: http.Server;
  let auth: { Authorization: string };
  let baseUrl: string;

  beforeAll(async () => {
    stub = stubValhalla();
    await new Promise<void>((r) => stub.listen(0, r));
    baseUrl = `http://127.0.0.1:${(stub.address() as AddressInfo).port}`;
    process.env.URBANFLOW_DB_TYPE = "sqlite";
    process.env.URBANFLOW_DB_PATH = ":memory:";
    process.env.VALHALLA_URL = baseUrl;
    process.env.VALHALLA_TRAFFIC = "historical";
    const created = await createApp();
    app = created.app;
    server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, r));
    const login = await request(app).post("/api/auth/login").send({ email: "admin@urbanflow.local", password: "urbanflow" });
    auth = { Authorization: `Bearer ${login.body.token}` };
  });

  afterAll(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    stub.close();
    delete process.env.VALHALLA_URL;
  });

  it("sem VALHALLA_URL responde 503 com erro claro", async () => {
    delete process.env.VALHALLA_URL;
    const res = await request(app).post("/api/routing/route").set(auth).send({ origin: { lat: -23.56, lng: -46.65 }, destination: { lat: -23.6, lng: -46.7 } });
    expect(res.status).toBe(503);
    expect(res.body.error).toBe("valhalla_unavailable");
    expect(res.body.message).toContain("VALHALLA_URL");
    process.env.VALHALLA_URL = baseUrl;
  });

  it("POST /route: distância, duração, pedágio (price_unavailable), semáforos e fontes", async () => {
    const res = await request(app).post("/api/routing/route").set(auth).send({
      origin: { lat: -23.56, lng: -46.65 },
      destination: { lat: -23.6, lng: -46.7 },
      perTrafficLightPenaltyS: 30,
    });
    expect(res.status).toBe(200);
    expect(res.body.distance_m).toBe(12500);
    expect(res.body.duration_s).toBe(930);
    expect(res.body.has_toll).toBe(true);
    expect(res.body.toll_cost).toMatchObject({ value: null, status: "price_unavailable", currency: "BRL" });
    expect(res.body.traffic_lights.length).toBe(1);
    expect(res.body.traffic_lights[0]).toMatchObject({ source: "OpenStreetMap", realtime: false });
    expect(res.body.traffic).toMatchObject({ mode: "historical", realtime: false, estimated: true });
    expect(res.body.data_sources.length).toBe(3);
    expect(res.body.instructions[0].streetNames).toContain("Rodovia dos Bandeirantes");
  });

  it("POST /route: com preço de pedágio cadastrado perto do trecho, calcula custo", async () => {
    const shape = await request(app).post("/api/routing/route").set(auth).send({
      origin: { lat: -23.56, lng: -46.65 },
      destination: { lat: -23.6, lng: -46.7 },
    });
    const p = shape.body.geometry.points[0];
    const toll = await request(app).post("/api/routing/tolls").set(auth).send({
      plazaId: "PRACA-DEMO-01",
      name: "Praça Exemplo km 30",
      lat: p.lat,
      lng: p.lng,
      vehicleCategory: "car",
      priceCents: 1490,
      currency: "BRL",
      source: "Agência reguladora (exemplo de teste)",
      license: "CC-BY",
    });
    expect(toll.status).toBe(201);
    const res = await request(app).post("/api/routing/route").set(auth).send({
      origin: { lat: -23.56, lng: -46.65 },
      destination: { lat: -23.6, lng: -46.7 },
      vehicleCategory: "car",
    });
    expect(res.body.toll_cost).toMatchObject({ value: 1490, currency: "BRL", status: "ok", source: "Agência reguladora (exemplo de teste)" });
  });

  it("POST /matrix: tempo em segundos e distância em metros", async () => {
    const res = await request(app).post("/api/routing/matrix").set(auth).send({
      sources: [{ lat: -23.56, lng: -46.65 }],
      targets: [{ lat: -23.6, lng: -46.7 }],
    });
    expect(res.status).toBe(200);
    expect(res.body.seconds[0][0]).toBe(0);
    expect(res.body.seconds[0][1]).toBe(600);
    expect(res.body.meters[0][1]).toBe(9500);
  });

  it("POST /map-matching: reconstrói trajeto do trace GPS com confiança e grava posição do veículo", async () => {
    const vehicles = (await request(app).get("/api/fleet/vehicles").set(auth)).body;
    const res = await request(app).post("/api/routing/map-matching").set(auth).send({
      shape: [
        { lat: -23.5613, lng: -46.6565 },
        { lat: -23.562, lng: -46.657 },
        { lat: -23.563, lng: -46.658 },
      ],
      vehicleId: vehicles[0].id,
    });
    expect(res.status).toBe(200);
    expect(res.body.distance_m).toBe(8300);
    expect(res.body.confidence).toBeCloseTo(0.96);
    expect(res.body.geometry.points.length).toBeGreaterThan(0);
  });
});
