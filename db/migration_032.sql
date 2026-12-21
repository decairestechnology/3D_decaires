-- Migração 032 — baixa automática dos materiais extras nos pedidos
-- Os extras (ímã, argola, embalagem...) passam a sair do estoque sozinhos,
-- igual ao filamento: quando o pedido vai para "Em produção" (ou direto para "Entregue").
-- Esta coluna marca que a baixa já foi feita, pra não baixar duas vezes.
-- Pode rodar mais de uma vez sem problema.

ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS extras_debitado BOOLEAN NOT NULL DEFAULT false;

-- Conferência: deve mostrar a coluna nova
SELECT column_name, data_type, column_default
FROM information_schema.columns
WHERE table_name = 'pedidos' AND column_name = 'extras_debitado';
