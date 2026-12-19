/**
 * Contas da página de Custos: custo fixo do mês, quanto cada hora de impressão
 * precisa carregar pra pagar esse custo, e ponto de equilíbrio.
 */
import { grupoDe } from '@/lib/demonstrativos'

export interface CustoFixo { id: string; descricao: string; categoria: string; valor: string | number; frequencia: string }
export interface LancamentoCusto { data: string; tipo: string; valor: string | number; categoria: string; custo_operacional_id?: string | null; status?: string }

/** Quanto o custo pesa por mês (anual ÷ 12; "único" não entra no mês). */
export function valorMensal(c: CustoFixo): number {
  const v = Number(c.valor) || 0
  if (c.frequencia === 'mensal') return v
  if (c.frequencia === 'anual') return v / 12
  return 0
}

export function totalMensal(custos: CustoFixo[]): number {
  return Math.round(custos.reduce((s, c) => s + valorMensal(c), 0) * 100) / 100
}

/** Custo fixo mensal agrupado por categoria, do maior pro menor. */
export function porCategoria(custos: CustoFixo[]): { categoria: string; valor: number; itens: number }[] {
  const m = new Map<string, { categoria: string; valor: number; itens: number }>()
  custos.forEach(c => {
    const v = valorMensal(c)
    if (v <= 0) return
    const g = m.get(c.categoria) ?? { categoria: c.categoria, valor: 0, itens: 0 }
    g.valor += v; g.itens++
    m.set(c.categoria, g)
  })
  return [...m.values()].sort((a, b) => b.valor - a.valor)
}

/** R$ que cada hora de impressão precisa carregar pra cobrir o custo fixo do mês. */
export function custoFixoPorHora(totalMes: number, horasImpressaoAno: number): number {
  const horasMes = horasImpressaoAno / 12
  return horasMes > 0 ? Math.round((totalMes / horasMes) * 100) / 100 : 0
}

function somarDiasIso(iso: string, dias: number) {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10)
}

export interface PontoEquilibrio {
  /** Vendas dos últimos 90 dias (receita bruta). */
  receita90: number
  /** Custos variáveis dos últimos 90 dias (material, energia, embalagem, manutenção, taxas e impostos sobre venda). */
  variaveis90: number
  /** Quanto de cada R$ 1 vendido sobra pra pagar o fixo (0–1). null = sem vendas pra medir. */
  margemContribuicao: number | null
  /** Faturamento mensal necessário pra empatar. null = não dá pra calcular. */
  equilibrioMes: number | null
  /** Vendido no mês atual. */
  vendidoMes: number
  /** % do equilíbrio já atingido no mês. */
  progresso: number | null
}

/**
 * Ponto de equilíbrio: custo fixo ÷ margem de contribuição.
 * A margem vem dos lançamentos pagos dos últimos 90 dias (mesmos grupos da DRE).
 * Lançamentos gerados a partir de custos fixos não contam como variáveis.
 */
export function pontoEquilibrio(fixoMensal: number, lancamentos: LancamentoCusto[], hoje: string): PontoEquilibrio {
  const inicio = somarDiasIso(hoje, -90)
  const mes = hoje.slice(0, 7)
  let receita90 = 0, variaveis90 = 0, vendidoMes = 0
  lancamentos.forEach(l => {
    if (l.status && l.status !== 'pago') return
    const d = l.data.slice(0, 10)
    const v = Number(l.valor) || 0
    const g = grupoDe({ tipo: l.tipo as 'receita' | 'despesa', categoria: l.categoria })
    if (g === 'receita_bruta') {
      if (d >= inicio && d <= hoje) receita90 += v
      if (d.slice(0, 7) === mes) vendidoMes += v
    } else if ((g === 'custo_producao' || g === 'deducoes') && !l.custo_operacional_id && d >= inicio && d <= hoje) {
      variaveis90 += v
    }
  })
  const mc = receita90 > 0 ? (receita90 - variaveis90) / receita90 : null
  const equilibrioMes = mc !== null && mc > 0 ? Math.round((fixoMensal / mc) * 100) / 100 : null
  return {
    receita90, variaveis90,
    margemContribuicao: mc !== null ? Math.round(mc * 1000) / 1000 : null,
    equilibrioMes,
    vendidoMes,
    progresso: equilibrioMes && equilibrioMes > 0 ? Math.round((vendidoMes / equilibrioMes) * 1000) / 10 : null
  }
}

/** Custo médio por unidade depois de uma compra (total pago acumulado ÷ total comprado). */
export function custoMedioExtra(quantidadeAtual: number, custoTotalAtual: number, qtdComprada: number, valorPago: number): number {
  const q = quantidadeAtual + qtdComprada
  return q > 0 ? Math.round(((custoTotalAtual + valorPago) / q) * 10000) / 10000 : 0
}
