-- Migração 030: Maquinário
--   1. Pedido guarda em qual impressora foi impresso e quantas horas levou
--      (pra saber horas de uso, faturamento e retorno de cada impressora)
--   2. Impressora: horas já impressas antes de usar o sistema + observações
--   3. Tipo de código PEC (peças de reposição: bico, correia, PEI...)
--      — ficam em Custos → Materiais extras, com alerta e lista de compras
-- Pode rodar mais de uma vez sem problema.

ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS impressora_id UUID REFERENCES equipamentos(id) ON DELETE SET NULL;
ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS horas_impressao NUMERIC(8,2);
CREATE INDEX IF NOT EXISTS idx_pedidos_impressora ON pedidos (impressora_id) WHERE impressora_id IS NOT NULL;

ALTER TABLE equipamentos ADD COLUMN IF NOT EXISTS horas_iniciais NUMERIC(10,1) NOT NULL DEFAULT 0;
ALTER TABLE equipamentos ADD COLUMN IF NOT EXISTS observacoes TEXT;

INSERT INTO tipos_codigo (prefixo, descricao)
SELECT 'PEC', 'Peças de reposição (bico, correia, PEI...)'
WHERE NOT EXISTS (SELECT 1 FROM tipos_codigo WHERE prefixo = 'PEC');

-- Conferência
SELECT
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_name = 'pedidos' AND column_name IN ('impressora_id', 'horas_impressao')) AS colunas_pedido_ok,
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_name = 'equipamentos' AND column_name IN ('horas_iniciais', 'observacoes')) AS colunas_equip_ok,
  (SELECT COUNT(*) FROM tipos_codigo WHERE prefixo = 'PEC') AS tipo_pec_ok;
