import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";

describe("GET /api/parking/nearby", () => {
  it("ordena estacionamentos por distância e valida entrada", async () => {
    process.env.URBANFLOW_DB_TYPE = "sqlite";
    process.env.URBANFLOW_DB_PATH = ":memory:";
    const { app } = await createApp();
    const login = await request(app).post("/api/auth/login").send({ email: "admin@urbanflow.local", password: "urbanflow" });
    const auth = { Authorization: `Bearer ${login.body.token}` };

    const bad = await request(app).get("/api/parking/nearby?lat=abc").set(auth);
    expect(bad.status).toBe(400);

    const ok = await request(app).get("/api/parking/nearby?lat=-23.55&lng=-46.64").set(auth);
    expect(ok.status).toBe(200);
    expect(ok.body.length).toBeGreaterThanOrEqual(1);
    const dists = ok.body.map((l: { distanceMeters: number }) => l.distanceMeters);
    expect([...dists].sort((a, b) => a - b)).toEqual(dists);
    expect(ok.body[0].availableSpots).toBeGreaterThanOrEqual(0);
  }, 20000);
});
