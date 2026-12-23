import "reflect-metadata";
import express from "express";
import cors from "cors";
import { DataSource } from "typeorm";
import { dbConfig } from "./config/db";
import { authRouter } from "./routes/auth";
import { trafficRouter } from "./routes/traffic";
import { parkingRouter } from "./routes/parking";
import { fleetRouter } from "./routes/fleet";
import { routingRouter } from "./routes/routing";
import { dashboardRouter } from "./routes/dashboard";
import { seed } from "./seed";
import { startMqtt } from "./lib/mqtt";

export async function createApp() {
  const ds = new DataSource(dbConfig());
  await ds.initialize();
  await seed(ds);

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (_req, res) => res.json({ ok: true, service: "urbanflow", version: "0.1.0" }));

  app.use("/api/auth", authRouter(ds));
  app.use("/api/traffic", trafficRouter(ds));
  app.use("/api/parking", parkingRouter(ds));
  app.use("/api/fleet", fleetRouter(ds));
  app.use("/api/routing", routingRouter(ds));
  app.use("/api/dashboard", dashboardRouter(ds));

  let mqtt: { close: () => Promise<void>; port: number } | null = null;
  const mqttPort = process.env.URBANFLOW_MQTT_PORT ? Number(process.env.URBANFLOW_MQTT_PORT) : null;
  if (mqttPort !== null) {
    mqtt = await startMqtt(ds, mqttPort);
  }

  return { app, ds, mqtt };
}
