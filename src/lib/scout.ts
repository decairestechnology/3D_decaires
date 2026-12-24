// Scout — a assistente do sistema.
// Aqui ficam as contas que alimentam a Scout: um "retrato" do negócio feito com
// as MESMAS funções das telas (DRE, a receber, estoque, ponto de equilíbrio...)
// e o cálculo de orçamento igual ao da página Orçamento. Assim a Scout nunca
// fala um número diferente do que aparece no sistema.
// Tudo que é conta é puro (sem tela, sem banco) pra dar pra testar.
import { api } from '@/lib/api'
import { carregarPreferencias, desgastePorHora, numeroBR, type Preferencias } from '@/lib/settings'
import { calcularCusto, custoUnitarioExtra } from '@/lib/custo'
import { normalizarLancamento, calcularAReceber, valorRecebidoPedido, type LancamentoApiRow, type MovimentoApiRow, type InvestimentoApiRow } from '@/lib/financeiro'
import { montarDre, saldoCaixaAte, montarMei, type LancDemo, type MovDemo, type EquipDemo } from '@/lib/demonstrativos'
import { intervaloDash, contarVendas } from '@/lib/dashboard'
import { totalMensal, pontoEquilibrio, type CustoFixo } from '@/lib/custos'
import { calcularConsumo, listaDeCompras, nivelMaterial, type MaterialEstoque, type PedidoConsumo, type PerdaConsumo } from '@/lib/estoque'

// ------------------------------------------------------------------ dados brutos

export interface PedidoScout extends PedidoConsumo {
  numero?: number; cliente_id?: string; cliente_nome?: string; peca: string; valor: string
  prazo: string | null; status_pagamento?: string | null; valor_pago?: string | null; criado_em?: string
}
export interface MaterialScout { id: string; nome: string; codigo?: string | null; marca?: string | null; estoque_g: string; capacidade_g: string; alerta_estoque_g: string | null; preco_kg: string }
export interface ExtraScout { id: string; nome: string; unidade: string; quantidade: string; quantidade_usada?: string; custo_total: string }
export interface EquipScout { id: string; nome: string; tipo: string; status: string; potencia_w?: string | null; valor?: string | null; aquisicao?: string | null; vida_util_anos?: number | null }
export interface ClienteScout { id: string; nome: string; criado_em?: string | null }
export interface OrcamentoScout { id: string; cliente_nome: string | null; valor_total: string; convertido: boolean; criado_em: string }
export interface RotinaScout { id: string; titulo: string; tipo: string; equipamento_nome: string | null; proxima_data: string; ativo: boolean }
export interface CatalogoScout { id: string; codigo: string; nome: string; ativo: boolean; preco_padrao?: string | null; tempo_impressao_h?: string | null; peso_padrao_g?: string | null; materiais_padrao?: { material_id: string; peso_g: number }[] | null }
export interface GeralScout { nome: string; categoria: string; unidade: string; quantidade: string; minimo: string; custo_unitario?: string; equipamento_nome?: string | null }
export interface ProntoScout { nome: string; quantidade: number | string; custo_unitario: string | null; preco_venda?: string | null }

export interface DadosScout {
  pedidos: PedidoScout[]
  lancamentos: (LancamentoApiRow & { custo_operacional_id?: string | null })[]
  movimentos: MovimentoApiRow[]
  investimentos: InvestimentoApiRow[]
  materiais: MaterialScout[]
  extras: ExtraScout[]
  equipamentos: EquipScout[]
  clientes: ClienteScout[]
  orcamentos: OrcamentoScout[]
  rotinas: RotinaScout[]
  catalogo: CatalogoScout[]
  custosFixos: CustoFixo[]
  perdas: PerdaConsumo[]
  prontos: ProntoScout[]
  gerais?: GeralScout[]
}

// ------------------------------------------------------------------ utilidades

