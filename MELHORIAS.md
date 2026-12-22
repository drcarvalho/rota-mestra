# Melhorias — rodada de profissionalização

Registro do que foi feito nesta rodada para deixar o RotaBoa (repositório
`rota-mestra`) profissional e vendável, como validar e o que ainda depende de
decisão do Daniel antes de produção/venda.

## O que esta rodada fez

### Frente C — profissionalização, docs e CI

- **Limpeza de skills de agente:** removidas 35 skills (55 arquivos) de
  `.agent/skills/` de tecnologias que o projeto não usa (C#/.NET, Go, Rust,
  Java, PHP, Ruby, Flutter, React Native, iOS, mobile nativo, Django,
  FastAPI, Python em geral, Next.js, Kubernetes, Temporal etc.).
  Critério: manter só o que serve ao stack real — JavaScript/TypeScript,
  React, frontend/PWA, APIs Node e segurança. Ficaram 18 skills (29 arquivos)
  em `.agent/skills/`, mais as regras próprias em `.agents/rules/` e a
  `deploy-checklist` em `.agents/skills/`, intactas.
- **Arquivo morto removido:** `public/vite.svg` (ícone padrão do template
  Vite, sem nenhuma referência no código). `src/assets/react.svg` também
  parece morto, mas ficou para a frente dona de `src/` confirmar e remover.
- **README profissional e verdadeiro:** público-alvo (entregador), relação
  `rota-mestra` × RotaBoa, funcionalidades reais (pinos por equipe,
  compartilhamento, PWA, offline parcial), como rodar/testar/buildar,
  variáveis de ambiente, arquitetura, deploy e limitações honestas
  (Nominatim/OSRM públicos, dados locais/LGPD).
- **`package.json`:** versão `1.0.0`, `description`, `engines`
  (`node >=22.12.0`, coerente com Vite 7 e com o Node 24 do CI/Docker) e
  scripts `start` (servidor de produção), `check` (lint + testes + build) e
  `audit`. Sem Prettier por enquanto — ver "Decisões adiadas" abaixo.
  O `package-lock.json` foi sincronizado: ele listava 6 dependências que não
  estavam no `package.json` nem eram importadas (`classnames`, `clsx`,
  `date-fns`, `framer-motion`, `lodash`, `tailwind-merge`) e saíram do lock.
- **CI (`.github/workflows/ci.yml`):** `permissions: contents: read`,
  actions atualizadas (`checkout@v7`, `setup-node@v7`), Node 24 LTS (Node 20
  saiu de suporte em abril/2026), cache de npm, cancelamento de execuções
  antigas, timeout e passo de `npm audit` que **relata sem quebrar** o CI
  enquanto a vulnerabilidade conhecida do `xlsx` não é resolvida (abaixo).
  E2E ficou fora do CI: o Playwright não está nas dependências, então
  `npm run test:e2e` hoje nem roda — incluí-lo exige instalar
  `@playwright/test` + navegador e validar o smoke test; fica como pendência.
- **Dependabot (`.github/dependabot.yml`):** atualizações semanais de npm e
  GitHub Actions, agrupadas, para não deixar dependência apodrecer.
- **Docker:** imagem `node:24-slim` (build e produção), usuário não-root,
  `NODE_ENV=production`, healthcheck respeitando `PORT`. Compose com Redis
  `7-alpine` com healthcheck, `depends_on` por saúde, persistência
  (`appendonly`), Redis sem porta exposta no host e limites de privilégio
  (`no-new-privileges`). Nenhum deploy real foi feito — só revisão.
- **Ignores:** `.env` e variantes agora estão no `.gitignore` (antes um
  `.env` real poderia ser commitado por acidente); `.dockerignore` e
  `.vercelignore` revisados (incl. correção de `playwright.config.js` e
  exclusão de `.agent/`, `tests/` e `.github/` do deploy).
