# Melhorias — rodada v4: todos os pontos no Google Maps + fluxo em poucas etapas

Pedido do Daniel: colocar todos os pontos no Google Maps, fazer todos os
passos em poucas etapas com telas mais enxutas, verificar o projeto inteiro
e aplicar as sugestões. Beta gratuito e linguagem de entregador mantidos.

## Todos os pontos no Google Maps

- **Limite real (documentação do Google):** a URL de rotas (`api=1`) aceita
  até **9 pontos no meio** (waypoints) entre origem e destino — **10 paradas
  por link** além do ponto de partida; no navegador do celular são só 3 no
  meio, no aplicativo/computador são 9. A URL também tem teto de **2.048
  caracteres**. Não existe link único honesto com 50/100 paradas.
- **Implementado:** card "Todos os pontos no Google Maps" na aba
  Compartilhar (e atalho em Mais opções do modo motorista) com blocos
  encadeados na ordem da rota — **Parte 1: paradas 1 a 10, Parte 2: 11 a
  20...** — fim de um bloco é o começo do próximo; bloco encolhe sozinho se
  os endereços forem longos demais para o teto da URL. Alterna entre só as
  que faltam e todas. Botão **Copiar os links**.
- **Todos de uma vez:** baixar **KML** (abre no Google My Maps com todos os
  pontos numerados + linha da ordem) e **GPX**. Gerado no aparelho, só ordem
  e endereço — **sem telefone nem código de cliente**. Parada sem coordenada
  não é inventada: fica de fora do arquivo e o app avisa quantas ficaram.
- Testes novos em `test-google-maps-export.cjs` (`npm run test:maps`, dentro
  do `npm test`): blocos/ordem/encadeamento, teto de 9 e de 2.048, endereço
  sem coordenada, parada sem endereço, rota vazia/1 parada, escape de XML e
  ausência de telefone no link/arquivo.

## Fluxo antes → depois (toques no app, sem contar o seletor de arquivo)

- **Planilha reconhecida:** antes Enviar → conferir paradas → Montar →
  alerta "veja no mapa" → Abrir mapa → Navegar (**5 toques**). Agora
  **Enviar → rota monta sozinha → abre no mapa → Navegar (2 toques)**.
  Ponto de partida salvo entra antes de montar; cancelar a busca ou erro
  cai na tela de conferência com o problema inline, sem recomeçar.
- **Colar endereços:** antes Colar → usar → conferir → montar. Agora
  **Colar → "Montar a rota com estes N endereços"** e pronto.
- **Colunas não reconhecidas:** mapeador enxuto (endereço, número, bairro,
  cidade e CEP visíveis; o resto em "Mais colunas") e o botão já monta:
  "Usar estas colunas e montar a rota".
- **Sem ponto de partida (conferência):** um CTA só, **"Sair daqui e montar
  a rota"** (GPS + montar em 1 toque), com saída discreta para montar da
  primeira parada. Saíram o GPS duplicado, os 3 cards de KPI (viraram uma
  linha) e a lista de paradas expandida (recolhe acima de 5).
- **Endereço não achado na rota pronta:** banner fixo "Corrigir endereços"
  na própria tela; corrigir coloca a parada no fim da rota **sem remontar
  tudo e sem zerar o que já foi entregue**. Antes era beco: Mais ações →
  voltar → rolar → salvar → remontar zerando os status.
- **Avisos:** duplicadas/distantes removidas viraram linha fixa no resumo
  (antes só toast de 2,8 s). Saíram alerta + balão + badge do mapa (4 sinais
  para a mesma coisa) e o CSS morto deles.
- Guia de etapas continua 1 Enviar · 2 Montar · 3 Entregar.

## Auditoria do projeto inteiro — corrigido nesta rodada

- **Service worker (bug real):** o bundle `/assets/*` era gravado em cache
  por cima de `/` (o HTML), o que quebraria a abertura sem internet.
  Corrigido para gravar na própria URL e cache subiu para v8.
- **E2E defasado** (botões que não existem mais): reescrito para o fluxo
  atual — exemplo em 1 toque → Compartilhar → todos os pontos → baixar KML;
  e colar endereços montando direto. Playwright não está instalado aqui nem
  no CI (pendência abaixo), então o E2E não foi executado nesta rodada.
- **"Apagar meus dados" se desfazia sozinho:** apagar + recarregar disparava
  o flush de `pagehide` da persistência, que gravava a rota de volta.
  Trava no `sessionStorage` durante o apagamento + teste novo
  (`test-local-data-erase.cjs`).
