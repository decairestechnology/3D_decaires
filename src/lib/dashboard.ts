// Contas do Dashboard. Reaproveita a DRE e o caixa dos demonstrativos,
// pra os números baterem com Financeiro e Relatórios.
import { somarMeses } from '@/lib/financeiro'

export type PeriodoDash = 'mes' | 'mes_anterior' | 'trimestre' | 'ano'

export interface IntervaloDash { de: string; ate: string; rotulo: string; rotuloAnterior: string; anterior: { de: string; ate: string } }

const mesesNomes = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

function iso(a: number, m: number, d: number) {
  return `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}
function ultimoDia(a: number, m: number) {
  return new Date(a, m, 0).getDate()
}

/**
 * Período escolhido e o período de comparação, do mesmo tamanho:
 * mês atual até hoje × mês passado até o mesmo dia; trimestre × trimestre
 * anterior até o mesmo ponto; ano até hoje × ano passado até a mesma data.
 */
export function intervaloDash(p: PeriodoDash, hoje: string): IntervaloDash {
  const [a, m] = hoje.split('-').map(Number)
  if (p === 'mes') {
    const de = iso(a, m, 1)
    return { de, ate: hoje, rotulo: 'este mês', rotuloAnterior: 'mês passado', anterior: { de: somarMeses(de, -1), ate: somarMeses(hoje, -1) } }
  }
  if (p === 'mes_anterior') {
    const am = m === 1 ? a - 1 : a; const mm = m === 1 ? 12 : m - 1
    const de = iso(am, mm, 1); const ate = iso(am, mm, ultimoDia(am, mm))
    const pm = mm === 1 ? 12 : mm - 1; const pa = mm === 1 ? am - 1 : am
    return { de, ate, rotulo: `${mesesNomes[mm - 1]}/${String(am).slice(2)}`, rotuloAnterior: `${mesesNomes[pm - 1]}/${String(pa).slice(2)}`, anterior: { de: iso(pa, pm, 1), ate: iso(pa, pm, ultimoDia(pa, pm)) } }
  }
  if (p === 'trimestre') {
    const ini = Math.floor((m - 1) / 3) * 3 + 1
    const de = iso(a, ini, 1)
    return { de, ate: hoje, rotulo: 'este trimestre', rotuloAnterior: 'trimestre passado', anterior: { de: somarMeses(de, -3), ate: somarMeses(hoje, -3) } }
  }
  const de = iso(a, 1, 1)
  return { de, ate: hoje, rotulo: `${a} até hoje`, rotuloAnterior: `${a - 1} no mesmo período`, anterior: { de: iso(a - 1, 1, 1), ate: somarMeses(hoje, -12) } }
}

/** Variação em % (null quando não há base pra comparar). */
export function variacao(atual: number, anterior: number): number | null {
  if (Math.abs(anterior) < 0.005) return null
  return ((atual - anterior) / Math.abs(anterior)) * 100
}

/** Os 12 meses que terminam no mês de hoje, cada um com início, fim e rótulo. */
export function ultimos12Meses(hoje: string): { de: string; ate: string; rotulo: string }[] {
  const [a, m] = hoje.split('-').map(Number)
  const lista: { de: string; ate: string; rotulo: string }[] = []
  for (let i = 11; i >= 0; i--) {
    const d = new Date(a, m - 1 - i, 1)
    const ano = d.getFullYear(); const mes = d.getMonth() + 1
    lista.push({ de: iso(ano, mes, 1), ate: iso(ano, mes, ultimoDia(ano, mes)), rotulo: `${mesesNomes[mes - 1]}/${String(ano).slice(2)}` })
  }
  return lista
}

/** Vendas no período: cada pedido conta uma vez (sinal + resto = 1 venda); receita sem pedido conta cada uma. */
export function contarVendas(receitas: { pedidoId?: string | null; categoria: string; id: string }[]): number {
  const pedidos = new Set<string>()
  let avulsas = 0
  receitas.forEach(r => {
    if (r.categoria === 'outras_receitas') return
    if (r.pedidoId) pedidos.add(r.pedidoId)
    else avulsas++
  })
  return pedidos.size + avulsas
}
