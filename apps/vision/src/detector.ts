// Detector de veículos por subtração de fundo — pipeline real de visão
// computacional (JPEG → cinza → fundo adaptativo → blobs → rastreamento →
// linha de contagem). Fase 2 permite trocar por YOLO/ONNX mantendo o resto.

export interface Gray {
  width: number;
  height: number;
  px: Uint8Array;
}

export function toGray(rgba: Uint8Array, width: number, height: number, targetW: number, targetH: number): Gray {
  const px = new Uint8Array(targetW * targetH);
  const sx = width / targetW;
  const sy = height / targetH;
  for (let y = 0; y < targetH; y += 1) {
    for (let x = 0; x < targetW; x += 1) {
      const rx = Math.min(width - 1, Math.floor(x * sx));
      const ry = Math.min(height - 1, Math.floor(y * sy));
      const i = (ry * width + rx) * 4;
      px[y * targetW + x] = (rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114) / 1000;
    }
  }
  return { width: targetW, height: targetH, px };
}

interface Blob {
  cx: number;
  cy: number;
  area: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function blobs(mask: Uint8Array, width: number, height: number, minArea: number): Blob[] {
  const seen = new Uint8Array(mask.length);
  const out: Blob[] = [];
  const stack: number[] = [];
  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || seen[start]) continue;
    stack.length = 0;
    stack.push(start);
    seen[start] = 1;
    let area = 0;
    let sx = 0;
    let sy = 0;
    let minX = width;
    let maxX = 0;
    let minY = height;
    let maxY = 0;
    while (stack.length > 0) {
      const p = stack.pop() as number;
      const x = p % width;
      const y = Math.floor(p / width);
      area += 1;
      sx += x;
      sy += y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      const neighbors = [
        x > 0 ? p - 1 : -1,
        x < width - 1 ? p + 1 : -1,
        y > 0 ? p - width : -1,
        y < height - 1 ? p + width : -1,
      ];
      for (const n of neighbors) {
        if (n >= 0 && mask[n] && !seen[n]) {
          seen[n] = 1;
          stack.push(n);
        }
      }
    }
    if (area >= minArea) {
      out.push({ cx: sx / area, cy: sy / area, area, minX, maxX, minY, maxY });
    }
  }
  return out;
}

export type VehicleClass = "moto" | "car" | "truck" | "bus";

export interface Track {
  id: number;
  cx: number;
  cy: number;
  area: number;
  vx: number;
  vy: number;
  age: number;
  stationary: number;
  counted: boolean;
  reported: boolean;
  cls: VehicleClass;
  taken?: boolean;
}

export interface DetectionTick {
  counted: Array<{ cls: VehicleClass; area: number }>;
  accidents: Array<{ area: number; stationaryTicks: number }>;
  occupancy: number;
  speedRatio: number;
  activeTracks: number;
}

function classify(area: number): VehicleClass {
  if (area < 80) return "moto";
  if (area < 400) return "car";
  if (area < 900) return "truck";
  return "bus";
}

export class VehicleDetector {
  private bg: Uint8Array | null = null;
  private tracks: Track[] = [];
  private nextId = 1;
  private frameCount = 0;

  constructor(
    private readonly opts: {
      lineX?: number;
      diffThreshold?: number;
      minArea?: number;
      matchRadius?: number;
      alpha?: number;
      stationaryLimit?: number;
      maxSpeedPx?: number;
    } = {}
  ) {}

