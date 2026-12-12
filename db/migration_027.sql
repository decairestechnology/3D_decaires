-- =====================================================================
-- Migração 027 — DeCaires 3D — Orçamento: observações e modo "opções"
--   observacoes: texto livre que sai no PDF e no WhatsApp
--   modo: 'soma'   -> as peças somam (padrão, como sempre foi)
--         'opcoes' -> as peças são alternativas, o cliente escolhe uma
-- Idempotente: pode rodar mais de uma vez.
-- =====================================================================
ALTER TABLE orcamentos_salvos ADD COLUMN IF NOT EXISTS observacoes TEXT;
ALTER TABLE orcamentos_salvos ADD COLUMN IF NOT EXISTS modo TEXT NOT NULL DEFAULT 'soma';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orcamentos_modo_check') THEN
    ALTER TABLE orcamentos_salvos
      ADD CONSTRAINT orcamentos_modo_check CHECK (modo IN ('soma', 'opcoes'));
  END IF;
END $$;

-- Conferência
SELECT modo, COUNT(*) FROM orcamentos_salvos GROUP BY modo;
