# RotaBoa (RotaMestra)

Contexto rápido do projeto para desenvolvimento e manutenção:

## Visão Geral
Aplicação web/PWA em **React 19 + Vite** para importar planilhas de entregas (`.csv`, `.xlsx`, `.xls`), geocodificar endereços via **Nominatim** e otimizar rotas via **OSRM**. Hospedada na **Vercel** (frontend estático + Serverless Function `api/geocode.js` com Edge Cache).

## Arquitetura Principal
- `src/App.jsx`: fluxo principal, estado da rota, modo operação, histórico e persistência local.
- `src/utils/fileParser.js`: leitura de CSV/Excel, detecção flexível de colunas e sanitização de endereços brasileiros.
- `src/utils/geocoding.js`: geocodificação em lote com cache em `localStorage` (`geocode_cache_v3`), respeito ao rate limit e chamada para `/api/geocode`.
- `src/utils/optimizer.js`: algoritmo de otimização (OSRM Table/Trip/Route + 2-opt/K-Means + restrições de prioridade/janela) com timeout e cache em memória.
- `src/utils/stopGrouping.js`: agrupamento de pacotes por parada física.
- `src/utils/routeCleanup.js`: remoção de duplicidades e outliers geográficos.
- `src/components/MapView.jsx`: mapa Leaflet com pins arrastáveis para ajuste manual de coordenadas.
- `src/components/RouteDetails.jsx`: lista operacional, exportação CSV, Google Maps, Waze e compartilhamento via WhatsApp.
- `api/geocode.js`: Serverless Function da Vercel com Edge Cache (`s-maxage=86400`) e suporte opcional a Upstash Redis.
- `vercel.json`: headers de cache para `/sw.js` e `/assets/*`, além de rewrite SPA.
- `public/sw.js`: Service Worker PWA (network-first para navegação, sem cachear `/api/`).

## Comandos
- `npm run dev` — desenvolvimento local (Vite + proxy `/api/geocode`)
- `npm run build` — build de produção (`dist/`)
- `npm run lint` — ESLint
- `npm run test:logic` — testes do otimizador
- `npm run test:stops` — testes de agrupamento de paradas
- `npm run test:address` — testes de sanitização de endereços
- `npm run test:spx` — testes de parsing Shopee (SPX) e deduplicação por tracking