  tick(frame: Gray): DetectionTick {
    this.frameCount += 1;
    const { width, height, px } = frame;
    if (!this.bg) {
      this.bg = Uint8Array.from(px);
      return { counted: [], accidents: [], occupancy: 0, speedRatio: 1, activeTracks: 0 };
    }
    const thr = this.opts.diffThreshold ?? 25;
    const mask = new Uint8Array(px.length);
    let fg = 0;
    for (let i = 0; i < px.length; i += 1) {
      const d = Math.abs(px[i] - this.bg[i]);
      if (d > thr) {
        mask[i] = 1;
        fg += 1;
      }
      this.bg[i] = this.bg[i] + (px[i] - this.bg[i]) * (this.opts.alpha ?? 0.05);
    }
    const found = blobs(mask, width, height, this.opts.minArea ?? 30);
    const radius = this.opts.matchRadius ?? 18;
    const lineX = this.opts.lineX ?? width / 2;
    const counted: DetectionTick["counted"] = [];
    const accidents: DetectionTick["accidents"] = [];
    const nextTracks: Track[] = [];
    for (const b of found) {
      let best = -1;
      let bestDist = Infinity;
      for (let t = 0; t < this.tracks.length; t += 1) {
        const tr = this.tracks[t];
        if (tr.taken) continue;
        const d = Math.hypot(tr.cx + tr.vx - b.cx, tr.cy + tr.vy - b.cy);
        if (d < bestDist) {
          bestDist = d;
          best = t;
        }
      }
      if (best >= 0 && bestDist <= radius) {
        const tr = this.tracks[best];
        tr.taken = true;
        const prevX = tr.cx;
        const speed = Math.hypot(b.cx - tr.cx, b.cy - tr.cy);
        tr.vx = (b.cx - tr.cx) * 0.6 + tr.vx * 0.4;
        tr.vy = (b.cy - tr.cy) * 0.6 + tr.vy * 0.4;
        tr.cx = tr.cx * 0.4 + b.cx * 0.6;
        tr.cy = tr.cy * 0.4 + b.cy * 0.6;
        tr.area = b.area;
        tr.age += 1;
        tr.stationary = speed < 0.5 ? tr.stationary + 1 : 0;
        tr.cls = classify(b.area);
        const crossed = (prevX < lineX && b.cx >= lineX) || (prevX > lineX && b.cx <= lineX);
        if (!tr.counted && crossed) {
          tr.counted = true;
          counted.push({ cls: tr.cls, area: b.area });
        }
        if (!tr.reported && tr.stationary > (this.opts.stationaryLimit ?? 30) && b.area > 150) {
          tr.reported = true;
          accidents.push({ area: b.area, stationaryTicks: tr.stationary });
        }
        nextTracks.push(tr);
      } else {
        nextTracks.push({
          id: this.nextId++,
          cx: b.cx,
          cy: b.cy,
          area: b.area,
          vx: 0,
          vy: 0,
          age: 1,
          stationary: 0,
          counted: false,
          reported: false,
          cls: classify(b.area),
          taken: false,
        });
      }
    }
    for (const tr of this.tracks) tr.taken = false;
    this.tracks = nextTracks;
    const active = this.tracks.length;
    const occupancy = fg / px.length;
    const speeds = this.tracks.map((tr) => Math.hypot(tr.vx, tr.vy));
    const meanSpeed = speeds.length ? speeds.reduce((s, v) => s + v, 0) / speeds.length : 0;
    const speedRatio = Math.min(1, meanSpeed / (this.opts.maxSpeedPx ?? 4));
    return { counted, accidents, occupancy, speedRatio, activeTracks: active };
  }
}

/** Gera frame RGBA sintético (para testes) com um retângulo claro em x,y. */
export function synthFrame(width: number, height: number, rect?: { x: number; y: number; w: number; h: number }): { rgba: Uint8Array; width: number; height: number } {
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const v = 30;
    rgba[i * 4] = v;
    rgba[i * 4 + 1] = v;
    rgba[i * 4 + 2] = v;
    rgba[i * 4 + 3] = 255;
  }
  if (rect) {
    for (let y = rect.y; y < rect.y + rect.h; y += 1) {
      for (let x = rect.x; x < rect.x + rect.w; x += 1) {
        const i = (y * width + x) * 4;
        rgba[i] = 220;
        rgba[i + 1] = 220;
        rgba[i + 2] = 220;
      }
    }
  }
  return { rgba, width, height };
}
