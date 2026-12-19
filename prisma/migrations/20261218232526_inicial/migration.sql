-- CreateEnum
CREATE TYPE "BolsaStatus" AS ENUM ('ATIVA', 'DEVOLVIDA', 'DOADA');

-- CreateTable
CREATE TABLE "Setor" (
    "id" SERIAL NOT NULL,
    "nome" TEXT NOT NULL,

    CONSTRAINT "Setor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Fornecedora" (
    "id" SERIAL NOT NULL,
    "codigo" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "telefone" TEXT,

    CONSTRAINT "Fornecedora_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Bolsa" (
    "id" SERIAL NOT NULL,
    "fornecedoraId" INTEGER NOT NULL,
    "setorId" INTEGER NOT NULL,
    "dataEntrada" DATE NOT NULL,
    "dataMensagem" DATE,
    "quantidadeSemCadastro" INTEGER NOT NULL DEFAULT 0,
    "observacoes" TEXT,
    "status" "BolsaStatus" NOT NULL DEFAULT 'ATIVA',
    "arquivadaEm" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Bolsa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Peca" (
    "id" SERIAL NOT NULL,
    "codigo" TEXT NOT NULL,
    "bolsaId" INTEGER NOT NULL,

    CONSTRAINT "Peca_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "nome" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "tokenVersion" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Setor_nome_key" ON "Setor"("nome");

-- CreateIndex
CREATE UNIQUE INDEX "Fornecedora_codigo_key" ON "Fornecedora"("codigo");

-- CreateIndex
CREATE INDEX "Bolsa_fornecedoraId_idx" ON "Bolsa"("fornecedoraId");

-- CreateIndex
CREATE INDEX "Bolsa_setorId_idx" ON "Bolsa"("setorId");

-- CreateIndex
CREATE UNIQUE INDEX "Peca_codigo_key" ON "Peca"("codigo");

-- CreateIndex
CREATE INDEX "Peca_bolsaId_idx" ON "Peca"("bolsaId");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- AddForeignKey
ALTER TABLE "Bolsa" ADD CONSTRAINT "Bolsa_fornecedoraId_fkey" FOREIGN KEY ("fornecedoraId") REFERENCES "Fornecedora"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bolsa" ADD CONSTRAINT "Bolsa_setorId_fkey" FOREIGN KEY ("setorId") REFERENCES "Setor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Peca" ADD CONSTRAINT "Peca_bolsaId_fkey" FOREIGN KEY ("bolsaId") REFERENCES "Bolsa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Regra de negócio no banco: no máximo uma bolsa não arquivada por fornecedora.
CREATE UNIQUE INDEX "bolsa_uma_ativa_por_fornecedora" ON "Bolsa"("fornecedoraId") WHERE "arquivadaEm" IS NULL;

-- Quantidade de peças sem cadastro nunca negativa.
ALTER TABLE "Bolsa" ADD CONSTRAINT "bolsa_quantidade_sem_cadastro_nao_negativa" CHECK ("quantidadeSemCadastro" >= 0);
