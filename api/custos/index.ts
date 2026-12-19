import type { VercelRequest, VercelResponse } from '@vercel/node'
import { neon } from '@neondatabase/serverless'
import { exigirLogin } from '../_lib/auth.js'

if (!process.env.DATABASE_URL) {
  // eslint-disable-next-line no-console
  console.error('[api] DATABASE_URL não encontrada. Confere Vercel → Settings → Environment Variables.')
}

const sql = neon(process.env.DATABASE_URL ?? '')

function pegarParam(req: VercelRequest, nome: string): string | undefined {
  const v = req.query[nome]
  return Array.isArray(v) ? v[0] : v
}

// Rota combinada: ?tipo=extras (materiais extras), ?tipo=operacionais (custos fixos)
// ou ?tipo=codigos (prefixos de código cadastrados em Configurações)
// Feito assim pra não estourar o limite de 12 funções serverless do plano Hobby da Vercel.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Só quem está logado no sistema usa a API (ver api/_lib/auth.ts)
  if (!(await exigirLogin(req, res))) return
  res.setHeader('Cache-Control', 'no-store')
  const id = pegarParam(req, 'id')
  const tipo = pegarParam(req, 'tipo') ?? 'extras'

  if (tipo !== 'extras' && tipo !== 'operacionais' && tipo !== 'codigos' && tipo !== 'config') {
    return res.status(400).json({ error: 'tipo inválido — use "extras", "operacionais", "codigos" ou "config"' })
  }

  try {
    // ---- Configurações do sistema (Markup, tarifa, dados da empresa...) — iguais no PC e no celular
    if (tipo === 'config') {
      const chave = String(pegarParam(req, 'chave') ?? req.body?.chave ?? '').trim()
      if (!/^[a-z_]{2,40}$/.test(chave)) return res.status(400).json({ error: 'chave inválida' })
      if (req.method === 'GET') {
        const [linha] = await sql`SELECT valor, atualizado_em FROM configuracoes WHERE chave = ${chave}`
        return res.status(200).json({ valor: linha?.valor ?? null, atualizado_em: linha?.atualizado_em ?? null })
      }
      if (req.method === 'POST') {
        const valor = req.body?.valor
        if (!valor || typeof valor !== 'object') return res.status(400).json({ error: 'valor inválido' })
        const json = JSON.stringify(valor)
        if (json.length > 100000) return res.status(413).json({ error: 'configuração grande demais' })
        const [linha] = await sql`
          INSERT INTO configuracoes (chave, valor, atualizado_em) VALUES (${chave}, ${json}::jsonb, now())
          ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor, atualizado_em = now()
          RETURNING atualizado_em
        `
        return res.status(200).json({ ok: true, atualizado_em: linha.atualizado_em })
      }
      return res.status(405).json({ error: 'Método não permitido' })
    }

    if (tipo === 'codigos') {
      if (req.method === 'GET') {
        const linhas = await sql`SELECT * FROM tipos_codigo ORDER BY prefixo`
        return res.status(200).json(linhas)
      }
      if (req.method === 'POST') {
        const prefixo = String(req.body?.prefixo ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
        const descricao = String(req.body?.descricao ?? '').trim()
        if (prefixo.length < 2 || prefixo.length > 6) return res.status(400).json({ error: 'O prefixo precisa ter de 2 a 6 letras ou números (ex: CHV).' })
        if (!descricao) return res.status(400).json({ error: 'Informe a descrição (ex: Chaveiros).' })
        if (prefixo === 'FIL' || prefixo === 'PRD') return res.status(409).json({ error: `${prefixo} já é usado pelo sistema (FIL = filamento, PRD = produto do catálogo).` })
        const [dup] = await sql`SELECT descricao FROM tipos_codigo WHERE prefixo = ${prefixo}`
        if (dup) return res.status(409).json({ error: `O prefixo ${prefixo} já está cadastrado como "${dup.descricao}".` })
        const [novo] = await sql`INSERT INTO tipos_codigo (prefixo, descricao) VALUES (${prefixo}, ${descricao}) RETURNING *`
        return res.status(201).json(novo)
      }
      if (req.method === 'DELETE' && id) {
        await sql`DELETE FROM tipos_codigo WHERE id = ${id}`
        return res.status(204).end()
      }
    }

    if (tipo === 'extras') {
      if (req.method === 'GET') {
        const linhas = await sql`SELECT * FROM materiais_extras ORDER BY nome`
        return res.status(200).json(linhas)
      }
      if (req.method === 'POST') {
        const { nome, unidade, quantidade, quantidade_usada, custo_total, alerta_estoque_baixo, observacoes, codigo } = req.body
        const cod = typeof codigo === 'string' && codigo.trim() ? codigo.trim().toUpperCase() : null
        if (cod) {
          const [dup] = await sql`SELECT nome FROM materiais_extras WHERE codigo = ${cod}`
          if (dup) return res.status(409).json({ error: `O código ${cod} já está em uso em "${dup.nome}".` })
        }
        const [novo] = await sql`
          INSERT INTO materiais_extras (nome, unidade, quantidade, quantidade_usada, custo_total, alerta_estoque_baixo, observacoes, codigo)
          VALUES (${nome}, ${unidade ?? 'un'}, ${quantidade ?? 0}, ${quantidade_usada ?? 0}, ${custo_total ?? 0}, ${alerta_estoque_baixo ?? 0}, ${observacoes ?? null}, ${cod})
          RETURNING *
        `
        return res.status(201).json(novo)
      }
      if (req.method === 'PATCH' && id) {
        const { nome, unidade, quantidade, quantidade_usada, custo_total, alerta_estoque_baixo, observacoes, codigo } = req.body
        const cod = typeof codigo === 'string' && codigo.trim() ? codigo.trim().toUpperCase() : null
        if (cod) {
          const [dup] = await sql`SELECT nome FROM materiais_extras WHERE codigo = ${cod} AND id <> ${id}`
          if (dup) return res.status(409).json({ error: `O código ${cod} já está em uso em "${dup.nome}".` })
        }
        const [atualizado] = await sql`
          UPDATE materiais_extras SET
            codigo = COALESCE(${cod}, codigo),
            nome = COALESCE(${nome}, nome), unidade = COALESCE(${unidade}, unidade),
            quantidade = COALESCE(${quantidade}, quantidade),
            quantidade_usada = COALESCE(${quantidade_usada}, quantidade_usada),
            custo_total = COALESCE(${custo_total}, custo_total),
            alerta_estoque_baixo = COALESCE(${alerta_estoque_baixo}, alerta_estoque_baixo),
            observacoes = COALESCE(${observacoes}, observacoes)
          WHERE id = ${id} RETURNING *
        `
        if (!atualizado) return res.status(404).json({ error: 'Material extra não encontrado' })
        return res.status(200).json(atualizado)
      }
      if (req.method === 'DELETE' && id) {
        await sql`DELETE FROM materiais_extras WHERE id = ${id}`
        return res.status(204).end()
      }
    }

    if (tipo === 'operacionais') {
      if (req.method === 'GET') {
        const linhas = await sql`SELECT * FROM custos_operacionais ORDER BY descricao`
        return res.status(200).json(linhas)
      }
      if (req.method === 'POST') {
        const { descricao, categoria, valor, frequencia, observacoes } = req.body
        const [novo] = await sql`
          INSERT INTO custos_operacionais (descricao, categoria, valor, frequencia, observacoes)
          VALUES (${descricao}, ${categoria ?? 'outros'}, ${valor ?? 0}, ${frequencia ?? 'mensal'}, ${observacoes ?? null})
          RETURNING *
        `
        return res.status(201).json(novo)
      }
      if (req.method === 'PATCH' && id) {
        const { descricao, categoria, valor, frequencia, observacoes } = req.body
        const [atualizado] = await sql`
          UPDATE custos_operacionais SET
            descricao = COALESCE(${descricao}, descricao), categoria = COALESCE(${categoria}, categoria),
            valor = COALESCE(${valor}, valor), frequencia = COALESCE(${frequencia}, frequencia),
            observacoes = COALESCE(${observacoes}, observacoes)
          WHERE id = ${id} RETURNING *
        `
        if (!atualizado) return res.status(404).json({ error: 'Custo operacional não encontrado' })
        return res.status(200).json(atualizado)
      }
      if (req.method === 'DELETE' && id) {
        await sql`DELETE FROM custos_operacionais WHERE id = ${id}`
        return res.status(204).end()
      }
    }

    return res.status(405).json({ error: 'Método não permitido' })
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[custos] erro:', err)
    const msg = err instanceof Error ? err.message : 'erro desconhecido'
    return res.status(500).json({ error: msg })
  }
}
