# UrbanFlow — API

Base: `http://localhost:4400`. Autenticação: `Authorization: Bearer <token>` em tudo exceto `POST /api/auth/*`.

Erros: `{"error": "<código>", "message": "<detalhe>"}` com status 400 (entrada inválida), 401 (sem token), 403, 404, 409 (conflito).

## Routing (Valhalla — `/api/routing`)

Motor de rotas self-hosted. Sem `VALHALLA_URL`, responde `503 {"error":"valhalla_unavailable"}` — nunca simula rota.

| Método e rota | Descrição |
|---|---|
| `POST /route` | Rota real: `{origin, destination, waypoints?, costing?, vehicleCategory?, perTrafficLightPenaltyS?}` → `distance_m`, `duration_s` (com penalidade por semáforo), `has_toll`, `toll_cost {value, currency, status: ok\|price_unavailable, source, priceUpdatedAt}`, `traffic_lights[{lat,lng,source:"OpenStreetMap",realtime:false}]`, `geometry{polyline,points}`, `instructions[]`, `data_sources[]`, `traffic{mode,realtime,estimated}` |
| `POST /matrix` | Matriz tempo-distância real: `{sources[], targets[], costing?}` → `seconds[][]`, `meters[][]` |
| `POST /map-matching` | Trace GPS → malha: `{shape[{lat,lng}], costing?, vehicleId?}` → distância, duração, `confidence`, geometria, semáforos/pedágio; grava posição final do veículo no FleetOptimize |
| `GET /tolls` / `POST /tolls` / `DELETE /tolls/:id` | Camada própria de preços: `{plazaId, name, lat, lng, vehicleCategory, priceCents, currency, validFrom, validUntil?, source, license?}` |

O custo de pedágio é estimado **somente** com preço válido (categoria + janela) a até 300 m do trecho com `has_toll`; sem preço, `value: null` e `status: "price_unavailable"`.

## Auth

### POST /api/auth/register
```json
{ "organizationName": "Prefeitura Demo", "name": "Admin", "email": "a@b.c", "password": "min8chars" }
```
→ `201 { token, user, organization }`. Cria organização + usuário admin.

### POST /api/auth/login
```json
{ "email": "admin@urbanflow.local", "password": "urbanflow" }
```
→ `200 { token, user: { id, name, email, role }, organization }`

## Tráfego (`/api/traffic`)

| Rota | Descrição |
|---|---|
| `GET /cameras` | Lista câmeras |
| `POST /cameras` | `{ name, rtspUrl (deve começar com rtsp://), lat?, lng? }` → 201 |
| `POST /ingest` | Evento detectado por IA: `{ cameraId, eventType: "count"\|"congestion"\|"accident", vehicleCount?, vehicleTypes?, occupancy?, speedRatio? }`. Em `congestion`, o servidor calcula `score`/`severity` via `congestionScore(occupancy, speedRatio)`; `accident` entra como severity `high` |
| `GET /events?severity=high` | Histórico, filtro opcional por severidade |
| `GET /predict` | Tendência por câmera (extrapolação linear dos últimos volumes) |

## Estacionamento (`/api/parking`)

| Rota | Descrição |
|---|---|
| `GET /locations` | Locais com `availableSpots` atualizado |
| `GET /nearby?lat=&lng=&freeOnly=1` | Locais ordenados pela distância real (haversine) do ponto informado; `freeOnly=1` devolve só os com vaga livre — para o fluxo "achar vaga" |
| `POST /locations` | `{ name, totalSpots, lat?, lng?, pricePerHourCents }` |
| `GET /locations/:id/sensors` | Vagas do local (`empty`/`occupied`/`reserved`) |
| `GET /locations/:id/availability` | Snapshot de disponibilidade: contadores + estado de cada vaga com `lastUpdate` — para apps e mapas de terceiros |
| `GET /stream?token=JWT&locationId=` | **SSE**: eventos `spot` em tempo real a cada heartbeat (ocupou/liberou), filtrados por organização e local. Autenticação via `?token=` (EventSource não manda header) |
| `POST /locations/:id/sensors` | Cadastra sensor `{ spotNumber, sensorId }` |
| `POST /sensors/ingest` | Heartbeat do sensor: `{ sensorId, status: "empty"\|"occupied" }` — atualiza contagem do local |
| `POST /reservations` | `{ parkingLocationId, spotNumber, startTime, endTime }`. Valida conflito de intervalo (409 `spot_conflict`), marca a vaga `reserved`, calcula preço (mínimo 15 min, horas cheias) e simula pagamento |
| `POST /reservations/:id/cancel` | Cancela e libera a vaga |
| `GET /reservations` | Histórico do usuário |

## Frota (`/api/fleet`)

| Rota | Descrição |
|---|---|
| `GET /vehicles` | Lista |
| `POST /vehicles` | `{ licensePlate (Mercosul ou antigo), vehicleType?, driverName? }` → 400 se placa inválida |
| `POST /routes/optimize` | `{ vehicleId, routeName, depot: {lat,lng}, stops: [{id,lat,lng,address}], congestionFactor? }`. Roteiriza (nearest neighbor + 2-opt), persiste paradas ordenadas com ETA, `totalDistance` (m), `totalDuration` (min) e `fuelCost` (centavos; 9 km/L, R$ 6/L) |
| `GET /routes` | Rotas com paradas |
| `POST /positions` | Ingestão GPS: `{ vehicleId, lat, lng, speed?, heading? }` |
| `GET /positions` | Última posição + trilha (até 20 pontos) por veículo |
| `GET /efficiency` | Por veículo: rotas, distância, litros e custo de combustível |

## Dashboard

`GET /api/dashboard` → KPIs consolidados:

```json
{
  "traffic": { "cameras": {...}, "events24h": 0, "accidents": 0, "congestionHigh": 0,
               "vehicleCounts": { "car": 0, "moto": 0, "bus": 0, "truck": 0, "total": 0 },
               "congestionTimeline": [{ "hour": "14", "score": 62, "events": 3 }] },
  "parking": { "locations": 1, "totalSpots": 20, "availableSpots": 16, "occupancyPct": 20, "activeReservations": 0 },
  "fleet": { "vehicles": 3, "activeVehicles": 3, "routes": 0, "activeRoutes": 0, "totalDistanceMeters": 0, "fuelCost": 0 }
}
```

Dinheiro é sempre **inteiro em centavos**. Timestamps em ISO-8601 UTC.
