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
npm test            # 43 testes (shared 21, server e2e 18, web 4)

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

## Roadmap

**Fase 2 (componentes pesados reais)**
- Kafka/Flink para ingestão de stream e Redis para cache
- InfluxDB/TimescaleDB para séries temporais
- YOLO/ONNX para contagem real de veículos em vídeo RTSP
- MapLibre/Mapa 3D (Cesium) com tiles OSM, OSRM/Valhalla para rotas reais
- MQTT/The Things Network para sensores LoRaWAN reais

**Fase 3 (integrações e operação)**
- WebSocket para push em tempo real (posições, vagas, alertas)
- Alertas por e-mail/SMS, gateway de pagamento real (Mercado Pago/Stripe)
- Multi-tenant com convites e papéis, white-label
- Integrações com sistemas de delivery e lockers

## Estrutura

```
packages/shared      motor puro (sem I/O) — testado isoladamente
apps/server          API Express + TypeORM (sqlite/postgres por env)
apps/web             SPA React (Vite) — PDV de mobilidade: dashboard, tráfego, parking, frota
docker/              Dockerfiles (api, web)
```