- **Telefone fora do link compartilhado por padrão:** o código do link é a
  única credencial; incluir telefone virou opção do operador
  (`SHARE_INCLUDE_PHONE=1`). Teste atualizado.
- **Bundle inicial mais leve no 4G:** `manualChunks` não força mais o
  preload do mapa (Leaflet) nem da UI na abertura — o mapa carrega quando
  aparece. Abertura: só o chunk principal + React.
- **Acessibilidade:** subabas da rota pronta (Em entrega/Paradas/
  Compartilhar) ganharam navegação por setas e tabindex roving, igual às
  abas principais.
- **CI:** comentário do audit atualizado (a biblioteca `xlsx` vulnerável já
  tinha saído; falta confirmar o audit zerado fora daqui para bloquear).
- **SEO/textos:** descrição da página alinhada ao fluxo direto.
- Já existiam e foram mantidos: desfazer ação, busca na rota, duplicadas
  detectadas na limpeza, tempo por parada nas configurações, reordenar
  pelas setas e "fazer ser a próxima".

## Rodada v5 — melhorias priorizadas aplicadas

1. **Confiança de coluna na importação:** `parseFileWithInspection` em
   `src/utils/fileParser.js` pontua `confidence` (`high` | `medium` | `low`).
   Quando a confiança é baixa (planilha com cabeçalhos não reconhecidos),
   o `handleUpload` abre o `ColumnMapperModal` em vez de arriscar importar
   a coluna errada pelo fallback de conteúdo.
2. **Erro de arquivo fixo com ações:** card `role="alert"` no
   `OperationalDashboard` com a mensagem do erro + botões **Tentar outra
   planilha**, **Colar endereços** e **Baixar modelo** (além do toast).
3. **Arrastar para reordenar e marcar várias paradas:** `RouteDetails`
   ganhou drag-and-drop (com `handleReorderStop` e desfazer) mantendo as
   setas subir/descer acessíveis, além do modo **Marcar várias** com barra
   de seleção para concluir várias paradas de uma vez.
4. **Fallback direto do navegador bloqueado em produção:** em
   `src/utils/geocoding.js` e `src/utils/optimizer.js`, o fallback direto
   para Nominatim/OSRM públicos agora só roda em dev local, testes Node ou
   com `VITE_ALLOW_DIRECT_MAP_FALLBACK=true`. Em produção, falha do backend
   degrada honestamente sem furar o proxy nem violar uso justo.
5. **Revisão técnica + exportação agrupada:** `applyGeocodeIssueFixes` com
   trava de duplo toque, `AbortController`, dedup e atualização de
   `routeInfo`; `GoogleMapsAllPointsCard`/KML/GPX agrupando pacotes no
   modo `stops` e avisando URLs acima de 2.048 chars; remoção do `useEffect`
   duplicado de `savedStart`; limpeza de estado residual em
   `handleRemoveStop`; `persistHistory` protegido por `isErasingLocalData`.

## Rodada v6 — UX mobile, produto, modularização e testes

1. **UX no celular:** botão **Tentar outra planilha** abre o seletor direto
   via `ref` no `FileUploader`; drag-and-drop por toque (`pointer events`)
   no handle das paradas; aviso `routeOrderDirty` com botão **Atualizar
   traçado** (`recalculateRoutePath`); modo **Marcar várias** com linha
   inteira clicável + ações **Adiar** e **Não entregues**.
2. **Produto:** filtro por posição no veículo (`cargoZone`) no modo
   **Carregar veículo**; histórico com busca por data/cidade/bairro e
   reexportação Excel (fallback KML) sem recarregar a rota; resumo do dia
   no WhatsApp com taxa de entrega, distância e falhas agrupadas por motivo.
3. **Modularização e limpeza:** removida `buildGoogleMapsBlocks`
   (`@deprecated`) após migrar `test-free-upgrades.cjs` para
   `buildAllPointsGoogleMapsBlocks`; extraídos `AppHeader.jsx` e
   `RouteStepGuide.jsx` de `App.jsx`.
4. **Testes:** novos `test-prod-server.cjs` (`/health`, headers/CSP, `404`,
   path traversal, `400`/`403` em `/api/geocode`) e
   `test-roundtrip-summary.cjs` (resumo WhatsApp, `.xlsx` Shopee/ML em
   `parseFileWithInspection`, `exportEnrichedExcel` e `recalculateRoutePath`).
   `npm audit` zerado (0 vulnerabilidades) e audit do CI agora bloqueante.
