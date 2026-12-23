import { describe, expect, it } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import mqtt from "mqtt";
import { createApp } from "../src/app";
import { bus } from "../src/lib/bus";

describe("infra de disponibilidade ParkSense", () => {
  it("heartbeat publica evento no barramento e availability reflete o estado", async () => {
    process.env.URBANFLOW_DB_TYPE = "sqlite";
    process.env.URBANFLOW_DB_PATH = ":memory:";
    process.env.URBANFLOW_MQTT_PORT = "0";
    const { app, mqtt: broker } = await createApp();
    const login = await request(app).post("/api/auth/login").send({ email: "admin@urbanflow.local", password: "urbanflow" });
    const auth = { Authorization: `Bearer ${login.body.token}` };

    const locs = (await request(app).get("/api/parking/locations").set(auth)).body;
    const loc = locs[0];
    const spots = (await request(app).get(`/api/parking/locations/${loc.id}/sensors`).set(auth)).body;
    const empty = spots.find((s: { status: string }) => s.status === "empty");

    const events: Array<{ spotNumber: string; status: string }> = [];
    const unsub = bus.subscribe((e) => events.push({ spotNumber: e.spotNumber, status: e.status }));

    const client = mqtt.connect(`mqtt://127.0.0.1:${broker!.port}`);
    await new Promise<void>((r) => client.on("connect", () => r()));
    await new Promise<void>((r) => client.publish("urbanflow/parking/heartbeat", JSON.stringify({ sensorId: empty.sensorId, status: "occupied" }), () => r()));
    await new Promise((r) => setTimeout(r, 500));
    client.end(true);
    unsub();

    expect(events).toContainEqual({ spotNumber: empty.spotNumber, status: "occupied" });

    const snap = await request(app).get(`/api/parking/locations/${loc.id}/availability`).set(auth);
    expect(snap.status).toBe(200);
    expect(snap.body.availableSpots).toBe(loc.availableSpots - 1);
    const changed = snap.body.spots.find((sp: { spotNumber: string }) => sp.spotNumber === empty.spotNumber);
    expect(changed.status).toBe("occupied");
  }, 20000);

  it("SSE entrega evento de vaga para o streaming", async () => {
    const { app } = await createApp();
    const login = await request(app).post("/api/auth/login").send({ email: "admin@urbanflow.local", password: "urbanflow" });
    const token = login.body.token;
    const server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, r));
    const port = (server.address() as AddressInfo).port;
    const head = await new Promise<string>((resolve) => {
      const req = http.get(`http://127.0.0.1:${port}/api/parking/stream?token=${token}`, (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        setTimeout(() => {
          req.destroy();
          resolve(data);
        }, 300);
      });
    });
    server.close();
    expect(head).toContain("event: ready");
  }, 20000);
});
