-- =====================================================================
-- Migração 029 — DeCaires 3D — Agenda com rotinas
--   1. Mais tipos de compromisso e "concluído" nos compromissos
--   2. Rotinas que se repetem (manutenção, estoque, fiscal, financeiro)
--   3. Histórico de cada vez que a rotina foi feita
--   4. Rotinas iniciais + plano de manutenção para cada impressora
-- Idempotente: pode rodar mais de uma vez.
-- =====================================================================

-- 1. Compromissos -------------------------------------------------------
ALTER TABLE agenda_eventos DROP CONSTRAINT IF EXISTS agenda_eventos_tipo_check;
ALTER TABLE agenda_eventos ADD CONSTRAINT agenda_eventos_tipo_check
  CHECK (tipo IN ('entrega', 'manutencao', 'reuniao', 'estoque', 'compra', 'outro'));
ALTER TABLE agenda_eventos ADD COLUMN IF NOT EXISTS concluido BOOLEAN NOT NULL DEFAULT false;

-- 2. Rotinas ------------------------------------------------------------
-- Repete "a cada <intervalo> <unidade>". Em meses, dia_do_mes fixa o dia (ex.: todo dia 20).
CREATE TABLE IF NOT EXISTS rotinas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'outro' CHECK (tipo IN ('manutencao', 'estoque', 'fiscal', 'financeiro', 'outro')),
  equipamento_id UUID REFERENCES equipamentos(id) ON DELETE CASCADE,
  intervalo INT NOT NULL DEFAULT 1 CHECK (intervalo > 0),
  unidade TEXT NOT NULL DEFAULT 'dias' CHECK (unidade IN ('dias', 'semanas', 'meses')),
  dia_do_mes INT CHECK (dia_do_mes BETWEEN 1 AND 31),
  proxima_data DATE NOT NULL DEFAULT CURRENT_DATE,
  ultima_execucao DATE,
  observacoes TEXT,
  ativo BOOLEAN NOT NULL DEFAULT true,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rotinas_proxima_idx ON rotinas (proxima_data) WHERE ativo;

-- 3. Histórico ----------------------------------------------------------
CREATE TABLE IF NOT EXISTS rotina_execucoes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rotina_id UUID NOT NULL REFERENCES rotinas(id) ON DELETE CASCADE,
  data DATE NOT NULL DEFAULT CURRENT_DATE,
  observacao TEXT,
  custo NUMERIC(12,2),
  lancamento_id UUID REFERENCES lancamentos_financeiros(id) ON DELETE SET NULL,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rotina_execucoes_rotina_idx ON rotina_execucoes (rotina_id, data DESC);

-- 4. Rotinas iniciais (só se ainda não houver nenhuma) -------------------
DO $$
DECLARE
  dia20 DATE;
  segunda DATE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM rotinas WHERE equipamento_id IS NULL) THEN
    -- próximo dia 20 (hoje, se ainda não passou)
    dia20 := CASE WHEN EXTRACT(DAY FROM CURRENT_DATE) <= 20
                  THEN date_trunc('month', CURRENT_DATE)::date + 19
                  ELSE (date_trunc('month', CURRENT_DATE) + INTERVAL '1 month')::date + 19 END;
    -- próxima segunda-feira
    segunda := CURRENT_DATE + ((8 - EXTRACT(ISODOW FROM CURRENT_DATE)::int) % 7);
    IF segunda = CURRENT_DATE THEN segunda := CURRENT_DATE; END IF;

    INSERT INTO rotinas (titulo, tipo, intervalo, unidade, dia_do_mes, proxima_data, observacoes) VALUES
      ('Verificar estoque de filamentos', 'estoque', 1, 'semanas', NULL, segunda,
       'Conferir os rolos, atualizar as gramas no Estoque e anotar o que precisa comprar.'),
      ('Pagar o DAS do MEI', 'fiscal', 1, 'meses', 20, dia20,
       'Vence todo dia 20. Gerar a guia no Portal do Empreendedor.'),
      ('Preencher o relatório mensal de receitas (MEI)', 'fiscal', 1, 'meses', 20, dia20,
       'Relatórios → Demonstrativos → Relatório do MEI. Guardar com as notas fiscais.'),
      ('Atualizar o saldo dos investimentos', 'financeiro', 1, 'meses', NULL, CURRENT_DATE + 30,
       'Financeiro → Investimentos → Atualizar saldo, com o valor que aparece no banco.');
  END IF;
END $$;

-- Plano de manutenção para cada impressora que ainda não tem nenhuma rotina
INSERT INTO rotinas (titulo, tipo, equipamento_id, intervalo, unidade, proxima_data, observacoes)
SELECT p.titulo, 'manutencao', e.id, p.intervalo, 'dias', CURRENT_DATE + p.primeira, p.obs
FROM equipamentos e
CROSS JOIN (VALUES
  ('Limpar a mesa e o bico', 7, 0, 'Mesa com álcool isopropílico; tirar resíduo do bico com a impressora quente.'),
  ('Lubrificar eixos e fusos', 30, 7, 'Graxa/óleo próprio nos eixos lineares e no fuso do eixo Z.'),
  ('Verificar correias e parafusos', 30, 14, 'Tensão das correias, parafusos do carro e da mesa, ventoinhas.'),
  ('Trocar o bico e revisar a extrusora', 90, 30, 'Bico gasto causa falha e sub-extrusão. Conferir também a engrenagem da extrusora.')
) AS p(titulo, intervalo, primeira, obs)
WHERE e.tipo = 'impressora'
  AND NOT EXISTS (SELECT 1 FROM rotinas r WHERE r.equipamento_id = e.id);

-- Conferência
SELECT r.tipo, COALESCE(e.nome, '—') AS maquina, r.titulo,
       'a cada ' || r.intervalo || ' ' || r.unidade || COALESCE(' (dia ' || r.dia_do_mes || ')', '') AS repete,
       r.proxima_data
FROM rotinas r LEFT JOIN equipamentos e ON e.id = r.equipamento_id
ORDER BY r.tipo, maquina, r.proxima_data;
