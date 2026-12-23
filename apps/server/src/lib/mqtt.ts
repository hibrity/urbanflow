// Broker MQTT embutido (aedes) para sensores IoT reais: gateways LoRaWAN
// (The Things Network/ChirpStack) publicam heartbeats em
//   urbanflow/parking/heartbeat  { "sensorId": "...", "status": "empty|occupied" }
// e o servidor aplica a mesma lógica do POST /api/parking/ingest.
import net from "node:net";
import { Aedes } from "aedes";
import mqtt from "mqtt";
import type { DataSource } from "typeorm";
import { applySensorHeartbeat } from "../routes/parking";

export const HEARTBEAT_TOPIC = "urbanflow/parking/heartbeat";

/** Sobe o broker MQTT na porta indicada e assina os tópicos de ingest. */
export async function startMqtt(ds: DataSource, port: number): Promise<{ close: () => Promise<void>; port: number }> {
  const aedes = new Aedes();
  await aedes.listen();
  const server = net.createServer(aedes.handle);
  await new Promise<void>((resolve) => server.listen(port, resolve));
  const actualPort = (server.address() as net.AddressInfo).port;

  const client = mqtt.connect(`mqtt://127.0.0.1:${actualPort}`, { reconnectPeriod: 2000 });
  await new Promise<void>((resolve) => client.on("connect", () => resolve()));
  await new Promise<void>((resolve) => client.subscribe(HEARTBEAT_TOPIC, () => { resolve(); }));
  client.on("message", (_topic, payload) => {
    try {
      const { sensorId, status } = JSON.parse(payload.toString());
      void applySensorHeartbeat(ds, sensorId, status).catch(() => undefined);
    } catch {
      // payload inválido: ignora
    }
  });

  return {
    port: actualPort,
    close: async () => {
      await new Promise<void>((resolve) => client.end(true, undefined, () => { resolve(); }));
      await new Promise<void>((resolve) => server.close(() => resolve()));
      aedes.close();
    },
  };
}