const r2 = (v: number) => Math.round(v * 100) / 100
const soData = (s: string | null | undefined) => (s ?? '').slice(0, 10)
/** Dias de `de` até `ate` (positivo = no futuro). */
export function diasEntre(de: string, ate: string): number {
  const [a1, m1, d1] = de.slice(0, 10).split('-').map(Number)
  const [a2, m2, d2] = ate.slice(0, 10).split('-').map(Number)
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86400000)
}
/** Data de hoje no fuso de São Paulo (AAAA-MM-DD). */
export function hojeSP(agora = new Date()): string {
  return agora.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
}
const prazoDias = (prefs: Preferencias, k: keyof Preferencias['prazos'], padrao: number) => numeroBR(prefs.prazos?.[k]) || padrao

function materialEstoque(m: MaterialScout): MaterialEstoque {
  return {
    id: m.id, nome: m.nome, codigo: m.codigo ?? null, marca: m.marca ?? null,
    estoqueG: Number(m.estoque_g) || 0, capacidadeG: Number(m.capacidade_g) || 1000,
    precoKg: Number(m.preco_kg) || 0, alertaG: m.alerta_estoque_g ? Number(m.alerta_estoque_g) : null
  }
}
const custoUnExtra = (e: ExtraScout) => custoUnitarioExtra(Number(e.custo_total), Number(e.quantidade))

// ------------------------------------------------------------------ retrato

/**
 * Retrato do negócio pra Scout. Mesmas regras das telas:
 * faturamento/lucro = DRE (Dashboard e Relatórios), a receber = Financeiro,
 * previsão de estoque e lista de compras = Estoque, ponto de equilíbrio = Custos.
 */
