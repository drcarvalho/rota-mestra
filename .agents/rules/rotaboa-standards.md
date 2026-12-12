---
trigger: always_on
---

# Padrões do Projeto RotaBoa

- **Chamadas externas (OSRM / Nominatim):** sempre usar `AbortController` ou `AbortSignal.timeout` com tratamento de erro e respeitar o limite de taxa do Nominatim (>= 1s entre requisições diretas).
- **Segurança no servidor Node (`prod-server.mjs`):** nunca servir arquivos fora de `DIST_DIR` e sempre validar parâmetros de query em `/api/geocode`.
- **Segredos e Infra (`INFRA/`):** nunca versionar `*.tfstate`, `*.tfvars` ou senhas em texto claro em `cloud-config.yaml`.
- **Verificação:** após alterar código ou configurações, rodar `npm run lint`, `npm run test:logic`, `npm run test:stops` e `npm run test:address`.