5. **Mapa após importar + atalhos Google Maps / KML:** ao montar a rota, o
   mapa abre mostrando **toda a rota (`fitBounds`)** em vez de dar zoom 17
   direto na parada 1 (o zoom automático só entra após a 1ª entrega
   resolvida). No celular, abre sempre no mapa com barra superior compacta
   trazendo resumo, **Maps / KML** e **Corrigir N**; no desktop, os mesmos
   atalhos ficam na legenda. No `GoogleMapsAllPointsCard`, partes já abertas
   ficam marcadas com `✓`, a próxima parte vira o botão principal e há link
   direto para o Google My Maps no navegador.

## Pendências que dependem de decisão ou infra externa

- **E2E no CI:** `@playwright/test` ainda não está instalado no
  `package.json` nem no pipeline (e não há Chromium local neste ambiente).
- **Provedor comercial de mapas:** Nominatim/OSRM públicos continuam sendo
  uso justo sem garantia antes de escalar o beta.
- **Pins de equipe abertos por padrão:** sem `PINS_WRITE_TOKEN`/
  `PINS_REQUIRE_TOKEN=1`, qualquer um lê e sobrescreve pins de qualquer
  código de equipe (código é namespace, não credencial). Fechar por padrão
  em produção é decisão do Daniel, porque muda o modelo de acesso da
  equipe — configurar o token antes de divulgar em volume.

---

# Melhorias — rodada fina de textos e botões (configurações, planos, legal, UI base, mensagens do sistema)

Só texto visível ao usuário, sem mudar comportamento: beta gratuito segue
ligado, alvos de toque ≥44px intactos. Frente: `SettingsPanel`, `PlansModal`,
`LegalModal`, `ConfirmDialog` (revisado, sem troca), `src/components/ui/*`,
`ErrorBoundary`, strings visíveis dos hooks, `growth`, `routeShare`,
`localData`, erros de `fileParser`/`geocoding`, `src/config/plans.js`,
`description` do `package.json` e este registro.

## Guia de voz e tom do RotaBoa (vale para todo texto novo)

- **Glossário único:** parada, entrega, rota, planilha, **montar a rota**
  (nunca "otimizar" na interface; reordenar quando for refazer a ordem),
  endereço, ponto de partida, status **Entregue / Não entregue / Pendente**,
  compartilhar, **Beta gratuito**. Ponto conferido no mapa (não "pin/pino").
- **Sem jargão visível:** nada de geocodificar, cache, token (use "código de
  acesso"), endpoint, snapshot, upload/download (use enviar/baixar),
  dashboard, feedback (use "opinião"), offline (use "sem internet"),
  exportar/importar (use baixar/enviar). Nome de arquivo/formato que o
  entregador vê na origem (.xlsx, .csv, Shopee, Mercado Livre) pode ficar.
- **Botão = verbo + resultado:** "Baixar cópia dos meus dados", "Criar atalho
  na tela inicial", "Começar a usar grátis". Nada de "OK", "Sim" ou substantivo
  solto quando der para dizer o que acontece.
- **Destrutivo nomeia o que apaga:** "Apagar todos os meus dados", "Apagar a
  rota atual", "Apagar o histórico" — nunca só "Limpar"/"Excluir".
- **Confirmação nomeia a consequência** antes do toque final: o que some, de
  onde some e se tem volta.
- **Erro = o que houve + como resolver**, em linguagem de entregador:
  "Não achei nenhum endereço da planilha no mapa. Confira rua, número, bairro
  e cidade e tente de novo."
- **Sucesso curto:** "Planilha recebida.", "Parada adicionada à rota.",
  "Rota pronta: 12,3 km · 48 min".
- **Campo:** rótulo acima do campo, placeholder com exemplo ("Ex.: 5,80",
  "Ex.: equipe-bauru"). Placeholder nunca substitui o rótulo.
- **Números em pt-BR:** vírgula decimal (12,3 km), milhar com ponto (2.000
  linhas), hora como 8h. Plural de verdade, sem "(s)".
- **Sem promessa exagerada:** beta gratuito é "por tempo limitado, sem cartão
  e sem cadastro"; preço futuro é "ainda em estudo"; nada de número de
  usuário, economia ou prazo que o app não comprove.
- **Termos e privacidade:** linguagem clara sem perder precisão jurídica,
  sempre marcados como minuta para revisão; não inventar cláusula nova nem
  prometer o que não existe.
- **pt-BR claro, curto e humano**, ortografia perfeita. Se o entregador
  precisa reler, o texto está errado.

## Antes → depois (principais desta rodada)

- "Token do plano Pro / Cole o token Pro / não precisa de token" → "Código de
  acesso do plano Pro / Ex.: cole aqui o código que você recebeu / não precisa
  de código de acesso, cartão nem cadastro".
- "Exportar meus dados / Apagar meus dados / Confirmar apagar tudo" → "Baixar
  cópia dos meus dados / Apagar todos os meus dados / Apagar tudo agora" (com
  a consequência escrita: rota, histórico, ajustes e pontos salvos, sem volta).