export function montarRetrato(d: DadosScout, prefs: Preferencias, hoje: string) {
  const lancs: LancDemo[] = d.lancamentos.map(raw => {
    const l = normalizarLancamento(raw)
    return { id: l.id, data: l.data, tipo: l.tipo, valor: l.valor, categoria: l.categoria, status: l.status, vencimento: l.vencimento, descricao: l.descricao, pedidoId: raw.pedido_id ?? null } as LancDemo
  })
  const movs: MovDemo[] = d.movimentos.map(m => ({ tipo: m.tipo, valor: Number(m.valor), data: soData(m.data), afeta_caixa: m.afeta_caixa }))
  const equips: EquipDemo[] = d.equipamentos.filter(e => numeroBR(e.valor) > 0).map(e => ({
    nome: e.nome, valor: numeroBR(e.valor), aquisicao: e.aquisicao ? soData(e.aquisicao) : null, vida_util_anos: Number(e.vida_util_anos) || 0
  }))

  // ---- resultado (igual ao Dashboard)
  const resumo = (de: string, ate: string) => {
    const dre = montarDre({ lancamentos: lancs, movimentos: movs, equipamentos: equips, de, ate, nomeCategoria: k => k })
    const receitas = lancs.filter(l => l.status === 'pago' && l.tipo === 'receita' && l.data >= de && l.data <= ate)
    const vendas = contarVendas(receitas as unknown as { pedidoId?: string | null; categoria: string; id: string }[])
    return {
      periodo: `${de} a ${ate}`,
      faturamento: r2(dre.receitaBruta),
      custos_e_despesas: r2(dre.receitaBruta - dre.resultadoLiquido),
      lucro: r2(dre.resultadoLiquido),
      margem_pct: dre.receitaBruta > 0 ? Math.round((dre.resultadoLiquido / dre.receitaBruta) * 1000) / 10 : 0,
      vendas,
      ticket_medio: vendas > 0 ? r2(dre.receitaBruta / vendas) : 0
    }
  }
  const mes = intervaloDash('mes', hoje)
  const ano = intervaloDash('ano', hoje)

  // ---- dinheiro (igual ao Financeiro / Dashboard)
  const caixa = saldoCaixaAte(lancs, movs, hoje)
  const investido = d.investimentos.reduce((s, i) => s + (Number(i.saldo) || 0), 0)
  const aReceber = calcularAReceber(d.pedidos as never)
  const despPend = lancs.filter(l => l.status === 'pendente' && l.tipo === 'despesa')
  const venc = (l: LancDemo) => soData(l.vencimento || l.data)
  const vencidas = despPend.filter(l => diasEntre(hoje, venc(l)) < 0)
  const prox7 = despPend.filter(l => { const x = diasEntre(hoje, venc(l)); return x >= 0 && x <= 7 })
  const aPagar = despPend.reduce((s, l) => s + l.valor, 0)
  const receitasPend = lancs.filter(l => l.status === 'pendente' && l.tipo === 'receita').reduce((s, l) => s + l.valor, 0)
  const [anoN, mesN] = hoje.split('-').map(Number)
  const mei = montarMei(lancs, anoN, mesN)
  const limiteMei = numeroBR(prefs.limiteMei) || 81000
  const conta = (l: LancDemo) => ({ descricao: l.descricao, valor: r2(l.valor), vence: venc(l) })

  // ---- custos fixos e ponto de equilíbrio (igual a Custos)
  const fixoMensal = totalMensal(d.custosFixos)
  const pe = pontoEquilibrio(fixoMensal, d.lancamentos.map(l => ({
    data: l.data, tipo: l.tipo, valor: l.valor, categoria: l.categoria ?? '', status: l.status ?? 'pago', custo_operacional_id: l.custo_operacional_id ?? null
  })), hoje)

  // ---- pedidos
  const porStatus = (s: string) => d.pedidos.filter(p => p.status === s)
  const somaValor = (xs: PedidoScout[]) => r2(xs.reduce((s, p) => s + Number(p.valor), 0))
  const pedidoCurto = (p: PedidoScout) => ({ numero: p.numero, cliente: p.cliente_nome, peca: p.peca, valor: r2(Number(p.valor)), prazo: p.prazo ? soData(p.prazo) : null })
  const atrasados = d.pedidos.filter(p => p.status !== 'entregue' && p.status !== 'orcamento' && p.prazo && diasEntre(hoje, soData(p.prazo)) < 0)
  const entreguesSemPagar = porStatus('entregue').filter(p => valorRecebidoPedido(p as never) < Number(p.valor) - 0.005)

  // ---- orçamentos sem resposta
  const diasCobrar = prazoDias(prefs, 'cobrarOrcamento', 7)
  const orcAbertos = d.orcamentos.filter(o => !o.convertido)
  const orcParados = orcAbertos.filter(o => diasEntre(soData(o.criado_em), hoje) >= diasCobrar)

  // ---- estoque (igual ao Estoque)
  const mats = d.materiais.map(materialEstoque)
  const consumo = calcularConsumo(mats, d.pedidos, d.perdas, hoje)
  const compras = listaDeCompras(mats, consumo, prazoDias(prefs, 'estoqueAcabando', 14), prazoDias(prefs, 'coberturaCompra', 30))

  // ---- máquinas e rotinas
  const horasAno = numeroBR(prefs.horasImpressaoAno) || 1500
  const impressoras = d.equipamentos.filter(e => e.tipo === 'impressora')
  const rotinas = d.rotinas.filter(r => r.ativo !== false && diasEntre(hoje, soData(r.proxima_data)) <= 14)
    .sort((a, b) => a.proxima_data.localeCompare(b.proxima_data))

  // ---- vendas por produto e clientes (pedidos fechados)
  const fechados = d.pedidos.filter(p => p.status !== 'orcamento')
  const inicio90 = (() => { const [a, m, dd] = hoje.split('-').map(Number); return new Date(Date.UTC(a, m - 1, dd - 90)).toISOString().slice(0, 10) })()
  const agrupar = (xs: PedidoScout[], chave: (p: PedidoScout) => string) => {
    const t: Record<string, { qtd: number; total: number }> = {}
    xs.forEach(p => { const k = chave(p) || '—'; t[k] = t[k] ?? { qtd: 0, total: 0 }; t[k].qtd += 1; t[k].total += Number(p.valor) })
    return Object.entries(t).map(([nome, v]) => ({ nome, pedidos: v.qtd, total: r2(v.total) })).sort((a, b) => b.total - a.total)
  }
  const ultimoPedido: Record<string, string> = {}
  fechados.forEach(p => { const k = p.cliente_id ?? ''; const dt = soData(p.criado_em); if (k && dt > (ultimoPedido[k] ?? '')) ultimoPedido[k] = dt })
  const diasSumido = prazoDias(prefs, 'clienteSumido', 60)
  const sumidos = d.clientes.filter(c => ultimoPedido[c.id] && diasEntre(ultimoPedido[c.id], hoje) >= diasSumido)

  return {
    hoje,
    empresa: prefs.empresa?.nome || 'DeCaires 3D',
    resultado: {
      observacao: 'Mesmas contas da DRE (Dashboard/Relatórios). Lucro = resultado líquido.',
      mes_atual: resumo(mes.de, mes.ate),
      mes_anterior: resumo(mes.anterior.de, mes.anterior.ate),
      ano_atual: resumo(ano.de, ano.ate)
    },
    dinheiro: {
      caixa: r2(caixa),
      investido: r2(investido),
      a_receber_de_pedidos: r2(aReceber.total),
      receitas_pendentes: r2(receitasPend),
      contas_a_pagar_pendentes: r2(aPagar),
      saldo_projetado: r2(caixa + aReceber.total + receitasPend - aPagar),
      contas_vencidas: vencidas.map(conta),
      contas_proximos_7_dias: prox7.map(conta).sort((a, b) => a.vence.localeCompare(b.vence)),
      mei: { faturado_no_ano: r2(mei.acumuladoAno), limite: limiteMei, usado_pct: Math.round((mei.acumuladoAno / limiteMei) * 1000) / 10 }
    },
    custos_fixos: {
      total_mensal: r2(fixoMensal),
      ponto_de_equilibrio_mes: pe.equilibrioMes,
      vendido_no_mes: r2(pe.vendidoMes),
      progresso_pct: pe.progresso,
      margem_contribuicao_pct: pe.margemContribuicao !== null ? Math.round(pe.margemContribuicao * 1000) / 10 : null,
      itens: d.custosFixos.map(c => ({ descricao: c.descricao, categoria: c.categoria, valor: r2(Number(c.valor)), frequencia: c.frequencia }))
    },
    pedidos: {
      status_significado: { orcamento: 'Pedido realizado (aguardando produção)', producao: 'Em produção', pronto: 'Pronto', entregue: 'Entregue' },
      aguardando: { qtd: porStatus('orcamento').length, valor: somaValor(porStatus('orcamento')) },
      em_producao: porStatus('producao').sort((a, b) => (a.prazo ?? '9999').localeCompare(b.prazo ?? '9999')).slice(0, 15).map(pedidoCurto),
      prontos_para_entregar: porStatus('pronto').slice(0, 15).map(pedidoCurto),
      atrasados: atrasados.map(pedidoCurto),
      entregues_sem_pagamento: entreguesSemPagar.map(p => ({ ...pedidoCurto(p), falta_receber: r2(Number(p.valor) - valorRecebidoPedido(p as never)) }))
    },
    orcamentos: {
      em_aberto: { qtd: orcAbertos.length, valor: r2(orcAbertos.reduce((s, o) => s + Number(o.valor_total), 0)) },
      sem_resposta_ha_mais_de_dias: diasCobrar,
      parados: orcParados.map(o => ({ cliente: o.cliente_nome ?? 'sem cliente', valor: r2(Number(o.valor_total)), dias: diasEntre(soData(o.criado_em), hoje) }))
    },
    estoque: {
      filamentos: mats.map(m => {
        const c = consumo[m.id]
        return {
          id: m.id, nome: m.nome, codigo: m.codigo, preco_kg: m.precoKg, estoque_g: Math.round(m.estoqueG),
          reservado_g: Math.round(c?.reservadoG ?? 0), nivel: nivelMaterial(m, c?.livreG ?? m.estoqueG),
          consumo_dia_g: c ? Math.round(c.porDiaG * 10) / 10 : 0, acaba_em: c?.acabaEm ?? null
        }
      }),
      lista_de_compras: compras.map(i => ({ material: i.material.nome, motivo: i.motivo, rolos: i.rolos, custo_estimado: r2(i.custoEstimado) })),
      materiais_uso_geral: (d.gerais ?? []).map(g => ({
        nome: g.nome, tipo: g.categoria, tem: Number(g.quantidade) || 0, minimo: Number(g.minimo) || 0, unidade: g.unidade,
        comprar: Number(g.minimo) > 0 && (Number(g.quantidade) || 0) <= Number(g.minimo), impressora: g.equipamento_nome ?? null
      })),
      materiais_extras: d.extras.map(e => ({
        id: e.id, nome: e.nome, unidade: e.unidade, custo_unitario: r2(custoUnExtra(e)),
        disponivel: Math.round((Number(e.quantidade) - Number(e.quantidade_usada ?? 0)) * 100) / 100
      })),
      produtos_prontos: d.prontos.filter(p => numeroBR(p.quantidade) > 0).map(p => ({ nome: p.nome, quantidade: numeroBR(p.quantidade), preco_venda: numeroBR(p.preco_venda) || null }))
    },
    maquinas: {
      impressoras: impressoras.map(e => ({
        id: e.id, nome: e.nome, status: e.status, potencia_w: numeroBR(e.potencia_w) || null,
        desgaste_por_hora: r2(desgastePorHora(numeroBR(e.valor), Number(e.vida_util_anos) || 0, horasAno))
      })),
      rotinas_proximos_14_dias: rotinas.map(r => ({ titulo: r.titulo, tipo: r.tipo, equipamento: r.equipamento_nome, data: soData(r.proxima_data), atrasada: diasEntre(hoje, soData(r.proxima_data)) < 0 }))
    },
    vendas: {
      mais_vendidos_90_dias: agrupar(fechados.filter(p => soData(p.criado_em) >= inicio90), p => p.peca.trim()).slice(0, 8),
      mais_vendidos_sempre: agrupar(fechados, p => p.peca.trim()).slice(0, 8),
      melhores_clientes: agrupar(fechados, p => p.cliente_nome ?? '').slice(0, 8),
      clientes_cadastrados: d.clientes.length,
      clientes_sumidos: { sem_comprar_ha_dias: diasSumido, qtd: sumidos.length, nomes: sumidos.slice(0, 10).map(c => c.nome) }
    },
    catalogo: d.catalogo.filter(p => p.ativo !== false).slice(0, 60).map(p => ({
      codigo: p.codigo, nome: p.nome, preco: numeroBR(p.preco_padrao) || null,
      horas: numeroBR(p.tempo_impressao_h) || null,
      gramas: (p.materiais_padrao ?? []).reduce((s, m) => s + Number(m.peso_g), 0) || numeroBR(p.peso_padrao_g) || null
    })),
    precificacao: {
      markup_padrao_pct: numeroBR(prefs.margemPadrao),
      repassar_taxa_do_canal: prefs.repassarTaxa,
      canais: prefs.canaisVenda.map(c => ({ id: c.id, nome: c.nome, taxa_pct: numeroBR(c.percentual) })),
      tarifa_kwh: numeroBR(prefs.tarifaKwh),
      mao_de_obra_hora: numeroBR(prefs.custoMaoObraHora),
      falhas_pct: numeroBR(prefs.percentualFalhas)
    }
  }
}
export type RetratoScout = ReturnType<typeof montarRetrato>

