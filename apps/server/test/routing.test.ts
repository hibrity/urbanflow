import { describe, expect, it } from "vitest";
import { planRoute } from "../src/lib/routing";

const depot = { lat: -23.5613, lng: -46.6565 };
const stops = [
  { id: "a", lat: -23.58, lng: -46.64, address: "A" },
  { id: "b", lat: -23.57, lng: -46.63, address: "B" },
];

describe("roteirização (OSRM + fallback)", () => {
  it("sem OSRM_URL usa haversine 2-opt", async () => {
    const r = await planRoute(depot, stops, {});
    expect(r.engine).toBe("haversine");
    expect(r.order).toHaveLength(2);
    expect(r.totalDistanceMeters).toBeGreaterThan(500);
  });

  it("com OSRM_URL inválido cai para haversine sem quebrar", async () => {
    const r = await planRoute(depot, stops, { osrmUrl: "http://127.0.0.1:9" });
    expect(r.engine).toBe("haversine");
    expect(r.totalMinutes).toBeGreaterThanOrEqual(0);
  }, 15000);
});