- "Limpar rota / Limpar histórico / Limpar endereços guardados" → "Apagar a
  rota atual / Apagar o histórico / Apagar endereços guardados".
- "GPS padrão / Tela no mapa / Padrão" → "Navegação padrão / Tela durante a
  rota / Automática" (+ aviso de bateria); "Tema claro" → "Usar tema claro";
  "Criar atalho / Instalado" → "Criar atalho na tela inicial / Atalho já
  criado"; "Lembrar todo dia às 08:00 (calendário)" → "Baixar lembrete diário
  das 8h"; "Só próxima / Bloco (10 paradas)" → "Só a próxima parada / Bloco de
  10 paradas" com dica do que cada um faz.
- Planos/beta: "Importar planilha…" → "Enviar planilha da Shopee, Mercado
  Livre, CSV ou Excel"; "Pinos compartilhados" → "Pontos conferidos
  compartilhados com a sua equipe"; "Contar o que achou" → "Dar minha
  opinião"; "Usar grátis agora" → "Começar a usar grátis"; "Pro em breve /
  Pagamento ainda não configurado" → "Assinatura em breve / A assinatura
  ainda não está aberta. Nada é cobrado aqui."; a faixa de preço não mostra
  mais caminho de arquivo: "Preço ainda em estudo: algo entre R$ 19 e R$ 29
  por mês."
- Legal (minuta mantida, nenhuma cláusula nova): "serviço de geocodificação"
  → "serviço de localização"; "Pins de equipe" → "pontos conferidos";
  "exportar" → "baixar uma cópia"; "controlador" → "quem é o responsável
  pelos dados"; "base legal" ganhou a explicação "(permissão prevista em
  lei)".
- Erro de tela: "Ocorreu um erro inesperado ao renderizar a rota… limpar a
  rota salva localmente" → "O RotaBoa travou ao mostrar esta tela… apague a
  rota salva neste aparelho"; botões "Recarregar a página / Apagar a rota
  salva / Copiar detalhes do erro".
- Mensagens do sistema: "reotimizada/reotimizar/Otimize novamente" →
  "reordenadas/reordenar/Monte a rota de novo"; "Salvo offline" → "Salvo
  neste aparelho, sem internet"; "Pino salvo e compartilhado no cache da
  equipe" → "Ponto salvo e compartilhado com a equipe"; "Planilha carregada"
  → "Planilha recebida"; "Colunas aplicadas (N registros)" → "Pronto: N
  entregas na lista"; avisos sem "(s)" ("3 endereços não achados", "1 ponto
  aproximado no mapa"); km com vírgula ("Rota pronta: 12,3 km").
- GPS e planilha: erros agora dizem como resolver ("Você não liberou a
  localização. Libere nas permissões do navegador ou digite o ponto de
  partida."; ".xls antigos não abrem mais aqui. Abra no Excel, use 'Salvar
  como'…"); "corrompido" → "danificado"; limite de linhas em pt-BR (2.000).
- Compartilhar: "Compartilhamento na nuvem requer Redis/Upstash configurado"
  → "Compartilhar por link não está disponível neste momento."; link expirado
  pede link novo a quem compartilhou.
- Convites (WhatsApp/Telegram): "importo a planilha, ele ordena as paradas…
  Está gratuito no beta" → "envio a planilha, ele monta a rota na melhor
  ordem… Está no beta gratuito, sem cartão".
- `package.json`: description sem "otimizador/geocodifica" — "monte a rota de
  entregas na melhor ordem: envie a planilha, ache os endereços no mapa e
  entregue parada por parada (beta gratuito, PWA)".

## Textos que teste depende (mantidos de propósito)

`tests/e2e/smoke.spec.mjs` procura "Configurações", "Mais ajustes",
"Tempo/parada (min)" e "Código da equipe" — os quatro ficaram exatamente
como estavam. Nenhum teste `.cjs` depende dos textos trocados (conferido por
busca). Se um dia "Tempo/parada (min)" virar "Tempo por parada (min)",
atualizar o smoke junto.

---

# Melhorias — rodada de crescimento (beta gratuito)

Estratégia do Daniel: **gratuito por um tempo, até ter bastante gente.**
Esta rodada transforma o app em máquina de adoção: tirar atrito, dar motivo
para voltar todo dia e para indicar para outro entregador — enxuto, sem
fingir nada (sem número de usuário inventado, sem cobrança fingida).

## Beta gratuito de verdade

- Chave única ligada por padrão: `FREE_BETA` no servidor e
  `VITE_FREE_BETA` no frontend; desliga só com `false` nos dois lados.
- Com beta ligado: todos os recursos Pro liberados para todos, sem token,
  sem cartão, sem cadastro; limites Free×Pro da API não bloqueiam ninguém.
  Tetos de segurança (taxa, payload, máximos absolutos, pins hasheados,
  share forte) continuam — protegem os mapas públicos, não são paywall.
- UI: faixa discreta "Beta gratuito — todos os recursos liberados por tempo
  limitado, sem cartão"; tela de Planos virou página de benefícios do beta;
  campo de token Pro some das Configurações durante o beta.
- Para desligar e cobrar depois: 1) `FREE_BETA=false` no servidor;
  2) `VITE_FREE_BETA=false` no build; 3) `PLAN_PRO_TOKENS` + checkout
  externo + preço definido pelo Daniel. Passo a passo também no
  `.env.example` e no README.

