-- Migração 034 — materiais de uso geral no Estoque
-- O que você usa pra trabalhar mas NÃO vai dentro da peça:
-- álcool isopropílico, cola de mesa, bico, PTFE, lixa, sílica, caixa de envio...
-- Não entram no custo da peça (já viram despesa quando você compra).
-- Pode rodar mais de uma vez sem problema.

CREATE TABLE IF NOT EXISTS materiais_gerais (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome TEXT NOT NULL,
  categoria TEXT NOT NULL DEFAULT 'outros',   -- limpeza, reposicao, ferramentas, armazenamento, envio, outros
  unidade TEXT NOT NULL DEFAULT 'un',
  quantidade NUMERIC(12,2) NOT NULL DEFAULT 0, -- quanto tem agora
  minimo NUMERIC(12,2) NOT NULL DEFAULT 0,     -- abaixo disso entra na lista de compras (0 = sem aviso)
  custo_unitario NUMERIC(12,2) NOT NULL DEFAULT 0, -- preço da última compra, por unidade
  equipamento_id UUID REFERENCES equipamentos(id) ON DELETE SET NULL, -- peça de reposição de qual impressora
  observacoes TEXT,
  atualizado_em TIMESTAMPTZ DEFAULT now(),
  criado_em TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_materiais_gerais_categoria ON materiais_gerais (categoria);

-- Conferência: deve mostrar a tabela nova
SELECT table_name FROM information_schema.tables WHERE table_name = 'materiais_gerais';
