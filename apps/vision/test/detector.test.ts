import { describe, expect, it } from "vitest";
import { synthFrame, toGray, VehicleDetector } from "../src/detector";

const W = 160;
const H = 120;

function gray(rect?: { x: number; y: number; w: number; h: number }) {
  const f = synthFrame(W, H, rect);
  return toGray(f.rgba, f.width, f.height, W, H);
}

describe("detector de veículos (visão computacional)", () => {
  it("conta veículo cruzando a linha de contagem", () => {
    const det = new VehicleDetector({ lineX: 80, minArea: 30 });
    const rect = (x: number) => ({ x, y: 50, w: 12, h: 22 });
    det.tick(gray()); // fundo vazio
    det.tick(gray(rect(55)));
    det.tick(gray(rect(62)));
    det.tick(gray(rect(70)));
    const cross = det.tick(gray(rect(84))); // cruza x=80
    det.tick(gray(rect(92)));
    expect(cross.counted.length).toBe(1);
    expect(cross.counted[0].cls).toBe("car");
  });

  it("detecta veículo parado como acidente após muitas frames", () => {
    const det = new VehicleDetector({ stationaryLimit: 10, lineX: 200, minArea: 30 });
    det.tick(gray());
    det.tick(gray({ x: 20, y: 40, w: 18, h: 30 }));
    let accidents = 0;
    for (let i = 0; i < 15; i += 1) {
      const t = det.tick(gray({ x: 20, y: 40, w: 18, h: 30 }));
      accidents += t.accidents.length;
    }
    expect(accidents).toBeGreaterThanOrEqual(1);
  });

  it("fundo adaptativo absorve mudança lenta (sem falsos positivos eternos)", () => {
    const det = new VehicleDetector({ alpha: 0.2, minArea: 30, lineX: 200 });
    det.tick(gray());
    det.tick(gray({ x: 60, y: 40, w: 14, h: 20 }));
    const t1 = det.tick(gray({ x: 60, y: 40, w: 14, h: 20 }));
    expect(t1.occupancy).toBeGreaterThan(0);
    for (let i = 0; i < 60; i += 1) det.tick(gray({ x: 60, y: 40, w: 14, h: 20 }));
    const tEnd = det.tick(gray({ x: 60, y: 40, w: 14, h: 20 }));
    expect(tEnd.occupancy).toBeLessThan(t1.occupancy);
  });
});