## Tela inicial enxuta (o que ficou, o que saiu)

Ficou, nesta ordem: título curto + para quem é + "Grátis no beta, sem
cartão" → continuar última rota (só com histórico) → **CTA primário único:
Enviar planilha** → Colar endereços · Ver rota de exemplo → baixar modelo /
ajuda de importação → resumo em uma linha (dados reais) → partida
salva/frequentes (só se existirem) → convite compacto → instalar app.
Saiu da home: grade de KPIs, cartão-guia de 3 passos que duplicava a barra
Enviar→Montar→Entregar, botão "Adicionar parada" solto (segue dentro da
rota) e qualquer resquício de paywall.

## Texto em linguagem de entregador (antes → depois)

- "Importe, otimize, entregue" → "Sua rota do dia, na melhor ordem… Grátis
  no beta, sem cartão."
- "Otimizar rota" → "Montar rota na melhor ordem"; passos
  Importar/Otimizar/Entregar → Enviar/Montar/Entregar.
- "Localizando endereços / Montando melhor trajeto" → "Achando os endereços
  no mapa / Montando a melhor ordem".
- "Endereços não encontrados. Ajuste…" → "Não achei estes endereços. Confira
  rua e número, escreva bairro e cidade por extenso… Salvar e montar de novo."
- "Formato inválido. Envie CSV, XLSX ou XLS" → "Esse arquivo não entra:
  envie a planilha em CSV ou XLSX. PDF e foto não funcionam."
- "Associe as colunas…" → "Não reconheci as colunas sozinho. Diga qual coluna
  é o endereço…"
- "Limpar cache de endereços / Reotimizar GPS" → "Limpar endereços guardados
  / Reordenar pelo GPS".
- "Atalho no celular" → "Deixe o RotaBoa na tela inicial".

## Limpeza desta rodada

- Home: KPIs + guia duplicado + estado/chave de onboarding mortos.
- 73 regras de CSS sem uso removidas dos 4 arquivos de estilo (conferidas
  uma a uma; dinâmicas por template mantidas).
- Paywall escondido atrás do beta (não apagado: volta ao encerrar o beta).
- Estilos inline repetidos migrados para utilitárias do design system.
- Biblioteca `xlsx@0.18.5` vulnerável removida (leitura e escrita), trocada
  por `read-excel-file` + `write-excel-file` (MIT, mantidas), lazy-loaded;
  chunk de Excel caiu de ~429 KB para ~137 KB fora do bundle inicial.
  `.xls` antigo agora é recusado com instrução de salvar como `.xlsx`.

## Primeira rota em 1 minuto, retenção e indicação

- Demo em 1 toque (`/?demo=1`): 7 paradas fictícias rotuladas, coordenadas
  embutidas, zero chamada externa, funciona offline, não polui histórico.
- Modelo de planilha CSV para baixar; importação mais tolerante: conteúdo
  vence extensão, CSV `;`/tab/vírgula, acentos windows-1252 do Excel-BR,
  preâmbulo antes do cabeçalho, sem cabeçalho, detecção Shopee/SPX e
  Mercado Livre pelos cabeçalhos, CEP com zero restaurado, colar endereços
  numerados/com colunas, erros que ensinam a corrigir.
- Retenção: continuar última rota, resumo hoje/7 dias só com dados reais,
  endereços frequentes, ponto de partida salvo que entra sozinho nas
  próximas importações, lembrete diário opt-in.
- Indicação honesta: compartilhar app/rota via Web Share com fallback,
  mensagens prontas de WhatsApp/Telegram acionadas pelo usuário, código de
  equipe na mensagem quando houver. Landing/SEO/OG em linguagem de
  entregador; nenhum número ou depoimento inventado.
