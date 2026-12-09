<div align="center">

<img src="./assets/banner.svg" alt="TrackFlix API Architecture Banner" width="100%" />

# TrackFlix API

**API REST para gerenciamento de favoritos, watchlist, histórico, comentários e rede de amigos integrada a IDs de filmes e séries (TMDB).**

[![CI](https://github.com/JorgeBublitz/trackflix-api/actions/workflows/ci.yml/badge.svg)](https://github.com/JorgeBublitz/trackflix-api/actions/workflows/ci.yml)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-Express_5-339933?style=flat-square&logo=node.js&logoColor=white)](https://expressjs.com/)
[![Prisma](https://img.shields.io/badge/Prisma-6-2D3748?style=flat-square&logo=prisma&logoColor=white)](https://www.prisma.io/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-4169E1?style=flat-square&logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Zod](https://img.shields.io/badge/Zod-4-3E67B1?style=flat-square&logo=zod&logoColor=white)](https://zod.dev/)
[![Vitest](https://img.shields.io/badge/Vitest-3-6E9F18?style=flat-square&logo=vitest&logoColor=white)](https://vitest.dev/)

[Visão Geral](#visão-geral) · [Funcionalidades](#funcionalidades) · [Arquitetura](#arquitetura) · [Endpoints](#principais-endpoints) · [Segurança](#segurança--qualidade) · [Como Rodar](#como-rodar)

</div>

---

## Case em 5 frases

1. **Problema:** Aplicações de catálogo audiovisual precisam gerenciar autenticação segura, listas pessoais/públicas e interações sociais sem expor dados sensíveis ou permitir sessões não revogáveis.
2. **Solução:** Desenvolvi uma API REST versionada (`/api/*/v2`) em Node.js, Express 5, TypeScript, Prisma e PostgreSQL 17 com 31 endpoints documentados em Swagger (`/api-docs`).
3. **Decisão-chave:** Separei Access e Refresh Tokens (`HS256`) persistindo apenas o hash SHA-256 no banco e isolei validação Zod v4 + rate limiting em dois níveis na borda do Express — veja [docs/decisoes/](./docs/decisoes/).
4. **Prova real de qualidade:** Pipeline no GitHub Actions validando `prisma migrate diff` contra PostgreSQL, `typecheck`, `lint`, testes de integração (`Vitest` + `Supertest`) e `build`.
5. **Próximo passo natural:** Adicionar cache distribuído (Redis) para listagens públicas mais acessadas e paginação por cursor em comentários.

---

## Visão Geral

A **TrackFlix API** é um backend RESTful em Node.js, Express 5, TypeScript, Prisma e PostgreSQL voltado para plataformas de acompanhamento audiovisual. Ela gerencia autenticação com Access + Refresh Token, listas pessoais e públicas (`favorites`, `watchlist`, `history`) baseadas em `crossoverId` (IDs de obras na TMDB), sistema de comentários com curtidas e conexões entre amigos.

## Funcionalidades

- **Autenticação JWT Completa (`/api/auth/v2`):** cadastro, login, renovação de sessão via refresh token persistido no PostgreSQL, logout com revogação, perfil autenticado (`/me`), busca e manutenção de usuários.
- **Listas Audiovisuais (Privadas e Públicas):** gerenciamento de favoritos, watchlist e histórico por `crossoverId` com unicidade composta (`[userId, crossoverId]`) e endpoints públicos para visualização de listas de outros usuários.
- **Comentários e Interações:** publicação, listagem por obra (`crossoverId`), edição, exclusão pelo autor e ações de curtir (`like`) e descurtir (`unlike`).
- **Rede de Amigos:** adição, remoção e listagem privada/pública de amizades entre usuários.
- **Documentação OpenAPI:** Swagger UI disponível em `/api-docs`.

## Arquitetura

```mermaid
flowchart LR
    Client["Cliente Web / Mobile"] --> App["Express 5\nHelmet · RateLimit · CORS · no-store"]
    App --> Routes["Routes (/api/*/v2)\nauthMiddleware · validate (Zod)"]
    Routes --> Controllers["Controllers\n(Auth, Lists, Comments, Friends)"]
    Controllers --> Services["Services\n(Regras de Negócio + JwtUtil/HashUtil)"]
    Services --> Prisma["Prisma ORM"]
    Prisma --> DB[("PostgreSQL")]
```

```text
trackflix-api/
├── .github/workflows/ci.yml      # Pipeline CI (Postgres 16, migrate diff, typecheck, lint, test, build)
├── prisma/
│   ├── schema.prisma             # User, Favorite, Watchlist, History, Comment, Friends, RefreshToken
│   └── migrations/               # Migrations SQL versionadas
├── src/
│   ├── config/                   # env.ts e prisma.ts
│   ├── controllers/              # auth, favorite, watchList, history, comment, friends
│   ├── docs/                     # auth.swagger.yaml, components.swagger.yaml, lists.swagger.yaml
│   ├── middlewares/              # auth.middleware.ts, validate.middleware.ts
│   ├── routes/
│   │   ├── index.ts              # Prefixo /api
│   │   └── v2/                   # Rotas versionadas v2 por domínio
│   ├── services/                 # Regras de negócio e persistência via Prisma
│   ├── types/                    # jwt.types.ts
│   ├── utils/                    # app-error, handle-error, hash.util, jwt.util, zod schemas
│   ├── app.ts                    # Middlewares globais, Swagger e tratamento de erros
│   ├── server.ts                 # Servidor HTTP e graceful shutdown
│   └── swaggerConfig.ts
├── tests/                        # auth.test.ts, lists.test.ts (Vitest + Supertest)
├── Dockerfile
└── docker-compose.yml            # PostgreSQL 17 + API
```

## Principais Endpoints

| Método | Rota | Autenticação | Descrição |
| :--- | :--- | :---: | :--- |
| `GET` | `/health` e `/` | Pública | Health check da API |
| `GET` | `/api-docs` | Pública | Documentação interativa Swagger UI |
| `POST` | `/api/auth/v2/register` | Pública | Registra novo usuário |
| `POST` | `/api/auth/v2/login` | Pública | Autentica e retorna Access + Refresh Token |
| `POST` | `/api/auth/v2/refresh` | Refresh Token | Emite novo par de tokens |
| `POST` | `/api/auth/v2/logout` | Bearer JWT | Revoga o refresh token informado |
| `GET` | `/api/auth/v2/me` | Bearer JWT | Retorna dados do usuário autenticado |
| `GET` / `PUT` / `DELETE` | `/api/auth/v2/users`, `/getByName`, `/users/:id` | Bearer JWT | Consulta, busca por nome, atualização e remoção de usuários |
| `POST` / `GET` / `DELETE` | `/api/favorites/v2/favorite` | Bearer JWT | Adiciona, lista ou remove favoritos |
| `GET` | `/api/favorites/v2/publicFavorite` | Pública | Lista favoritos públicos de um usuário |
| `POST` / `GET` / `DELETE` | `/api/watchList/v2/watchlist` | Bearer JWT | Adiciona, lista ou remove itens da watchlist |
| `GET` | `/api/watchList/v2/publicWatchlist` | Pública | Lista watchlist pública de um usuário |
| `POST` / `GET` / `DELETE` | `/api/history/v2/history` | Bearer JWT | Registra, lista ou limpa o histórico |
| `GET` | `/api/history/v2/publicHistory` | Pública | Lista histórico público de um usuário |
| `POST` / `GET` / `PUT` / `DELETE` | `/api/comments/v2/comments` (`/:crossoverId`, `/:commentId`) | Mista (`GET` público) | Cria, lista por obra, edita e remove comentários |
| `POST` | `/api/comments/v2/comments/:commentId/like` e `/unlike` | Bearer JWT | Adiciona ou remove curtida em comentário |
| `POST` / `DELETE` / `GET` | `/api/friends/v2/friends` (`/:friendId`) e `/publicFriends` | Mista (`publicFriends` público) | Gerencia e lista amizades |

## Segurança & Qualidade

- **Access & Refresh Tokens (`HS256`):** segredos separados (`JWT_ACCESS_SECRET` e `JWT_REFRESH_SECRET`), verificação restrita a `algorithms: ['HS256']`, `jwtid` único via `crypto.randomUUID()` e persistência de refresh tokens em tabela dedicada (`RefreshToken`).
- **Rate Limiting Dedicado:** limite global de `100 req / 15 min` em `/api` e limite estrito de `10 req / 1 min` em `/api/auth/v2/login`, `/register` e `/refresh`.
- **Proteção HTTP:** `helmet()`, limite de corpo de `100kb` com respostas explícitas `413` / `400` para payload grande ou JSON malformado, `Cache-Control: no-store` em `/api` e CORS configurável via `CORS_ORIGIN`.
- **Validação e Criptografia:** senhas com `bcryptjs` e validação de entrada com Zod v4 (`body` e `params`).
- **Testes e CI:** testes de integração (`tests/auth.test.ts`, `tests/lists.test.ts`) com Vitest + Supertest e pipeline no GitHub Actions validando migrations (`prisma migrate diff`), `typecheck`, `lint`, `test` e `build`.

## Como Rodar

### Com Docker Compose (recomendado)

```bash
docker compose up --build
```

A API ficará acessível em `http://localhost:3000` e o Swagger UI em `http://localhost:3000/api-docs`.

### Execução Local

```bash
cp .env.example .env
# Configure DATABASE_URL, DIRECT_URL, JWT_ACCESS_SECRET e JWT_REFRESH_SECRET

npm install
npm run prisma:generate
npm run prisma:deploy
npm run dev
```

### Scripts úteis

| Comando | Descrição |
| :--- | :--- |
| `npm run dev` | Inicia em modo desenvolvimento (`nodemon` + `ts-node`) |
| `npm test` | Executa a suíte de testes (`vitest run`) |
| `npm run typecheck` | Verifica tipos TypeScript (`tsc --noEmit`) |
| `npm run lint` | Executa ESLint |
| `npm run build` / `npm start` | Compila com `tsc` e executa `dist/server.js` |
| `npm run prisma:migrate` | Executa `prisma migrate dev` |

---

## Decisões de Arquitetura (ADRs)

- [ADR 0001 — Refresh Token persistido com hash SHA-256 e segredos JWT separados](./docs/decisoes/0001-refresh-token-rotativo-sha256.md)
- [ADR 0002 — Defesa em camadas no Express 5 (Helmet, CORS, Zod e Rate Limit duplo)](./docs/decisoes/0002-seguranca-camadas-zod-ratelimit.md)

---

Desenvolvido por Jorge Bublitz
