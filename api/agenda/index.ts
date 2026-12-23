import type { VercelRequest, VercelResponse } from '@vercel/node'
import { neon } from '@neondatabase/serverless'
import { exigirLogin } from '../_lib/auth.js'

if (!process.env.DATABASE_URL) {
  // eslint-disable-next-line no-console
  console.error('[api] DATABASE_URL não encontrada. Confere Vercel → Settings → Environment Variables.')
}

const sql = neon(process.env.DATABASE_URL ?? '')

function param(req: VercelRequest, nome: string): string | undefined {
  const v = req.query[nome]
  return Array.isArray(v) ? v[0] : v
}

const TIPOS_EVENTO = ['entrega', 'manutencao', 'reuniao', 'estoque', 'compra', 'outro']
const TIPOS_ROTINA = ['manutencao', 'estoque', 'fiscal', 'financeiro', 'outro']
const UNIDADES = ['dias', 'semanas', 'meses']

// ---- datas (mesma regra de src/lib/agenda.ts) ----
function partes(iso: string) { const [a, m, d] = iso.slice(0, 10).split('-').map(Number); return { a, m, d } }
function iso(a: number, m: number, d: number) { return `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` }
function ultimoDia(a: number, m: number) { return new Date(Date.UTC(a, m, 0)).getUTCDate() }
function somarDias(data: string, dias: number) {
  const { a, m, d } = partes(data); const dt = new Date(Date.UTC(a, m - 1, d + dias))
  return dt.toISOString().slice(0, 10)
}
function somarMeses(data: string, meses: number, diaFixo?: number | null) {
  const { a, m, d } = partes(data); const alvo = new Date(Date.UTC(a, m - 1 + meses, 1))
  const ano = alvo.getUTCFullYear(); const mes = alvo.getUTCMonth() + 1
  return iso(ano, mes, Math.min(diaFixo ?? d, ultimoDia(ano, mes)))
}
function proximaData(aPartirDe: string, intervalo: number, unidade: string, diaDoMes?: number | null) {
  const n = Math.max(1, Math.floor(intervalo || 1))
  if (unidade === 'dias') return somarDias(aPartirDe, n)
  if (unidade === 'semanas') return somarDias(aPartirDe, n * 7)
  if (diaDoMes) {
    const mesmoMes = somarMeses(aPartirDe, 0, diaDoMes)
    const base = mesmoMes > aPartirDe ? mesmoMes : somarMeses(aPartirDe, 1, diaDoMes)
    return n > 1 ? somarMeses(base, n - 1, diaDoMes) : base
  }
  return somarMeses(aPartirDe, n)
}
/** Data AAAA-MM-DD, venha o DATE do banco como texto ou como objeto Date. */
function isoData(v: unknown): string | null {
  if (!v) return null
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10)
  const t = String(v).slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null
}
function hoje() { return new Date().toISOString().slice(0, 10) }

// Uma rota só, com ?recurso=, pra não passar do limite de 12 funções da Vercel:
//   (padrão)  compromissos da agenda
//   rotinas   rotinas que se repetem (manutenção, estoque, fiscal...)
//   concluir  marca uma rotina como feita e agenda a próxima
//   plano     cria o plano de manutenção padrão de uma impressora
export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Só quem está logado no sistema usa a API (ver api/_lib/auth.ts)
  if (!(await exigirLogin(req, res))) return
  res.setHeader('Cache-Control', 'no-store')
  const id = param(req, 'id')
  const recurso = param(req, 'recurso') ?? 'eventos'
  try {
    if (recurso === 'rotinas') return await rotinas(req, res, id)
    if (recurso === 'concluir') return await concluir(req, res)
    if (recurso === 'plano') return await plano(req, res)
    if (recurso === 'eventos') return await eventos(req, res, id)
    return res.status(400).json({ error: 'recurso inválido' })
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[agenda] erro:', err)
    const msg = err instanceof Error ? err.message : 'erro desconhecido'
    return res.status(500).json({ error: msg.slice(0, 300) })
  }
}

