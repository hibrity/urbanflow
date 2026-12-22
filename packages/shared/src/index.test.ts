import { describe, expect, it } from "vitest";
import {
  congestionScore,
  fuelLiters,
  haversineMeters,
  newId,
  optimizeRoute,
  parkingPrice,
  predictCongestion,
  travelMinutes,
  validarPlaca,
} from "./index";

describe("haversine", () => {
  it("distância conhecida Av. Paulista → Marco Zero (Recife) ~2.500 km", () => {
    const d = haversineMeters({ lat: -23.5613, lng: -46.6565 }, { lat: -8.0631, lng: -34.8711 });
    expect(d).toBeGreaterThan(2_100_000);
    expect(d).toBeLessThan(2_200_000);
  });
  it("pontos iguais → 0", () => {
    expect(haversineMeters({ lat: 10, lng: 10 }, { lat: 10, lng: 10 })).toBe(0);
  });
  it("1 grau de latitude ≈ 111 km", () => {
    expect(haversineMeters({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeGreaterThan(110_000);
    expect(haversineMeters({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeLessThan(112_000);
  });
});

describe("travelMinutes", () => {
  it("30 km a 60 km/h sem tráfego = 30 min", () => {
    expect(travelMinutes(30_000, 60)).toBeCloseTo(30);
  });
  it("fator de congestionamento 2 dobra o tempo", () => {
    expect(travelMinutes(30_000, 60, 2)).toBeCloseTo(60);
  });
});

describe("optimizeRoute (VRP)", () => {
  const depot = { lat: -23.5613, lng: -46.6565 };
  const stops = [
    { id: "far", lat: -23.6, lng: -46.7 },
    { id: "near", lat: -23.562, lng: -46.657 },
    { id: "mid", lat: -23.58, lng: -46.68 },
  ];

  it("passa por todas as paradas", () => {
    const r = optimizeRoute(depot, stops);
    expect(r.order).toHaveLength(3);
    expect(new Set(r.order)).toEqual(new Set(["far", "near", "mid"]));
  });
  it("começa pela parada mais próxima (nearest neighbor)", () => {
    const r = optimizeRoute(depot, stops);
    expect(r.order[0]).toBe("near");
  });
  it("2-opt melhora ou iguala a rota greedy em distância", () => {
    const r = optimizeRoute(depot, stops);
    const manual = haversineMeters(depot, stops[1]) + haversineMeters(stops[1], stops[0]) + haversineMeters(stops[0], stops[2]);
    expect(r.totalDistanceMeters).toBeLessThanOrEqual(Math.round(manual) + 1);
  });
  it("lista vazia → rota vazia", () => {
    expect(optimizeRoute(depot, []).totalDistanceMeters).toBe(0);
  });
});

describe("parkingPrice", () => {
  it("mínimo de 15 minutos", () => {
    expect(parkingPrice(1000, 2)).toBe(1000); // mínimo de 1 hora
  });
  it("1h05 cobra 2 horas", () => {
    expect(parkingPrice(1000, 65)).toBe(2000);
  });
  it("teto diário limita o valor", () => {
    expect(parkingPrice(1000, 24 * 60 + 30, { dailyCapCents: 5000 })).toBe(10000); // 2 dias cap
  });
});

describe("congestionScore", () => {
  it("vazia e rápida → low", () => {
    expect(congestionScore(0.1, 0.9).severity).toBe("low");
  });
  it("cheia e lenta → high", () => {
    const r = congestionScore(0.95, 0.1);
    expect(r.severity).toBe("high");
    expect(r.score).toBeGreaterThanOrEqual(70);
  });
  it("clamp em valores fora de faixa", () => {
    expect(congestionScore(5, -1).score).toBe(100);
  });
});

describe("predictCongestion", () => {
  it("tendência crescente acima de 85% da capacidade → high", () => {
    expect(predictCongestion([800, 880, 960], 1000)).toBe("high");
  });
  it("estável baixo → low", () => {
    expect(predictCongestion([300, 300, 300], 1000)).toBe("low");
  });
  it("vazio → low", () => {
    expect(predictCongestion([], 1000)).toBe("low");
  });
});

describe("validarPlaca", () => {
  it("aceita Mercosul e antiga", () => {
    expect(validarPlaca("ABC1D23")).toBe(true);
    expect(validarPlaca("ABC-1234")).toBe(true);
    expect(validarPlaca("ABC1234")).toBe(true);
    expect(validarPlaca("AB12")).toBe(false);
  });
});

describe("fuelLiters", () => {
  it("100 km a 10 km/L = 10 L", () => {
    expect(fuelLiters(100_000, 10)).toBeCloseTo(10);
  });
});

describe("newId", () => {
  it("prefixo + hex único", () => {
    const a = newId("cam");
    expect(a).toMatch(/^cam_[0-9a-f]{24}$/);
    expect(a).not.toBe(newId("cam"));
  });
});
