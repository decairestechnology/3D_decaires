/**
 * Contas do Estoque: consumo de filamento, previsão de quando acaba,
 * lista de compras, taxa real de falha e preço médio na compra.
 * Tudo puro (sem tela, sem banco) pra dar pra testar.
 */

export interface MaterialEstoque {
  id: string
  nome: string
  codigo?: string | null
  marca?: string | null
  estoqueG: number
  capacidadeG: number
  precoKg: number
  alertaG: number | null
}

/** Pedido como vem da API (só o que interessa pro consumo). */
export interface PedidoConsumo {
  id: string
  status: string
  criado_em?: string
  material_id?: string | null
  peso_filamento_g?: string | number | null
  materiais_usados?: { material_id: string; peso_g: number }[] | null
  itens?: { quantidade: number; origem?: string; materiais?: { material_id: string; peso_g: number }[] }[] | null
}

export interface PerdaConsumo { material_id: string | null; peso_perdido_g: string | number; data: string }

/** Janela usada pra medir o consumo médio. */
export const DIAS_JANELA_CONSUMO = 60

/** Filamento (g) que um pedido usa, por material. Itens que saem do estoque pronto não gastam filamento. */
export function filamentoDoPedido(p: PedidoConsumo): Record<string, number> {
  const tot: Record<string, number> = {}
  const add = (id: string | null | undefined, g: number) => { if (id && g > 0) tot[id] = (tot[id] ?? 0) + g }
  if (p.itens && p.itens.length > 0) {
    p.itens.forEach(it => {
      if (it.origem === 'estoque') return
      ;(it.materiais ?? []).forEach(m => add(m.material_id, Number(m.peso_g) * (Number(it.quantidade) || 1)))
    })
    return tot
  }
  if (p.materiais_usados && p.materiais_usados.length > 0) {
    p.materiais_usados.forEach(m => add(m.material_id, Number(m.peso_g)))
    return tot
  }
  add(p.material_id, Number(p.peso_filamento_g) || 0)
  return tot
}

function somarDiasIso(iso: string, dias: number) {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10)
}
function diasEntre(de: string, ate: string) {
  return Math.round((Date.parse(ate.slice(0, 10) + 'T12:00:00Z') - Date.parse(de.slice(0, 10) + 'T12:00:00Z')) / 86400000)
}

export interface ConsumoMaterial {
  /** Gasto nos últimos dias (pedidos que já foram pra produção + perdas). */
  usadoJanelaG: number
  /** Média por dia. */
  porDiaG: number
  /** Separado pra pedidos que ainda não entraram em produção (ainda não saiu do estoque). */
  reservadoG: number
  /** Quanto sobra de fato: estoque − reservado. */
  livreG: number
  /** Dias até acabar no ritmo atual (null = sem consumo pra estimar). */
  diasRestantes: number | null
  /** Data prevista em que acaba. */
  acabaEm: string | null
}

/**
 * Consumo por material. A janela começa no pedido mais antigo se a empresa
 * tiver menos de 60 dias de histórico (mínimo 14), pra não subestimar no início.
 */
export function calcularConsumo(materiais: MaterialEstoque[], pedidos: PedidoConsumo[], perdas: PerdaConsumo[], hoje: string): Record<string, ConsumoMaterial> {
  const inicioJanela = somarDiasIso(hoje, -DIAS_JANELA_CONSUMO)
  const usado: Record<string, number> = {}
  const reservado: Record<string, number> = {}
  let maisAntigo = hoje
  pedidos.forEach(p => {
    const fil = filamentoDoPedido(p)
    if (p.status === 'orcamento') {
      // "Pedido realizado": cliente pediu, mas ainda não entrou em produção → filamento comprometido.
      Object.entries(fil).forEach(([id, g]) => { reservado[id] = (reservado[id] ?? 0) + g })
      return
    }
    const data = (p.criado_em ?? '').slice(0, 10)
    if (!data || data < inicioJanela || data > hoje) return
    if (data < maisAntigo) maisAntigo = data
    Object.entries(fil).forEach(([id, g]) => { usado[id] = (usado[id] ?? 0) + g })
  })
  perdas.forEach(pe => {
    const data = pe.data.slice(0, 10)
    if (!pe.material_id || data < inicioJanela || data > hoje) return
    if (data < maisAntigo) maisAntigo = data
    usado[pe.material_id] = (usado[pe.material_id] ?? 0) + (Number(pe.peso_perdido_g) || 0)
  })
  const dias = Math.min(DIAS_JANELA_CONSUMO, Math.max(14, diasEntre(maisAntigo, hoje)))
  const r: Record<string, ConsumoMaterial> = {}
  materiais.forEach(m => {
    const u = usado[m.id] ?? 0
    const porDia = u / dias
    const res = reservado[m.id] ?? 0
    const livre = m.estoqueG - res
    const diasRest = porDia > 0 ? Math.max(Math.floor(livre / porDia), 0) : null
    r[m.id] = {
      usadoJanelaG: u, porDiaG: porDia, reservadoG: res, livreG: livre,
      diasRestantes: diasRest, acabaEm: diasRest !== null ? somarDiasIso(hoje, diasRest) : null
    }
  })
  return r
}