- Escala do grátis: dedupe de chamadas simultâneas idênticas ao
  Nominatim/OSRM, fila do Nominatim com teto e `503` honesto com
  `Retry-After`, caches e rate limits mantidos.
- Feedback só com `VITE_FEEDBACK_URL` configurado; métricas só com
  `VITE_ANALYTICS_URL`, payload `{event, at}` sem identificador nem
  endereço. Sem configuração, nada sai do aparelho.

## Checklist de lançamento (primeiros usuários, sem milagre)

1. Publicar com domínio próprio (OG absoluto, confiança) e beta ligado.
2. Configurar `VITE_FEEDBACK_URL` simples (formulário) e responder todo
   feedback nas primeiras semanas — é assim que o produto acerta.
3. Entrar onde o entregador já está: grupos de WhatsApp/Telegram/Facebook
   de entregadores da sua cidade, pontos de coleta, vídeos curtos mostrando
   importar→montar→entregar com planilha real (sem dado de cliente).
4. Pedir indicação dentro do app só depois de uma rota entregue com sucesso
   (o convite já existe; não virar spam).
5. Acompanhar: rotas montadas/dia, retorno no dia seguinte, erros de
   importação mais comuns — e corrigir o atrito nº 1 toda semana.
6. Antes de crescer muito: provedor comercial de geocoding/roteamento
   (Nominatim/OSRM públicos são uso justo, sem SLA) e revisão jurídica/LGPD.
7. Só desligar o beta quando houver uso recorrente comprovado; avisar com
   antecedência dentro do app e manter um plano gratuito útil.

## Validação desta rodada

Lint limpo, 9/9 suítes de teste (nova suíte de beta/importação incluída) e
build de produção ok. Pendências: revisão visual no celular com planilhas
reais recentes de Shopee/Mercado Livre, domínio final para OG absoluto,
`npm audit` em ambiente sem bloqueio de registry para fechar o antes/depois,
e as decisões do Daniel (preço/checkout futuros, jurídico, licença).

---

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

---

# Rodada v5 — git pull + textos menos poluídos

Pedido do Daniel: "faça um git pull, melhore os texto do rota mestra, quero
deixar menos poluido".

## Git pull

- Backup do estado local anterior (patch + arquivos novos + status) e stash
  antes de puxar; nada foi apagado.
- O `origin/main` já continha as rodadas v1–v4 commitadas e foi além:
  7 commits novos (`2ac5797` planos/legal/CI, `4afcec9` beta gratuito,
  `a4de7ce` textos pt-BR, `2c74e05` Google Maps em partes + fluxo enxuto,
  `2d6595b` confiança de coluna + arrastar paradas + fallback de mapa,
  `d1070e5` modularização/mobile/testes do servidor, `4ceed26` mapa da rota
  e links externos). Pull foi fast-forward, sem conflitos.
- O estado local antigo era subconjunto do que já estava no GitHub (a única
  diferença relevante: a limpeza de skills `.agent/` não foi aplicada lá —
  mantido o estado do GitHub, que é a verdade do Daniel).
- Linha de base pós-pull: lint limpo, 13 suítes de teste e build ok.

## Despoluição de textos (sem mudar comportamento)

Meta: título curto + no máximo uma linha de apoio; botão curto com
verbo+resultado; badge só quando muda a decisão; beta dito uma vez.

- **Entrada** (home, enviar/colar, colunas, planos, compartilhar, instalar):
  714 → 418 palavras visíveis nos componentes (−41%). Saíram tagline e
  cidade do topo, subtítulos que repetiam os botões/selos, selo "Já no mapa"
  de cada linha e a repetição do beta em compartilhar. Ex.: "Montar a rota
  na melhor ordem" → "Montar a rota"; "Montar a rota com estes X endereços"
  → "Montar a rota · X"; "Usar estas colunas e montar a rota" → "Montar a
  rota".
- **Rota e motorista** (lista, resumo, HUD, Google Maps, histórico,
  configurações, modais): 2.847 → 2.297 palavras (−19%, incluindo
  aria-labels mantidos). Badge "Pendente" some (linha limpa = pendente);
  par de resultado curto em todo lugar: "Entreguei / Não entreguei";
  Google Maps em 1 linha ("Máx. 10 paradas por link…") com botões
  "Parte 1 · 1–10"; resumo só com os números grandes; configurações sem
  subtítulo de seção e dicas de 1 linha.
- **App/mapa**: toasts de uma frase ("Rota apagada.", "Cópia baixada."),
  banner da rota de exemplo em 1 linha, tela de montagem sem subtítulo
  repetindo o título (fica só a contagem de endereços).
