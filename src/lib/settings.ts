// Preferências pessoais — não são dados do negócio, então ficam salvas no
// navegador (localStorage) e também no banco (tabela configuracoes), pra valer
// igual no PC e no celular.
import { api } from '@/lib/api'
/** Canal de venda e a taxa que ele come do preço (maquininha, Shopee, Mercado Livre...). */
export interface CanalVenda { id: string; nome: string; percentual: string }

/** Dados da empresa: aparecem no PDF do orçamento, no WhatsApp e na cobrança. */
export interface DadosEmpresa {
  nome: string
  documento: string
  telefone: string
  email: string
  endereco: string
  pix: string
  instagram: string
  /** Validade do orçamento em dias (sai no PDF) */
  validadeOrcamentoDias: string
}

/** Prazos dos avisos automáticos (em dias). */
export interface PrazosAvisos {
  cobrarOrcamento: string
  /** Depois de cobrar, em quantos dias a Agenda lembra de novo. */
  recobrarOrcamento: string
  clienteSumido: string
  produtoParado: string
  estoqueAcabando: string
  coberturaCompra: string
}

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
  empresa: DadosEmpresa
  prazos: PrazosAvisos
  /** Quando foi salvo pela última vez (ISO) — decide quem ganha na sincronização PC × celular */
  atualizadoEm?: string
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
  custoFixoHora: '0',
  empresa: {
    nome: 'DeCaires 3D', documento: '', telefone: '', email: '', endereco: 'Ribeirão Preto/SP',
    pix: '', instagram: '', validadeOrcamentoDias: '7'
  },
  prazos: { cobrarOrcamento: '7', recobrarOrcamento: '5', clienteSumido: '60', produtoParado: '90', estoqueAcabando: '14', coberturaCompra: '30' }
}

export function carregarPreferencias(): Preferencias {
  try {
    const salvo = localStorage.getItem(CHAVE)
    if (!salvo) return padrao
    const lido = JSON.parse(salvo) as Partial<Preferencias>
    const prefs: Preferencias = {
      ...padrao, ...lido,
      empresa: { ...padrao.empresa, ...(lido.empresa ?? {}) },
      prazos: { ...padrao.prazos, ...(lido.prazos ?? {}) }
    }
    if (!Array.isArray(prefs.canaisVenda) || prefs.canaisVenda.length === 0) prefs.canaisVenda = padrao.canaisVenda
    // Quem já usava o sistema tinha "custo por hora" salvo. Não dá pra converter
    // isso em tarifa sem saber a potência, então mantemos o padrão e a pessoa
    // ajusta uma vez em Configurações.
    return prefs
  } catch {
    return padrao
  }
}

/**
 * Salva no navegador e manda pro banco (pra valer igual no PC e no celular).
 * O envio pro banco é em segundo plano: se falhar, fica salvo aqui e sobe na próxima.
 */
export function salvarPreferencias(prefs: Preferencias) {
  const comData = { ...prefs, atualizadoEm: new Date().toISOString() }
  try { localStorage.setItem(CHAVE, JSON.stringify(comData)) } catch { /* sem storage */ }
  enviarProServidor(comData)
}

/** Igual a salvarPreferencias, mas espera o banco responder (pra tela mostrar se sincronizou). */
export async function salvarPreferenciasAgora(prefs: Preferencias): Promise<boolean> {
  const comData = { ...prefs, atualizadoEm: new Date().toISOString() }
  try { localStorage.setItem(CHAVE, JSON.stringify(comData)) } catch { /* sem storage */ }
  try { await api.post('/api/custos?tipo=config', { chave: 'preferencias', valor: comData }); return true } catch { return false }
}

/** Usado pela sincronização: grava só no navegador, sem mandar de volta. */
function gravarLocal(prefs: Preferencias) {
  try { localStorage.setItem(CHAVE, JSON.stringify(prefs)) } catch { /* sem storage */ }
}

let envioPendente: ReturnType<typeof setTimeout> | null = null
function enviarProServidor(prefs: Preferencias) {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return
  if (envioPendente) clearTimeout(envioPendente)
  envioPendente = setTimeout(() => {
    envioPendente = null
    api.post('/api/custos?tipo=config', { chave: 'preferencias', valor: prefs })
      .catch(() => { /* offline ou migração 031 não rodada: fica só no navegador */ })
  }, 400)
}

/**
 * Sincroniza com o banco ao abrir o sistema. Quem tiver salvo por último ganha.
 * Retorna true se trouxe configurações novas do banco (a tela precisa recarregar).
 */
export async function sincronizarPreferencias(): Promise<boolean> {
  try {
    const r = await api.get<{ valor: Preferencias | null }>('/api/custos?tipo=config&chave=preferencias')
    const remoto = r?.valor ?? null
    const local = carregarPreferencias()
    const temLocal = (() => { try { return !!localStorage.getItem(CHAVE) } catch { return false } })()
    if (!remoto) {
      if (temLocal) enviarProServidor(local.atualizadoEm ? local : { ...local, atualizadoEm: new Date().toISOString() })
      return false
    }
    const tRemoto = Date.parse(remoto.atualizadoEm ?? '') || 0
    const tLocal = Date.parse(local.atualizadoEm ?? '') || 0
    if (tRemoto > tLocal || !temLocal) {
      gravarLocal({ ...padrao, ...remoto, empresa: { ...padrao.empresa, ...(remoto.empresa ?? {}) }, prazos: { ...padrao.prazos, ...(remoto.prazos ?? {}) } })
      return JSON.stringify(remoto) !== JSON.stringify(local)
    }
    if (tLocal > tRemoto) enviarProServidor(local)
    return false
  } catch {
    return false
  }
}

/** Nome da empresa pra títulos, PDFs e mensagens. */
export function nomeEmpresa(): string {
  return carregarPreferencias().empresa.nome.trim() || 'DeCaires 3D'
}

/** Prazo de um aviso, em dias (com mínimo de 1). */
export function prazo(chave: keyof PrazosAvisos): number {
  return Math.max(1, Math.round(numeroBR(carregarPreferencias().prazos[chave])))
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