/** Alerta efetivo: o que você cadastrou, ou 25% do rolo. */
export const alertaEfetivo = (m: MaterialEstoque) => (m.alertaG && m.alertaG > 0 ? m.alertaG : m.capacidadeG * 0.25)

export type NivelEstoque = 'baixo' | 'medio' | 'ok'
export function nivelMaterial(m: MaterialEstoque, livreG = m.estoqueG): NivelEstoque {
  const a = alertaEfetivo(m)
  if (livreG <= a) return 'baixo'
  if (livreG <= a * 2) return 'medio'
  return 'ok'
}

/** Dias de cobertura que a compra sugerida tenta garantir. */
export const DIAS_COBERTURA_COMPRA = 30
/** Entra na lista se acabar em menos que isso. */
export const DIAS_AVISO_ACABANDO = 14

export interface ItemCompra {
  material: MaterialEstoque
  consumo: ConsumoMaterial
  motivo: string
  rolos: number
  gramas: number
  custoEstimado: number
}

/**
 * Lista de compras: abaixo do alerta (descontando o reservado) ou acabando em menos de 14 dias.
 * Sugere rolos inteiros pra cobrir 30 dias de consumo + o alerta + o reservado.
 */
export function listaDeCompras(materiais: MaterialEstoque[], consumo: Record<string, ConsumoMaterial>, diasAviso = DIAS_AVISO_ACABANDO, diasCobertura = DIAS_COBERTURA_COMPRA): ItemCompra[] {
  const itens: ItemCompra[] = []
  materiais.forEach(m => {
    const c = consumo[m.id]
    if (!c) return
    const baixo = nivelMaterial(m, c.livreG) === 'baixo'
    const acabando = c.diasRestantes !== null && c.diasRestantes < diasAviso
    if (!baixo && !acabando) return
    const precisa = alertaEfetivo(m) + c.porDiaG * diasCobertura - c.livreG
    const cap = m.capacidadeG > 0 ? m.capacidadeG : 1000
    const rolos = Math.max(1, Math.ceil(precisa / cap))
    const motivo = c.livreG <= 0
      ? (c.reservadoG > 0 ? `falta ${Math.round(-c.livreG)}g pros pedidos já feitos` : 'acabou')
      : acabando ? `acaba em ~${c.diasRestantes} dia${c.diasRestantes === 1 ? '' : 's'}` : 'abaixo do alerta'
    itens.push({ material: m, consumo: c, motivo, rolos, gramas: rolos * cap, custoEstimado: (rolos * cap / 1000) * m.precoKg })
  })
  // Mais urgente primeiro
  return itens.sort((a, b) => (a.consumo.diasRestantes ?? 9999) - (b.consumo.diasRestantes ?? 9999) || a.consumo.livreG - b.consumo.livreG)
}

/** Preço por kg depois da compra: média ponderada do que já tinha com o que chegou. */
export function precoMedioAposCompra(estoqueG: number, precoKgAtual: number, compradoG: number, valorPago: number): number {
  const antes = Math.max(estoqueG, 0)
  const total = antes + compradoG
  if (compradoG <= 0 || total <= 0) return precoKgAtual
  const precoNovo = valorPago / (compradoG / 1000)
  if (antes === 0 || !(precoKgAtual > 0)) return Math.round(precoNovo * 100) / 100
  return Math.round(((antes * precoKgAtual + compradoG * precoNovo) / total) * 100) / 100
}