// ------------------------------------------------------------------ orçamento

export interface PecaPedida {
  nome?: string
  quantidade?: number
  horas: number
  materiais: { material_id: string; peso_g: number }[]
  extras?: { extra_id: string; quantidade: number }[]
  impressora_id?: string
  horas_mao_obra?: number
  markup_pct?: number
}
export interface PrecoCanal { id: string; nome: string; taxa: number; preco: number; recebe: number; lucro: number }
export interface PecaCalculada {
  nome: string; quantidade: number; horas: number
  materiais: { material_id: string; nome: string; peso_g: number }[]
  extras: { extra_id: string; nome: string; quantidade: number }[]
  impressora_id: string | null
  custo: { filamento: number; extras: number; energia: number; mao_de_obra: number; falhas: number; desgaste: number; manutencao: number; fixo: number; total: number }
  markup_pct: number
  canais: PrecoCanal[]
}
export interface OrcamentoCalculado { pecas: PecaCalculada[]; totais: PrecoCanal[]; avisos: string[] }

/**
 * Mesmo cálculo da página Orçamento: calcularCusto + desgaste da impressora
 * (ou a média das impressoras) e, por canal, o preço sobe pra cobrir a taxa
 * quando "repassar taxa" está ligado.
 */
export function calcularOrcamentoScout(pedido: { pecas: PecaPedida[] }, d: Pick<DadosScout, 'materiais' | 'extras' | 'equipamentos'>, prefs: Preferencias): OrcamentoCalculado {
  const avisos: string[] = []
  const materiais = d.materiais.map(m => ({ id: m.id, precoKg: Number(m.preco_kg) || 0 }))
  const extras = d.extras.map(e => ({ id: e.id, custoUnitario: custoUnExtra(e) }))
  const horasAno = numeroBR(prefs.horasImpressaoAno)
  const impressoras = d.equipamentos.filter(e => e.tipo === 'impressora')
  const desgasteDe = (e: EquipScout) => desgastePorHora(numeroBR(e.valor), Number(e.vida_util_anos) || 0, horasAno)
  const desgastes = impressoras.map(desgasteDe).filter(x => x > 0)
  const desgasteMedio = desgastes.length ? desgastes.reduce((a, b) => a + b, 0) / desgastes.length : 0
  const canais = prefs.canaisVenda.map(c => ({ id: c.id, nome: c.nome, taxa: Math.min(Math.max(numeroBR(c.percentual), 0), 95) }))

  const pecas: PecaCalculada[] = (pedido.pecas ?? []).slice(0, 10).map((p, i) => {
    const nome = (p.nome ?? '').trim() || `Peça ${i + 1}`
    const qtd = Math.max(1, Math.round(Number(p.quantidade) || 1))
    const linhasMat = (p.materiais ?? []).filter(l => {
      const ok = d.materiais.some(m => m.id === l.material_id)
      if (!ok) avisos.push(`${nome}: filamento não encontrado no estoque, ficou de fora do custo.`)
      return ok
    })
    const linhasExtra = (p.extras ?? []).filter(l => {
      const ok = d.extras.some(e => e.id === l.extra_id)
      if (!ok) avisos.push(`${nome}: material extra não encontrado, ficou de fora do custo.`)
      return ok
    })
    const imp = impressoras.find(e => e.id === p.impressora_id)
    const markup = Number.isFinite(Number(p.markup_pct)) && p.markup_pct !== undefined && p.markup_pct !== null ? Number(p.markup_pct) : numeroBR(prefs.margemPadrao)
    const r = calcularCusto({
      materiaisLinhas: linhasMat.map(l => ({ materialId: l.material_id, peso: String(l.peso_g) })),
      extrasLinhas: linhasExtra.map(l => ({ extraId: l.extra_id, quantidade: String(l.quantidade) })),
      horasImpressao: String(Number(p.horas) || 0),
      horasMaoObra: String(Number(p.horas_mao_obra) || 0),
      materiais, extras,
      margem: String(markup),
      tarifaKwh: prefs.tarifaKwh,
      potenciaW: imp?.potencia_w ?? undefined,
      desgasteHora: imp ? desgasteDe(imp) : desgasteMedio
    })
    return {
      nome, quantidade: qtd, horas: Number(p.horas) || 0,
      materiais: linhasMat.map(l => ({ material_id: l.material_id, nome: d.materiais.find(m => m.id === l.material_id)?.nome ?? '', peso_g: Number(l.peso_g) || 0 })),
      extras: linhasExtra.map(l => ({ extra_id: l.extra_id, nome: d.extras.find(e => e.id === l.extra_id)?.nome ?? '', quantidade: Number(l.quantidade) || 0 })),
      impressora_id: imp?.id ?? null,
      custo: {
        filamento: r2(r.custoFilamento), extras: r2(r.custoExtras), energia: r2(r.custoEnergia), mao_de_obra: r2(r.custoMaoObra),
        falhas: r2(r.custoFalhas), desgaste: r2(r.custoDesgaste), manutencao: r2(r.custoManutencao), fixo: r2(r.custoFixo), total: r2(r.custoTotal)
      },
      markup_pct: markup,
      canais: canais.map(c => {
        const unit = prefs.repassarTaxa && c.taxa > 0 ? r.precoUnitario / (1 - c.taxa / 100) : r.precoUnitario
        const preco = unit * qtd
        const recebe = preco * (1 - c.taxa / 100)
        return { ...c, preco: r2(preco), recebe: r2(recebe), lucro: r2(recebe - r.custoTotal * qtd) }
      })
    }
  })
  const totais = canais.map(c => {
    const doCanal = pecas.map(p => p.canais.find(x => x.id === c.id)!)
    return { ...c, preco: r2(doCanal.reduce((s, x) => s + x.preco, 0)), recebe: r2(doCanal.reduce((s, x) => s + x.recebe, 0)), lucro: r2(doCanal.reduce((s, x) => s + x.lucro, 0)) }
  })
  return { pecas, totais, avisos: [...new Set(avisos)] }
}

