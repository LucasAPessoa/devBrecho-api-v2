-- Setor desativado some da escolha de setor nas bolsas novas.
ALTER TABLE "Setor" ADD COLUMN "ativo" BOOLEAN NOT NULL DEFAULT true;
