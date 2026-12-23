// Barramento de eventos de disponibilidade do ParkSense: cada heartbeat de
// sensor (HTTP ou MQTT) publica aqui; consumidores (SSE, alertas, integrações)
// assinam em tempo real.
import { EventEmitter } from "node:events";

export interface SpotEvent {
  type: "spot";
  organizationId: string;
  parkingLocationId: string;
  parkingName: string;
  sensorId: string;
  spotNumber: string;
  status: "empty" | "occupied" | "reserved";
  availableSpots: number;
  at: string;
}

class AvailabilityBus {
  private emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(100);
  }

  publish(event: SpotEvent) {
    this.emitter.emit("spot", event);
  }

  subscribe(listener: (event: SpotEvent) => void): () => void {
    this.emitter.on("spot", listener);
    return () => this.emitter.off("spot", listener);
  }
}

export const bus = new AvailabilityBus();
