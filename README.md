# RotaBoa

Otimizador de rotas de entrega para entregadores autônomos e pequenas equipes
(ex.: Shopee, Mercado Livre e entregas próprias). Você importa a planilha do
dia, o RotaBoa localiza os endereços, monta a melhor ordem de paradas e
acompanha a execução no celular — sem precisar de conta para usar o básico.

> **Beta gratuito:** nesta fase todos os recursos estão liberados para todo
> mundo, sem cartão e sem cadastro. É a estratégia de adoção: primeiro muita
> gente usando e indicando, cobrança só depois (ver "Beta gratuito" abaixo).

> **Nome do repositório × nome do produto:** o repositório se chama
> `rota-mestra` (nome original do projeto); o aplicativo, como aparece para o
> usuário, se chama **RotaBoa**. São o mesmo projeto — a diferença é só
> histórica e não indica dois produtos.

## Para quem é

- Entregador que recebe a lista do dia em planilha (`.csv` ou `.xlsx`)
  ou colada como texto e quer a ordem de entrega otimizada em minutos.
- Pequena equipe que compartilha correções de pinos de endereço entre si
  usando um código de equipe.
- Quem planeja no computador e executa no celular: a rota pode ser
  compartilhada por código curto/link temporário.

## Funcionalidades

- **Importação flexível:** CSV/XLSX com detecção automática de colunas e de
  formato (Shopee/SPX e Mercado Livre pelos cabeçalhos), modelo de planilha
  para baixar, rota de exemplo em 1 toque (dados fictícios, funciona offline)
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
- **Fluxo em poucas etapas:** enviar a planilha ou colar os endereços já
  monta a rota (a tela de conferência só aparece se você cancelar ou se algo
  der errado, e o erro se resolve na mesma tela). No celular, a rota pronta
  abre direto no mapa.
- **Todos os pontos no Google Maps:** o Google aceita no máximo 10 paradas
  por link (9 no meio + a última), então rota grande abre em partes
  encadeadas na ordem (paradas 1–10, 11–20, ...), com botão para copiar os
  links. Para ver todos os pontos de uma vez, baixe o arquivo **KML**
  (Google My Maps) ou **GPX** — gerado no aparelho, só com ordem e endereço,
  sem telefone de cliente.
- **Modo motorista:** próxima parada em destaque, marcar entregue/falhou com
  motivo rápido, GPS ao vivo, tela acesa (Wake Lock) e abertura da navegação
  no Google Maps ou Waze.
- **Pinos por equipe:** ao corrigir um pino no mapa, a correção pode ser
  salva e reaproveitada por quem usa o mesmo código de equipe.
- **Compartilhar rota:** código curto/link temporário (7 dias) para abrir a
  rota planejada em outro aparelho.
- **Histórico e persistência local:** rotas e configurações ficam no
  navegador (localStorage/IndexedDB); exportação da rota em `.xlsx`
  preservando as colunas originais.
- **Voltar todo dia:** continuar a última rota, resumo do dia/semana com os
  seus dados reais, endereços frequentes, ponto de partida salvo e lembrete
  diário opcional.
- **Indicar é fácil:** compartilhar o app ou a rota por WhatsApp/Telegram
  com mensagem pronta (sempre acionado por você, sem spam automático).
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
| `FREE_BETA` / `VITE_FREE_BETA` | Beta gratuito (padrão: ligado). Desliga só com `false` nos dois lados — ver seção abaixo |
| `PLAN_PRO_TOKENS` | Tokens Pro (só valem com o beta desligado) |
| `VITE_FEEDBACK_URL` | Canal de feedback opcional; sem ele, o botão não aparece |
| `VITE_ANALYTICS_URL` | Métricas anônimas opcionais (`{event, at}`, sem identificador); libere a origem no `connect-src` da CSP ao configurar |
| `VITE_DEFAULT_CITY_HINT` | Dica de cidade padrão no frontend (ex.: `Bauru, SP, Brasil`) |
| `VITE_GEOCODE_API_URL`, `VITE_ROUTE_API_URL`, `VITE_PINS_API_URL`, `VITE_SHARE_API_URL`, `VITE_USE_ROUTE_PROXY` | Apontar o frontend para APIs em outro domínio (avançado) |

## Beta gratuito (estratégia atual)

O RotaBoa está em **beta gratuito**: todos os recursos liberados, sem cartão.
No código isso é uma chave só, ligada por padrão dos dois lados:

- Frontend: `VITE_FREE_BETA` (desliga só com `false`, exige novo build).
- Servidor: `FREE_BETA` (desliga só com `false`).

Com o beta ligado, os limites Free×Pro da API não bloqueiam ninguém (tetos de
segurança — taxa, tamanho, máximos absolutos — continuam valendo, porque
protegem os serviços públicos de mapa). Para encerrar o beta e ligar a
cobrança depois: 1) `FREE_BETA=false` no servidor; 2) `VITE_FREE_BETA=false`
no build; 3) configurar `PLAN_PRO_TOKENS` e o checkout externo. Preço final
ainda não foi definido.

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
- Arquivos `.xls` antigos (formato binário) não são mais lidos: salve como
  `.xlsx` ou `.csv` no Excel. A biblioteca vulnerável que lia `.xls` foi
  removida e trocada por alternativas mantidas.

## Licença

Ainda não definida pelo autor. Até lá, considere o código como uso interno
do projeto — não reutilize nem redistribua sem autorização.
