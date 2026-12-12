// Demonstrativos gerenciais (DRE, Fluxo de Caixa, Balanço e relatório do MEI)
// montados a partir do que já está no sistema. São gerenciais: ajudam a
// administrar, mas não substituem os de um contador.

export interface LancDemo {
  data: string            // AAAA-MM-DD
  tipo: 'receita' | 'despesa'
  valor: number
  categoria: string
  status: 'pago' | 'pendente'
  vencimento: string
  descricao: string
  /** Pedido que gerou o lançamento (receitas automáticas), se houver. */
  pedidoId?: string | null
}
export interface MovDemo { tipo: 'aplicacao' | 'resgate' | 'rendimento'; valor: number; data: string; afeta_caixa: boolean }
export interface PedidoDemo { id?: string; status: string; valor: number; valor_pago: number; status_pagamento?: string | null }

/** Quanto o cliente já pagou (mesma regra do servidor e do "A receber"). */
function recebidoDe(p: PedidoDemo): number {
  if (p.status_pagamento === 'pago') return p.valor
  if (p.status_pagamento === 'parcial') return Math.min(Math.max(p.valor_pago, 0), p.valor)
  return 0
}
export interface EquipDemo { nome: string; valor: number; aquisicao: string | null; vida_util_anos: number }
export interface MaterialDemo { estoque_g: number; preco_kg: number }
export interface ProdutoProntoDemo { quantidade: number; custo_unitario: number }

/** Linha de um demonstrativo. nivel 0 = total/resultado, 1 = grupo, 2 = detalhe. */
export interface LinhaDemo {
  rotulo: string
  valor: number
  nivel: 0 | 1 | 2
  sinal?: '+' | '-' | '='
  destaque?: boolean
  nota?: string
}

// ---------------------------------------------------------------------
// Onde cada categoria do Financeiro entra nos demonstrativos
// ---------------------------------------------------------------------
export type Grupo =
  | 'receita_bruta' | 'outras_receitas'
  | 'deducoes' | 'custo_producao' | 'despesa_operacional'
  | 'investimento' | 'retirada'

const GRUPO_DESPESA: Record<string, Grupo> = {
  impostos: 'deducoes',
  taxas_marketplace: 'deducoes',
  materiais: 'custo_producao',
  embalagem: 'custo_producao',
  energia: 'custo_producao',
  manutencao: 'custo_producao',
  equipamentos: 'investimento',
  prolabore: 'retirada'
}

export function grupoDe(l: Pick<LancDemo, 'tipo' | 'categoria'>): Grupo {
  if (l.tipo === 'receita') return l.categoria === 'outras_receitas' ? 'outras_receitas' : 'receita_bruta'
  return GRUPO_DESPESA[l.categoria] ?? 'despesa_operacional'
}

// ---------------------------------------------------------------------
// Datas
// ---------------------------------------------------------------------
export function mesesEntre(deIso: string, ateIso: string): number {
  const [a1, m1, d1] = deIso.slice(0, 10).split('-').map(Number)
  const [a2, m2, d2] = ateIso.slice(0, 10).split('-').map(Number)
  return (a2 - a1) * 12 + (m2 - m1) + (d2 - d1) / 30
}

/** Depreciação linear acumulada de um equipamento até a data. */
export function depreciacaoAcumulada(e: EquipDemo, ateIso: string): number {
  if (!e.aquisicao || !(e.valor > 0) || !(e.vida_util_anos > 0)) return 0
  const aq = e.aquisicao.slice(0, 10)
  if (ateIso < aq) return 0
  const meses = Math.max(0, mesesEntre(aq, ateIso))
  return Math.min(e.valor, (e.valor * meses) / (e.vida_util_anos * 12))
}

function diaAnterior(iso: string): string {
  const [a, m, d] = iso.split('-').map(Number)
  const dt = new Date(Date.UTC(a, m - 1, d - 1))
  return dt.toISOString().slice(0, 10)
}

const soma = (xs: number[]) => xs.reduce((s, v) => s + v, 0)

