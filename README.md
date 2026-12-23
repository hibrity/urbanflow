# UrbanFlow

Plataforma unificada de **mobilidade urbana inteligente** para prefeituras, shoppings e operadores de delivery. Três módulos em um só lugar:

| Módulo | O que faz |
|---|---|
| **TrafficVision AI** | Cadastro de câmeras (RTSP), ingestão de eventos de tráfego, score de congestionamento (0–100), detecção de acidentes, classificação de veículos e timeline por hora |
| **ParkSense** | Estacionamentos com sensores IoT (LoRaWAN), mapa de vagas em tempo real, reservas com antecipação/conflito de intervalo, preço com mínimo de 15 min e teto diário, pagamento simulado |
| **FleetOptimize** | Frota, roteirização VRP (nearest neighbor + 2-opt) com fator de congestionamento, custo de combustível, tracking GPS com trilha e relatório de eficiência por veículo |

Inclui **dashboard gerencial** com KPIs dos três módulos e gráficos (Recharts).

## Stack

- **Frontend**: React + TypeScript + TailwindCSS + Recharts + Zustand (Vite)
- **Backend**: Node.js + Express + TypeScript, JWT (HS256) + scrypt
- **Banco**: PostgreSQL em produção (`URBANFLOW_DB_TYPE=postgres`), **SQLite** para desenvolvimento/testes sem infraestrutura (better-sqlite3)
- **Shared**: pacote `@urbanflow/shared` com o motor puro (haversine, VRP, preço de estacionamento, score de congestionamento, validação de placa Mercosul)

## Rodando localmente (sem Docker)

```bash
npm install
npm test            # 46 testes (shared 21, server 21, web 4)

# API em http://localhost:4400 (SQLite, seed automático)
npm run dev:server

# Web em http://localhost:5176 (proxy /api → 4400)
npm run dev:web
```

Login do seed: **admin@urbanflow.local** / **urbanflow** (organização "Prefeitura Demo" com 3 câmeras, 1 estacionamento com 20 vagas sensorizadas e 3 veículos).

### PostgreSQL

```bash
URBANFLOW_DB_TYPE=postgres \
URBANFLOW_DB_HOST=localhost URBANFLOW_DB_PORT=5432 \
URBANFLOW_DB_USER=urbanflow URBANFLOW_DB_PASSWORD=secret URBANFLOW_DB_NAME=urbanflow \
npm run dev:server
```

## Docker

```bash
cp .env.example .env   # ajuste senhas
docker compose up --build
```

Sobe `db` (postgres:16-alpine), `api` (:4400) e `web` (:8080, nginx servindo o build).

## Demo (GitHub Pages)

Build estático com dados simulados em `localStorage` (sem API):

```bash
cd apps/web
VITE_DEMO=1 ../../node_modules/.bin/vite build --base=/UrbanFlow/ --outDir dist-demo
```

No modo demo qualquer e-mail/senha entra, e cada aba tem botões de simulação (ingestão de eventos, reserva de vaga, otimização de rota).

## API

Documentação completa em [docs/API.md](docs/API.md). Resumo:

```
POST /api/auth/register        POST /api/auth/login
GET/POST /api/traffic/cameras  POST /api/traffic/ingest  GET /api/traffic/events  GET /api/traffic/predict
GET/POST /api/parking/locations  GET /api/parking/locations/:id/sensors
POST /api/parking/reservations  POST /api/parking/reservations/:id/cancel  GET /api/parking/reservations
GET/POST /api/fleet/vehicles   POST /api/fleet/routes/optimize  GET /api/fleet/routes
POST /api/fleet/positions      GET /api/fleet/positions  GET /api/fleet/efficiency
GET /api/dashboard
```

Todas as rotas (exceto login/register) exigem `Authorization: Bearer <jwt>`.

## Serviços reais de IA, IoT e roteirização

### Visão computacional (`apps/vision`) — contagem de veículos de verdade

Worker que conecta no **stream MJPEG das câmeras**, decodifica os frames (jpeg-js), aplica **subtração de fundo adaptativa**, rastreia blobs, cruza a linha de contagem, classifica (moto/carro/caminhão/ônibus por área) e detecta **veículo parado (provável acidente)** — tudo processado de verdade, pixel a pixel. Reporta para `POST /api/traffic/ingest`.

```bash
# Câmera IP: RTSP → MJPEG com ffmpeg, depois o worker consome o MJPEG
ffmpeg -rtsp_transport tcp -i rtsp://camera/ -q:v 5 -f mjpeg http://localhost:8090/cam1
URBANFLOW_API_URL=http://localhost:4400 \
URBANFLOW_EMAIL=admin@urbanflow.local URBANFLOW_PASSWORD=urbanflow \
VISION_CAMERAS="camId1=http://localhost:8090/cam1" npm run dev -w apps/vision
```

O pipeline é plugável: na Fase 2 o detector de subtração de fundo pode ser trocado por **YOLO/ONNX** (`onnxruntime-node`) mantendo ingest, API e UI intactos.

### MQTT de verdade — sensores IoT

O servidor embute um **broker MQTT (aedes)** em `URBANFLOW_MQTT_PORT` (1883 no Docker). Gateways LoRaWAN (The Things Network/ChirpStack) publicam:

```bash
mosquitto_pub -h localhost -t urbanflow/parking/heartbeat \
  -d -m '{"sensorId":"lora-003","status":"occupied"}'
```

O servidor aplica a mesma lógica do `POST /api/parking/ingest` (vaga + recontagem do local) e **publica o evento no barramento de disponibilidade**, que alimenta:

- `GET /api/parking/locations/:id/availability` — snapshot por vaga para apps e mapas de terceiros
- `GET /api/parking/stream?token=JWT&locationId=` — **SSE** em tempo real (ocupou/liberou); a UI mostra 🔔 "Vaga liberada!" na hora
- `GET /api/parking/nearby?lat=&lng=&freeOnly=1` — busca de vaga por proximidade só com locais que têm vaga livre

### Rotas por ruas reais (Valhalla e OSRM)

**Valhalla self-hosted** é o motor principal: rotas reais, matriz tempo-distância, map matching de traces GPS, pedágios (`has_toll`) e semáforos (`traffic_signal`) extraídos do OpenStreetMap pelos tiles do Mjolnir.

```bash
# 1) tiles (extract menor que o planeta — ex.: Sudeste BR)
docker run --rm -v ./data/valhalla:/custom_files \
  -e tile_urls="https://download.geofabrik.de/south-america/brazil/sudeste-latest.osm.pbf" \
  -e build_tar=false ghcr.io/valhalla/valhalla /bin/bash /data/valhalla/run_docker.sh build_tiles
# 2) serviço
docker compose --profile routing up valhalla
# 3) ligue no backend
export VALHALLA_URL=http://localhost:8002
export VALHALLA_TRAFFIC=historical   # none | historical | live (live exige tiles de tráfego)
```

Endpoints (`/api/routing/*`):
- `POST /route` — origem/destino/waypoints, `costing` (auto, truck, bicycle…), `perTrafficLightPenaltyS`; resposta inclui `distance_m`, `duration_s`, `has_toll`, `toll_cost {value, currency, status}`, `traffic_lights[{lat,lng,source,realtime:false}]`, `geometry`, `instructions`, `data_sources`
- `POST /matrix` — matriz tempo-distância (segundos/metros) entre fontes e alvos
- `POST /map-matching` — ajusta trace GPS à malha (trace_route + trace_attributes), com confiança; opcionalmente grava a posição final no FleetOptimize
- `GET/POST/DELETE /tolls` — camada própria de preços de pedágio (praça, lat/lng, categoria do veículo, preço, moeda, validade, fonte e licença)

Pedágios: a existência vem do Valhalla (`has_toll`); o **custo monetário só é calculado quando há preço compatível na camada própria** (praça a até 300 m, categoria e validade) — sem preço, `toll_cost.status = "price_unavailable"` e `value: null`. Nada é inventado.

Semáforos: lat/lng e fonte ("OpenStreetMap"), `realtime: false` até existir integração com controladores/V2X/SPaT (a interface já aceita o adaptador futuro). Penalidade de tempo por passagem é configurável (`perTrafficLightPenaltyS`).

Tráfego: `VALHALLA_TRAFFIC=historical` usa freeflow/constrained/predicted dos tiles; `live` exige tiles de tráfego customizados. Sem isso, os tempos são marcados `estimated: true` — nunca como tempo real.

O FleetOptimize usa o Valhalla como engine de otimização quando `VALHALLA_URL` está ativo: matriz real de tempos → nearest neighbor + 2-opt local. Sem Valhalla/OSRM, o fallback haversine é honesto sobre o que é.

### Rotas por ruas reais (OSRM)

Com `OSRM_URL` configurado, `POST /api/fleet/routes/optimize` usa o serviço `/trip` do **OSRM** (ordem otimizada, distância e duração da malha viária real). Sem OSRM — ou se ele cair — cai automaticamente para o haversine + 2-opt local. O `docker-compose.yml` traz um perfil `routing` pronto (veja comentário para preparar o extract do OpenStreetMap).

## Roadmap

**Fase 2 (componentes pesados reais)**
- Kafka/Flink para ingestão de stream e Redis para cache
- InfluxDB/TimescaleDB para séries temporais
- YOLO/ONNX no lugar da subtração de fundo (ingest já plugável)
- MapLibre 3D/Cesium, tiles vetoriais próprios
- Gateway LoRaWAN real (The Things Network) → MQTT já pronto

**Fase 3 (integrações e operação)**
- WebSocket para push em tempo real (posições, vagas, alertas)
- Alertas por e-mail/SMS, gateway de pagamento real (Mercado Pago/Stripe)
- Multi-tenant com convites e papéis, white-label
- Integrações com sistemas de delivery e lockers

## Estrutura

```
packages/shared      motor puro (sem I/O) — testado isoladamente
apps/server          API Express + TypeORM (sqlite/postgres por env) + broker MQTT embutido
apps/web             SPA React (Vite) — dashboard, tráfego, parking, frota (mapas MapLibre)
apps/vision          worker de visão computacional (MJPEG → contagem de veículos real)
docker/              Dockerfiles (api, web)
```
