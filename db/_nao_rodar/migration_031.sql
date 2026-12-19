-- Migração 031: Configurações guardadas no banco
-- Antes, Markup, tarifa, taxas dos canais etc. ficavam só no navegador: no PC
-- e no celular podiam estar diferentes (e o orçamento saía com preço diferente).
-- Agora ficam aqui e o sistema sincroniza sozinho (quem salvou por último ganha).
-- Pode rodar mais de uma vez sem problema.

CREATE TABLE IF NOT EXISTS configuracoes (
  chave         TEXT PRIMARY KEY,
  valor         JSONB NOT NULL,
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Conferência (a linha aparece depois que você abrir o sistema uma vez)
SELECT chave, atualizado_em FROM configuracoes;
