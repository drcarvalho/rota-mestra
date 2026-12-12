---
name: deploy-checklist
description: >-
  Checklist de validação de segurança, testes, Docker e infraestrutura Terraform
  antes de publicar ou atualizar o RotaBoa em produção.
---

# Checklist de Deploy — RotaBoa

Execute estas etapas antes de gerar imagem Docker ou aplicar alterações de infraestrutura:

1. **Testes e Lint**
   - `npm run lint`
   - `npm run test:logic`
   - `npm run test:stops`
   - `npm run test:address`
   - `npm run build`

2. **Servidor de Produção (`prod-server.mjs`)**
   - Confirmar que arquivos estáticos são resolvidos dentro de `DIST_DIR` (sem path traversal).
   - Confirmar que `/health` responde `200` e `/api/geocode` valida `q` e utiliza cache Redis quando `REDIS_URL` estiver definido.

3. **Docker & Compose**
   - `docker-compose.yml`: garantir que a porta `6379` do Redis **não** esteja exposta no host em produção.
   - `Dockerfile`: garantir `npm ci`, usuário não-root (`USER node`) e `HEALTHCHECK`.

4. **Infraestrutura (`INFRA/`)**
   - Verificar com `git status` que nenhum `*.tfstate`, `*.tfvars` ou senha em texto claro será commitado.
