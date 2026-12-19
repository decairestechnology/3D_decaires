// Preferências pessoais — não são dados do negócio, então ficam salvas no
// navegador (localStorage), não no banco.
/** Canal de venda e a taxa que ele come do preço (maquininha, Shopee, Mercado Livre...). */
export interface CanalVenda { id: string; nome: string; percentual: string }

export interface Preferencias {
  /** Markup padrão: % aplicada EM CIMA do custo (o campo se chama margemPadrao por compatibilidade). */
  margemPadrao: string
  /** Tarifa da sua conta de luz, em R$ por kWh (não por hora!) */
  tarifaKwh: string
  /** Potência média da impressora em watts, usada quando nenhuma impressora é escolhida */
  potenciaPadraoW: string
  /** Quanto vale sua hora de trabalho (acabamento, montagem, embalagem) */
  custoMaoObraHora: string
  /** % do custo de produção reservado pra manutenção da impressora */
  percentualManutencao: string
  /** % a mais em filamento e energia pra cobrir impressão que dá errado */
  percentualFalhas: string
  /** Quantas horas cada impressora imprime por ano (estimativa) — base do desgaste */
  horasImpressaoAno: string
  /** Taxas por canal de venda, descontadas do preço */
  canaisVenda: CanalVenda[]
  /** Canal que já vem selecionado no Orçamento */
  canalPadrao: string
  /** Se true, no modo markup o preço já sobe pra cobrir a taxa do canal */
  repassarTaxa: boolean
  /** Limite anual de faturamento do MEI (R$) — muda por lei, por isso é editável */
  limiteMei: string
  /** @deprecated Campo antigo (R$/hora). Mantido só pra migrar quem já tinha valor salvo. */
  custoEnergiaPadrao?: string
  /** Somar o custo fixo do mês (aluguel, internet...) no custo das peças, por hora de impressão. */
  incluirCustoFixo?: boolean
  /** R$ por hora de impressão (calculado na página Custos: fixo do mês ÷ horas/mês). */
  custoFixoHora?: string
}

const CHAVE = 'decaires-preferencias'

const padrao: Preferencias = {
  margemPadrao: '60',
  tarifaKwh: '0,90',
  potenciaPadraoW: '120',
  custoMaoObraHora: '0',
  percentualManutencao: '0',
  percentualFalhas: '5',
  horasImpressaoAno: '1500',
  canaisVenda: [
    { id: 'direto', nome: 'Venda direta (Pix / dinheiro)', percentual: '0' },
    { id: 'cartao', nome: 'Cartão / maquininha', percentual: '4' },
    { id: 'shopee', nome: 'Shopee', percentual: '20' },
    { id: 'ml', nome: 'Mercado Livre', percentual: '16' }
  ],
  canalPadrao: 'direto',
  repassarTaxa: true,
  limiteMei: '81000',
  incluirCustoFixo: false,
  custoFixoHora: '0'
}

export function carregarPreferencias(): Preferencias {
  try {
    const salvo = localStorage.getItem(CHAVE)
    if (!salvo) return padrao
    const prefs: Preferencias = { ...padrao, ...JSON.parse(salvo) }
    if (!Array.isArray(prefs.canaisVenda) || prefs.canaisVenda.length === 0) prefs.canaisVenda = padrao.canaisVenda
    // Quem já usava o sistema tinha "custo por hora" salvo. Não dá pra converter
    // isso em tarifa sem saber a potência, então mantemos o padrão e a pessoa
    // ajusta uma vez em Configurações.
    return prefs
  } catch {
    return padrao
  }
}

export function salvarPreferencias(prefs: Preferencias) {
  localStorage.setItem(CHAVE, JSON.stringify(prefs))
}

/** Desgaste da impressora em R$ por hora: valor ÷ (vida útil × horas por ano). */
export function desgastePorHora(valorImpressora: number, vidaUtilAnos: number, horasAno: number): number {
  const horasTotais = (vidaUtilAnos || 0) * (horasAno || 0)
  return horasTotais > 0 && valorImpressora > 0 ? valorImpressora / horasTotais : 0
}

/** Converte "1.234,5" / "12,5" / "12.5" em número. */
export function numeroBR(v: string | number | null | undefined): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0
  const t = String(v ?? '').trim()
  if (!t) return 0
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t)
  return Number.isFinite(n) ? n : 0
}

/** Custo de energia de uma impressão: potência × tempo ÷ 1000 × tarifa. */
export function calcularCustoEnergia(potenciaW: number, horas: number, tarifaKwh: number): number {
  return (potenciaW / 1000) * horas * tarifaKwh
}
