// Worker de visão: conecta nas câmeras MJPEG, detecta veículos e reporta
// para a API (POST /api/traffic/ingest). Uso:
//   URBANFLOW_API_URL=http://localhost:4400 \
//   URBANFLOW_EMAIL=admin@urbanflow.local URBANFLOW_PASSWORD=urbanflow \
//   VISION_CAMERAS="camId1=rtsp-camera-http-mjpeg-url1,camId2=..." npm start
//
// Para hardware real: ffmpeg converte RTSP → MJPEG HTTP
//   ffmpeg -rtsp_transport tcp -i rtsp://cam -q:v 5 -f mjpeg http://localhost:8090/cam1
// Fase 2: detector YOLO/ONNX (onnxruntime-node) no lugar da subtração de fundo.
import { watchCamera, type CameraConfig } from "./mjpeg";
import type { DetectionTick } from "./detector";

const API = process.env.URBANFLOW_API_URL ?? "http://localhost:4400";
const EMAIL = process.env.URBANFLOW_EMAIL ?? "admin@urbanflow.local";
const PASSWORD = process.env.URBANFLOW_PASSWORD ?? "urbanflow";
const RECONNECT_MS = Number(process.env.VISION_RECONNECT_MS ?? 5000);

async function api(path: string, init?: RequestInit) {
  const res = await fetch(`${API}${path}`, init);
  if (!res.ok) throw new Error(`${path} → HTTP ${res.status}`);
  return res.json();
}

async function main() {
  const login = (await api("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  })) as { token: string };
  const auth = { "Content-Type": "application/json", Authorization: `Bearer ${login.token}` };

  const onTick = async (cameraId: string, tick: DetectionTick) => {
    if (tick.accidents.length > 0) {
      await api("/api/traffic/ingest", {
        method: "POST",
        headers: auth,
        body: JSON.stringify({ cameraId, eventType: "accident" }),
      }).catch(() => undefined);
    }
    await api("/api/traffic/ingest", {
      method: "POST",
      headers: auth,
      body: JSON.stringify({
        cameraId,
        eventType: "congestion",
        occupancy: tick.occupancy,
        speedRatio: tick.speedRatio,
        vehicleCount: tick.activeTracks,
      }),
    }).catch(() => undefined);
  };

  const cameras: CameraConfig[] = (process.env.VISION_CAMERAS ?? "")
    .split(",")
    .map((pair) => pair.trim())
    .filter(Boolean)
    .map((pair) => {
      const [cameraId, url] = pair.split("=");
      return { cameraId, url, onTick };
    });
  if (cameras.length === 0) {
    console.error("VISION_CAMERAS vazio. Formato: cameraId=url[,cameraId=url...]");
    process.exit(1);
  }

  let running = true;
  const connect = (cfg: CameraConfig) => {
    if (!running) return;
    console.log(`[vision] conectando ${cfg.cameraId} → ${cfg.url}`);
    const stop = watchCamera(cfg, () => {
      if (running) setTimeout(() => connect(cfg), RECONNECT_MS);
    });
    process.on("SIGINT", stop);
  };
  for (const cfg of cameras) connect(cfg);
  process.on("SIGINT", () => {
    running = false;
    process.exit(0);
  });
}

void main();