function agrupar(lancs: LancDemo[], nome: (chave: string) => string) {
  const m = new Map<string, number>()
  lancs.forEach(l => m.set(l.categoria, (m.get(l.categoria) ?? 0) + l.valor))
  return Array.from(m.entries()).map(([k, v]) => ({ rotulo: nome(k), valor: v })).sort((a, b) => b.valor - a.valor)
}

// ---------------------------------------------------------------------
// DRE
// ---------------------------------------------------------------------
export interface Dre {
  linhas: LinhaDemo[]
  receitaBruta: number
  receitaLiquida: number
  lucroBruto: number
  resultadoOperacional: number
  resultadoLiquido: number
}

export function montarDre(p: {
  lancamentos: LancDemo[]; movimentos: MovDemo[]; equipamentos: EquipDemo[]
  de: string; ate: string; nomeCategoria: (chave: string) => string
}): Dre {
  const doPeriodo = p.lancamentos.filter(l => l.status === 'pago' && l.data >= p.de && l.data <= p.ate)
  const g = (grupo: Grupo) => doPeriodo.filter(l => grupoDe(l) === grupo)

  const receitas = agrupar(g('receita_bruta'), p.nomeCategoria)
  const receitaBruta = soma(receitas.map(r => r.valor))
  const deducoes = agrupar(g('deducoes'), p.nomeCategoria)
  const totalDeducoes = soma(deducoes.map(r => r.valor))
  const receitaLiquida = receitaBruta - totalDeducoes

  const custos = agrupar(g('custo_producao'), p.nomeCategoria)
  const totalCustos = soma(custos.map(r => r.valor))
  const lucroBruto = receitaLiquida - totalCustos

  const despesas = agrupar(g('despesa_operacional'), p.nomeCategoria)
  const depreciacao = soma(p.equipamentos.map(e => depreciacaoAcumulada(e, p.ate) - depreciacaoAcumulada(e, diaAnterior(p.de))))
  const totalDespesas = soma(despesas.map(r => r.valor)) + depreciacao
  const resultadoOperacional = lucroBruto - totalDespesas

  const rendimentos = soma(p.movimentos.filter(m => m.tipo === 'rendimento' && m.data >= p.de && m.data <= p.ate).map(m => m.valor))
  const outras = soma(g('outras_receitas').map(l => l.valor))
  const resultadoLiquido = resultadoOperacional + rendimentos + outras

  const retiradas = soma(g('retirada').map(l => l.valor))

  const L: LinhaDemo[] = []
  L.push({ rotulo: 'Receita bruta de vendas', valor: receitaBruta, nivel: 1, sinal: '+' })
  receitas.forEach(r => L.push({ rotulo: r.rotulo, valor: r.valor, nivel: 2 }))
  L.push({ rotulo: 'Deduções (impostos e taxas sobre venda)', valor: -totalDeducoes, nivel: 1, sinal: '-' })
  deducoes.forEach(r => L.push({ rotulo: r.rotulo, valor: -r.valor, nivel: 2 }))
  L.push({ rotulo: 'Receita líquida', valor: receitaLiquida, nivel: 0, sinal: '=' })
  L.push({ rotulo: 'Custo de produção (CPV)', valor: -totalCustos, nivel: 1, sinal: '-' })
  custos.forEach(r => L.push({ rotulo: r.rotulo, valor: -r.valor, nivel: 2 }))
  L.push({ rotulo: 'Lucro bruto', valor: lucroBruto, nivel: 0, sinal: '=' })
  L.push({ rotulo: 'Despesas operacionais', valor: -totalDespesas, nivel: 1, sinal: '-' })
  despesas.forEach(r => L.push({ rotulo: r.rotulo, valor: -r.valor, nivel: 2 }))
  if (depreciacao > 0.005) {
    L.push({ rotulo: 'Depreciação das máquinas', valor: -depreciacao, nivel: 2, nota: 'calculada pelo Maquinário (valor ÷ vida útil)' })
  }
  L.push({ rotulo: 'Resultado operacional', valor: resultadoOperacional, nivel: 0, sinal: '=' })
  if (Math.abs(rendimentos) > 0.005) L.push({ rotulo: 'Rendimento de investimentos', valor: rendimentos, nivel: 1, sinal: '+' })
  if (Math.abs(outras) > 0.005) L.push({ rotulo: 'Outras receitas', valor: outras, nivel: 1, sinal: '+' })
  L.push({ rotulo: 'Resultado líquido do período', valor: resultadoLiquido, nivel: 0, sinal: '=', destaque: true })
  if (retiradas > 0.005) {
    L.push({ rotulo: 'Retiradas do sócio (pró-labore)', valor: -retiradas, nivel: 1, sinal: '-', nota: 'não é despesa da empresa: é o que você tirou do lucro' })
    L.push({ rotulo: 'Lucro que ficou na empresa', valor: resultadoLiquido - retiradas, nivel: 0, sinal: '=' })
  }
  return { linhas: L, receitaBruta, receitaLiquida, lucroBruto, resultadoOperacional, resultadoLiquido }
}