export interface ResumoPerdas {
  perdidoG: number
  custo: number
  produzidoG: number
  /** % do filamento que virou falha (perdas ÷ tudo que foi usado). */
  taxa: number | null
  porMotivo: { motivo: string; g: number; custo: number; vezes: number }[]
  porMes: { mes: string; g: number; custo: number }[]
}

/** Taxa real de falha nos últimos N dias e perdas agrupadas por motivo e mês. */
export function resumoPerdas(perdas: (PerdaConsumo & { motivo?: string | null; custo?: string | number | null })[], pedidos: PedidoConsumo[], hoje: string, dias = 90): ResumoPerdas {
  const inicio = somarDiasIso(hoje, -dias)
  const naJanela = perdas.filter(p => p.data.slice(0, 10) >= inicio && p.data.slice(0, 10) <= hoje)
  const perdidoG = naJanela.reduce((s, p) => s + (Number(p.peso_perdido_g) || 0), 0)
  const custo = naJanela.reduce((s, p) => s + (Number(p.custo) || 0), 0)
  const produzidoG = pedidos
    .filter(p => p.status !== 'orcamento' && (p.criado_em ?? '').slice(0, 10) >= inicio && (p.criado_em ?? '').slice(0, 10) <= hoje)
    .reduce((s, p) => s + Object.values(filamentoDoPedido(p)).reduce((a, b) => a + b, 0), 0)
  const base = produzidoG + perdidoG
  const motivos = new Map<string, { motivo: string; g: number; custo: number; vezes: number }>()
  naJanela.forEach(p => {
    const nome = (p.motivo ?? '').trim() || 'Sem motivo'
    const chave = nome.toLowerCase()
    const m = motivos.get(chave) ?? { motivo: nome, g: 0, custo: 0, vezes: 0 }
    m.g += Number(p.peso_perdido_g) || 0; m.custo += Number(p.custo) || 0; m.vezes++
    motivos.set(chave, m)
  })
  // Últimos 6 meses, inclusive os sem perda
  const porMes: ResumoPerdas['porMes'] = []
  const [a, mm] = hoje.split('-').map(Number)
  for (let k = 5; k >= 0; k--) {
    const d = new Date(Date.UTC(a, mm - 1 - k, 1))
    const chave = d.toISOString().slice(0, 7)
    const doMes = perdas.filter(p => p.data.slice(0, 7) === chave)
    porMes.push({ mes: chave, g: doMes.reduce((s, p) => s + (Number(p.peso_perdido_g) || 0), 0), custo: doMes.reduce((s, p) => s + (Number(p.custo) || 0), 0) })
  }
  return {
    perdidoG, custo, produzidoG,
    taxa: base > 0 ? Math.round((perdidoG / base) * 1000) / 10 : null,
    porMotivo: [...motivos.values()].sort((x, y) => y.g - x.g),
    porMes
  }
}

/** Cor aproximada do filamento pelo nome (PLA Preto → preto). */
const CORES: [RegExp, string][] = [
  [/transl|transparente|cristal|clear/i, 'linear-gradient(135deg,#e0f2fe,#ffffff)'],
  [/seda|silk/i, 'linear-gradient(135deg,#fde68a,#f59e0b,#fbbf24)'],
  [/preto|black|negro/i, '#1f2937'],
  [/branco|white|natural/i, '#f8fafc'],
  [/cinza|grafite|gray|grey|prata|silver/i, '#9ca3af'],
  [/vermelh|red/i, '#dc2626'],
  [/laranja|orange/i, '#f97316'],
  [/amarel|yellow/i, '#facc15'],
  [/dourad|ouro|gold/i, '#d4a017'],
  [/verde|green/i, '#16a34a'],
  [/azul|blue/i, '#2563eb'],
  [/roxo|lilás|lilas|violeta|purple/i, '#7c3aed'],
  [/rosa|pink/i, '#ec4899'],
  [/marrom|madeira|wood|bronze/i, '#92400e'],
  [/bege|creme|pele/i, '#e7d3b0']
]
export function corDoMaterial(nome: string): string | null {
  for (const [re, cor] of CORES) if (re.test(nome)) return cor
  return null
}

/** Tipo do filamento pelo nome (PLA, PETG, ABS...). */
export function tipoDoMaterial(nome: string): string {
  const m = nome.match(/\b(PLA\+?|PETG|ABS|ASA|TPU|NYLON|PC|HIPS|RESINA|PVA)(?=$|[^A-Za-z0-9])/i)
  return m ? m[1].toUpperCase() : 'Outros'
}
