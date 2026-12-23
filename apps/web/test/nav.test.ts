import { describe, expect, it } from "vitest";
import { estimateNav } from "../src/nav";

describe("navegação pessoal (estimativa local)", () => {
  const sp = { lat: -23.5505, lng: -46.6333 };
  const santos = { lat: -23.9608, lng: -46.3336 };

  it("calcula distância e tempo SP → Santos (linha reta)", () => {
    const r = estimateNav(sp, santos, "auto");
    expect(r.distance_m).toBeGreaterThan(50000);
    expect(r.distance_m).toBeLessThan(100000);
    expect(r.duration_s).toBeGreaterThan(0);
    expect(r.source).toBe("estimate");
    expect(r.estimated).toBe(true);
  });

  it("a pé demora mais que de carro para o mesmo trajeto", () => {
    const car = estimateNav(sp, santos, "auto");
    const walk = estimateNav(sp, santos, "pedestrian");
    expect(walk.duration_s).toBeGreaterThan(car.duration_s);
  });

  it("gera traçado com pontos interpolados", () => {
    const r = estimateNav(sp, santos, "bicycle");
    expect(r.geometryPoints.length).toBe(25);
    expect(r.geometryPoints[0]).toEqual(sp);
    expect(r.geometryPoints[24]).toEqual(santos);
  });
});