- **`GEMINI.md`** atualizado (comandos e suíte completa de testes).
- **`INFRA/`** apenas revisado/documentado (Terraform Proxmox da VM própria);
  nada foi aplicado.

### Frente A — interface enxuta, cores e comercial no app

- **Benchmark do segmento** (Spoke/Circuit, Routific, Onfleet, Google
  Maps/Waze): canvas neutro, um acento forte, semânticas verde/vermelho/âmbar.
  O RotaBoa era azul genérico igual ao Spoke/Google; a nova identidade é
  **laranja-rota** (`#c2410c` no claro, `#fb923c` no escuro) sobre canvas
  quente neutro, topbar carvão quente, entregue verde, falhou coral/vermelho,
  próxima parada âmbar com rótulo e ponto GPS azul (convenção Maps/Waze).
  Contrastes WCAG calculados por script, todos AA nos dois temas (ex.:
  branco/primário 5,18:1; texto 17,49:1 no claro e 15,75:1 no escuro).
  `theme-color`, manifest e ícones (SVG + PNG 192/512 regenerados) alinhados.
- **Enxugado:** Home direta ("Importe, otimize, entregue"), KPIs 4→2,
  stepper Importar → Otimizar → Entregar, `src/assets/react.svg` morto
  removido; mantidas as 3 abas, lazy loading e foco preso nos modais.
- **Adicionado:** onboarding pulável de 3 passos, tela de Planos Free/Pro
  (`src/config/plans.js` é o único lugar de preço/limites; sem
  `VITE_PAYMENT_CHECKOUT_URL` o CTA fica "Pro em breve", sem cobrança),
  campo de token Pro em Configurações (enviado como `X-Plan-Token` para
  geocode/pins/rota/share), exportar/apagar meus dados locais (LGPD) e
  Termos/Privacidade em minuta para revisão jurídica. Alvos de toque
  ≥44px e foco visível no mobile.

### Frente B — API, segurança e o bug que estourava a memória

- **OOM corrigido:** `partitionIntoGeoClusters` gerava k−1 centroides; com
  101–140 paradas sobrava 1 cluster com tudo e `optimizeRoute` recursava
  até estourar o heap (~2 GB). Correção + divisão de clusters grandes;
  `test:pro` agora passa em ~0,2 s. Suíte completa: **8/8 verdes**.
- **Share/pins/geocode endurecidos:** código de share de 24→40 bits com
  checagem de colisão, snapshot com whitelist e tetos, código fora dos logs,
  `SHARE_STRIP_PHONE` (LGPD); pins com chave hasheada (endereço fora do
  Redis e da resposta), `PINS_REQUIRE_TOKEN` opcional; throttle de 1,1 s no
  Nominatim público, cache negativo, falha honesta (502/429, nunca inventa
  coordenada), `NOMINATIM_BASE_URL` para instância própria.
- **Origem/rate limit/payload:** sem `ALLOWED_ORIGINS` só a mesma origem usa
  a API; `X-Forwarded-For` só com proxy confiável; teto de payload também no
  corpo pré-parseado da Vercel; headers de segurança e `no-store` na API;
  service worker sem cachear `/api/` nem dado pessoal.
- **Limites Free × Pro na API** via `PLAN_PRO_TOKENS` (share, pins, geocode,
  rota; ajustáveis por `PLAN_FREE_*`/`PLAN_PRO_*`). Sem tokens configurados,
  nada muda. Emitir token e cobrar é do operador — a API não finge cobrança.
- Servidores Node sobem sem Redis (antes o `geocode-server` travava),
  com timeouts e headers alinhados à Vercel.

## Como rodar e validar

```bash
npm ci
npm run dev        # desenvolvimento em http://localhost:5173
npm run check      # lint + testes + build (mesmo que o CI)
npm run build && npm start   # produção local em http://localhost:8787
docker compose up -d --build # produção em container (porta 80)
```

## Vulnerabilidade conhecida: `xlsx` (SheetJS)

