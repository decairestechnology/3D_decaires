-- Migração 033 — cobrança de orçamentos na Agenda
-- Guarda quando você cobrou o cliente e quando é o próximo lembrete.
-- cobrancas: lista das datas em que você cobrou (fica registrado na Agenda)
-- proxima_cobranca: data do próximo lembrete (vazio = o prazo normal depois do orçamento)
-- cobranca_encerrada: true quando você escolhe "parar de lembrar"
-- Pode rodar mais de uma vez sem problema.

ALTER TABLE orcamentos_salvos ADD COLUMN IF NOT EXISTS cobrancas JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE orcamentos_salvos ADD COLUMN IF NOT EXISTS proxima_cobranca DATE;
ALTER TABLE orcamentos_salvos ADD COLUMN IF NOT EXISTS cobranca_encerrada BOOLEAN NOT NULL DEFAULT false;

-- Conferência: deve mostrar as 3 colunas
SELECT column_name, data_type FROM information_schema.columns
WHERE table_name = 'orcamentos_salvos' AND column_name IN ('cobrancas', 'proxima_cobranca', 'cobranca_encerrada')
ORDER BY column_name;
