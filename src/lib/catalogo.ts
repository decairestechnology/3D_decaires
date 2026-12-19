/**
 * Contas do Catálogo: custo de hoje de cada produto, vendas por produto,
 * preço por canal e alerta de "abaixo do markup". Sem tela, pra dar pra testar.
 */
import { calcularCusto } from '@/lib/custo'

export interface ProdutoCatalogo {
  id: string
  preco_padrao: string | null
  tempo_impressao_h: string | null
  custo_producao: string | null
  material_id: string | null
  peso_padrao_g: string | null
  materiais_padrao: { material_id: string; peso_g: number }[] | null
  extras_padrao: { extra_id: string; quantidade: number }[] | null
}

export interface PedidoVenda {
  id: string
  status: string
  criado_em?: string
  valor: string
  catalogo_produto_id?: string | null
  itens?: { catalogo_produto_id?: string | null; quantidade: number; valor_unitario?: number }[] | null
}

/** Materiais do produto (formato novo em lista ou o antigo de um material só). */
export function materiaisPadrao(p: ProdutoCatalogo): { material_id: string; peso_g: number }[] {
  if (p.materiais_padrao && p.materiais_padrao.length > 0) return p.materiais_padrao
  if (p.material_id && p.peso_padrao_g) return [{ material_id: p.material_id, peso_g: Number(p.peso_padrao_g) }]
  return []
}

/**
 * Custo de produzir HOJE: preço médio atual dos filamentos, custo atual dos extras,
 * energia, falhas, desgaste e manutenção — mesma conta do Orçamento.
 * Retorna null se o produto não tem material cadastrado.
 */
export function custoAtual(
  p: ProdutoCatalogo,
  materiais: { id: string; precoKg: number }[],
  extras: { id: string; custoUnitario: number }[],
  desgasteHora: number,
  tarifaKwh: string
): number | null {
  const mats = materiaisPadrao(p)
  if (mats.length === 0) return null
  const r = calcularCusto({
    materiaisLinhas: mats.map(m => ({ materialId: m.material_id, peso: String(m.peso_g) })),
    extrasLinhas: (p.extras_padrao ?? []).map(e => ({ extraId: e.extra_id, quantidade: String(e.quantidade) })),
    horasImpressao: String(p.tempo_impressao_h ?? '0'),
    materiais, extras, margem: '0', tarifaKwh, desgasteHora
  })
  return Math.round(r.custoTotal * 100) / 100
}

/** Markup que o preço está dando de fato sobre o custo (%). */
export function markupEfetivo(preco: number, custo: number): number | null {
  if (!(custo > 0) || !(preco > 0)) return null
  return Math.round(((preco / custo) - 1) * 1000) / 10
}

/**
 * Preço pra manter o markup recebendo líquido depois da taxa do canal
 * (mesma regra do Orçamento com "repassar a taxa").
 */
export function precoParaMarkup(custo: number, markupPct: number, taxaPct = 0): number {
  const liquido = custo * (1 + markupPct / 100)
  const fator = 1 - taxaPct / 100
  return fator > 0 ? Math.ceil((liquido / fator) * 100) / 100 : liquido
}

/** Lucro de vender pelo preço num canal com taxa. */
export function lucroNoCanal(preco: number, custo: number, taxaPct: number): number {
  return Math.round((preco * (1 - taxaPct / 100) - custo) * 100) / 100
}

export interface VendasProduto {
  unidades: number
  unidades90: number
  receita: number
  receita90: number
  pedidos: number
  ultimaVenda: string | null
}

const vazio = (): VendasProduto => ({ unidades: 0, unidades90: 0, receita: 0, receita90: 0, pedidos: 0, ultimaVenda: null })

function somarDiasIso(iso: string, dias: number) {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10)
}

/** Vendas por produto do catálogo (só pedidos fechados: "Pedido realizado" ainda não conta). */
export function vendasPorProduto(pedidos: PedidoVenda[], hoje: string): Record<string, VendasProduto> {
  const inicio90 = somarDiasIso(hoje, -90)
  const r: Record<string, VendasProduto> = {}
  pedidos.forEach(p => {
    if (p.status === 'orcamento') return
    const data = (p.criado_em ?? '').slice(0, 10)
    const recente = !!data && data >= inicio90 && data <= hoje
    const linhas = p.itens && p.itens.length > 0
      ? p.itens.filter(i => i.catalogo_produto_id).map(i => ({ id: i.catalogo_produto_id as string, qtd: Number(i.quantidade) || 1, valor: (Number(i.valor_unitario) || 0) * (Number(i.quantidade) || 1) }))
      : p.catalogo_produto_id ? [{ id: p.catalogo_produto_id, qtd: 1, valor: Number(p.valor) || 0 }] : []
    const vistos = new Set<string>()
    linhas.forEach(l => {
      const v = r[l.id] ?? (r[l.id] = vazio())
      v.unidades += l.qtd; v.receita += l.valor
      if (recente) { v.unidades90 += l.qtd; v.receita90 += l.valor }
      if (!vistos.has(l.id)) { v.pedidos++; vistos.add(l.id) }
      if (data && (!v.ultimaVenda || data > v.ultimaVenda)) v.ultimaVenda = data
    })
  })
  return r
}

/** Folga aceita antes de avisar "abaixo do markup" (pontos percentuais). */
export const TOLERANCIA_MARKUP = 2

export type SituacaoPreco = 'sem_custo' | 'sem_preco' | 'prejuizo' | 'abaixo' | 'ok'
export function situacaoPreco(preco: number, custo: number | null, markupAlvo: number): SituacaoPreco {
  if (custo === null || !(custo > 0)) return 'sem_custo'
  if (!(preco > 0)) return 'sem_preco'
  if (preco <= custo) return 'prejuizo'
  const mk = markupEfetivo(preco, custo) ?? 0
  return mk < markupAlvo - TOLERANCIA_MARKUP ? 'abaixo' : 'ok'
}

/** Dias sem vender pra considerar "parado". */
export const DIAS_PARADO = 90
