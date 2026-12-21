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

interface MaterialUsado { material_id: string; peso_g: number }
/** Material extra usado em UMA unidade do item (ímã, argola, embalagem...). */
interface ExtraUsado { extra_id: string; quantidade: number }
interface ItemPedido {
  id: string
  origem: 'catalogo' | 'estoque' | 'manual'
  nome: string
  quantidade: number
  valor_unitario: number
  catalogo_produto_id?: string | null
  produto_pronto_id?: string | null
  materiais?: MaterialUsado[]
  extras?: ExtraUsado[]
  link_arquivo?: string | null
  observacoes?: string | null
}

interface PedidoDB {
  itens?: ItemPedido[] | null
  materiais_usados?: MaterialUsado[] | null
  material_id?: string | null
  peso_filamento_g?: string | number | null
  peca?: string
  valor?: string | number
}

/**
 * Devolve os itens do pedido. Pedidos antigos (de antes do multi-item) não têm
 * a lista, então montamos um item único a partir dos campos antigos.
 */
function itensDoPedido(p: PedidoDB): ItemPedido[] {
  if (p.itens && p.itens.length > 0) return p.itens
  const materiais = p.materiais_usados && p.materiais_usados.length > 0
    ? p.materiais_usados
    : (p.material_id && p.peso_filamento_g ? [{ material_id: p.material_id, peso_g: Number(p.peso_filamento_g) }] : [])
  return [{
    id: 'legado',
    origem: 'manual',
    nome: p.peca ?? 'Item',
    quantidade: 1,
    valor_unitario: Number(p.valor ?? 0),
    materiais
  }]
}

/** Soma o filamento de todos os itens que precisam ser produzidos (não vêm do estoque pronto). */
function filamentoAProduzir(itens: ItemPedido[]): MaterialUsado[] {
  const totais: Record<string, number> = {}
  for (const item of itens) {
    if (item.origem === 'estoque') continue
    for (const m of item.materiais ?? []) {
      totais[m.material_id] = (totais[m.material_id] ?? 0) + Number(m.peso_g) * Number(item.quantidade || 1)
    }
  }
  return Object.entries(totais).map(([material_id, peso_g]) => ({ material_id, peso_g }))
}

/** Soma os materiais extras de todos os itens que precisam ser produzidos (quantidade por unidade × quantidade do item). */
function extrasAProduzir(itens: ItemPedido[]): ExtraUsado[] {
  const totais: Record<string, number> = {}
  for (const item of itens) {
    if (item.origem === 'estoque') continue
    for (const e of item.extras ?? []) {
      const q = Number(e.quantidade) * Number(item.quantidade || 1)
      if (e.extra_id && q > 0) totais[e.extra_id] = (totais[e.extra_id] ?? 0) + q
    }
  }
  return Object.entries(totais).map(([extra_id, quantidade]) => ({ extra_id, quantidade }))
}

/** Tira (sinal 1) ou devolve (sinal -1) os extras do estoque. */
async function moverExtras(extras: ExtraUsado[], sinal: 1 | -1) {
  for (const e of extras) {
    await sql`UPDATE materiais_extras SET quantidade_usada = quantidade_usada + ${sinal * e.quantidade} WHERE id = ${e.extra_id}`
  }
}

function valorTotal(itens: ItemPedido[]): number {
  return itens.reduce((s, i) => s + Number(i.valor_unitario) * Number(i.quantidade || 1), 0)
}


/**
 * Roda as automações de mudança de status. Fica numa função separada porque
 * precisa valer tanto pro PATCH (avançar fase) quanto pro POST (criar pedido
 * já com status adiantado) — antes só o PATCH rodava, e pedido criado direto
 * como "Entregue" não baixava estoque nem lançava receita.
 */
