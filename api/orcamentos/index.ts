import type { VercelRequest, VercelResponse } from '@vercel/node'
import { neon } from '@neondatabase/serverless'
import { exigirLogin } from '../_lib/auth.js'

if (!process.env.DATABASE_URL) {
  // eslint-disable-next-line no-console
  console.error('[api] DATABASE_URL não encontrada. Confere Vercel → Settings → Environment Variables.')
}

const sql = neon(process.env.DATABASE_URL ?? '')

function pegarId(req: VercelRequest): string | undefined {
  const id = req.query.id
  return Array.isArray(id) ? id[0] : id
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Só quem está logado no sistema usa a API (ver api/_lib/auth.ts)
  if (!(await exigirLogin(req, res))) return
  res.setHeader('Cache-Control', 'no-store')
  const id = pegarId(req)

  if (req.method === 'GET') {
    const orcamentos = await sql`
      SELECT o.id, o.cliente_id, c.nome as cliente_nome, o.itens, o.margem,
        o.custo_energia_hora, o.valor_total, o.convertido, o.criado_em,
        o.observacoes, COALESCE(o.modo, 'soma') AS modo,
        o.cobrancas, o.proxima_cobranca, o.cobranca_encerrada
      FROM orcamentos_salvos o
      LEFT JOIN clientes c ON c.id = o.cliente_id
      ORDER BY o.criado_em DESC
    `
    return res.status(200).json(orcamentos)
  }

  if (req.method === 'POST') {
    const { cliente_id, itens, margem, custo_energia_hora, valor_total, observacoes } = req.body
    const modo = req.body.modo === 'opcoes' ? 'opcoes' : 'soma'
    const obs = typeof observacoes === 'string' && observacoes.trim() ? observacoes.trim() : null
    const [novo] = await sql`
      INSERT INTO orcamentos_salvos (cliente_id, itens, margem, custo_energia_hora, valor_total, observacoes, modo)
      VALUES (${cliente_id ?? null}, ${JSON.stringify(itens)}, ${margem}, ${custo_energia_hora}, ${valor_total}, ${obs}, ${modo})
      RETURNING *
    `
    return res.status(201).json(novo)
  }

  // Cobrança do orçamento (Agenda): cobrei / adiar / parar de lembrar
  if (req.method === 'PATCH' && id && req.query.acao === 'cobranca') {
    const { cobrei_em, proxima, encerrar } = req.body ?? {}
    const data = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)
    const dataCobranca = data(cobrei_em)
    const dataProxima = data(proxima)
    if (!dataCobranca && !dataProxima && encerrar === undefined) return res.status(400).json({ error: 'Nada pra mudar' })
    const [atualizado] = await sql`
      UPDATE orcamentos_salvos SET
        cobrancas = CASE WHEN ${dataCobranca}::date IS NULL THEN cobrancas
          ELSE COALESCE(cobrancas, '[]'::jsonb) || jsonb_build_array(${dataCobranca}::text) END,
        proxima_cobranca = COALESCE(${dataProxima}::date, proxima_cobranca),
        cobranca_encerrada = COALESCE(${typeof encerrar === 'boolean' ? encerrar : null}::boolean, cobranca_encerrada)
      WHERE id = ${id}
      RETURNING id, cobrancas, proxima_cobranca, cobranca_encerrada
    `
    if (!atualizado) return res.status(404).json({ error: 'Orçamento não encontrado' })
    return res.status(200).json(atualizado)
  }

  if (req.method === 'PATCH' && id) {
    const { convertido, cliente_id, itens, margem, custo_energia_hora, valor_total, observacoes } = req.body
    const modo = req.body.modo === 'opcoes' || req.body.modo === 'soma' ? req.body.modo : null
    const mexeObs = observacoes !== undefined
    const obs = typeof observacoes === 'string' && observacoes.trim() ? observacoes.trim() : null
    const [atualizado] = await sql`
      UPDATE orcamentos_salvos SET
        convertido = COALESCE(${convertido}, convertido),
        cliente_id = COALESCE(${cliente_id}, cliente_id),
        itens = COALESCE(${itens ? JSON.stringify(itens) : null}, itens),
        margem = COALESCE(${margem}, margem),
        custo_energia_hora = COALESCE(${custo_energia_hora}, custo_energia_hora),
        valor_total = COALESCE(${valor_total}, valor_total),
        observacoes = CASE WHEN ${mexeObs} THEN ${obs} ELSE observacoes END,
        modo = COALESCE(${modo}, modo)
      WHERE id = ${id} RETURNING *
    `
    if (!atualizado) return res.status(404).json({ error: 'Orçamento não encontrado' })
    return res.status(200).json(atualizado)
  }

  if (req.method === 'DELETE' && id) {
    await sql`DELETE FROM orcamentos_salvos WHERE id = ${id}`
    return res.status(204).end()
  }

  return res.status(405).json({ error: 'Método não permitido' })
}