// ---------------------------------------------------------------------
// Fluxo de caixa (método direto)
// ---------------------------------------------------------------------
export interface Dfc { linhas: LinhaDemo[]; saldoInicial: number; saldoFinal: number; variacao: number }

/** Saldo de caixa até uma data (inclusive): mesma conta do Financeiro. */
export function saldoCaixaAte(lancs: LancDemo[], movs: MovDemo[], ate: string): number {
  const l = soma(lancs.filter(x => x.status === 'pago' && x.data <= ate).map(x => (x.tipo === 'receita' ? x.valor : -x.valor)))
  const m = soma(movs.filter(x => x.afeta_caixa && x.data <= ate).map(x => (x.tipo === 'aplicacao' ? -x.valor : x.tipo === 'resgate' ? x.valor : 0)))
  return l + m
}

export function montarDfc(p: {
  lancamentos: LancDemo[]; movimentos: MovDemo[]; de: string; ate: string; nomeCategoria: (chave: string) => string
}): Dfc {
  const saldoInicial = saldoCaixaAte(p.lancamentos, p.movimentos, diaAnterior(p.de))
  const doPeriodo = p.lancamentos.filter(l => l.status === 'pago' && l.data >= p.de && l.data <= p.ate)
  const movs = p.movimentos.filter(m => m.afeta_caixa && m.data >= p.de && m.data <= p.ate)

  const recebimentos = agrupar(doPeriodo.filter(l => l.tipo === 'receita'), p.nomeCategoria)
  const pagamentosOp = agrupar(doPeriodo.filter(l => l.tipo === 'despesa' && !['investimento', 'retirada'].includes(grupoDe(l))), p.nomeCategoria)
  const caixaOp = soma(recebimentos.map(r => r.valor)) - soma(pagamentosOp.map(r => r.valor))

  const compraEquip = soma(doPeriodo.filter(l => grupoDe(l) === 'investimento').map(l => l.valor))
  const aplicacoes = soma(movs.filter(m => m.tipo === 'aplicacao').map(m => m.valor))
  const resgates = soma(movs.filter(m => m.tipo === 'resgate').map(m => m.valor))
  const caixaInv = -compraEquip - aplicacoes + resgates

  const retiradas = soma(doPeriodo.filter(l => grupoDe(l) === 'retirada').map(l => l.valor))
  const caixaFin = -retiradas

  const variacao = caixaOp + caixaInv + caixaFin
  const L: LinhaDemo[] = []
  L.push({ rotulo: 'Saldo de caixa no início', valor: saldoInicial, nivel: 0 })
  L.push({ rotulo: 'Atividades operacionais', valor: caixaOp, nivel: 1, sinal: caixaOp >= 0 ? '+' : '-' })
  recebimentos.forEach(r => L.push({ rotulo: `Recebido — ${r.rotulo}`, valor: r.valor, nivel: 2 }))
  pagamentosOp.forEach(r => L.push({ rotulo: `Pago — ${r.rotulo}`, valor: -r.valor, nivel: 2 }))
  L.push({ rotulo: 'Atividades de investimento', valor: caixaInv, nivel: 1, sinal: caixaInv >= 0 ? '+' : '-' })
  if (compraEquip > 0.005) L.push({ rotulo: 'Compra de máquinas e equipamentos', valor: -compraEquip, nivel: 2 })
  if (aplicacoes > 0.005) L.push({ rotulo: 'Aplicações em investimentos', valor: -aplicacoes, nivel: 2 })
  if (resgates > 0.005) L.push({ rotulo: 'Resgates de investimentos', valor: resgates, nivel: 2 })
  L.push({ rotulo: 'Atividades de financiamento', valor: caixaFin, nivel: 1, sinal: caixaFin >= 0 ? '+' : '-' })
  if (retiradas > 0.005) L.push({ rotulo: 'Retiradas do sócio (pró-labore)', valor: -retiradas, nivel: 2 })
  L.push({ rotulo: 'Variação do caixa no período', valor: variacao, nivel: 0, sinal: '=' })
  L.push({ rotulo: 'Saldo de caixa no fim', valor: saldoInicial + variacao, nivel: 0, sinal: '=', destaque: true })
  return { linhas: L, saldoInicial, saldoFinal: saldoInicial + variacao, variacao }
}

