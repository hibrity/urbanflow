import { describe, expect, it } from "vitest";
import { congestionScore, fuelLiters, haversineMeters, parkingPrice, validarPlaca } from "@urbanflow/shared";

describe("helpers web (shared)", () => {
  it("placas Mercosul e antigas", () => {
    expect(validarPlaca("ABC1D23")).toBe(true);
    expect(validarPlaca("ABC1234")).toBe(true);
    expect(validarPlaca("abc1d23")).toBe(true);
    expect(validarPlaca("A1B2C3D")).toBe(false);
    expect(validarPlaca("")).toBe(false);
  });

  it("preço de estacionamento: mínimo 15 min e teto diário", () => {
    expect(parkingPrice(1000, 10)).toBe(1000);
    expect(parkingPrice(1000, 90)).toBe(2000);
    expect(parkingPrice(1000, 24 * 60, { dailyCapCents: 20000 })).toBe(20000);
  });

  it("score de congestionamento classifica severidade", () => {
    expect(congestionScore(0.95, 0.05).severity).toBe("high");
    expect(congestionScore(0.05, 0.95).severity).toBe("low");
  });

  it("haversine e combustível", () => {
    const d = haversineMeters({ lat: -23.5613, lng: -46.6565 }, { lat: -23.5629, lng: -46.6544 });
    expect(d).toBeGreaterThan(100);
    expect(d).toBeLessThan(1000);
    expect(fuelLiters(90000, 9)).toBeCloseTo(10, 1);
  });
});