// ---------------------------------------------------------------------
async function eventos(req: VercelRequest, res: VercelResponse, id?: string) {
  if (req.method === 'GET') {
    const linhas = await sql`SELECT * FROM agenda_eventos ORDER BY data, horario NULLS LAST`
    return res.status(200).json(linhas)
  }
  if (req.method === 'POST') {
    const { data, titulo, descricao, tipo, pedido_id, equipamento_id, horario } = req.body ?? {}
    if (!String(titulo ?? '').trim() || !data) return res.status(400).json({ error: 'Informe o título e a data.' })
    const t = TIPOS_EVENTO.includes(tipo) ? tipo : 'outro'
    const [novo] = await sql`
      INSERT INTO agenda_eventos (data, titulo, descricao, tipo, pedido_id, equipamento_id, horario)
      VALUES (${data}, ${titulo}, ${descricao ?? null}, ${t}, ${pedido_id ?? null}, ${equipamento_id ?? null}, ${horario || null})
      RETURNING *
    `
    return res.status(201).json(novo)
  }
  if (req.method === 'PATCH' && id) {
    const b = req.body ?? {}
    const tipo = TIPOS_EVENTO.includes(b.tipo) ? b.tipo : null
    const [atualizado] = await sql`
      UPDATE agenda_eventos SET
        data = COALESCE(${b.data ?? null}, data), titulo = COALESCE(${b.titulo ?? null}, titulo),
        descricao = CASE WHEN ${b.descricao !== undefined} THEN ${b.descricao || null} ELSE descricao END,
        tipo = COALESCE(${tipo}, tipo),
        horario = CASE WHEN ${b.horario !== undefined} THEN ${b.horario || null}::time ELSE horario END,
        concluido = COALESCE(${typeof b.concluido === 'boolean' ? b.concluido : null}, concluido)
      WHERE id = ${id} RETURNING *
    `
    if (!atualizado) return res.status(404).json({ error: 'Compromisso não encontrado' })
    return res.status(200).json(atualizado)
  }
  if (req.method === 'DELETE' && id) {
    await sql`DELETE FROM agenda_eventos WHERE id = ${id}`
    return res.status(204).end()
  }
  return res.status(405).json({ error: 'Método não permitido' })
}

// ---------------------------------------------------------------------
async function rotinas(req: VercelRequest, res: VercelResponse, id?: string) {
  if (req.method === 'GET') {
    const linhas = await sql`
      SELECT r.*, e.nome AS equipamento_nome,
        COALESCE((
          SELECT json_agg(x ORDER BY x.data DESC) FROM (
            SELECT ex.id, ex.data, ex.observacao, ex.custo FROM rotina_execucoes ex
            WHERE ex.rotina_id = r.id ORDER BY ex.data DESC, ex.criado_em DESC LIMIT 60
          ) x
        ), '[]'::json) AS historico,
        (SELECT COUNT(*)::int FROM rotina_execucoes ex WHERE ex.rotina_id = r.id) AS total_execucoes,
        (SELECT COALESCE(SUM(ex.custo), 0) FROM rotina_execucoes ex WHERE ex.rotina_id = r.id) AS total_custo
      FROM rotinas r LEFT JOIN equipamentos e ON e.id = r.equipamento_id
      ORDER BY r.ativo DESC, r.proxima_data
    `
    return res.status(200).json(linhas)
  }
  if (req.method === 'POST' || (req.method === 'PATCH' && id)) {
    const b = req.body ?? {}
    const titulo = String(b.titulo ?? '').trim()
    if (req.method === 'POST' && !titulo) return res.status(400).json({ error: 'Informe o nome da rotina.' })
    const tipo = TIPOS_ROTINA.includes(b.tipo) ? b.tipo : (req.method === 'POST' ? 'outro' : null)
    const unidade = UNIDADES.includes(b.unidade) ? b.unidade : (req.method === 'POST' ? 'dias' : null)
    const intervalo = Number(b.intervalo) > 0 ? Math.floor(Number(b.intervalo)) : (req.method === 'POST' ? 1 : null)
    const diaMes = Number(b.dia_do_mes) >= 1 && Number(b.dia_do_mes) <= 31 ? Math.floor(Number(b.dia_do_mes)) : null
    const proxima = isoData(b.proxima_data)
    if (req.method === 'POST') {
      const [novo] = await sql`
        INSERT INTO rotinas (titulo, tipo, equipamento_id, intervalo, unidade, dia_do_mes, proxima_data, observacoes)
        VALUES (${titulo}, ${tipo}, ${b.equipamento_id || null}, ${intervalo}, ${unidade}, ${unidade === 'meses' ? diaMes : null},
                ${proxima ?? hoje()}, ${b.observacoes || null})
        RETURNING *
      `
      return res.status(201).json(novo)
    }
    const [atualizado] = await sql`
      UPDATE rotinas SET
        titulo = COALESCE(${titulo || null}, titulo),
        tipo = COALESCE(${tipo}, tipo),
        equipamento_id = CASE WHEN ${b.equipamento_id !== undefined} THEN ${b.equipamento_id || null}::uuid ELSE equipamento_id END,
        intervalo = COALESCE(${intervalo}, intervalo),
        unidade = COALESCE(${unidade}, unidade),
        dia_do_mes = CASE WHEN ${b.dia_do_mes !== undefined} THEN ${diaMes} ELSE dia_do_mes END,
        proxima_data = COALESCE(${proxima}::date, proxima_data),
        observacoes = CASE WHEN ${b.observacoes !== undefined} THEN ${b.observacoes || null} ELSE observacoes END,
        ativo = COALESCE(${typeof b.ativo === 'boolean' ? b.ativo : null}, ativo)
      WHERE id = ${id} RETURNING *
    `
    if (!atualizado) return res.status(404).json({ error: 'Rotina não encontrada' })
    if (atualizado.unidade !== 'meses' && atualizado.dia_do_mes) {
      await sql`UPDATE rotinas SET dia_do_mes = NULL WHERE id = ${id}`
    }
    return res.status(200).json(atualizado)
  }
  if (req.method === 'DELETE' && id) {
    await sql`DELETE FROM rotinas WHERE id = ${id}`
    return res.status(204).end()
  }
  return res.status(405).json({ error: 'Método não permitido' })
}

