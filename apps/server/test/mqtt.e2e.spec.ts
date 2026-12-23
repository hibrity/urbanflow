import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import mqtt from "mqtt";
import { createApp } from "../src/app";
import { HEARTBEAT_TOPIC } from "../src/lib/mqtt";

const env = {
  URBANFLOW_DB_TYPE: "sqlite",
  URBANFLOW_DB_PATH: ":memory:",
  URBANFLOW_MQTT_PORT: "0",
};

describe("MQTT de sensores (broker embutido)", () => {
  let app: Awaited<ReturnType<typeof createApp>>["app"];
  let token: string;
  let brokerPort: number;

  beforeAll(async () => {
    Object.assign(process.env, env);
    const created = await createApp();
    app = created.app;
    brokerPort = created.mqtt!.port;
    const login = await request(app).post("/api/auth/login").send({ email: "admin@urbanflow.local", password: "urbanflow" });
    token = login.body.token;
  });

  afterAll(async () => {
    // sem cleanup global: cada teste usa DataSource própria in-memory
  });

  it("heartbeat publicado via MQTT altera a vaga e o contador do local", async () => {
    const sensors = await request(app).get("/api/parking/locations").set("Authorization", `Bearer ${token}`);
    const location = sensors.body[0];
    const list = await request(app).get(`/api/parking/locations/${location.id}/sensors`).set("Authorization", `Bearer ${token}`);
    const empty = list.body.find((s: { status: string }) => s.status === "empty");
    expect(empty).toBeTruthy();

    const before = await request(app).get("/api/parking/locations").set("Authorization", `Bearer ${token}`);
    const freeBefore = before.body[0].availableSpots;

    const client = mqtt.connect(`mqtt://127.0.0.1:${brokerPort}`);
    await new Promise((resolve) => client.on("connect", resolve));
    await new Promise((resolve) => client.publish(HEARTBEAT_TOPIC, JSON.stringify({ sensorId: empty.sensorId, status: "occupied" }), resolve));
    await new Promise((r) => setTimeout(r, 600));

    const after = await request(app).get("/api/parking/locations").set("Authorization", `Bearer ${token}`);
    expect(after.body[0].availableSpots).toBe(freeBefore - 1);

    const sensorsAfter = await request(app).get(`/api/parking/locations/${location.id}/sensors`).set("Authorization", `Bearer ${token}`);
    expect(sensorsAfter.body.find((s: { id: string }) => s.id === empty.id).status).toBe("occupied");
    client.end(true);
  });
});
