/**
 * Contas do Maquinário: horas de uso, faturamento e retorno de cada impressora,
 * depreciação e vida útil. Sem tela, pra dar pra testar.
 */

export interface PedidoMaquina {
  id: string
  numero?: number
  status: string
  valor: string | number
  criado_em?: string
  peca?: string
  impressora_id?: string | null
  horas_impressao?: string | number | null
  itens?: { catalogo_produto_id?: string | null; quantidade: number; origem?: string }[] | null
  catalogo_produto_id?: string | null
}

export interface EquipMaquina {
  id: string
  valor: number
  aquisicao: string | null
  vidaUtilAnos: number
  horasIniciais: number
}

function somarDiasIso(iso: string, dias: number) {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10)
}

/** Horas do pedido: o que foi informado, ou o tempo do catálogo × quantidade. */
export function horasDoPedido(p: PedidoMaquina, tempoCatalogo: Record<string, number>): number {
  const informado = Number(p.horas_impressao)
  if (informado > 0) return informado
  const itens = p.itens && p.itens.length > 0
    ? p.itens
    : p.catalogo_produto_id ? [{ catalogo_produto_id: p.catalogo_produto_id, quantidade: 1 }] : []
  return itens.reduce((s, i) => {
    if ((i as { origem?: string }).origem === 'estoque' || !i.catalogo_produto_id) return s
    return s + (tempoCatalogo[i.catalogo_produto_id] ?? 0) * (Number(i.quantidade) || 1)
  }, 0)
}

export interface UsoImpressora {
  /** Horas registradas no sistema (pedidos que já entraram em produção). */
  horasSistema: number
  /** Horas totais = antes do sistema + registradas. */
  horasTotais: number
  horas30: number
  pedidos: number
  /** Soma do valor dos pedidos impressos nela. */
  faturado: number
  faturado30: number
  /** Quantas vezes o faturado cobre o valor da máquina. */
  retorno: number | null
  ultimosPedidos: PedidoMaquina[]
}

/** Uso de cada impressora a partir dos pedidos (orçamento/"pedido realizado" ainda não conta). */
export function usoPorImpressora(pedidos: PedidoMaquina[], equips: EquipMaquina[], tempoCatalogo: Record<string, number>, hoje: string): Record<string, UsoImpressora> {
  const ini30 = somarDiasIso(hoje, -30)
  const r: Record<string, UsoImpressora> = {}
  equips.forEach(e => {
    r[e.id] = { horasSistema: 0, horasTotais: e.horasIniciais || 0, horas30: 0, pedidos: 0, faturado: 0, faturado30: 0, retorno: null, ultimosPedidos: [] }
  })
  pedidos
    .filter(p => p.impressora_id && r[p.impressora_id] && p.status !== 'orcamento')
    .sort((a, b) => (b.criado_em ?? '').localeCompare(a.criado_em ?? ''))
    .forEach(p => {
      const u = r[p.impressora_id as string]
      const h = horasDoPedido(p, tempoCatalogo)
      const v = Number(p.valor) || 0
      const d = (p.criado_em ?? '').slice(0, 10)
      u.horasSistema += h; u.horasTotais += h; u.pedidos++; u.faturado += v
      if (d >= ini30 && d <= hoje) { u.horas30 += h; u.faturado30 += v }
      if (u.ultimosPedidos.length < 6) u.ultimosPedidos.push(p)
    })
  equips.forEach(e => {
    const u = r[e.id]
    u.horasSistema = Math.round(u.horasSistema * 10) / 10
    u.horasTotais = Math.round(u.horasTotais * 10) / 10
    u.horas30 = Math.round(u.horas30 * 10) / 10
    u.retorno = e.valor > 0 ? Math.round((u.faturado / e.valor) * 10) / 10 : null
  })
  return r
}

/** Depreciação linear pelo tempo desde a compra (mesma regra do Balanço). */
export function depreciacao(e: EquipMaquina, hoje: string): { pct: number; valorAtual: number; porMes: number } {
  const porMes = e.vidaUtilAnos > 0 ? e.valor / (e.vidaUtilAnos * 12) : 0
  if (!e.aquisicao || !(e.valor > 0) || !(e.vidaUtilAnos > 0)) return { pct: 0, valorAtual: e.valor, porMes }
  const [a1, m1, d1] = e.aquisicao.slice(0, 10).split('-').map(Number)
  const [a2, m2, d2] = hoje.slice(0, 10).split('-').map(Number)
  const meses = Math.max(0, (a2 - a1) * 12 + (m2 - m1) + (d2 - d1) / 30)
  const frac = Math.min(meses / (e.vidaUtilAnos * 12), 1)
  return { pct: Math.round(frac * 100), valorAtual: Math.round(e.valor * (1 - frac) * 100) / 100, porMes: Math.round(porMes * 100) / 100 }
}

/** Vida útil em horas (anos × horas de impressão por ano) e quanto já foi usado. */
export function vidaEmHoras(e: EquipMaquina, horasTotais: number, horasAno: number): { total: number; pct: number } {
  const total = Math.round((e.vidaUtilAnos || 0) * (horasAno || 0))
  return { total, pct: total > 0 ? Math.min(Math.round((horasTotais / total) * 100), 100) : 0 }
}

/** Status padronizados (o campo antigo era texto livre: "OK" vira Funcionando). */
export const STATUS_EQUIP = ['Funcionando', 'Em manutenção', 'Parada', 'Vendida'] as const
export function statusNormalizado(s: string | null | undefined): string {
  const t = (s ?? '').trim().toLowerCase()
  if (!t || t === 'ok' || t.includes('funcion')) return 'Funcionando'
  if (t.includes('manut') || t.includes('pendente') || t.includes('desgast')) return 'Em manutenção'
  if (t.includes('parad') || t.includes('quebr') || t.includes('defeit')) return 'Parada'
  if (t.includes('vend')) return 'Vendida'
  return s as string
}