/** Resumo enxuto do cálculo, que volta pra IA escrever a resposta. */
export function resumoParaIA(o: OrcamentoCalculado) {
  return {
    pecas: o.pecas.map(p => ({ nome: p.nome, quantidade: p.quantidade, custo_unitario: p.custo, markup_pct: p.markup_pct, preco_por_canal: p.canais.map(c => ({ canal: c.nome, preco: c.preco, lucro: c.lucro })) })),
    total_por_canal: o.totais.map(c => ({ canal: c.nome, preco: c.preco, voce_recebe: c.recebe, lucro: c.lucro })),
    avisos: o.avisos
  }
}

// ------------------------------------------------------------------ atalhos

/** Páginas que a Scout pode sugerir como atalho. */
export const ROTAS_SCOUT: Record<string, string> = {
  '/': 'Dashboard', '/agenda': 'Agenda', '/pedidos': 'Pedidos', '/orcamento': 'Orçamento', '/clientes': 'Clientes',
  '/estoque': 'Estoque', '/catalogo': 'Catálogo', '/custos': 'Custos', '/financeiro': 'Financeiro',
  '/relatorios': 'Relatórios', '/maquinario': 'Maquinário', '/configuracoes': 'Configurações'
}
export interface Atalho { rotulo: string; rota: string }

