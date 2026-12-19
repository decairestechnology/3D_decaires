import { carregarPreferencias, calcularCustoEnergia } from './settings'

export interface MaterialCalc { id: string; precoKg: number }
export interface ExtraCalc { id: string; custoUnitario: number }

export interface LinhaMaterialCusto { materialId: string; peso: string }
export interface LinhaExtraCusto { extraId: string; quantidade: string }

export interface ResultadoCusto {
  custoFilamento: number
  custoExtras: number
  custoEnergia: number
  custoMaoObra: number
  custoManutencao: number
  /** Reserva pra impressão que dá errado (filamento + energia perdidos) */
  custoFalhas: number
  /** Desgaste da impressora pelo tempo de uso */
  custoDesgaste: number
  /** Parte do custo fixo do mês (aluguel, internet...) — só se ligado em Custos */
  custoFixo: number
  custoTotal: number
  precoUnitario: number
  lucroUnitario: number
}

function num(v: string): number {
  return parseFloat(String(v).replace(',', '.')) || 0
}

/**
 * Calcula o custo real de produção de uma peça, somando tudo:
 * filamento + materiais extras + energia + mão de obra + falhas + desgaste + manutenção.
 * O MARKUP (campo "margem") é aplicado por cima do custo total.
 * Margem real (lucro ÷ preço) é outra coisa — ver margemReal().
 */
export function calcularCusto(params: {
  materiaisLinhas: LinhaMaterialCusto[]
  extrasLinhas?: LinhaExtraCusto[]
  horasImpressao: string
  materiais: MaterialCalc[]
  extras?: ExtraCalc[]
  margem: string
  /** Tarifa em R$/kWh */
  tarifaKwh: string
  /** Potência da impressora em watts. Se vazio, usa a padrão das preferências. */
  potenciaW?: string
  /** Horas de trabalho manual (acabamento, montagem). Se vazio, usa 0. */
  horasMaoObra?: string
  /** Desgaste da impressora em R$/hora (ver desgastePorHora). Se vazio, 0. */
  desgasteHora?: number
}): ResultadoCusto {
  const prefs = carregarPreferencias()

  const custoFilamento = params.materiaisLinhas.reduce((s, l) => {
    const precoKg = params.materiais.find(m => m.id === l.materialId)?.precoKg ?? 0
    return s + (num(l.peso) / 1000) * precoKg
  }, 0)

  const custoExtras = (params.extrasLinhas ?? []).reduce((s, l) => {
    const custoUn = (params.extras ?? []).find(e => e.id === l.extraId)?.custoUnitario ?? 0
    return s + num(l.quantidade) * custoUn
  }, 0)

  const potencia = num(params.potenciaW ?? '') || num(prefs.potenciaPadraoW)
  const custoEnergia = calcularCustoEnergia(potencia, num(params.horasImpressao), num(params.tarifaKwh))
  const custoMaoObra = num(params.horasMaoObra ?? '0') * num(prefs.custoMaoObraHora)

  // Impressão que falha joga fora filamento e energia — reserva uma % pra isso.
  const custoFalhas = (custoFilamento + custoEnergia) * (num(prefs.percentualFalhas ?? '0') / 100)
  const custoDesgaste = (params.desgasteHora ?? 0) * num(params.horasImpressao)

  const subtotal = custoFilamento + custoExtras + custoEnergia + custoMaoObra + custoFalhas + custoDesgaste
  const custoManutencao = subtotal * (num(prefs.percentualManutencao) / 100)
  // Custo fixo rateado por hora de impressão (opcional, ligado na página Custos)
  const custoFixo = prefs.incluirCustoFixo ? num(prefs.custoFixoHora ?? '0') * num(params.horasImpressao) : 0
  const custoTotal = subtotal + custoManutencao + custoFixo

  const precoUnitario = custoTotal * (1 + num(params.margem) / 100)

  return {
    custoFilamento,
    custoExtras,
    custoEnergia,
    custoMaoObra,
    custoManutencao,
    custoFalhas,
    custoDesgaste,
    custoFixo,
    custoTotal,
    precoUnitario,
    lucroUnitario: precoUnitario - custoTotal
  }
}

/** Custo unitário de um material extra (custo total pago ÷ quantidade comprada) */
export function custoUnitarioExtra(custoTotal: number, quantidade: number): number {
  return quantidade > 0 ? custoTotal / quantidade : 0
}

/** Margem real: quanto do preço de venda (depois da taxa do canal) é lucro. */
export function margemReal(preco: number, custo: number, taxaPercentual = 0): number {
  if (preco <= 0) return 0
  const liquido = preco * (1 - taxaPercentual / 100)
  return ((liquido - custo) / preco) * 100
}
