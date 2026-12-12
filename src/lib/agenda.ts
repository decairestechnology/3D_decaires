// Regras da Agenda: datas das rotinas e o formato único dos itens do calendário.

export type UnidadeRotina = 'dias' | 'semanas' | 'meses'

function partes(iso: string) {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number)
  return { a, m, d }
}
function iso(a: number, m: number, d: number) {
  return `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}
function ultimoDia(a: number, m: number) {
  return new Date(a, m, 0).getDate()
}

export function somarDias(data: string, dias: number): string {
  const { a, m, d } = partes(data)
  const dt = new Date(a, m - 1, d + dias)
  return iso(dt.getFullYear(), dt.getMonth() + 1, dt.getDate())
}

/** Soma meses sem pular mês (31/01 + 1 = 28/02). Com diaFixo, cai nesse dia (ou no último do mês). */
export function somarMesesAgenda(data: string, meses: number, diaFixo?: number | null): string {
  const { a, m, d } = partes(data)
  const alvo = new Date(a, m - 1 + meses, 1)
  const ano = alvo.getFullYear(); const mes = alvo.getMonth() + 1
  return iso(ano, mes, Math.min(diaFixo ?? d, ultimoDia(ano, mes)))
}

/** Próxima data depois de `aPartirDe`, seguindo a frequência. */
export function proximaData(aPartirDe: string, intervalo: number, unidade: UnidadeRotina, diaDoMes?: number | null): string {
  const n = Math.max(1, Math.floor(intervalo || 1))
  if (unidade === 'dias') return somarDias(aPartirDe, n)
  if (unidade === 'semanas') return somarDias(aPartirDe, n * 7)
  if (diaDoMes) {
    // "Todo dia 20": a próxima ocorrência do dia 20 depois da data feita, respeitando o intervalo.
    const mesmoMes = somarMesesAgenda(aPartirDe, 0, diaDoMes)
    const base = mesmoMes > aPartirDe ? mesmoMes : somarMesesAgenda(aPartirDe, 1, diaDoMes)
    return n > 1 ? somarMesesAgenda(base, n - 1, diaDoMes) : base
  }
  return somarMesesAgenda(aPartirDe, n)
}

/**
 * Próxima data depois de marcar a rotina como feita.
 * Rotina com dia fixo do mês (DAS todo dia 20): fazer adiantado (dia 18) conta como a deste mês,
 * então a próxima vai pro mês seguinte. Semanal mantém o dia da semana.
 * As de dias contam a partir do dia em que foi feita.
 */
export function proximaAposConcluir(feitaEm: string, proximaAtual: string, intervalo: number, unidade: UnidadeRotina, diaDoMes?: number | null): string {
  const atual = proximaAtual.slice(0, 10)
  if (unidade === 'semanas') {
    // Semanal fica presa no dia da semana (todo domingo): feita na segunda atrasada, a próxima é o domingo seguinte.
    let prox = atual
    while (prox <= feitaEm) prox = somarDias(prox, Math.max(1, Math.floor(intervalo || 1)) * 7)
    return prox
  }
  const base = unidade === 'meses' && diaDoMes && atual > feitaEm ? atual : feitaEm
  return proximaData(base, intervalo, unidade, diaDoMes)
}

/** Categoria do Financeiro em que cai o gasto ao concluir uma rotina. */
export function categoriaDespesaRotina(tipo: string): { slug: string; nome: string } {
  if (tipo === 'manutencao') return { slug: 'manutencao', nome: 'Manutenção' }
  if (tipo === 'estoque') return { slug: 'materiais', nome: 'Materiais' }
  if (tipo === 'fiscal') return { slug: 'impostos', nome: 'Impostos (DAS / MEI)' }
  return { slug: 'outros', nome: 'Outros' }
}

/** Datas previstas da rotina entre `de` e `ate` (a primeira é a próxima_data). */
export function ocorrencias(proxima: string, intervalo: number, unidade: UnidadeRotina, diaDoMes: number | null | undefined, de: string, ate: string, limite = 60): string[] {
  const datas: string[] = []
  let atual = proxima.slice(0, 10)
  let guarda = 0
  while (atual <= ate && guarda < limite) {
    if (atual >= de) datas.push(atual)
    const seguinte = proximaData(atual, intervalo, unidade, diaDoMes)
    if (seguinte <= atual) break
    atual = seguinte
    guarda++
  }
  return datas
}

export const NOMES_DIA_SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']
export function diaDaSemana(data: string): number {
  const [a, m, d] = data.slice(0, 10).split('-').map(Number)
  return new Date(a, m - 1, d).getDay()
}
/** Primeira data a partir de `desde` (inclusive) que cai no dia da semana pedido (0 = domingo). */
export function proximoDiaDaSemana(desde: string, dia: number): string {
  return somarDias(desde, (dia - diaDaSemana(desde) + 7) % 7)
}

export function descreverFrequencia(intervalo: number, unidade: UnidadeRotina, diaDoMes?: number | null, proxima?: string): string {
  if (unidade === 'meses' && diaDoMes) return intervalo === 1 ? `todo dia ${diaDoMes}` : `dia ${diaDoMes}, a cada ${intervalo} meses`
  if (unidade === 'semanas' && proxima) {
    const nome = NOMES_DIA_SEMANA[diaDaSemana(proxima)]
    const toda = nome === 'sábado' || nome === 'domingo' ? 'todo' : 'toda'
    return intervalo === 1 ? `${toda} ${nome}` : `${nome}, a cada ${intervalo} semanas`
  }
  if (intervalo === 1) return unidade === 'dias' ? 'todo dia' : unidade === 'semanas' ? 'toda semana' : 'todo mês'
  return `a cada ${intervalo} ${unidade}`
}

// ---------------------------------------------------------------------
// Item único do calendário, venha de onde vier
// ---------------------------------------------------------------------
export type CategoriaAgenda = 'entrega' | 'manutencao' | 'estoque' | 'financeiro' | 'compromisso' | 'orcamento'
export type OrigemAgenda = 'evento' | 'entrega' | 'rotina' | 'conta' | 'receber' | 'orcamento'

export interface ItemAgenda {
  chave: string
  origem: OrigemAgenda
  categoria: CategoriaAgenda
  data: string
  horario?: string | null
  titulo: string
  sub?: string
  /** Só a primeira ocorrência de uma rotina é "de verdade"; as seguintes são previsão. */
  previsto?: boolean
  concluido?: boolean
  refId?: string
  valor?: number
  /** Nome da máquina (rotinas de manutenção), pra diferenciar no calendário. */
  equip?: string
}

export const categoriaInfo: Record<CategoriaAgenda, { label: string; chip: string; badge: 'cyan' | 'purple' | 'amber' | 'green' | 'gray' | 'red' }> = {
  entrega: { label: 'Entregas', chip: 'bg-cyan-50 text-cyan-800 dark:bg-cyan-950/50 dark:text-cyan-300', badge: 'cyan' },
  manutencao: { label: 'Manutenção', chip: 'bg-violet-50 text-violet-800 dark:bg-violet-950/50 dark:text-violet-300', badge: 'purple' },
  estoque: { label: 'Estoque', chip: 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300', badge: 'amber' },
  financeiro: { label: 'Financeiro e fiscal', chip: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300', badge: 'green' },
  compromisso: { label: 'Compromissos', chip: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200', badge: 'gray' },
  orcamento: { label: 'Orçamentos', chip: 'bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300', badge: 'red' }
}

/** Dias que um orçamento sem resposta espera até virar lembrete de cobrar o cliente. */
export const DIAS_COBRAR_ORCAMENTO = 7
