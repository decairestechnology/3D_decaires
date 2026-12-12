-- =====================================================================
-- Migração 028 — DeCaires 3D — Conferência: receita x pagamento
--
-- A partir desta versão, a receita do pedido entra no Financeiro conforme
-- o PAGAMENTO (sinal, parcial, total), não mais cheia na entrega.
--
-- Esta consulta NÃO altera nada. Ela lista os pedidos em que o que entrou
-- no Financeiro não bate com o pagamento marcado no pedido — em geral
-- pedidos antigos que entraram cheios na entrega e ficaram como "Pendente".
--
-- O que fazer com cada linha:
--   • O cliente JÁ pagou  → abra o pedido e marque o pagamento como "Pago"
--                           (ou "Parcial" com o valor). O sistema acerta sozinho.
--   • O cliente NÃO pagou → abra o pedido e salve sem mudar nada: a receita
--                           que entrou a mais sai do caixa e vira "a receber".
-- =====================================================================
WITH pagamentos AS (
  SELECT
    p.id, p.numero, c.nome AS cliente, p.status, p.status_pagamento,
    p.valor::numeric AS valor_pedido,
    CASE
      WHEN p.status_pagamento = 'pago' THEN p.valor::numeric
      WHEN p.status_pagamento = 'parcial' THEN LEAST(GREATEST(COALESCE(p.valor_pago, 0), 0), p.valor)::numeric
      ELSE 0
    END AS pago_no_pedido,
    COALESCE((SELECT SUM(l.valor) FROM lancamentos_financeiros l
              WHERE l.pedido_id = p.id AND l.tipo = 'receita'), 0) AS entrou_no_financeiro
  FROM pedidos p
  LEFT JOIN clientes c ON c.id = p.cliente_id
  WHERE lower(trim(COALESCE(c.nome, ''))) <> 'decaires 3d'
)
SELECT numero AS pedido, cliente, status, status_pagamento,
       valor_pedido, pago_no_pedido, entrou_no_financeiro,
       entrou_no_financeiro - pago_no_pedido AS diferenca
FROM pagamentos
WHERE ABS(entrou_no_financeiro - pago_no_pedido) >= 0.01
ORDER BY numero;