async function rodarAutomacoes(pedidoId: string, statusNovo: string) {
  const [p] = await sql`
    SELECT id, numero, cliente_id, status, valor, material, itens, materiais_usados,
      material_id, peso_filamento_g, peca,
      material_debitado, extras_debitado, produto_gerado, receita_lancada, estoque_pronto_baixado
    FROM pedidos WHERE id = ${pedidoId}
  `
  if (!p) return

  // ---- Em produção: abate o filamento de tudo que precisa ser impresso
  if (statusNovo === 'producao' && !p.material_debitado) {
    const aDebitar = filamentoAProduzir(itensDoPedido(p))
    if (aDebitar.length > 0) {
      for (const m of aDebitar) {
        await sql`UPDATE materiais SET estoque_g = estoque_g - ${m.peso_g} WHERE id = ${m.material_id}`
      }
      await sql`UPDATE pedidos SET material_debitado = true WHERE id = ${pedidoId}`
    }
  }
  // ---- Em produção: abate também os materiais extras (ímã, argola, embalagem...)
  if (statusNovo === 'producao' && !p.extras_debitado) {
    const extras = extrasAProduzir(itensDoPedido(p))
    if (extras.length > 0) {
      await moverExtras(extras, 1)
      await sql`UPDATE pedidos SET extras_debitado = true WHERE id = ${pedidoId}`
    }
  }

  if (statusNovo !== 'entregue') return

  const listaEntrega = itensDoPedido(p)
  const [cliente] = await sql`SELECT nome FROM clientes WHERE id = ${p.cliente_id}`
  const producaoInterna = !!cliente && cliente.nome.toLowerCase().trim() === 'decaires 3d'

  // ---- Pedido que pulou a fase de produção: abate o filamento agora
  if (!p.material_debitado) {
    const aDebitar = filamentoAProduzir(listaEntrega)
    if (aDebitar.length > 0) {
      for (const m of aDebitar) {
        await sql`UPDATE materiais SET estoque_g = estoque_g - ${m.peso_g} WHERE id = ${m.material_id}`
      }
      await sql`UPDATE pedidos SET material_debitado = true WHERE id = ${pedidoId}`
    }
  }
  if (!p.extras_debitado) {
    const extras = extrasAProduzir(listaEntrega)
    if (extras.length > 0) {
      await moverExtras(extras, 1)
      await sql`UPDATE pedidos SET extras_debitado = true WHERE id = ${pedidoId}`
    }
  }

  // ---- Baixa do estoque de produtos prontos (itens de pronta entrega)
  if (!p.estoque_pronto_baixado) {
    const doEstoque = listaEntrega.filter(i => i.origem === 'estoque' && i.produto_pronto_id)
    for (const item of doEstoque) {
      await sql`
        UPDATE produtos_prontos SET quantidade = GREATEST(quantidade - ${item.quantidade}, 0)
        WHERE id = ${item.produto_pronto_id}
      `
    }
    if (doEstoque.length > 0) {
      await sql`UPDATE pedidos SET estoque_pronto_baixado = true WHERE id = ${pedidoId}`
    }
  }

  // ---- Produção pro estoque próprio: cliente "DeCaires 3D" vira produto pronto
  if (!p.produto_gerado && producaoInterna) {
    for (const item of listaEntrega) {
      if (item.origem === 'estoque') continue
      let custoUnitario = 0
      for (const m of item.materiais ?? []) {
        const [mat] = await sql`SELECT preco_kg FROM materiais WHERE id = ${m.material_id}`
        if (mat) custoUnitario += (Number(m.peso_g) / 1000) * Number(mat.preco_kg)
      }
      for (const e of item.extras ?? []) {
        const [ex] = await sql`SELECT custo_total, quantidade FROM materiais_extras WHERE id = ${e.extra_id}`
        if (ex && Number(ex.quantidade) > 0) custoUnitario += (Number(ex.custo_total) / Number(ex.quantidade)) * Number(e.quantidade)
      }
      // Se a peça já existe no estoque, soma na quantidade em vez de duplicar
      const [existente] = item.catalogo_produto_id
        ? await sql`SELECT id FROM produtos_prontos WHERE catalogo_produto_id = ${item.catalogo_produto_id} LIMIT 1`
        : await sql`SELECT id FROM produtos_prontos WHERE catalogo_produto_id IS NULL AND lower(trim(nome)) = lower(trim(${item.nome})) LIMIT 1`

      if (existente) {
        await sql`
          UPDATE produtos_prontos SET
            quantidade = quantidade + ${item.quantidade},
            custo_unitario = ${custoUnitario},
            preco_venda = ${item.valor_unitario}
          WHERE id = ${existente.id}
        `
      } else {
        await sql`
          INSERT INTO produtos_prontos (nome, material, quantidade, custo_unitario, preco_venda, pedido_origem_id, catalogo_produto_id)
          VALUES (${item.nome}, ${p.material ?? null}, ${item.quantidade}, ${custoUnitario}, ${item.valor_unitario}, ${pedidoId}, ${item.catalogo_produto_id ?? null})
        `
      }
    }
    await sql`UPDATE pedidos SET produto_gerado = true WHERE id = ${pedidoId}`
  }

}

