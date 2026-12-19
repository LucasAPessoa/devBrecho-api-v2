# DevBrecho API v2

API do backoffice do brechó (bolsas de peças em consignação). Fastify 5, Zod 4, Prisma 7 (`@prisma/adapter-pg`) e Postgres. O contrato HTTP está em `../V2-PLANO.md`.

## Rodar local

Requisitos: Node 22 e um Postgres.

```bash
cp .env.example .env          # preencha DATABASE_URL, DIRECT_URL, JWT_SECRET, CORS_ORIGINS
npm install                   # roda `prisma generate` no postinstall
npm run db:migrate            # aplica as migrations (dev)
npm run seed                  # cria o admin a partir de SEED_ADMIN_EMAIL / SEED_ADMIN_SENHA
npm run dev                   # http://localhost:3333 (Swagger em /docs fora de produção)
```

Para um Postgres local rápido:

```bash
docker run -d --name brecho-pg -e POSTGRES_USER=brecho -e POSTGRES_PASSWORD=brecho -e POSTGRES_DB=brecho -p 5432:5432 postgres:17-alpine
# DATABASE_URL e DIRECT_URL = postgresql://brecho:brecho@localhost:5432/brecho
```

## Scripts

| Script                            | O que faz                                                 |
| --------------------------------- | --------------------------------------------------------- |
| `npm run dev`                     | servidor com reload (tsx)                                 |
| `npm run build` / `npm start`     | gera o client Prisma, empacota com tsup em `dist/` e roda |
| `npm run lint` / `npm run format` | Biome (checa / corrige)                                   |
| `npm run typecheck`               | `tsc --noEmit` (strict)                                   |
| `npm test`                        | Vitest: unitários e integração HTTP contra Postgres real  |
| `npm run db:migrate`              | `prisma migrate dev` (desenvolvimento)                    |
| `npm run db:deploy`               | `prisma migrate deploy` (produção, usa `DIRECT_URL`)      |
| `npm run seed`                    | cria o admin do `.env` (idempotente, não sobrescreve)     |
| `npm run user:create`             | cria usuário (ver abaixo)                                 |
| `npm run user:revogar`            | derruba todas as sessões de um usuário (ver abaixo)       |

## Testes

Os testes de integração precisam de um Postgres **descartável** (os dados são apagados a cada arquivo). Padrão: `postgresql://teste:teste@localhost:54329/brecho_teste`.

```bash
docker run -d --name brecho-v2-pg-test -e POSTGRES_USER=teste -e POSTGRES_PASSWORD=teste \
  -e POSTGRES_DB=brecho_teste -p 54329:5432 postgres:17-alpine
npm test
docker rm -f brecho-v2-pg-test
```

O setup aplica as migrations sozinho e recusa URLs que não sejam locais. O CI (`.github/workflows/ci.yml`) roda lint, typecheck, testes com um service Postgres e build.

## Criar usuário

Não existe cadastro público. Para criar alguém:

```bash
npm run user:create -- --email ana@exemplo.com --nome "Ana"
# pede a senha no terminal; ou passe pela env:
SENHA='uma-senha-forte' npm run user:create -- --email ana@exemplo.com --nome "Ana"
# trocar nome e senha de quem já existe:
npm run user:create -- --email ana@exemplo.com --nome "Ana" --sobrescrever
```

Senha: de 8 a 72 caracteres. Em produção, rode com o `DATABASE_URL` de produção no ambiente.

## Sessões (login salvo)

O login não expira: o JWT não tem `exp`, então a pessoa entra uma vez por aparelho e fica logada. A cada request a API confere se o usuário ainda existe e se a claim `ver` do token bate com `User.tokenVersion`.

Para derrubar todas as sessões de alguém (aparelho perdido, senha vazada):

```bash
npm run user:revogar -- --email ana@exemplo.com
```

Isso incrementa o `tokenVersion` e todos os tokens daquele usuário passam a dar 401. Apagar o usuário tem o mesmo efeito.

> **Atenção:** trocar o `JWT_SECRET` derruba as sessões de **todo mundo** de uma vez (todos precisam entrar de novo).

## Deploy na Vercel

A Vercel detecta o Fastify sozinha: o entrypoint é `src/server.ts`, que chama `app.listen()` ([doc](https://vercel.com/docs/frameworks/backend/fastify)). Não há `vercel.json`.

1. Crie o banco no Neon e copie as duas URLs: a **pooled** (host com `-pooler`) e a **direta**.
2. Aplique as migrations a partir da sua máquina ou do CI, com a URL direta:
   `DIRECT_URL='<url direta>' npm run db:deploy` (na integração Neon da Vercel, a URL direta vem em `DATABASE_URL_UNPOOLED`)
3. Crie o primeiro usuário: `DATABASE_URL='<url>' SEED_ADMIN_EMAIL=... SEED_ADMIN_SENHA=... npm run seed`.
4. Na Vercel, importe o repositório (Framework Preset: Fastify; Root Directory: raiz do repo) e cadastre as env:
   - `DATABASE_URL`: URL **pooled** do Neon
   - `JWT_SECRET`: `openssl rand -base64 48`
   - `CORS_ORIGINS`: URL(s) do front, separadas por vírgula. Para liberar os previews, use um curinga: `https://<projeto-front>-*-<time>.vercel.app`
   - Não cadastre `NODE_ENV`: a Vercel já roda as funções com `production` (o que desliga o Swagger), e forçar no build pode pular as devDependencies.
5. Deploy. O `npm install` roda `prisma generate` no postinstall. Confira `GET /api/health` → `{"status":"ok"}`.

As migrations **não** rodam no build da Vercel: rode `npm run db:deploy` antes de publicar um código que dependa de migration nova.

## Estrutura

```
src/
  server.ts            entrypoint (Vercel e npm start)
  build-app.ts         monta o Fastify (usado também pelos testes)
  features/            auth, setores, fornecedoras, bolsas, prazos, dashboard, health
  lib/                 env, prisma, erros (AppError), datas e regra do prazo
  plugins/             autenticação JWT e tratamento global de erros
prisma/                schema, migrations e seed
scripts/               criar-usuario.ts
tests/                 unit/ e integration/
```