/** Tira os atalhos no formato [[Rótulo|/rota]] do texto. Só aceita rotas do sistema. */
export function separarAtalhos(texto: string): { texto: string; atalhos: Atalho[] } {
  const atalhos: Atalho[] = []
  const limpo = texto.replace(/\[\[([^|\]]{1,40})\|(\/[a-z]*)\]\]/g, (_, rotulo: string, rota: string) => {
    if (ROTAS_SCOUT[rota] !== undefined && !atalhos.some(a => a.rota === rota)) atalhos.push({ rotulo: rotulo.trim(), rota })
    return ''
  })
  return { texto: limpo.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(), atalhos: atalhos.slice(0, 3) }
}

// ------------------------------------------------------------------ conversa com o servidor

const FONTES: Record<keyof DadosScout, string> = {
  pedidos: '/api/pedidos', lancamentos: '/api/lancamentos?todos=1', movimentos: '/api/lancamentos?recurso=movimentos',
  investimentos: '/api/lancamentos?recurso=investimentos', materiais: '/api/materiais', extras: '/api/custos?tipo=extras',
  equipamentos: '/api/equipamentos', clientes: '/api/clientes', orcamentos: '/api/orcamentos', rotinas: '/api/agenda?recurso=rotinas',
  catalogo: '/api/catalogo', custosFixos: '/api/custos?tipo=operacionais', perdas: '/api/perdas', prontos: '/api/produtos-prontos',
  gerais: '/api/materiais?recurso=gerais'
}
let cache: { em: number; dados: DadosScout } | null = null