/**
 * Quanto do pedido o cliente já pagou, pelos campos de pagamento.
 * pago = tudo; parcial = o valor informado (até o total); pendente = nada.
 */
/** Data AAAA-MM-DD, venha o DATE do banco como texto ou como objeto Date. */
function isoData(v: unknown): string | null {
  if (!v) return null
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10)
  const t = String(v).slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null
}

function valorRecebido(p: { valor: string | number; status_pagamento?: string | null; valor_pago?: string | number | null }): number {
  const total = Number(p.valor) || 0
  if (p.status_pagamento === 'pago') return total
  if (p.status_pagamento === 'parcial') return Math.min(Math.max(Number(p.valor_pago) || 0, 0), total)
  return 0
}

/**
 * Deixa a receita do pedido no Financeiro igual ao que o cliente já pagou.
 * Antes a receita entrava cheia na entrega, mesmo sem pagamento — o caixa
 * ficava maior do que era e o "a receber" contava o mesmo valor de novo.
 * Agora: pagou um sinal, entra o sinal; pagou o resto, entra o resto.
 */
async function sincronizarReceita(pedidoId: string) {
  const [p] = await sql`
    SELECT p.id, p.numero, p.valor, p.status, p.status_pagamento, p.valor_pago, p.data_pagamento, c.nome AS cliente_nome
    FROM pedidos p LEFT JOIN clientes c ON c.id = p.cliente_id
    WHERE p.id = ${pedidoId}
  `
  if (!p) return
  // Produção pro estoque próprio não é venda.
  if ((p.cliente_nome ?? '').toLowerCase().trim() === 'decaires 3d') return

  const recebido = Math.round(valorRecebido({ valor: p.valor, status_pagamento: p.status_pagamento, valor_pago: p.valor_pago }) * 100) / 100
  const [{ lancado }] = await sql`
    SELECT COALESCE(SUM(valor), 0) AS lancado FROM lancamentos_financeiros
    WHERE pedido_id = ${pedidoId} AND tipo = 'receita'
  `
  const diferenca = Math.round((recebido - Number(lancado)) * 100) / 100
  if (Math.abs(diferenca) < 0.01) return

  const hoje = new Date().toISOString().slice(0, 10)
  const data = isoData(p.data_pagamento) ?? hoje
  const quem = p.cliente_nome ?? 'cliente'

  if (diferenca > 0) {
    // O resto de um pedido que já tinha sinal foi pago agora, não na data do sinal.
    const dataLanc = Number(lancado) > 0 ? hoje : data
    const parte = recebido < Number(p.valor) ? 'Pagamento parcial' : Number(lancado) > 0 ? 'Restante' : 'Venda'
    await sql`
      INSERT INTO lancamentos_financeiros (data, descricao, tipo, valor, categoria, pedido_id)
      VALUES (${dataLanc}, ${`${parte} — ${quem} (pedido #${p.numero})`}, 'receita', ${diferenca}, 'vendas', ${pedidoId})
    `
  } else {
    // O pagamento foi corrigido pra menos: refaz a receita do pedido com o valor certo,
    // mantendo a data do primeiro lançamento.
    const [primeiro] = await sql`
      SELECT MIN(data) AS data FROM lancamentos_financeiros WHERE pedido_id = ${pedidoId} AND tipo = 'receita'
    `
    await sql`DELETE FROM lancamentos_financeiros WHERE pedido_id = ${pedidoId} AND tipo = 'receita'`
    if (recebido > 0) {
      await sql`
        INSERT INTO lancamentos_financeiros (data, descricao, tipo, valor, categoria, pedido_id)
        VALUES (${isoData(primeiro?.data) ?? data}, ${`Venda — ${quem} (pedido #${p.numero})`}, 'receita', ${recebido}, 'vendas', ${pedidoId})
      `
    }
  }
  await sql`UPDATE pedidos SET receita_lancada = ${recebido > 0} WHERE id = ${pedidoId}`
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Só quem está logado no sistema usa a API (ver api/_lib/auth.ts)
  if (!(await exigirLogin(req, res))) return
  res.setHeader('Cache-Control', 'no-store')
  const id = pegarId(req)

  if (req.method === 'GET') {
    const pedidos = await sql`
      SELECT p.id, p.numero, p.cliente_id, c.nome as cliente_nome, p.peca, p.material, p.valor, p.prazo, p.status,
        p.material_id, m.nome as material_nome, p.peso_filamento_g, p.link_arquivo, p.observacoes,
        p.catalogo_produto_id, p.materiais_usados, p.itens,
        p.status_pagamento, p.forma_pagamento, p.valor_pago, p.data_pagamento, p.criado_em,
        p.impressora_id, p.horas_impressao
      FROM pedidos p
      JOIN clientes c ON c.id = p.cliente_id
      LEFT JOIN materiais m ON m.id = p.material_id
      ORDER BY p.criado_em DESC
    `
    return res.status(200).json(pedidos)
  }

  if (req.method === 'POST') {
    const {
      cliente_id, peca, material, valor, prazo, status, material_id, peso_filamento_g,
      link_arquivo, observacoes, catalogo_produto_id, materiais_usados, itens,
      status_pagamento, forma_pagamento, valor_pago, data_pagamento, impressora_id, horas_impressao
    } = req.body

    const listaItens: ItemPedido[] = itens ?? []
    // Mantém os campos antigos preenchidos com o primeiro item, pra telas que ainda os leem
    const primeiro = listaItens[0]
    const primeiroMaterial = primeiro?.materiais?.[0]
    const total = listaItens.length > 0 ? valorTotal(listaItens) : Number(valor ?? 0)
    const resumoPeca = listaItens.length > 0
      ? listaItens.map(i => (i.quantidade > 1 ? `${i.nome} (x${i.quantidade})` : i.nome)).join(', ')
      : peca

    const [novo] = await sql`
      INSERT INTO pedidos (
        cliente_id, peca, material, valor, prazo, status, material_id, peso_filamento_g,
        link_arquivo, observacoes, catalogo_produto_id, materiais_usados, itens,
        status_pagamento, forma_pagamento, valor_pago, data_pagamento, impressora_id, horas_impressao
      )
      VALUES (
        ${cliente_id}, ${resumoPeca}, ${material ?? null}, ${total}, ${prazo}, ${status},
        ${primeiroMaterial?.material_id ?? material_id ?? null},
        ${primeiroMaterial?.peso_g ?? peso_filamento_g ?? null},
        ${primeiro?.link_arquivo ?? link_arquivo ?? null}, ${observacoes ?? null},
        ${primeiro?.catalogo_produto_id ?? catalogo_produto_id ?? null},
        ${JSON.stringify(materiais_usados ?? primeiro?.materiais ?? [])},
        ${JSON.stringify(listaItens)},
        ${status_pagamento ?? 'pendente'}, ${forma_pagamento ?? null},
        ${valor_pago ?? 0}, ${data_pagamento ?? null},
        ${impressora_id || null}, ${Number(horas_impressao) > 0 ? Number(horas_impressao) : null}
      )
      RETURNING *
    `
    // Pedido pode ser criado já como "Em produção" ou "Entregue" — roda as
    // automações na hora, senão o estoque e o financeiro não acompanham.
    await rodarAutomacoes(novo.id, novo.status)
    await sincronizarReceita(novo.id)
    const [comAutomacao] = await sql`SELECT * FROM pedidos WHERE id = ${novo.id}`
    return res.status(201).json(comAutomacao ?? novo)
  }

  if (req.method === 'PATCH' && id) {
    const {
      status, valor, prazo, peca, material, cliente_id, material_id, peso_filamento_g,
      link_arquivo, observacoes, catalogo_produto_id, materiais_usados, itens,
      status_pagamento, forma_pagamento, valor_pago, data_pagamento, impressora_id, horas_impressao
    } = req.body
    // Impressora e horas podem ser limpas (vazio = sem impressora); só mexe se vierem no corpo.
    const mexeImpressora = Object.prototype.hasOwnProperty.call(req.body ?? {}, 'impressora_id')
    const mexeHoras = Object.prototype.hasOwnProperty.call(req.body ?? {}, 'horas_impressao')

    const [antes] = await sql`
      SELECT status, material_debitado, extras_debitado, material_id, peso_filamento_g, materiais_usados, itens,
        peca, valor, estoque_pronto_baixado
      FROM pedidos WHERE id = ${id}
    `

    const listaItens: ItemPedido[] | null = itens ?? null
    const primeiro = listaItens?.[0]
    const primeiroMaterial = primeiro?.materiais?.[0]
    const totalCalculado = listaItens ? valorTotal(listaItens) : null
    const resumoPeca = listaItens
      ? listaItens.map(i => (i.quantidade > 1 ? `${i.nome} (x${i.quantidade})` : i.nome)).join(', ')
      : null

    const [atualizado] = await sql`
      UPDATE pedidos SET
        status = COALESCE(${status}, status),
        valor = COALESCE(${totalCalculado ?? valor}, valor),
        prazo = COALESCE(${prazo}, prazo),
        peca = COALESCE(${resumoPeca ?? peca}, peca),
        material = COALESCE(${material}, material),
        cliente_id = COALESCE(${cliente_id}, cliente_id),
        material_id = COALESCE(${primeiroMaterial?.material_id ?? material_id}, material_id),
        peso_filamento_g = COALESCE(${primeiroMaterial?.peso_g ?? peso_filamento_g}, peso_filamento_g),
        link_arquivo = COALESCE(${primeiro?.link_arquivo ?? link_arquivo}, link_arquivo),
        observacoes = COALESCE(${observacoes}, observacoes),
        catalogo_produto_id = COALESCE(${primeiro?.catalogo_produto_id ?? catalogo_produto_id}, catalogo_produto_id),
        materiais_usados = COALESCE(${materiais_usados ? JSON.stringify(materiais_usados) : null}, materiais_usados),
        itens = COALESCE(${listaItens ? JSON.stringify(listaItens) : null}, itens),
        status_pagamento = COALESCE(${status_pagamento}, status_pagamento),
        forma_pagamento = COALESCE(${forma_pagamento}, forma_pagamento),
        valor_pago = COALESCE(${valor_pago}, valor_pago),
        data_pagamento = COALESCE(${data_pagamento}, data_pagamento),
        impressora_id = CASE WHEN ${mexeImpressora} THEN ${impressora_id || null}::uuid ELSE impressora_id END,
        horas_impressao = CASE WHEN ${mexeHoras} THEN ${Number(horas_impressao) > 0 ? Number(horas_impressao) : null}::numeric ELSE horas_impressao END
      WHERE id = ${id} RETURNING *
    `
    if (!atualizado) return res.status(404).json({ error: 'Pedido não encontrado' })

    // ---- Estorno: pedido volta pra orçamento, devolve o filamento pro estoque
    if (status === 'orcamento' && antes?.material_debitado) {
      for (const m of filamentoAProduzir(itensDoPedido(antes))) {
        await sql`UPDATE materiais SET estoque_g = estoque_g + ${m.peso_g} WHERE id = ${m.material_id}`
      }
      await sql`UPDATE pedidos SET material_debitado = false WHERE id = ${id}`
    }
    // ---- ...e os materiais extras também
    if (status === 'orcamento' && antes?.extras_debitado) {
      await moverExtras(extrasAProduzir(itensDoPedido(antes)), -1)
      await sql`UPDATE pedidos SET extras_debitado = false WHERE id = ${id}`
    }

    // Estoque, produto pronto e receita — mesma lógica usada no POST.
    if (status) await rodarAutomacoes(id, status)
    // Pagamento pode ter mudado mesmo sem mudar a fase: a receita acompanha.
    await sincronizarReceita(id)

    return res.status(200).json(atualizado)
  }

  if (req.method === 'DELETE' && id) {
    // Pedido cancelado antes da entrega: o filamento e os extras que já tinham saído voltam pro estoque.
    const [antes] = await sql`
      SELECT status, material_debitado, extras_debitado, material_id, peso_filamento_g, materiais_usados, itens, peca, valor
      FROM pedidos WHERE id = ${id}
    `
    if (antes && antes.status !== 'entregue') {
      if (antes.material_debitado) {
        for (const m of filamentoAProduzir(itensDoPedido(antes))) {
          await sql`UPDATE materiais SET estoque_g = estoque_g + ${m.peso_g} WHERE id = ${m.material_id}`
        }
      }
      if (antes.extras_debitado) await moverExtras(extrasAProduzir(itensDoPedido(antes)), -1)
    }
    await sql`DELETE FROM pedidos WHERE id = ${id}`
    return res.status(204).end()
  }

  return res.status(405).json({ error: 'Método não permitido' })
}
