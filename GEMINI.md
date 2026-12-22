# RotaBoa (repositório `rota-mestra`)

Contexto rápido do projeto para desenvolvimento e manutenção. O produto se
chama **RotaBoa**; `rota-mestra` é só o nome histórico do repositório.
Documentação completa em `README.md`; estado da profissionalização e
pendências em `MELHORIAS.md`. Node 22.12+/24 LTS (CI e Docker usam 24).

## Visão Geral
Aplicação web/PWA em **React 19 + Vite** para importar planilhas de entregas (`.csv`, `.xlsx`), geocodificar endereços em cascata gratuita (**Pinos manuais compartilhados → Cache local/Upstash 30d → Nominatim → HERE opcional → BrasilAPI CEP v2 → ViaCEP**) e otimizar rotas via proxy `/api/route` (**OSRM primário + mirror OpenStreetMap.de + cache 24h**).

## Arquitetura Principal
- `api/_upstash.js`: cliente REST compartilhado (aceita `UPSTASH_REDIS_REST_*` e `KV_REST_API_*`), rate limit por IP e allowlist opcional de origem.
- `api/geocode.js`: Serverless Function de geocodificação com cache de 30 dias, HERE opcional (`HERE_API_KEY`) e fallback de CEP.
- `api/route.js`: proxy serverless de roteirização (`route`, `table`, `trip`) com mirror gratuito e cache de 24h.
- `api/pins.js`: lookup (`MGET`) e salvamento compartilhado de correções manuais de pinos no mapa.
- `src/App.jsx`: orquestração principal, GPS, estado da rota, histórico e persistência local.
- `api/share.js`: compartilhamento temporário (7 dias) de rotas por código curto para abrir no celular.
- `src/components/app/`: `AppHeader.jsx`, `RouteStepGuide.jsx`, `PlannerPanel.jsx`, `ActiveDeliveryCard.jsx`, `FailureReasonModal.jsx`, `ColumnMapperModal.jsx`, `HistoryPanel.jsx`, `SettingsPanel.jsx`, `GoogleMapsAllPointsCard.jsx`, `GeocodeIssuesCard.jsx`.
- `src/utils/navigation.js`: URLs Google Maps/Waze, `buildPinKey` e motivos rápidos de falha.
- `src/utils/routeExport.js`: blocos encadeados do Google Maps (teto de 9 waypoints e 2.048 caracteres, suporte a agrupamento por parada) e exportação KML/GPX.
- `src/utils/fileParser.js`: leitura de CSV/Excel, `inspectFileColumns`, overrides manuais, detecção SPX/bairro e inferência de UF pelo CEP.
- `src/utils/geocoding.js`: geocodificação em lote, lookup/salvamento de pinos manuais compartilhados e cache incremental (`geocode_cache_v4`).
- `src/utils/optimizer.js`: TSP exato (Held-Karp), 2-opt, K-Means e chamadas via `/api/route` com fallback direto.
- `src/utils/cacheExport.js`: exportação `.xlsx` preservando colunas originais + `Latitude`, `Longitude`, `Valkey Cache Status` e `Motivo Falha`.

## Comandos
- `npm run dev` — desenvolvimento local (Vite + proxies `/api/geocode`, `/api/route`, `/api/pins`, `/api/share`)
- `npm run build` — build de produção (`dist/`)
- `npm start` — servidor de produção próprio (`prod-server.mjs`, porta 8787)
- `npm run lint` — ESLint
- `npm test` — suíte completa (`test:logic`, `test:stops`, `test:address`, `test:cleanup`, `test:spx`, `test:upgrades`, `test:improvements`, `test:pro`, `test:beta`, `test:maps`, `test:erase`, `test:server`, `test:roundtrip`)
- `npm run check` — lint + testes + build (o mesmo que o CI roda)

## Convenções
- Nunca commitar `.env` real, `*.tfstate` ou `*.tfvars` (já estão no `.gitignore`).
- Skills de agente em `.agent/skills/` são só as do stack real (JS/TS, React, frontend, API, segurança); regras próprias em `.agents/rules/` e checklist em `.agents/skills/deploy-checklist/`.