/** Marca a rotina como feita: guarda no histórico, lança o custo (se pedir) e agenda a próxima. */
async function concluir(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' })
  const b = req.body ?? {}
  const [r] = await sql`
    SELECT r.*, e.nome AS equipamento_nome FROM rotinas r LEFT JOIN equipamentos e ON e.id = r.equipamento_id
    WHERE r.id = ${b.rotina_id ?? null}
  `
  if (!r) return res.status(404).json({ error: 'Rotina não encontrada' })
  const data = isoData(b.data) ?? hoje()
  const custo = Number(b.custo) > 0 ? Math.round(Number(b.custo) * 100) / 100 : null

  let lancamentoId: string | null = null
  if (custo && b.lancar_despesa) {
    const categoria = r.tipo === 'manutencao' ? 'manutencao' : r.tipo === 'estoque' ? 'materiais' : r.tipo === 'fiscal' ? 'impostos' : 'outros'
    const descricao = r.equipamento_nome ? `${r.titulo} — ${r.equipamento_nome}` : r.titulo
    const [l] = await sql`
      INSERT INTO lancamentos_financeiros (data, descricao, tipo, valor, categoria)
      VALUES (${data}, ${descricao}, 'despesa', ${custo}, ${categoria}) RETURNING id
    `
    lancamentoId = l.id
  }
  await sql`
    INSERT INTO rotina_execucoes (rotina_id, data, observacao, custo, lancamento_id)
    VALUES (${r.id}, ${data}, ${b.observacao || null}, ${custo}, ${lancamentoId})
  `
  // A próxima conta a partir do dia em que foi feita. Com dia fixo do mês (DAS todo dia 20),
  // fazer adiantado conta como a deste mês: a próxima vai pro mês seguinte.
  // (mesma regra de proximaAposConcluir em src/lib/agenda.ts)
  // Semanal fica presa no dia da semana (todo domingo), mesmo feita com atraso.
  const atual = isoData(r.proxima_data) ?? data
  let proxima: string
  if (r.unidade === 'semanas') {
    proxima = atual
    while (proxima <= data) proxima = somarDias(proxima, Math.max(1, Number(r.intervalo) || 1) * 7)
  } else {
    const base = r.unidade === 'meses' && r.dia_do_mes && atual > data ? atual : data
    proxima = proximaData(base, Number(r.intervalo), r.unidade, r.dia_do_mes)
  }
  const [atualizada] = await sql`
    UPDATE rotinas SET ultima_execucao = ${data}, proxima_data = ${proxima} WHERE id = ${r.id} RETURNING *
  `
  return res.status(200).json({ rotina: atualizada, proxima, lancamento_id: lancamentoId })
}

/** Plano padrão de manutenção para uma impressora (só cria o que ela ainda não tem). */
async function plano(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' })
  const equipamentoId = req.body?.equipamento_id
  const [eq] = await sql`SELECT id, nome FROM equipamentos WHERE id = ${equipamentoId ?? null}`
  if (!eq) return res.status(404).json({ error: 'Equipamento não encontrado' })
  const padrao = [
    { titulo: 'Limpar a mesa e o bico', intervalo: 7, primeira: 0, obs: 'Mesa com álcool isopropílico; tirar resíduo do bico com a impressora quente.' },
    { titulo: 'Lubrificar eixos e fusos', intervalo: 30, primeira: 7, obs: 'Graxa/óleo próprio nos eixos lineares e no fuso do eixo Z.' },
    { titulo: 'Verificar correias e parafusos', intervalo: 30, primeira: 14, obs: 'Tensão das correias, parafusos do carro e da mesa, ventoinhas.' },
    { titulo: 'Trocar o bico e revisar a extrusora', intervalo: 90, primeira: 30, obs: 'Bico gasto causa falha e sub-extrusão. Conferir também a engrenagem da extrusora.' }
  ]
  const existentes = await sql`SELECT lower(titulo) AS t FROM rotinas WHERE equipamento_id = ${eq.id}`
  const ja = new Set(existentes.map(x => x.t))
  let criadas = 0
  for (const p of padrao) {
    if (ja.has(p.titulo.toLowerCase())) continue
    await sql`
      INSERT INTO rotinas (titulo, tipo, equipamento_id, intervalo, unidade, proxima_data, observacoes)
      VALUES (${p.titulo}, 'manutencao', ${eq.id}, ${p.intervalo}, 'dias', ${somarDias(hoje(), p.primeira)}, ${p.obs})
    `
    criadas++
  }
  return res.status(201).json({ criadas })
}
