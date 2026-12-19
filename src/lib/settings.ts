import { valorRecebidoPedido } from '@/lib/financeiro'
import { formatMoney } from '@/components/ui/Money'

/** O mínimo de um pedido que as contas daqui precisam. */
export interface PedidoBase {
  id: string
  numero?: number
  cliente_id: string
  cliente_nome?: string
  peca: string
  valor: string
  status: string
  prazo: string | null
  status_pagamento?: string
  valor_pago?: string
  criado_em?: string
  catalogo_produto_id?: string | null
  itens?: { nome: string; quantidade: number; valor_unitario: number; catalogo_produto_id?: string | null }[] | null
}

/** Pedido fechado = o cliente aceitou (saiu de orçamento). */
export const pedidoFechado = (p: { status: string }) => p.status !== 'orcamento'

/** Quanto falta o cliente pagar desse pedido (orçamento não conta: ainda não fechou). */
export function saldoPedido(p: PedidoBase): number {
  if (!pedidoFechado(p)) return 0
  const total = Number(p.valor) || 0
  return Math.max(Math.round((total - valorRecebidoPedido({ valor: p.valor, valor_pago: p.valor_pago ?? '0', status_pagamento: p.status_pagamento ?? 'pendente', status: p.status })) * 100) / 100, 0)
}

/** Prazo vencido e a peça ainda não foi entregue. */
export function prazoAtrasado(p: PedidoBase, hoje: string): boolean {
  return !!p.prazo && p.prazo.slice(0, 10) < hoje && (p.status === 'producao' || p.status === 'pronto')
}

/** Itens do pedido (pedidos antigos não têm lista: vira um item com o nome da peça). */
export function itensDe(p: PedidoBase) {
  if (p.itens && p.itens.length > 0) return p.itens
  return [{ nome: p.peca, quantidade: 1, valor_unitario: Number(p.valor) || 0, catalogo_produto_id: p.catalogo_produto_id ?? null }]
}

export interface DevedorCliente {
  cliente_id: string
  nome: string
  contato: string | null
  total: number
  pedidos: { id: string; numero?: number; peca: string; falta: number; status: string }[]
}

/** Agrupa quem está devendo, do maior saldo pro menor. */
export function devedoresPorCliente(pedidos: PedidoBase[], contatos: Record<string, string | null> = {}): DevedorCliente[] {
  const mapa = new Map<string, DevedorCliente>()
  pedidos.forEach(p => {
    const falta = saldoPedido(p)
    if (falta <= 0.005) return
    const d = mapa.get(p.cliente_id) ?? { cliente_id: p.cliente_id, nome: p.cliente_nome ?? 'Cliente', contato: contatos[p.cliente_id] ?? null, total: 0, pedidos: [] }
    d.total += falta
    d.pedidos.push({ id: p.id, numero: p.numero, peca: p.peca, falta, status: p.status })
    mapa.set(p.cliente_id, d)
  })
  return [...mapa.values()].sort((a, b) => b.total - a.total)
}

/** Link do WhatsApp. Com telefone, abre a conversa do cliente; sem, abre pra escolher o contato. */
export function linkWhatsApp(contato: string | null | undefined, texto: string): string {
  let dig = String(contato ?? '').replace(/\D/g, '')
  if (dig.startsWith('0')) dig = dig.replace(/^0+/, '')
  if (dig.length === 10 || dig.length === 11) dig = '55' + dig
  const base = dig.length >= 12 ? `https://wa.me/${dig}` : 'https://wa.me/'
  return `${base}?text=${encodeURIComponent(texto)}`
}