- Mantidos de propósito: glossário de entregador, beta gratuito explícito
  na home e na faixa do topo, endereço/referência/código na parada,
  confirmações nomeando o que apaga, aria-labels descritivos, toque ≥44px
  e contraste AA. E2E atualizado para os novos textos.

## Validação

`npm run check` verde: lint limpo, 13/13 suítes e build de produção ok.

---

# Rodada v6 — Tela Mapa no celular (bottom sheet, mapa máximo)

Pedido do Daniel: redesenhar a tela Mapa no celular (~390px) no estilo
Circuit/Waze/Google Maps — máximo de mapa visível, uma mão na rua, alvos
≥44px, temas claro/escuro com contraste AA, identidade laranja-rota, textos
enxutos no glossário do entregador e beta gratuito. Sem push/commit; a v5
(textos) foi preservada e esta rodada entra por cima dela.

## Wireframe (390px)

Recolhido (estado padrão a cada parada):

```
┌─────────────────────────────────────┐
│ [🚚] RotaBoa [Beta grátis] [Nova rota][☾]│  topbar flutuante
│ (12,4 km · 95 min · fim 14:30) [Maps/KML]│  resumo em pílula
│                              (◎)    │  Onde estou (48px)
│        mapa / pinos / trajeto (⌖)   │  Entrega atual
│                              (⛶)    │  Rota toda
│ ╭─────────────────────────────────╮ │
│ │            ─────                │ │  alça de arrastar
│ │ PARADA 3 [código⧉] [Desfazer][⌃]│ │
│ │ Rua das Flores, 120             │ │
│ │ Referência: portaria azul       │ │
│ │ [Navegar·Maps][Entreguei][Não…] │ │  ações do polegar (54px)
│ ╰─────────────────────────────────╯ │
│        ( [Rota] [Mapa●] )           │  abas em pílula flutuante
└─────────────────────────────────────┘
```

Expandido (arrastar para cima, tocar na alça ou no chevron):

```
│ ╭─────────────────────────────────╮ │
│ │            ─────                │ │
│ │ PARADA 3 [código⧉] [Desfazer][⌄]│ │
│ │ Rua das Flores, 120             │ │
│ │ Centro · Bauru                  │ │
│ │ Referência: portaria azul,      │ │  referência inteira
│ │   deixar com o porteiro         │ │
│ │ Para: Maria S.                  │ │
│ │ A seguir: Parada 4 · Av. …      │ │
│ │ [pacotes da parada, se houver]  │ │  área rolável (máx. 40dvh)
│ │ [Achar pacote] [Deixar p/ depois]│ │
│ │ [Ajustar pelo meu GPS] [WhatsApp]│ │
│ │ [Navegar·Maps][Entreguei][Não…] │ │  ações fixas embaixo
│ ╰─────────────────────────────────╯ │
│        ( [Rota] [Mapa●] )           │
```

Rota inteira (logo após importar/montar): o mapa enquadra todos os pinos e o
trajeto com respiro para topbar/resumo (topo) e sheet recolhido + abas
(embaixo); o sheet já nasce recolhido. Ao concluir/falhar a primeira entrega
— ou tocar em "Entrega atual" (⌖) — o mapa passa a seguir a próxima parada
com zoom 17 deslocado para cima do sheet. "Rota toda" (⛶) volta à visão
geral a qualquer momento; arrastar o mapa pausa o acompanhamento até o
próximo toque num controle ou a próxima entrega resolvida. (Transição já
existia no `MapView`; a v6 ajustou os respiros para o novo chrome e
documentou o comportamento.)

## Visível recolhido × só expandido

- **Recolhido:** parada/entrega atual, código copiável, posição no veículo,
  contagem de pacotes da parada, Desfazer (quando há o que desfazer),
  endereço (até 2 linhas), referência em 1 linha e
  Navegar/Entreguei/Não entreguei (ou deslize, se o modo de confirmação for
  "deslize"). No topo: resumo do que falta (km · min · fim), Corrigir N
  (quando há endereço para corrigir) e Maps/KML.
- **Expandido:** bairro/cidade, referência inteira, destinatário, "a seguir",
  lista de pacotes da parada com marcar/falhar por pacote, Achar pacote,
  Todos entregues (N), Deixar para depois, Deixar para o fim, Ajustar pelo
  meu GPS, Falar no WhatsApp e Não entreguei (N) da parada inteira.
- **Nada foi removido:** todas as ações anteriores continuam acessíveis; o
  botão "Mais opções" (⋯) e o modo compacto antigo foram **fundidos** no
  próprio sheet — expandir é o "mais opções", recolher é o compacto.

