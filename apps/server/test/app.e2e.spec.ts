import { beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";

describe("urbanflow e2e", () => {
  let app: import("express").Express;
  let token = "";
  const auth = () => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    const created = await createApp();
    app = created.app;
  });

  it("health + login do seed", async () => {
    expect((await request(app).get("/api/health")).status).toBe(200);
    const res = await request(app).post("/api/auth/login").send({ email: "admin@urbanflow.local", password: "urbanflow" });
    expect(res.status).toBe(200);
    expect(res.body.organization.type).toBe("city");
    token = res.body.token;
  });

  it("rotas protegidas exigem JWT", async () => {
    expect((await request(app).get("/api/traffic/cameras")).status).toBe(401);
  });

  it("câmeras do seed; cria câmera valida RTSP", async () => {
    const list = await request(app).get("/api/traffic/cameras").set(auth());
    expect(list.status).toBe(200);
    expect(list.body.length).toBe(3);
    const bad = await request(app).post("/api/traffic/cameras").set(auth()).send({ name: "X", rtspUrl: "http://nope" });
    expect(bad.status).toBe(400);
    const ok = await request(app).post("/api/traffic/cameras").set(auth()).send({ name: "Terminal Barra Funda", rtspUrl: "rtsp://demo:8554/barrafunda", lat: "-23.5266", lng: "-46.6667" });
    expect(ok.status).toBe(201);
  });

  it("ingestão de contagem de veículos com classificação", async () => {
    const cams = await request(app).get("/api/traffic/cameras").set(auth());
    const cam = cams.body[0];
    const res = await request(app).post("/api/traffic/ingest").set(auth()).send({
      cameraId: cam.id,
      eventType: "count",
      vehicleCount: 17,
      vehicleTypes: { car: 12, moto: 3, bus: 2 },
    });
    expect(res.status).toBe(201);
    expect(res.body.severity).toBe("low");
  });

  it("ingestão de congestionamento calcula score e severidade", async () => {
    const cams = await request(app).get("/api/traffic/cameras").set(auth());
    const cam = cams.body[0];
    const res = await request(app).post("/api/traffic/ingest").set(auth()).send({
      cameraId: cam.id,
      eventType: "congestion",
      occupancy: 0.95,
      speedRatio: 0.1,
    });
    expect(res.status).toBe(201);
    expect(res.body.severity).toBe("high");
    expect(res.body.score).toBeGreaterThanOrEqual(70);
  });

  it("acidente entra como severidade high", async () => {
    const cams = await request(app).get("/api/traffic/cameras").set(auth());
    const res = await request(app).post("/api/traffic/ingest").set(auth()).send({ cameraId: cams.body[1].id, eventType: "accident" });
    expect(res.body.severity).toBe("high");
  });

  it("lista eventos com filtro por severidade", async () => {
    const res = await request(app).get("/api/traffic/events?severity=high").set(auth());
    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThanOrEqual(2);
    for (const e of res.body) expect(e.severity).toBe("high");
  });

  it("previsão de congestionamento por tendência", async () => {
    const res = await request(app).post("/api/traffic/predict").set(auth()).send({ volumes: [800, 880, 960], capacity: 1000 });
    expect(res.body.forecast).toBe("high");
  });

  it("estacionamento do seed com 16 vagas livres; sensores listados", async () => {
    const list = await request(app).get("/api/parking/locations").set(auth());
    expect(list.body.length).toBe(1);
    expect(list.body[0].availableSpots).toBe(16);
    const sensors = await request(app).get(`/api/parking/locations/${list.body[0].id}/sensors`).set(auth());
    expect(sensors.body.length).toBe(20);
  });

  it("sensor heartbeat atualiza disponibilidade", async () => {
    const loc = (await request(app).get("/api/parking/locations").set(auth())).body[0];
    const sensors = (await request(app).get(`/api/parking/locations/${loc.id}/sensors`).set(auth())).body;
    const freeSensor = sensors.find((s: { status: string }) => s.status === "empty");
    const res = await request(app).post("/api/parking/ingest").set(auth()).send({ sensorId: freeSensor.sensorId, status: "occupied" });
    expect(res.status).toBe(200);
    expect(res.body.availableSpots).toBe(15);
  });

  it("reserva de vaga: preço por hora, conflito detectado, cancelamento libera", async () => {
    const loc = (await request(app).get("/api/parking/locations").set(auth())).body[0];
    const start = new Date(Date.now() + 3600000).toISOString();
    const end = new Date(Date.now() + 2 * 3600000).toISOString();
    const res = await request(app).post("/api/parking/reservations").set(auth()).send({ parkingLocationId: loc.id, spotNumber: "V005", startTime: start, endTime: end });
    expect(res.status).toBe(201);
    expect(res.body.totalPrice).toBe(1000);
    expect(res.body.paymentStatus).toBe("paid");

    const conflict = await request(app).post("/api/parking/reservations").set(auth()).send({ parkingLocationId: loc.id, spotNumber: "V005", startTime: start, endTime: end });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error).toBe("spot_conflict");

    const cancel = await request(app).post(`/api/parking/reservations/${res.body.id}/cancel`).set(auth());
    expect(cancel.body.ok).toBe(true);

    const again = await request(app).post("/api/parking/reservations").set(auth()).send({ parkingLocationId: loc.id, spotNumber: "V005", startTime: start, endTime: end });
    expect(again.status).toBe(201);
  });

  it("pagamento simulado recusa cartão com 'fail'", async () => {
    const loc = (await request(app).get("/api/parking/locations").set(auth())).body[0];
    const res = await request(app).post("/api/parking/reservations").set(auth()).send({
      parkingLocationId: loc.id,
      spotNumber: "V006",
      startTime: new Date(Date.now() + 3600000).toISOString(),
      endTime: new Date(Date.now() + 2 * 3600000).toISOString(),
      card: "4111-fail",
    });
    expect(res.body.paymentStatus).toBe("failed");
  });

  it("veículos: valida placa Mercosul, seed tem 3", async () => {
    const list = await request(app).get("/api/fleet/vehicles").set(auth());
    expect(list.body.length).toBe(3);
    const bad = await request(app).post("/api/fleet/vehicles").set(auth()).send({ licensePlate: "XX" });
    expect(bad.status).toBe(400);
    const ok = await request(app).post("/api/fleet/vehicles").set(auth()).send({ licensePlate: "JKL0M12", vehicleType: "van", driverName: "Teste" });
    expect(ok.status).toBe(201);
  });

  it("roteirização VRP: cria rota otimizada com paradas e custo de combustível", async () => {
    const vehicles = (await request(app).get("/api/fleet/vehicles").set(auth())).body;
    const res = await request(app).post("/api/fleet/routes/optimize").set(auth()).send({
      vehicleId: vehicles[0].id,
      routeName: "Entregas Zona Sul",
      depot: { lat: -23.5613, lng: -46.6565 },
      congestionFactor: 1.5,
      stops: [
        { id: "a", lat: -23.58, lng: -46.68, address: "Loja 1" },
        { id: "b", lat: -23.562, lng: -46.657, address: "Loja 2" },
        { id: "c", lat: -23.6, lng: -46.7, address: "Loja 3" },
      ],
    });
    expect(res.status).toBe(201);
    expect(res.body.route.totalDistance).toBeGreaterThan(0);
    expect(res.body.route.fuelCost).toBeGreaterThan(0);
    expect(res.body.stops).toHaveLength(3);
    expect(res.body.stops[0].stopOrder).toBe(1);
  });

  it("rota: iniciar, completar paradas e finalizar", async () => {
    const routes = (await request(app).get("/api/fleet/routes").set(auth())).body;
    const route = routes[0];
    await request(app).post(`/api/fleet/routes/${route.id}/start`).set(auth());
    for (const stop of route.stops) {
      await request(app).post(`/api/fleet/routes/${route.id}/stops/${stop.id}/complete`).set(auth());
    }
    const updated = (await request(app).get("/api/fleet/routes").set(auth())).body.find((r: { id: string }) => r.id === route.id);
    expect(updated.status).toBe("completed");
  });

  it("tracking GPS: ingestão e última posição", async () => {
    const vehicles = (await request(app).get("/api/fleet/vehicles").set(auth())).body;
    await request(app).post("/api/fleet/positions").set(auth()).send({ vehicleId: vehicles[0].id, lat: -23.561, lng: -46.656, speed: 42, heading: 90 });
    await request(app).post("/api/fleet/positions").set(auth()).send({ vehicleId: vehicles[0].id, lat: -23.562, lng: -46.657, speed: 35, heading: 95 });
    const list = await request(app).get("/api/fleet/positions").set(auth());
    const tracked = list.body.find((v: { vehicle: { licensePlate: string } }) => v.vehicle.licensePlate === "ABC1D23");
    expect(tracked.last.speed).toBe(35);
    expect(tracked.trail).toHaveLength(2);
  });

  it("eficiência por veículo", async () => {
    const res = await request(app).get("/api/fleet/efficiency").set(auth());
    expect(res.status).toBe(200);
    expect(res.body[0].distanceMeters).toBeGreaterThan(0);
  });

  it("dashboard consolidado dos 3 módulos", async () => {
    const res = await request(app).get("/api/dashboard").set(auth());
    expect(res.status).toBe(200);
    expect(res.body.traffic.cameras.total).toBe(4);
    expect(res.body.traffic.events24h).toBeGreaterThanOrEqual(3);
    expect(res.body.parking.totalSpots).toBe(20);
    expect(res.body.fleet.vehicles).toBe(4);
    expect(res.body.fleet.routes).toBeGreaterThanOrEqual(1);
  });
});