/** Mensagem educada de cobrança, com cada pedido e o total. */
export function mensagemCobranca(d: Pick<DevedorCliente, 'nome' | 'total' | 'pedidos'>, empresa: { nome?: string; pix?: string } = {}): string {
  const primeiro = d.nome.trim().split(/\s+/)[0]
  const linhas = d.pedidos.map(p => `• Pedido ${p.numero ? '#' + p.numero + ' — ' : ''}${p.peca}: ${formatMoney(p.falta)}`)
  return [
    `Oi, ${primeiro}! Tudo bem? 😊`,
    '',
    d.pedidos.length === 1 ? 'Passando pra lembrar do valor em aberto do seu pedido:' : 'Passando pra lembrar dos valores em aberto dos seus pedidos:',
    ...linhas,
    '',
    d.pedidos.length > 1 ? `Total: ${formatMoney(d.total)}` : '',
    empresa.pix?.trim() ? `Pix: ${empresa.pix.trim()}` : '',
    'Qualquer dúvida é só me chamar. Obrigado!',
    `— ${empresa.nome?.trim() || 'DeCaires 3D'}`
  ].filter((l, i, arr) => !(l === '' && arr[i - 1] === '')).join('\n')
}

/** Dias entre uma data e hoje (positivo = no passado). */
export function diasDesde(data: string, hoje: string): number {
  const a = new Date(data.slice(0, 10) + 'T12:00:00').getTime()
  const b = new Date(hoje.slice(0, 10) + 'T12:00:00').getTime()
  return Math.round((b - a) / 86400000)
}

export function textoHaDias(d: number): string {
  if (d <= 0) return 'hoje'
  if (d === 1) return 'ontem'
  if (d < 30) return `há ${d} dias`
  if (d < 60) return 'há 1 mês'
  if (d < 365) return `há ${Math.floor(d / 30)} meses`
  return d < 730 ? 'há 1 ano' : `há ${Math.floor(d / 365)} anos`
}

/** Resumo de um cliente a partir dos pedidos dele. */
export function resumoCliente(pedidosDoCliente: PedidoBase[], hoje: string) {
  const fechados = pedidosDoCliente.filter(pedidoFechado)
  const comprado = fechados.reduce((s, p) => s + (Number(p.valor) || 0), 0)
  const emAberto = fechados.reduce((s, p) => s + saldoPedido(p), 0)
  const datas = fechados.map(p => (p.criado_em ?? '').slice(0, 10)).filter(Boolean).sort()
  const ultimo = datas.length ? datas[datas.length - 1] : null
  // Produtos que já comprou: soma por nome
  const prod = new Map<string, { nome: string; quantidade: number; vezes: number; ultimoPedidoId: string; ultimaData: string; catalogo_produto_id: string | null; pedidos: string[] }>()
  ;[...fechados].sort((a, b) => (a.criado_em ?? '').localeCompare(b.criado_em ?? '')).forEach(p => {
    itensDe(p).forEach(it => {
      const chave = it.nome.trim().toLowerCase()
      const atual = prod.get(chave) ?? { nome: it.nome.trim(), quantidade: 0, vezes: 0, ultimoPedidoId: p.id, ultimaData: '', catalogo_produto_id: it.catalogo_produto_id ?? null, pedidos: [] }
      atual.quantidade += Number(it.quantidade) || 1
      atual.vezes += 1
      atual.ultimoPedidoId = p.id
      atual.ultimaData = (p.criado_em ?? '').slice(0, 10)
      atual.catalogo_produto_id = atual.catalogo_produto_id ?? it.catalogo_produto_id ?? null
      atual.pedidos.push(p.id)
      prod.set(chave, atual)
    })
  })
  return {
    pedidos: fechados.length,
    orcamentosAbertos: pedidosDoCliente.length - fechados.length,
    comprado,
    pago: comprado - emAberto,
    emAberto,
    ticketMedio: fechados.length ? comprado / fechados.length : 0,
    ultimo,
    diasSemComprar: ultimo ? diasDesde(ultimo, hoje) : null,
    produtos: [...prod.values()].sort((a, b) => b.vezes - a.vezes || b.quantidade - a.quantidade)
  }
}
