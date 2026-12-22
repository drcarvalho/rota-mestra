# RotaBoa

Otimizador de rotas de entrega para entregadores autônomos e pequenas equipes
(ex.: Shopee, Mercado Livre e entregas próprias). Você importa a planilha do
dia, o RotaBoa localiza os endereços, monta a melhor ordem de paradas e
acompanha a execução no celular — sem precisar de conta para usar o básico.

> **Nome do repositório × nome do produto:** o repositório se chama
> `rota-mestra` (nome original do projeto); o aplicativo, como aparece para o
> usuário, se chama **RotaBoa**. São o mesmo projeto — a diferença é só
> histórica e não indica dois produtos.

## Para quem é

- Entregador que recebe a lista do dia em planilha (`.csv`, `.xlsx`, `.xls`)
  ou colada como texto e quer a ordem de entrega otimizada em minutos.
- Pequena equipe que compartilha correções de pinos de endereço entre si
  usando um código de equipe.
- Quem planeja no computador e executa no celular: a rota pode ser
  compartilhada por código curto/link temporário.

## Funcionalidades

- **Importação flexível:** CSV/XLSX/XLS com detecção automática de colunas
  (sinônimos em português), mapeamento manual quando necessário, suporte a
  formatos de plataforma (incl. SPX), colar lista de endereços e coordenadas
  prontas (`lat`/`lon`) sem geocodificar.
- **Geocodificação em cascata:** pinos manuais compartilhados da equipe →
  cache (local e, se configurado, Upstash Redis) → Nominatim/OpenStreetMap →
  HERE (opcional, com chave) → BrasilAPI/ViaCEP por CEP.
- **Otimização de rota:** distância ou tempo, ida e volta ou só ida,
  prioridades e janelas de entrega; algoritmo exato (Held-Karp) para rotas
  pequenas e heurísticas (2-opt, K-Means) para rotas grandes, com custo
  viário real via OSRM.
- **Mapa interativo (Leaflet):** paradas numeradas, pinos arrastáveis para
  corrigir endereços, agrupamento de pacotes por parada e limpeza de
  duplicidades/outliers.
- **Modo motorista:** próxima parada em destaque, marcar entregue/falhou com
  motivo rápido, GPS ao vivo, tela acesa (Wake Lock) e abertura da navegação
  no Google Maps ou Waze (em blocos de até 9 pontos).
- **Pinos por equipe:** ao corrigir um pino no mapa, a correção pode ser
  salva e reaproveitada por quem usa o mesmo código de equipe.
- **Compartilhar rota:** código curto/link temporário (7 dias) para abrir a
  rota planejada em outro aparelho.
- **Histórico e persistência local:** rotas e configurações ficam no
  navegador (localStorage/IndexedDB); exportação da rota em `.xlsx`
  preservando as colunas originais.
- **PWA instalável** (Android, iPhone/iPad e desktop) com **offline
  parcial**: a interface e os dados já carregados funcionam sem internet;
  geocodificar e otimizar exigem conexão.

## Como rodar (desenvolvimento)

Requisitos: **Node.js 22.12+ ou 24 LTS** (o CI e o Docker usam Node 24) e npm.

```bash
npm ci          # instala exatamente as versões do package-lock.json
npm run dev     # Vite + APIs locais simuladas em /api/*
```

Abra a URL exibida pelo Vite (normalmente `http://localhost:5173`). Em
desenvolvimento, `/api/geocode`, `/api/route`, `/api/pins` e `/api/share` são
servidos pelo próprio Vite com cache em memória — nenhuma credencial é
necessária para testar o fluxo completo.

## Scripts

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Desenvolvimento (Vite + APIs locais) |
| `npm run build` | Build de produção em `dist/` |
| `npm run preview` | Pré-visualiza a build |
| `npm start` | Servidor de produção próprio (`prod-server.mjs`, porta 8787) |
| `npm run lint` | ESLint |
| `npm test` | Suíte completa de testes de lógica (arquivos `test-*.cjs`) |
| `npm run check` | Lint + testes + build (o mesmo que o CI roda) |
| `npm run test:e2e` | Smoke test Playwright — requer instalar o Playwright antes (ver `MELHORIAS.md`) |

## Variáveis de ambiente

Nenhuma é obrigatória para rodar localmente. Em produção, copie
`.env.example` e preencha apenas o que for usar. **Nunca commite um `.env`
com valores reais** (ele já está no `.gitignore`).