`npm audit` aponta 2 vulnerabilidades **high** no `xlsx@0.18.5`:
CVE-2023-30533 (prototype pollution ao ler arquivo malicioso) e
CVE-2024-22363 (ReDoS). O pacote no npm está congelado em 0.18.5 (2022) e as
versões corrigidas (0.19.3+/0.20.2+) só são distribuídas pelo CDN oficial do
SheetJS — ou seja, não é um `npm audit fix`, é trocar a fonte da dependência
para o tarball do CDN (ou migrar de biblioteca, perdendo leitura de `.xls`
legado). Como o app lê planilhas que o próprio entregador importa, o risco
prático hoje é baixo, mas para vender o produto isso precisa ser resolvido e
testado com planilhas reais. Por isso o CI relata o audit sem falhar, e a
troca ficou como decisão pendente (não foi feita sem teste dedicado).

## Decisões adiadas (com motivo)

- **Prettier:** o código atual não segue um formatador único; adicionar
  `format:check` agora ou falharia no repositório inteiro ou exigiria
  reformatação em massa (churn gigante e conflito com frentes paralelas).
  Recomendado: PR dedicado só de formatação, depois desta rodada.
- **E2E no CI:** falta instalar `@playwright/test` e o navegador no CI e
  confirmar que o smoke test passa de forma estável; sem isso, seria CI
  vermelho ou flaky. O teste existe em `tests/e2e/smoke.spec.mjs`.
- **Licença:** não escolhida de propósito — é decisão do Daniel (abaixo).

## Checklist de produção/venda (pendências do Daniel)

- [ ] **Licença do código:** escolher (proprietária, MIT, outra) e adicionar
      o arquivo `LICENSE`. Hoje o README diz "não definida".
- [ ] **Autor dos commits:** 40 commits estão como "Your Name" (e há dois
      nomes diferentes nos demais). Configurar `git config user.name/email`
      corretos daqui para frente; reescrever o histórico é opcional e
      disruptivo — decidir se vale.
- [ ] **Credenciais de produção:** criar/configurar Upstash Redis (cache,
      pinos e compartilhamento entre instâncias), definir `ALLOWED_ORIGINS`
      com o domínio real e avaliar `PINS_WRITE_TOKEN`. Nenhum segredo real
      foi colocado no repositório nesta rodada.
- [ ] **Provedor comercial de geocodificação/roteamento:** Nominatim/OSRM
      públicos são para uso justo, sem SLA e sem uso comercial pesado.
      Contratar (ex.: HERE, já suportado via `HERE_API_KEY`) ou hospedar
      OSRM/Nominatim próprios (`OSRM_BASE_URL`) antes de vender/escalar, e
      revisar os termos dos tiles do OpenStreetMap.
- [ ] **Resolver o `xlsx`** (trocar para o tarball oficial do SheetJS ou
      outra biblioteca) e então tornar o `npm audit` do CI bloqueante.
- [ ] **Jurídico/LGPD:** política de privacidade e termos de uso; base legal
      e retenção dos endereços (dados pessoais), dos pinos de equipe e das
      rotas compartilhadas; deixar claro que código de equipe/compartilhamento
      não é autenticação. Avaliar necessidade de login/contas para venda.
- [ ] **Produto/preço:** definir modelo (grátis, assinatura, por equipe),
      preço, canal de cobrança e suporte — hoje não há contas nem pagamento.
- [ ] **Domínio e identidade:** decidir se o produto segue "RotaBoa" e o
      repositório segue `rota-mestra`, ou unificar os nomes; registrar
      domínio e revisar marca.
- [ ] **Infra:** decidir Vercel × VM própria (`INFRA/` Terraform Proxmox);
      se for a VM, revisar variáveis/segredos do Terraform e do
      `cloud-config.yaml` antes de qualquer `apply` (nada foi aplicado).
- [ ] **Validação final:** testar com planilhas reais dos formatos que os
      entregadores usam, revisar visual no celular (PWA) e rodar o smoke
      E2E após instalar o Playwright.
