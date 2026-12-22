import type { DataSource } from "typeorm";
import { hashPassword } from "./lib/crypto";
import { CameraEntity, OrganizationEntity, ParkingLocationEntity, SensorEntity, UserEntity, VehicleEntity } from "./entities";

/** Org demo + admin + câmeras/estacionamentos/veículos de exemplo, idempotente. */
export async function seed(ds: DataSource) {
  const orgs = ds.getRepository(OrganizationEntity);
  let org = (await orgs.find({ order: { createdAt: "ASC" }, take: 1 }))[0];
  if (!org) {
    org = await orgs.save(orgs.create({ name: "Prefeitura Demo", type: "city" }));
  }

  const users = ds.getRepository(UserEntity);
  if ((await users.count()) === 0) {
    await users.save(
      users.create({
        email: process.env.URBANFLOW_ADMIN_EMAIL ?? "admin@urbanflow.local",
        name: "Admin",
        passwordHash: hashPassword(process.env.URBANFLOW_ADMIN_PASSWORD ?? "urbanflow"),
        role: "admin",
        organizationId: org.id,
      })
    );
  }

  const cameras = ds.getRepository(CameraEntity);
  if ((await cameras.count({ where: { organizationId: org.id } })) === 0) {
    const demo = [
      { name: "Av. Paulista × Rua Augusta", rtspUrl: "rtsp://demo:8554/paulista", lat: "-23.5613", lng: "-46.6565" },
      { name: "Marginal Pinheiros", rtspUrl: "rtsp://demo:8554/pinheiros", lat: "-23.6060", lng: "-46.6960" },
      { name: "Centro × Minhocão", rtspUrl: "rtsp://demo:8554/minhocao", lat: "-23.5568", lng: "-46.6631" },
    ];
    for (const c of demo) {
      await cameras.save(cameras.create({ organizationId: org.id, ...c }));
    }
  }

  const parkings = ds.getRepository(ParkingLocationEntity);
  if ((await parkings.count({ where: { organizationId: org.id } })) === 0) {
    const loc = await parkings.save(
      parkings.create({
        organizationId: org.id,
        name: "Estacionamento Central",
        totalSpots: 20,
        pricePerHour: 1000,
        lat: "-23.5629",
        lng: "-46.6544",
      })
    );
    const sensors = ds.getRepository(SensorEntity);
    for (let i = 0; i < 20; i += 1) {
      await sensors.save(
        sensors.create({
          parkingLocationId: loc.id,
          spotNumber: `V${String(i + 1).padStart(3, "0")}`,
          sensorId: `lora-${loc.id.slice(4, 8)}-${i + 1}`,
          status: i < 4 ? "occupied" : "empty",
        })
      );
    }
    loc.availableSpots = 16;
    await parkings.save(loc);
  }

  const vehicles = ds.getRepository(VehicleEntity);
  if ((await vehicles.count({ where: { organizationId: org.id } })) === 0) {
    const demo = [
      { licensePlate: "ABC1D23", vehicleType: "van" as const, driverName: "Carlos Silva", gpsDeviceId: "gps-001" },
      { licensePlate: "DEF4G56", vehicleType: "car" as const, driverName: "Ana Souza", gpsDeviceId: "gps-002" },
      { licensePlate: "GHI7J89", vehicleType: "truck" as const, driverName: "Bruno Lima", gpsDeviceId: "gps-003" },
    ];
    for (const v of demo) {
      await vehicles.save(vehicles.create({ organizationId: org.id, ...v }));
    }
  }
}
