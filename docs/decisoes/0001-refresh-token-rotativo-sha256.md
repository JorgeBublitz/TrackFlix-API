# ADR 0001 — Refresh Token persistido com hash SHA-256 e segredos JWT separados

- **Status:** Aceita
- **Contexto:** Sessões baseadas apenas em Access Token longo impedem revogação imediata no logout ou comprometimento, enquanto armazenar Refresh Tokens em texto puro no banco expõe sessões ativas em caso de vazamento de leitura.
- **Decisão:** Emitir pares Access + Refresh Token (`HS256` explícito, `jwtid` único via `crypto.randomUUID()`), usando segredos distintos (`JWT_ACCESS_SECRET` e `JWT_REFRESH_SECRET`), e persistir na tabela `RefreshToken` do Prisma apenas o **hash SHA-256** do refresh token (`hashRefreshToken` em `src/services/auth.service.ts`), rotacionando/revogando no `/api/auth/v2/refresh` e `/api/auth/v2/logout`.
- **Alternativas descartadas:**
  - *JWT stateless único sem tabela de sessão:* impossibilita logout real e revogação seletiva.
  - *Armazenar token bruto no PostgreSQL:* aumenta a superfície de risco em backups e logs.
- **Consequências:**
  - Logout e rotação invalidam o token anterior no PostgreSQL imediatamente.
  - O algoritmo `HS256` é fixado na verificação para evitar ataques de confusão de algoritmo.
