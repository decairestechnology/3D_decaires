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
    const equipamentos = await sql`SELECT * FROM equipamentos ORDER BY tipo, nome`
    return res.status(200).json(equipamentos)
  }

  if (req.method === 'POST') {
    const { nome, tipo, valor, aquisicao, status, vida_util_anos, potencia_w, horas_iniciais, observacoes } = req.body
    const [novo] = await sql`
      INSERT INTO equipamentos (nome, tipo, valor, aquisicao, status, vida_util_anos, potencia_w, horas_iniciais, observacoes)
      VALUES (${nome}, ${tipo}, ${valor}, ${aquisicao}, ${status ?? 'OK'}, ${vida_util_anos ?? 3}, ${potencia_w ?? null}, ${Number(horas_iniciais) || 0}, ${observacoes || null})
      RETURNING *
    `
    return res.status(201).json(novo)
  }

  if (req.method === 'PATCH' && id) {
    const { nome, tipo, valor, aquisicao, status, vida_util_anos, potencia_w, horas_iniciais, observacoes } = req.body
    const [atualizado] = await sql`
      UPDATE equipamentos SET
        nome = COALESCE(${nome}, nome), tipo = COALESCE(${tipo}, tipo),
        valor = COALESCE(${valor}, valor), aquisicao = COALESCE(${aquisicao}, aquisicao),
        status = COALESCE(${status}, status), vida_util_anos = COALESCE(${vida_util_anos}, vida_util_anos),
        potencia_w = COALESCE(${potencia_w}, potencia_w),
        horas_iniciais = COALESCE(${horas_iniciais === undefined || horas_iniciais === null || horas_iniciais === '' ? null : Number(horas_iniciais)}, horas_iniciais),
        observacoes = CASE WHEN ${observacoes !== undefined} THEN ${observacoes || null} ELSE observacoes END
      WHERE id = ${id} RETURNING *
    `
    if (!atualizado) return res.status(404).json({ error: 'Equipamento não encontrado' })
    return res.status(200).json(atualizado)
  }

  if (req.method === 'DELETE' && id) {
    await sql`DELETE FROM equipamentos WHERE id = ${id}`
    return res.status(204).end()
  }

  return res.status(405).json({ error: 'Método não permitido' })
}