// ---------------------------------------------------------------------
// Balanço patrimonial (posição de hoje)
// ---------------------------------------------------------------------
export interface Balanco {
  ativo: LinhaDemo[]; passivo: LinhaDemo[]
  totalAtivo: number; totalPassivo: number; patrimonioLiquido: number
  ajusteCaixa: number
}

export function montarBalanco(p: {
  lancamentos: LancDemo[]; movimentos: MovDemo[]; pedidos: PedidoDemo[]; equipamentos: EquipDemo[]
  materiais: MaterialDemo[]; produtosProntos: ProdutoProntoDemo[]; hoje: string
}): Balanco {
  const caixaSistema = saldoCaixaAte(p.lancamentos, p.movimentos, p.hoje)

  // O caixa de verdade tem, de cada pedido, o que o cliente pagou. Pedidos antigos
  // entraram no Financeiro pela entrega (cheios, pagos ou não): aqui a diferença
  // entre o pago e o lançado é corrigida, pedido a pedido.
  const lancadoDoPedido = (id?: string) => (id
    ? soma(p.lancamentos.filter(l => l.pedidoId === id && l.tipo === 'receita' && l.status === 'pago' && l.data <= p.hoje).map(l => l.valor))
    : 0)
  const ajuste = soma(p.pedidos.filter(x => x.id).map(x => recebidoDe(x) - lancadoDoPedido(x.id)))
  // Entregue e não pago = o cliente deve. Pago antes de entregar = sinal, uma dívida com o cliente.
  const entreguesNaoPagos = soma(p.pedidos.filter(x => x.status === 'entregue').map(x => Math.max(x.valor - recebidoDe(x), 0)))
  const adiantamentos = soma(p.pedidos.filter(x => x.status !== 'entregue' && x.status !== 'orcamento').map(recebidoDe))
  const receitasPendentes = soma(p.lancamentos.filter(l => l.status === 'pendente' && l.tipo === 'receita').map(l => l.valor))

  const caixa = caixaSistema + ajuste
  const aplicacoes = soma(p.movimentos.filter(m => m.data <= p.hoje).map(m => (m.tipo === 'resgate' ? -m.valor : m.valor)))
  const receber = entreguesNaoPagos + receitasPendentes
  const estoqueMp = soma(p.materiais.map(m => (Math.max(m.estoque_g, 0) / 1000) * m.preco_kg))
  const estoquePa = soma(p.produtosProntos.map(x => Math.max(x.quantidade, 0) * x.custo_unitario))
  const circulante = caixa + aplicacoes + receber + estoqueMp + estoquePa

  const maquinas = p.equipamentos.filter(e => e.valor > 0 && (!e.aquisicao || e.aquisicao.slice(0, 10) <= p.hoje))
  const custoMaquinas = soma(maquinas.map(e => e.valor))
  const deprAcum = soma(maquinas.map(e => depreciacaoAcumulada(e, p.hoje)))
  const naoCirculante = custoMaquinas - deprAcum
  const totalAtivo = circulante + naoCirculante

  const limite12m = (() => { const [a, m, d] = p.hoje.split('-').map(Number); return `${a + 1}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` })()
  const pendentes = p.lancamentos.filter(l => l.status === 'pendente' && l.tipo === 'despesa')
  const aPagarCurto = soma(pendentes.filter(l => l.vencimento <= limite12m).map(l => l.valor))
  const aPagarLongo = soma(pendentes.filter(l => l.vencimento > limite12m).map(l => l.valor))
  const passivoCirc = aPagarCurto + adiantamentos
  const totalPassivo = passivoCirc + aPagarLongo
  const patrimonioLiquido = totalAtivo - totalPassivo

  const ativo: LinhaDemo[] = [
    { rotulo: 'Ativo circulante', valor: circulante, nivel: 1 },
    { rotulo: 'Caixa e contas bancárias', valor: caixa, nivel: 2 },
    { rotulo: 'Aplicações financeiras', valor: aplicacoes, nivel: 2 },
    { rotulo: 'Contas a receber de clientes', valor: receber, nivel: 2 },
    { rotulo: 'Estoque de matéria-prima (filamento)', valor: estoqueMp, nivel: 2 },
    { rotulo: 'Estoque de produtos prontos', valor: estoquePa, nivel: 2 },
    { rotulo: 'Ativo não circulante', valor: naoCirculante, nivel: 1 },
    { rotulo: 'Máquinas e equipamentos', valor: custoMaquinas, nivel: 2 },
    { rotulo: '(−) Depreciação acumulada', valor: -deprAcum, nivel: 2 },
    { rotulo: 'Total do ativo', valor: totalAtivo, nivel: 0, destaque: true }
  ]
  const passivo: LinhaDemo[] = [
    { rotulo: 'Passivo circulante', valor: passivoCirc, nivel: 1 },
    { rotulo: 'Contas a pagar (até 12 meses)', valor: aPagarCurto, nivel: 2 },
    { rotulo: 'Sinais recebidos de clientes', valor: adiantamentos, nivel: 2, nota: 'pedidos com pagamento adiantado ainda não entregues' },
    { rotulo: 'Passivo não circulante', valor: aPagarLongo, nivel: 1 },
    { rotulo: 'Contas a pagar (após 12 meses)', valor: aPagarLongo, nivel: 2 },
    { rotulo: 'Patrimônio líquido', valor: patrimonioLiquido, nivel: 1, nota: 'o que a empresa tem menos o que ela deve' },
    { rotulo: 'Total do passivo + patrimônio líquido', valor: totalPassivo + patrimonioLiquido, nivel: 0, destaque: true }
  ]
  return { ativo, passivo, totalAtivo, totalPassivo, patrimonioLiquido, ajusteCaixa: caixa - caixaSistema }
}