/** Busca tudo que a Scout precisa (guarda 2 minutos pra não buscar a cada pergunta). */
export async function carregarDadosScout(forcar = false): Promise<DadosScout> {
  if (!forcar && cache && Date.now() - cache.em < 120_000) return cache.dados
  const chaves = Object.keys(FONTES) as (keyof DadosScout)[]
  const lidos = await Promise.all(chaves.map(k => api.get<unknown[]>(FONTES[k]).catch(() => [])))
  const dados = Object.fromEntries(chaves.map((k, i) => [k, Array.isArray(lidos[i]) ? lidos[i] : []])) as unknown as DadosScout
  cache = { em: Date.now(), dados }
  return dados
}
/** Depois de salvar algo, a próxima pergunta busca os dados de novo. */
export function limparCacheScout() { cache = null }

type BlocoConteudo = { type: string; [k: string]: unknown }
export interface MensagemScout { role: 'user' | 'assistant'; content: string | BlocoConteudo[] }
interface RespostaServidor {
  tipo: 'resposta' | 'calcular'
  texto?: string
  conteudo?: BlocoConteudo[]
  uso?: { hoje: number; limite: number }
}
export interface RespostaScout {
  texto: string
  atalhos: Atalho[]
  orcamento: OrcamentoCalculado | null
  uso: { hoje: number; limite: number } | null
  /** Histórico só com texto, pra mandar na próxima pergunta. */
  historico: MensagemScout[]
}