| Variável | Uso |
| --- | --- |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` (ou `KV_REST_API_URL` / `KV_REST_API_TOKEN`) | Cache compartilhado de geocodificação, rotas, pinos e compartilhamentos na Vercel. Sem isso, cada instância usa só memória local |
| `HERE_API_KEY` | Fallback opcional de geocodificação (HERE Platform) |
| `ALLOWED_ORIGINS` | Restringe quais origens podem chamar as APIs (separadas por vírgula) |
| `PINS_WRITE_TOKEN` | Token opcional para exigir autorização ao gravar pinos |
| `GEOCODE_USER_AGENT`, `*_CACHE_TTL_SECONDS`, `*_RATE_LIMIT_PER_MIN` | Ajustes finos de cache e limite de taxa das APIs (valores em `.env.example`) |
| `OSRM_BASE_URL` / `OSRM_FALLBACK_URL` | Apontar para um OSRM próprio/comercial em vez do público |
| `REDIS_URL`, `PORT`, `HOST` | Apenas no servidor próprio/Docker (`prod-server.mjs`) |
| `VITE_DEFAULT_CITY_HINT` | Dica de cidade padrão no frontend (ex.: `Bauru, SP, Brasil`) |
| `VITE_GEOCODE_API_URL`, `VITE_ROUTE_API_URL`, `VITE_PINS_API_URL`, `VITE_SHARE_API_URL`, `VITE_USE_ROUTE_PROXY` | Apontar o frontend para APIs em outro domínio (avançado) |

## Arquitetura

```text
src/                    Frontend React 19 + Vite (PWA)
  components/           UI, mapa Leaflet (pinos arrastáveis) e painéis
  hooks/                Estado da rota, persistência, GPS, PWA, Wake Lock
  utils/                Parser de planilhas, geocodificação, otimizador
                        (worker), agrupamento de paradas, compartilhamento
api/                    Funções serverless (Vercel) — também reusadas
                        pelo Vite em dev e pelo servidor próprio
  geocode.js            Geocodificação com cache e fallbacks
  route.js              Proxy OSRM (route/table/trip) com cache
  pins.js               Pinos manuais compartilhados por equipe
  share.js              Compartilhamento temporário de rota (7 dias)
  _handlers.js          Lógica compartilhada das APIs
  _upstash.js           Cliente Upstash, rate limit e allowlist de origem
prod-server.mjs         Servidor Node de produção (Docker/VPS): serve
                        dist/ + as mesmas APIs, com Redis opcional
server/                 Servidor de geocodificação avulso (legado/dev)
INFRA/                  Terraform (Proxmox) da VM própria — revisar antes
                        de aplicar; nada aqui é aplicado automaticamente
public/                 Manifest PWA, service worker e ícones
```

O frontend não fala direto com Nominatim/OSRM no fluxo normal: ele chama as
APIs próprias (`/api/*`), que aplicam cache, limite de taxa e fallbacks. Isso
protege os serviços públicos e deixa a troca por provedores comerciais
concentrada no servidor.

## Deploy

**Vercel (recomendado):** importe o repositório, framework Vite, e configure
as variáveis de ambiente desejadas (Upstash opcional, mas recomendado para
cache/pinos/compartilhamento funcionarem entre instâncias). O `vercel.json`
já traz cabeçalhos de segurança, CSP e cache de assets.

**Docker / servidor próprio:**

```bash
docker compose up -d --build   # app na porta 80 + Redis interno
# ou, sem Docker:
npm ci && npm run build && npm start   # http://localhost:8787
```

O container roda como usuário não-root, tem healthcheck em `/health` e o
Redis não é exposto no host.

## Limitações honestas

- **Nominatim e OSRM públicos têm política de uso justo** (ex.: no máximo
  1 requisição/segundo no Nominatim, sem uso pesado/comercial em massa e sem
  garantia de disponibilidade). Para vender o produto ou atender muitos
  usuários, contrate um provedor comercial de geocodificação/roteamento ou
  hospede os seus — as variáveis `HERE_API_KEY` e `OSRM_BASE_URL` já preparam
  esse caminho. O cache reduz muito o volume, mas não muda a política.
- **Offline é parcial:** sem internet não há geocodificação nem otimização
  nova; rota já montada e marcações locais continuam funcionando.
- **Dados e LGPD:** endereços de entrega são dados pessoais. Por padrão eles
  ficam no navegador do usuário; pinos compartilhados e rotas compartilhadas
  são gravados no cache do servidor (Upstash/Redis) pelo tempo configurado.
  O código de equipe e o código de compartilhamento funcionam como "quem tem
  o código, acessa" — não são login. Antes de operar comercialmente, defina
  política de privacidade, retenção e base legal (ver checklist em
  `MELHORIAS.md`).
- **Precisão:** geocodificação gratuita pode errar número/bairro; o app
  permite corrigir o pino arrastando no mapa e reaproveitar a correção.
- A dependência `xlsx` (SheetJS) do npm está congelada em uma versão com
  vulnerabilidades conhecidas; a correção exige migrar a fonte do pacote —
  detalhes e decisão pendente em `MELHORIAS.md`.

## Licença

Ainda não definida pelo autor. Até lá, considere o código como uso interno
do projeto — não reutilize nem redistribua sem autorização.
