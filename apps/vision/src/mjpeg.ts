// Extrai frames JPEG de um stream MJPEG (multipart/x-mixed-replace) e
// reporta detecções para a API do UrbanFlow.
import http from "node:http";
import https from "node:https";
import jpeg from "jpeg-js";
import { toGray, VehicleDetector, type DetectionTick } from "./detector";

export function decodeJpeg(buf: Buffer, targetW = 160, targetH = 120) {
  const img = jpeg.decode(buf, { useTArray: true, formatAsRGBA: true });
  return toGray(img.data, img.width, img.height, targetW, targetH);
}

/** Conecta em uma URL MJPEG e chama onFrame(bytes) para cada JPEG completo. */
export function openMjpeg(url: string, onFrame: (jpeg: Buffer) => void, onError: (err: Error) => void): () => void {
  const mod = url.startsWith("https") ? https : http;
  const req = mod.get(url, (res) => {
    let buf = Buffer.alloc(0);
    res.on("data", (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      let start = buf.indexOf(Buffer.from([0xff, 0xd8]));
      while (start >= 0) {
        const end = buf.indexOf(Buffer.from([0xff, 0xd9]), start + 2);
        if (end < 0) break;
        onFrame(buf.subarray(start, end + 2));
        buf = buf.subarray(end + 2);
        start = buf.indexOf(Buffer.from([0xff, 0xd8]));
      }
      if (buf.length > 5_000_000) buf = Buffer.alloc(0);
    });
    res.on("end", () => onError(new Error("stream encerrado")));
    res.on("error", onError);
  });
  req.on("error", onError);
  return () => req.destroy();
}

export interface CameraConfig {
  cameraId: string;
  url: string;
  reportEverySeconds?: number;
  onTick: (cameraId: string, tick: DetectionTick) => Promise<void>;
}

/** Processa frames de uma câmera e agrega por intervalo. Retorna função de stop. */
export function watchCamera(cfg: CameraConfig, onEnd?: () => void): () => void {
  const detector = new VehicleDetector();
  let lastReport = Date.now();
  let ended = false;
  const finish = () => {
    if (!ended) {
      ended = true;
      onEnd?.();
    }
  };
  return openMjpeg(
    cfg.url,
    (bytes) => {
      try {
        const frame = decodeJpeg(bytes);
        const tick = detector.tick(frame);
        if (Date.now() - lastReport >= (cfg.reportEverySeconds ?? 60) * 1000) {
          lastReport = Date.now();
          void cfg.onTick(cfg.cameraId, tick);
        }
      } catch {
        // frame corrompido: descarta
      }
    },
    finish
  );
}