// ---------------------------------------------------------------------
// MEI — Relatório mensal de receitas brutas e limite anual
// ---------------------------------------------------------------------
export interface Mei {
  industria: number; servicos: number; comercio: number; total: number
  acumuladoAno: number; porMes: { mes: number; valor: number }[]
}

/** Vendas de peças impressas = indústria (produto fabricado). Serviços = serviços. */
export function montarMei(lancs: LancDemo[], ano: number, mes: number): Mei {
  const receitas = lancs.filter(l => l.status === 'pago' && l.tipo === 'receita' && l.categoria !== 'outras_receitas')
  const doMes = receitas.filter(l => l.data.slice(0, 7) === `${ano}-${String(mes).padStart(2, '0')}`)
  const servicos = soma(doMes.filter(l => l.categoria === 'servicos').map(l => l.valor))
  const industria = soma(doMes.filter(l => l.categoria !== 'servicos').map(l => l.valor))
  const porMes = Array.from({ length: 12 }, (_, i) => ({
    mes: i + 1,
    valor: soma(receitas.filter(l => l.data.slice(0, 7) === `${ano}-${String(i + 1).padStart(2, '0')}`).map(l => l.valor))
  }))
  const acumuladoAno = soma(porMes.filter(x => x.mes <= mes).map(x => x.valor))
  return { industria, servicos, comercio: 0, total: industria + servicos, acumuladoAno, porMes }
}
