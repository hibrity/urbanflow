import "reflect-metadata";
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  ManyToOne,
  PrimaryColumn,
} from "typeorm";
import { newId } from "@urbanflow/shared";

@Entity("organizations")
export class OrganizationEntity {
  @PrimaryColumn({ type: "text" })
  id: string = newId("org");

  @Column({ type: "text" })
  name: string;

  /** city | shopping | delivery | other */
  @Column({ type: "text", default: "other" })
  type: "city" | "shopping" | "delivery" | "other" = "other";

  @CreateDateColumn({ type: "datetime" })
  createdAt: Date;
}

@Entity("users")
export class UserEntity {
  @PrimaryColumn({ type: "text" })
  id: string = newId("usr");

  @Index({ unique: true })
  @Column({ type: "text" })
  email: string;

  @Column({ type: "text" })
  name: string;

  @Column({ type: "text" })
  passwordHash: string;

  @Index()
  @Column({ type: "text" })
  organizationId: string;

  @Column({ type: "text", default: "admin" })
  role: "admin" | "user" = "admin";

  @CreateDateColumn({ type: "datetime" })
  createdAt: Date;
}

@Entity("traffic_cameras")
export class CameraEntity {
  @PrimaryColumn({ type: "text" })
  id: string = newId("cam");

  @Index()
  @Column({ type: "text" })
  organizationId: string;

  @Column({ type: "text" })
  name: string;

  @Column({ type: "text" })
  rtspUrl: string;

  @Column({ type: "text", nullable: true })
  lat: string | null = null;

  @Column({ type: "text", nullable: true })
  lng: string | null = null;

  /** active | offline | maintenance */
  @Column({ type: "text", default: "active" })
  status: "active" | "offline" | "maintenance" = "active";

  @CreateDateColumn({ type: "datetime" })
  createdAt: Date;
}

@Entity("traffic_events")
export class TrafficEventEntity {
  @PrimaryColumn({ type: "text" })
  id: string = newId("tev");

  @Index()
  @Column({ type: "text" })
  cameraId: string;

  @ManyToOne(() => CameraEntity)
  camera: CameraEntity;

  /** accident | congestion | count */
  @Column({ type: "text" })
  eventType: "accident" | "congestion" | "count";

  @Column({ type: "integer", default: 0 })
  vehicleCount: number = 0;

  /** { car, moto, bus, truck } */
  @Column({ type: "text", default: "{}" })
  vehicleTypes: string = "{}";

  /** low | medium | high */
  @Column({ type: "text", default: "low" })
  severity: "low" | "medium" | "high" = "low";

  @Column({ type: "integer", default: 0 })
  score: number = 0;

  @Column({ type: "text", nullable: true })
  lat: string | null = null;

  @Column({ type: "text", nullable: true })
  lng: string | null = null;

  @Index()
  @Column({ type: "datetime" })
  detectedAt: Date;

  @CreateDateColumn({ type: "datetime" })
  createdAt: Date;
}

@Entity("parking_locations")
export class ParkingLocationEntity {
  @PrimaryColumn({ type: "text" })
  id: string = newId("prk");

  @Index()
  @Column({ type: "text" })
  organizationId: string;

  @Column({ type: "text" })
  name: string;

  @Column({ type: "integer" })
  totalSpots: number;

  @Column({ type: "integer", default: 0 })
  availableSpots: number = 0;

  @Column({ type: "text", nullable: true })
  lat: string | null = null;

  @Column({ type: "text", nullable: true })
  lng: string | null = null;

  /** centavos por hora */
  @Column({ type: "integer" })
  pricePerHour: number;

  @CreateDateColumn({ type: "datetime" })
  createdAt: Date;
}

@Entity("parking_sensors")
export class SensorEntity {
  @PrimaryColumn({ type: "text" })
  id: string = newId("sen");

  @Index()
  @Column({ type: "text" })
  parkingLocationId: string;

  @Column({ type: "text" })
  spotNumber: string;

  @Index({ unique: true })
  @Column({ type: "text" })
  sensorId: string;

  /** empty | occupied | reserved */
  @Column({ type: "text", default: "empty" })
  status: "empty" | "occupied" | "reserved" = "empty";

  @Column({ type: "datetime", nullable: true })
  lastUpdate: Date | null = null;

  @CreateDateColumn({ type: "datetime" })
  createdAt: Date;
}

@Entity("parking_reservations")
export class ReservationEntity {
  @PrimaryColumn({ type: "text" })
  id: string = newId("res");

  @Index()
  @Column({ type: "text" })
  userId: string;

  @Index()
  @Column({ type: "text" })
  parkingLocationId: string;

