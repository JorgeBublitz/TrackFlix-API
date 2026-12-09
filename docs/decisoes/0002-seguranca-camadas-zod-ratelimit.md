# ADR 0002 — Defesa em camadas no Express 5 (Helmet, CORS, Zod e Rate Limit duplo)

- **Status:** Aceita
- **Contexto:** Endpoints públicos de autenticação (`/login`, `/register`, `/refresh`) sofrem tentativas de força bruta, enquanto rotas autenticadas e listas públicas precisam de cabeçalhos de segurança, validação estrita de parâmetros e ausência de cache de tokens.
- **Decisão:** Configurar na entrada do Express (`src/app.ts`) uma cadeia explícita:
  - `helmet()` + `Cache-Control: no-store` em `/api` + CORS restrito em produção via `CORS_ORIGIN`.
  - Limite de payload JSON/urlencoded em `100kb` com erro explícito `413` / `400`.
  - **Rate limit em dois níveis:** global (`100 req / 15 min` em `/api`) e estrito (`10 req / 1 min`) nas rotas de autenticação, ignorados apenas quando `NODE_ENV === 'test'`.
  - Validação declarativa com **Zod v4** (`validate.middleware.ts`) antes dos controllers e `AppError` padronizado.
- **Consequências:**
  - Reduz acoplamento de validação dentro dos `services` e garante respostas consistentes documentadas no Swagger (`/api-docs`).