## Gestos e uma mão

- Arrastar alça/cabeçalho/endereço para cima/baixo com snap (Pointer Events,
  sem biblioteca nova): passou de ~48px ou soltou com velocidade, troca de
  estado; senão volta. Toque na alça/endereço ou no chevron alterna;
  chevron tem `aria-expanded`/`aria-controls`, aceita ↑/↓ do teclado e
  recebe o foco de volta se o sheet recolher com foco nos detalhes.
- Durante o arrasto só a CSS var `--sheet-drag` muda via ref +
  `transform`: o Leaflet não re-renderiza e os pinos não piscam.
- Ações principais ficam sempre no mesmo lugar (embaixo do sheet), com
  54px de altura; controles do mapa são círculos de 48px à direita;
  resumo/Corrigir/Maps-KML e abas têm ≥44px. Clique duplo nas ações
  principais é barrado (janela de 700ms) e o "Entreguei" mantém a
  confirmação visual+vibração curta.
- Nova entrega = sheet recolhido de novo. Toast com Desfazer sobe para
  baixo do resumo no mapa, para não cobrir as ações do polegar.
- `prefers-reduced-motion`: sem transição do sheet/detalhes (snap direto).
- Safe-area: topbar, sheet, abas e atribuição respeitam
  `env(safe-area-inset-*)`.

## CSS, temas e contraste

- Chrome flutuante translúcido leve (`color-mix` 92–96% da superfície +
  `blur(8–12px) saturate`), raios 14–20px (pílulas 999px), sombras dos
  tokens existentes, poucos degraus de tipo (endereço 1,18rem/800,
  resumo 0,82rem/800 tabular, ações 0,88rem/800) e números tabulares.
- AA calculado (script WCAG): claro — texto/superfície 17,49:1,
  secundário 10,27:1, muted 7,63:1, branco/laranja-rota 5,18:1,
  branco/verde 5,02:1, não-entregue 7,60:1, aviso/Corrigir 6,84:1,
  selo Beta grátis/topbar 14,19:1. Escuro — texto 15,75:1, muted 9,23:1,
  texto escuro/laranja claro 6,92:1, laranja/superfície 7,44:1,
  verde 11,99:1, vermelho 8,87:1, amarelo 11,68:1, selo beta 15,24:1.
  Como o chrome é ≥92% opaco, o mapa atrás não derruba esses valores.
- Pinos maiores sob sol (pendente 28–30px, próxima 36px com pulso; número
  branco sobre verde 5,02:1, laranja próxima 5,02:1, laranja pendente
  5,18:1, vermelho 4,83:1), trajeto 5px laranja com contorno 9px
  (branco no claro, carvão no escuro) e GPS azul mantido (convenção
  Google Maps/Waze). Zoom +/- do Leaflet some no celular (pinça substitui;
  alvo de 30px ocupava mapa) e a atribuição sobe para cima das abas.
- Topbar vira flutuante só na aba Mapa com rota pronta (`.is-mobile-map`);
  a faixa do beta some da frente do mapa e o selo "Beta grátis" na topbar
  assume — beta dito uma vez, sem ocupar uma faixa inteira. "Começar nova
  rota" encurta para "Nova rota" só visualmente (nome acessível inteiro).
- Desktop sem regressão: sheet, pílulas e círculos só existem ≤1024px /
  `isMobile`; no desktop ficam legenda, controles com rótulo e layout
  dividido como antes (só pinos/trajeto um pouco mais legíveis).

## Removido / fundido

- Removidos da tela Mapa mobile: faixa do beta (virou selo), topbar fixa de
  largura total (virou flutuante), resumo longo truncado (virou pílula do
  que falta: km · min · fim), rótulos dos controles do mapa (viraram
  círculos com `aria-label`/`title`/`aria-pressed`), zoom +/- do Leaflet e
  a barra de abas de largura total (virou pílula segmentada Rota|Mapa).
- Fundidos: modo compacto + cartão inteiro + gaveta "Mais opções" →
  bottom sheet recolhido/expandido. Nenhuma ação foi apagada.

## Validação

Ver números exatos no relatório da rodada: `npm run check` (lint + todas as
suítes + build). E2E mobile novo em `tests/e2e/smoke.spec.mjs` (390px:
sheet recolhido com ações do polegar, expandir mostra Achar pacote) —
Playwright não está instalado neste ambiente, então ele não rodou aqui.
Conferência no celular: abrir a rota de exemplo, arrastar o sheet,
expandir/recolher, conferir sol/tema escuro e a transição rota inteira →
próxima entrega após marcar a primeira.