  @Column({ type: "text" })
  spotNumber: string;

  @Index()
  @Column({ type: "datetime" })
  startTime: Date;

  @Column({ type: "datetime" })
  endTime: Date;

  /** active | completed | cancelled */
  @Column({ type: "text", default: "active" })
  status: "active" | "completed" | "cancelled" = "active";

  /** centavos */
  @Column({ type: "integer" })
  totalPrice: number;

  /** paid | pending | failed (gateway simulado) */
  @Column({ type: "text", default: "pending" })
  paymentStatus: "paid" | "pending" | "failed" = "pending";

  @CreateDateColumn({ type: "datetime" })
  createdAt: Date;
}

@Entity("vehicles")
export class VehicleEntity {
  @PrimaryColumn({ type: "text" })
  id: string = newId("veh");

  @Index()
  @Column({ type: "text" })
  organizationId: string;

  @Index({ unique: true })
  @Column({ type: "text" })
  licensePlate: string;

  @Column({ type: "text", default: "car" })
  vehicleType: "car" | "truck" | "motorcycle" | "van" = "car";

  @Column({ type: "text", default: "" })
  driverName: string = "";

  @Column({ type: "text", nullable: true })
  gpsDeviceId: string | null = null;

  /** active | maintenance | inactive */
  @Column({ type: "text", default: "active" })
  status: "active" | "maintenance" | "inactive" = "active";

  @CreateDateColumn({ type: "datetime" })
  createdAt: Date;
}

@Entity("delivery_routes")
export class RouteEntity {
  @PrimaryColumn({ type: "text" })
  id: string = newId("rte");

  @Index()
  @Column({ type: "text" })
  organizationId: string;

  @Index()
  @Column({ type: "text" })
  vehicleId: string;

  @ManyToOne(() => VehicleEntity)
  vehicle: VehicleEntity;

  @Column({ type: "text" })
  routeName: string;

  /** planned | active | completed */
  @Column({ type: "text", default: "planned" })
  status: "planned" | "active" | "completed" = "planned";

  @Column({ type: "integer", default: 0 })
  totalDistance: number = 0;

  @Column({ type: "integer", default: 0 })
  totalDuration: number = 0;

  /** centavos */
  @Column({ type: "integer", default: 0 })
  fuelCost: number = 0;

  @CreateDateColumn({ type: "datetime" })
  createdAt: Date;
}

@Entity("route_stops")
export class RouteStopEntity {
  @PrimaryColumn({ type: "text" })
  id: string = newId("stp");

  @Index()
  @Column({ type: "text" })
  routeId: string;

  @Column({ type: "integer" })
  stopOrder: number;

  @Column({ type: "text" })
  address: string;

  @Column({ type: "text", nullable: true })
  lat: string | null = null;

  @Column({ type: "text", nullable: true })
  lng: string | null = null;

  @Column({ type: "datetime", nullable: true })
  estimatedArrival: Date | null = null;

  @Column({ type: "datetime", nullable: true })
  actualArrival: Date | null = null;

  /** pending | done | skipped */
  @Column({ type: "text", default: "pending" })
  status: "pending" | "done" | "skipped" = "pending";
}

@Entity("vehicle_positions")
export class PositionEntity {
  @PrimaryColumn({ type: "text" })
  id: string = newId("pos");

  @Index()
  @Column({ type: "text" })
  vehicleId: string;

  @Column({ type: "text" })
  lat: string;

  @Column({ type: "text" })
  lng: string;

  @Column({ type: "integer", default: 0 })
  speed: number = 0;

  @Column({ type: "integer", default: 0 })
  heading: number = 0;

  @Index()
  @Column({ type: "datetime" })
  recordedAt: Date;
}

@Entity("toll_prices")
export class TollPriceEntity {
  @PrimaryColumn({ type: "text" })
  id: string = newId("toll");

  @Index()
  @Column({ type: "text" })
  organizationId: string;

  @Column({ type: "text" })
  plazaId: string;

  @Column({ type: "text" })
  name: string;

  @Column({ type: "text" })
  lat: string;

  @Column({ type: "text" })
  lng: string;

  @Column({ type: "text", default: "car" })
  vehicleCategory: string;

  @Column({ type: "integer" })
  priceCents: number;

  @Column({ type: "text", default: "BRL" })
  currency: string;

  @Column({ type: "datetime" })
  validFrom: Date;

  @Column({ type: "datetime", nullable: true })
  validUntil: Date | null;

  @Column({ type: "text" })
  source: string;

  @Column({ type: "text", nullable: true })
  license: string | null;

  @CreateDateColumn()
  createdAt: Date;
}
