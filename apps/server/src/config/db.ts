import type { DataSourceOptions } from "typeorm";
import {
  CameraEntity,
  OrganizationEntity,
  ParkingLocationEntity,
  PositionEntity,
  ReservationEntity,
  RouteEntity,
  RouteStopEntity,
  SensorEntity,
  TollPriceEntity,
  TrafficEventEntity,
  UserEntity,
  VehicleEntity,
} from "../entities";

export const entities = [
  OrganizationEntity,
  UserEntity,
  CameraEntity,
  TrafficEventEntity,
  ParkingLocationEntity,
  SensorEntity,
  ReservationEntity,
  VehicleEntity,
  RouteEntity,
  RouteStopEntity,
  PositionEntity,
  TollPriceEntity,
];

/** Postgres em Docker/prod (padrão); SQLite para testes/dev sem Postgres. */
export function dbConfig(): DataSourceOptions {
  const type = process.env.URBANFLOW_DB_TYPE ?? "postgres";
  if (type === "sqlite") {
    return {
      type: "better-sqlite3",
      database: process.env.URBANFLOW_SQLITE_PATH ?? ":memory:",
      entities,
      synchronize: true,
    };
  }
  return {
    type: "postgres",
    host: process.env.POSTGRES_HOST ?? "localhost",
    port: Number(process.env.POSTGRES_PORT ?? 5432),
    username: process.env.POSTGRES_USER ?? "urbanflow",
    password: process.env.POSTGRES_PASSWORD ?? "urbanflow",
    database: process.env.POSTGRES_DB ?? "urbanflow",
    entities,
    synchronize: true,
  };
}