/**
 * Pergunta pra Scout. Quando ela precisa calcular um orçamento, o servidor
 * devolve o pedido de cálculo; a conta é feita aqui (igual à página Orçamento)
 * e o resultado volta pra ela escrever a resposta.
 */
export async function perguntarScout(pergunta: string, historico: MensagemScout[] = []): Promise<RespostaScout> {
  const dados = await carregarDadosScout()
  const prefs = carregarPreferencias()
  const retrato = montarRetrato(dados, prefs, hojeSP())
  const mensagens: MensagemScout[] = [...historico.slice(-6), { role: 'user', content: pergunta }]
  let orcamento: OrcamentoCalculado | null = null
  let uso: RespostaScout['uso'] = null

  for (let rodada = 0; rodada < 3; rodada++) {
    const r = await api.post<RespostaServidor>('/api/scout', { mensagens, retrato, nova: rodada === 0 })
    if (r.uso) uso = r.uso
    if (r.tipo === 'calcular' && r.conteudo) {
      const resultados = r.conteudo.filter(b => b.type === 'tool_use').map(b => {
        let saida: unknown
        try {
          if (b.name !== 'calcular_orcamento') throw new Error('ferramenta desconhecida')
          orcamento = calcularOrcamentoScout(b.input as { pecas: PecaPedida[] }, dados, prefs)
          saida = resumoParaIA(orcamento)
        } catch (e) {
          saida = { erro: e instanceof Error ? e.message : 'falhou' }
        }
        return { type: 'tool_result', tool_use_id: b.id as string, content: JSON.stringify(saida) }
      })
      mensagens.push({ role: 'assistant', content: r.conteudo }, { role: 'user', content: resultados })
      continue
    }
    const { texto, atalhos } = separarAtalhos(r.texto ?? '')
    return {
      texto, atalhos, orcamento, uso,
      historico: [...historico, { role: 'user' as const, content: pergunta }, { role: 'assistant' as const, content: texto }].slice(-6)
    }
  }
  return { texto: 'Não consegui fechar a conta agora. Tenta perguntar de outro jeito.', atalhos: [], orcamento, uso, historico }
}
