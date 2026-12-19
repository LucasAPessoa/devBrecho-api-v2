// Env fictícias para testes. Nunca aponte para um banco real.
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "segredo-de-teste-apenas-local-com-32-caracteres-ou-mais";
process.env.CORS_ORIGINS = "http://localhost:5173,https://front.exemplo.com,https://front-*-time.vercel.app";
process.env.DATABASE_URL ??= "postgresql://teste:teste@localhost:54329/brecho_teste";
