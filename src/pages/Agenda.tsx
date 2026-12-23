import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Package, Wrench, Plus, Trash2, Pencil, ChevronLeft, ChevronRight, Calendar, Boxes, Landmark, Users, FileText,
  Check, AlertTriangle, Repeat, History, Printer, ArrowRight, CheckCircle2
} from 'lucide-react'
import { Card } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { InlineConfirm } from '@/components/ui/InlineConfirm'
import { Label, Input, Select } from '@/components/ui/Input'
import { EstadoVazio } from '@/components/ui/EstadoVazio'
import { formatMoney } from '@/components/ui/Money'
import { useApi } from '@/lib/useApi'
import { api } from '@/lib/api'
import { soData, formatarDataBR } from '@/lib/date'
import { hojeLocal, diasAte, lerValor, motivoErro, LancamentoApiRow, normalizarLancamento } from '@/lib/financeiro'
import {
  ItemAgenda, CategoriaAgenda, categoriaInfo, ocorrencias, proximaAposConcluir, categoriaDespesaRotina, descreverFrequencia, somarDias, diaDaSemana, proximoDiaDaSemana, NOMES_DIA_SEMANA,
  UnidadeRotina
} from '@/lib/agenda'
import { prazo } from '@/lib/settings'

const mesesNomes = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
const diasSemana = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB']

type TipoEvento = 'entrega' | 'manutencao' | 'reuniao' | 'estoque' | 'compra' | 'outro'
type TipoRotina = 'manutencao' | 'estoque' | 'fiscal' | 'financeiro' | 'outro'
type Visao = 'mes' | 'semana' | 'lista' | 'rotinas'

interface EventoApiRow { id: string; data: string; horario: string | null; titulo: string; descricao: string | null; tipo: TipoEvento; concluido?: boolean }
interface RotinaApiRow {
  id: string; titulo: string; tipo: TipoRotina; equipamento_id: string | null; equipamento_nome: string | null
  intervalo: number; unidade: UnidadeRotina; dia_do_mes: number | null; proxima_data: string; ultima_execucao: string | null
  observacoes: string | null; ativo: boolean; historico: { id: string; data: string; observacao: string | null; custo: string | null }[]
}
interface PedidoApiRow { id: string; numero: number; cliente_nome: string; peca: string; prazo: string | null; status: string }
interface OrcamentoApiRow {
  id: string; cliente_nome: string | null; criado_em: string; convertido: boolean; valor_total: string
  cobrancas?: string[] | null; proxima_cobranca?: string | null; cobranca_encerrada?: boolean
}
interface EquipApiRow { id: string; nome: string; tipo: string }

const TODAS = Object.keys(categoriaInfo) as CategoriaAgenda[]
const eventoParaCategoria: Record<TipoEvento, CategoriaAgenda> = {
  entrega: 'entrega', manutencao: 'manutencao', estoque: 'estoque', compra: 'estoque', reuniao: 'compromisso', outro: 'compromisso'
}
const rotinaParaCategoria: Record<TipoRotina, CategoriaAgenda> = {
  manutencao: 'manutencao', estoque: 'estoque', fiscal: 'financeiro', financeiro: 'financeiro', outro: 'compromisso'
}
const iconeCategoria: Record<CategoriaAgenda, typeof Package> = {
  entrega: Package, manutencao: Wrench, estoque: Boxes, financeiro: Landmark, compromisso: Users, orcamento: FileText
}
const rotuloTipoRotina: Record<TipoRotina, string> = {
  manutencao: 'Manutenção', estoque: 'Estoque', fiscal: 'Fiscal (MEI)', financeiro: 'Financeiro', outro: 'Outra'
}
const rotuloTipoEvento: Record<TipoEvento, string> = {
  reuniao: 'Reunião / compromisso', entrega: 'Entrega', manutencao: 'Manutenção', estoque: 'Estoque', compra: 'Compra', outro: 'Outro'
}

const formEventoVazio = { id: '', data: '', horario: '', titulo: '', descricao: '', tipo: 'reuniao' as TipoEvento }
const formRotinaVazio = { id: '', titulo: '', tipo: 'manutencao' as TipoRotina, equipamento_id: '', intervalo: '30', unidade: 'dias' as UnidadeRotina, dia_do_mes: '', proxima_data: '', observacoes: '' }
const formConcluirVazio = { rotina: null as RotinaApiRow | null, data: '', observacao: '', custo: '', lancar: true }

function inicioDaSemana(d: string) {
  const [a, m, dia] = d.split('-').map(Number)
  return somarDias(d, -new Date(a, m - 1, dia).getDay())
}
function situacao(data: string): { texto: string; cor: 'red' | 'amber' | 'gray' | 'cyan' } {
  const d = diasAte(data)
  if (d < 0) return { texto: d === -1 ? 'ontem' : `há ${-d} dias`, cor: 'red' }
  if (d === 0) return { texto: 'hoje', cor: 'amber' }
  if (d === 1) return { texto: 'amanhã', cor: 'amber' }
  if (d <= 7) return { texto: `em ${d} dias`, cor: 'cyan' }
  return { texto: formatarDataBR(data).slice(0, 5), cor: 'gray' }
}

export function Agenda() {
  const navigate = useNavigate()
  const hoje = hojeLocal()
  const { data: eventosApi, reload: reloadEventos } = useApi<EventoApiRow[]>('/api/agenda', [])
  const { data: rotinasApi, error: rotinasErro, reload: reloadRotinas } = useApi<RotinaApiRow[]>('/api/agenda?recurso=rotinas', [])
  const { data: pedidosApi } = useApi<PedidoApiRow[]>('/api/pedidos', [])
  const { data: lancApi } = useApi<LancamentoApiRow[]>('/api/lancamentos?todos=1', [])
  const { data: orcApi, reload: reloadOrc } = useApi<OrcamentoApiRow[]>('/api/orcamentos', [])
  const { data: equipApi } = useApi<EquipApiRow[]>('/api/equipamentos', [])

  const [visao, setVisao] = useState<Visao>('mes')
  const [ano, setAno] = useState(Number(hoje.slice(0, 4)))
  const [mes, setMes] = useState(Number(hoje.slice(5, 7)) - 1)
  const [semana, setSemana] = useState(inicioDaSemana(hoje))
  const [filtros, setFiltros] = useState<Set<CategoriaAgenda>>(new Set(TODAS))
  const [diaAberto, setDiaAberto] = useState<string | null>(null)

  const [modalEvento, setModalEvento] = useState(false)
  const [formEvento, setFormEvento] = useState(formEventoVazio)
  const [modalRotina, setModalRotina] = useState(false)
  const [formRotina, setFormRotina] = useState(formRotinaVazio)
  const [formConcluir, setFormConcluir] = useState(formConcluirVazio)
  const [itemAberto, setItemAberto] = useState<ItemAgenda | null>(null)
  const [confirmandoId, setConfirmandoId] = useState<string | null>(null)
  const [historicoAberto, setHistoricoAberto] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [excluindoRotina, setExcluindoRotina] = useState(false)
  const [cobranca, setCobranca] = useState<{ orc: OrcamentoApiRow; data: string; dias: string } | null>(null)

  const rotinas = rotinasErro ? [] : rotinasApi.filter(r => r.ativo)
  const impressoras = equipApi.filter(e => e.tipo === 'impressora')
  const lancamentos = useMemo(() => lancApi.map(normalizarLancamento), [lancApi])

  // ---------------------------------------------------------------
  // Tudo que vai pro calendário, num formato só
  // ---------------------------------------------------------------
  /** Quando a Agenda lembra de cobrar: a data marcada (depois de cobrar/adiar) ou o prazo normal depois do orçamento. */
  function proximaCobranca(o: OrcamentoApiRow): string {
    return o.proxima_cobranca ? soData(o.proxima_cobranca) : somarDias(soData(o.criado_em), prazo('cobrarOrcamento'))
  }
  function montarItens(de: string, ate: string, cats: Set<CategoriaAgenda>): ItemAgenda[] {
    const itens: ItemAgenda[] = []
    eventosApi.forEach(e => {
      const d = soData(e.data)
      if (d < de || d > ate) return
      itens.push({ chave: `ev-${e.id}`, origem: 'evento', categoria: eventoParaCategoria[e.tipo] ?? 'compromisso', data: d, horario: e.horario, titulo: e.titulo, sub: e.descricao ?? undefined, concluido: !!e.concluido, refId: e.id })
    })
    pedidosApi.forEach(p => {
      if (!p.prazo || p.status === 'orcamento') return
      const d = soData(p.prazo)
      if (d < de || d > ate) return
      itens.push({ chave: `pd-${p.id}`, origem: 'entrega', categoria: 'entrega', data: d, titulo: `Entrega #${p.numero} — ${p.cliente_nome}`, sub: p.peca, concluido: p.status === 'entregue', refId: p.id })
    })
    rotinas.forEach(r => {
      const prox = soData(r.proxima_data)
      ocorrencias(prox, r.intervalo, r.unidade, r.dia_do_mes, de, ate).forEach(d => {
        itens.push({
          chave: `rt-${r.id}-${d}`, origem: 'rotina', categoria: rotinaParaCategoria[r.tipo], data: d, titulo: r.titulo,
          sub: r.equipamento_nome ?? descreverFrequencia(r.intervalo, r.unidade, r.dia_do_mes, prox), previsto: d !== prox, refId: r.id, equip: r.equipamento_nome ?? undefined
        })
      })
    })
    // O que já foi feito fica registrado no dia em que foi feito
    rotinasApi.forEach(r => {
      (r.historico ?? []).forEach(h => {
        const d = soData(h.data)
        if (d < de || d > ate) return
        const custo = h.custo && Number(h.custo) > 0 ? ` · ${formatMoney(Number(h.custo))}` : ''
        itens.push({
          chave: `rx-${h.id}`, origem: 'rotina', categoria: rotinaParaCategoria[r.tipo], data: d, titulo: r.titulo,
          sub: `feito${h.observacao ? ' — ' + h.observacao : ''}${custo}`, concluido: true, refId: r.id, equip: r.equipamento_nome ?? undefined
        })
      })
    })
    lancamentos.forEach(l => {
      if (l.status !== 'pendente' || l.vencimento < de || l.vencimento > ate) return
      itens.push({
        chave: `lc-${l.id}`, origem: l.tipo === 'despesa' ? 'conta' : 'receber', categoria: 'financeiro', data: l.vencimento,
        titulo: l.tipo === 'despesa' ? `Pagar: ${l.descricao}` : `Receber: ${l.descricao}`, sub: formatMoney(l.valor), valor: l.valor, refId: l.id
      })
    })
    orcApi.forEach(o => {
      const quem = o.cliente_nome ?? 'sem cliente'
      // Cobranças já feitas ficam registradas no dia
      ;(o.cobrancas ?? []).forEach((c, n) => {
        const d = soData(c)
        if (d < de || d > ate) return
        itens.push({ chave: `ocf-${o.id}-${n}`, origem: 'orcamento', categoria: 'orcamento', data: d, titulo: `Cobrei orçamento — ${quem}`, sub: `orçamento de ${formatMoney(Number(o.valor_total))}`, concluido: true, valor: Number(o.valor_total), refId: o.id })
      })
      if (o.convertido || o.cobranca_encerrada) return
      const d = proximaCobranca(o)
      if (d < de || d > ate) return
      const vez = (o.cobrancas ?? []).length
      itens.push({ chave: `oc-${o.id}`, origem: 'orcamento', categoria: 'orcamento', data: d, titulo: `${vez > 0 ? 'Cobrar de novo' : 'Cobrar orçamento'} — ${quem}`, sub: `orçamento de ${formatMoney(Number(o.valor_total))}${vez > 0 ? ` · já cobrou ${vez}×` : ''}`, valor: Number(o.valor_total), refId: o.id })
    })
    return itens
      .filter(i => cats.has(i.categoria))
      .sort((a, b) => a.data.localeCompare(b.data) || (a.horario ?? '99').localeCompare(b.horario ?? '99'))
  }

  // ---- período visível
  const inicioMes = `${ano}-${String(mes + 1).padStart(2, '0')}-01`
  const fimMes = `${ano}-${String(mes + 1).padStart(2, '0')}-${String(new Date(ano, mes + 1, 0).getDate()).padStart(2, '0')}`
  const fimSemana = somarDias(semana, 6)
  const deVis = visao === 'semana' ? semana : visao === 'lista' ? somarDias(hoje, -30) : inicioMes
  const ateVis = visao === 'semana' ? fimSemana : visao === 'lista' ? somarDias(hoje, 45) : fimMes
  const dadosDeps = [eventosApi, rotinasApi, pedidosApi, lancApi, orcApi]
  const itensVis = useMemo(() => montarItens(deVis, ateVis, filtros),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [...dadosDeps, filtros, deVis, ateVis])

  /** O que precisa de atenção: atrasado ou de hoje/amanhã, ainda não feito (ignora os filtros). */
  const atencao = useMemo(() => montarItens(somarDias(hoje, -365), somarDias(hoje, 1), new Set(TODAS))
    .filter(i => !i.concluido && !i.previsto),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    dadosDeps)
  const atrasados = atencao.filter(i => i.data < hoje)
  const deHoje = atencao.filter(i => i.data === hoje)
  const proximos7 = useMemo(() => montarItens(somarDias(hoje, 1), somarDias(hoje, 7), new Set(TODAS)).filter(i => !i.concluido),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    dadosDeps)
  const entregasSemana = proximos7.filter(i => i.categoria === 'entrega').length + deHoje.filter(i => i.categoria === 'entrega').length

  const itensDoDia = (d: string) => itensVis.filter(i => i.data === d)

  // ---- navegação
  function voltar() {
    if (visao === 'semana') { setSemana(s => somarDias(s, -7)); return }
    if (mes === 0) { setMes(11); setAno(a => a - 1) } else setMes(m => m - 1)
  }
  function avancar() {
    if (visao === 'semana') { setSemana(s => somarDias(s, 7)); return }
    if (mes === 11) { setMes(0); setAno(a => a + 1) } else setMes(m => m + 1)
  }
  function irParaHoje() {
    setAno(Number(hoje.slice(0, 4))); setMes(Number(hoje.slice(5, 7)) - 1); setSemana(inicioDaSemana(hoje))
  }
  function alternarFiltro(c: CategoriaAgenda) {
    setFiltros(f => {
      const n = new Set(f)
      if (n.has(c)) n.delete(c); else n.add(c)
      return n.size === 0 ? new Set(TODAS) : n
    })
  }

  // ---- ações
  function abrirItem(i: ItemAgenda) {
    if (i.origem === 'entrega') { navigate('/pedidos'); return }
    if (i.origem === 'conta' || i.origem === 'receber') { navigate('/financeiro'); return }
    if (i.origem === 'orcamento') {
      const o = orcApi.find(x => x.id === i.refId)
      if (o && !i.concluido && !o.convertido) abrirCobranca(o)
      else navigate('/orcamento')
      return
    }
    if (i.origem === 'rotina' && i.concluido) { setItemAberto(i); return }
    if (i.origem === 'rotina') {
      const r = rotinasApi.find(x => x.id === i.refId)
      if (r && !i.previsto) abrirConcluir(r)
      else setItemAberto(i)
      return
    }
    setItemAberto(i)
  }
  function novoEvento(data?: string) {
    setFormEvento({ ...formEventoVazio, data: data ?? hoje })
    setModalEvento(true)
  }
  function editarEvento(id: string) {
    const e = eventosApi.find(x => x.id === id)
    if (!e) return
    setItemAberto(null)
    setFormEvento({ id: e.id, data: soData(e.data), horario: e.horario ? e.horario.slice(0, 5) : '', titulo: e.titulo, descricao: e.descricao ?? '', tipo: e.tipo })
    setModalEvento(true)
  }
  async function salvarEvento() {
    if (!formEvento.titulo.trim() || !formEvento.data) return
    setSalvando(true)
    try {
      const payload = { data: formEvento.data, titulo: formEvento.titulo, descricao: formEvento.descricao || null, tipo: formEvento.tipo, horario: formEvento.horario || null }
      if (formEvento.id) await api.patch(`/api/agenda?id=${formEvento.id}`, payload)
      else await api.post('/api/agenda', payload)
      setModalEvento(false); reloadEventos()
    } catch (err) { alert('Não deu pra salvar.\n\nMotivo: ' + motivoErro(err)) } finally { setSalvando(false) }
  }
  function abrirCobranca(o: OrcamentoApiRow) {
    setCobranca({ orc: o, data: hoje, dias: String(prazo('recobrarOrcamento')) })
  }
  /** Cobrei: registra o dia e marca o próximo lembrete. Adiar: só muda o lembrete. Parar: não lembra mais. */
  async function salvarCobranca(acao: 'cobrei' | 'adiar' | 'parar') {
    if (!cobranca) return
    const dias = Math.max(1, Math.round(lerValor(cobranca.dias)) || 5)
    const corpo = acao === 'cobrei' ? { cobrei_em: cobranca.data, proxima: somarDias(cobranca.data, dias) }
      : acao === 'adiar' ? { proxima: somarDias(hoje, dias) }
      : { encerrar: true }
    setSalvando(true)
    try {
      await api.patch(`/api/orcamentos?id=${cobranca.orc.id}&acao=cobranca`, corpo)
      setCobranca(null); reloadOrc()
    } catch (err) { alert('Não deu pra salvar.\n\nMotivo: ' + motivoErro(err)) } finally { setSalvando(false) }
  }

  async function concluirEvento(id: string, concluido: boolean) {
    try { await api.patch(`/api/agenda?id=${id}`, { concluido }); setItemAberto(null); reloadEventos() }
    catch (err) { alert('Não deu pra salvar.\n\nMotivo: ' + motivoErro(err)) }
  }
  async function excluirEvento(id: string) {
    try { await api.del(`/api/agenda?id=${id}`); setItemAberto(null); setConfirmandoId(null); reloadEventos() }
    catch (err) { alert('Não deu pra excluir.\n\nMotivo: ' + motivoErro(err)) }
  }

  function novaRotina(preset?: Partial<typeof formRotinaVazio>) {
    setFormRotina({ ...formRotinaVazio, proxima_data: hoje, ...preset })
    setExcluindoRotina(false); setModalRotina(true)
  }
  function editarRotina(r: RotinaApiRow) {
    setFormRotina({
      id: r.id, titulo: r.titulo, tipo: r.tipo, equipamento_id: r.equipamento_id ?? '', intervalo: String(r.intervalo),
      unidade: r.unidade, dia_do_mes: r.dia_do_mes ? String(r.dia_do_mes) : '', proxima_data: soData(r.proxima_data), observacoes: r.observacoes ?? ''
    })
    setItemAberto(null); setFormConcluir(formConcluirVazio)
    setExcluindoRotina(false); setModalRotina(true)
  }
  async function salvarRotina() {
    if (!formRotina.titulo.trim()) return
    setSalvando(true)
    try {
      const payload = {
        titulo: formRotina.titulo, tipo: formRotina.tipo, equipamento_id: formRotina.tipo === 'manutencao' ? (formRotina.equipamento_id || null) : null,
        intervalo: Number(formRotina.intervalo) || 1, unidade: formRotina.unidade,
        dia_do_mes: formRotina.unidade === 'meses' && formRotina.dia_do_mes ? Number(formRotina.dia_do_mes) : null,
        proxima_data: formRotina.proxima_data || hoje, observacoes: formRotina.observacoes || null
      }
      if (formRotina.id) await api.patch(`/api/agenda?recurso=rotinas&id=${formRotina.id}`, payload)
      else await api.post('/api/agenda?recurso=rotinas', payload)
      setModalRotina(false); reloadRotinas()
    } catch (err) {
      alert('Não deu pra salvar a rotina.\n\nMotivo: ' + motivoErro(err) + (/rotinas/.test(motivoErro(err)) ? '\n\nRoda a migração 029 no Neon.' : ''))
    } finally { setSalvando(false) }
  }
  async function excluirRotina(id: string) {
    try { await api.del(`/api/agenda?recurso=rotinas&id=${id}`); setConfirmandoId(null); setModalRotina(false); setExcluindoRotina(false); setItemAberto(null); reloadRotinas() }
    catch (err) { alert('Não deu pra excluir.\n\nMotivo: ' + motivoErro(err)) }
  }
  async function criarPlano(equipamentoId: string) {
    try { await api.post('/api/agenda?recurso=plano', { equipamento_id: equipamentoId }); reloadRotinas() }
    catch (err) { alert('Não deu pra criar o plano.\n\nMotivo: ' + motivoErro(err)) }
  }
  function abrirConcluir(r: RotinaApiRow) {
    setItemAberto(null)
    setFormConcluir({ rotina: r, data: hoje, observacao: '', custo: '', lancar: true })
  }
  async function salvarConcluir() {
    const r = formConcluir.rotina
    if (!r) return
    setSalvando(true)
    try {
      const custo = lerValor(formConcluir.custo)
      await api.post('/api/agenda?recurso=concluir', {
        rotina_id: r.id, data: formConcluir.data || hoje, observacao: formConcluir.observacao || null,
        custo: custo > 0 ? custo : null, lancar_despesa: custo > 0 && formConcluir.lancar
      })
      setFormConcluir(formConcluirVazio); reloadRotinas()
    } catch (err) { alert('Não deu pra marcar como feita.\n\nMotivo: ' + motivoErro(err)) } finally { setSalvando(false) }
  }

  // ---------------------------------------------------------------
  // Pedaços de tela
  // ---------------------------------------------------------------
  function Chip({ i, compacto = false }: { i: ItemAgenda; compacto?: boolean }) {
    const atrasado = !i.concluido && !i.previsto && i.data < hoje
    return (
      <span
        onClick={ev => { ev.stopPropagation(); abrirItem(i) }}
        title={`${i.titulo}${i.sub ? ' — ' + i.sub : ''}`}
        className={`block text-[10.5px] font-semibold leading-tight rounded px-1.5 py-[3px] line-clamp-2 break-words cursor-pointer hover:opacity-80
          ${atrasado ? 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300' : categoriaInfo[i.categoria].chip}
          ${i.previsto ? 'opacity-55 border border-dashed border-current bg-transparent' : ''}
          ${i.concluido ? 'opacity-60' : ''}`}
      >
        {i.concluido ? '✓ ' : ''}{!compacto && i.horario ? i.horario.slice(0, 5) + ' ' : ''}{i.titulo}{i.origem === 'rotina' && i.equip ? ` · ${i.equip}` : ''}
      </span>
    )
  }

  function LinhaItem({ i, mostrarData = true }: { i: ItemAgenda; mostrarData?: boolean }) {
    const I = iconeCategoria[i.categoria]
    const sit = situacao(i.data)
    const r = i.origem === 'rotina' ? rotinasApi.find(x => x.id === i.refId) : undefined
    const atrasado = !i.concluido && !i.previsto && i.data < hoje
    return (
      <div className={`flex items-center gap-3 px-4 py-2.5 border-t border-[var(--border)] first:border-t-0 ${i.concluido ? 'opacity-55' : ''}`}>
        {mostrarData && (
          <div className="w-12 flex-shrink-0 text-center">
            <div className={`text-[13px] font-extrabold ${atrasado ? 'text-red-600' : ''}`}>{formatarDataBR(i.data).slice(0, 5)}</div>
            <div className="text-[10px] text-[var(--muted-foreground)] uppercase">{diasSemana[new Date(i.data + 'T12:00:00').getDay()]}</div>
          </div>
        )}
        <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${atrasado ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300' : categoriaInfo[i.categoria].chip}`}><I size={15} /></div>
        <div className="flex-1 min-w-0 cursor-pointer" onClick={() => abrirItem(i)}>
          <div className={`text-[13.5px] font-semibold truncate ${i.concluido ? 'line-through' : ''}`}>
            {i.horario && <span className="text-[var(--muted-foreground)] font-normal mr-1">{i.horario.slice(0, 5)}</span>}{i.titulo}
          </div>
          {i.sub && <div className="text-[11.5px] text-[var(--muted-foreground)] truncate">{i.sub}{i.previsto ? ' · previsto' : ''}</div>}
        </div>
        {!i.concluido && !i.previsto && <Badge color={sit.cor}>{!mostrarData && Math.abs(diasAte(i.data)) > 1 && sit.cor !== 'gray' ? `${formatarDataBR(i.data).slice(0, 5)} · ` : ''}{sit.texto}</Badge>}
        {i.concluido && <Badge color="green">feito</Badge>}
        {r && !i.previsto && !i.concluido && (
          <button onClick={() => abrirConcluir(r)} className="text-xs font-semibold px-2.5 h-7 rounded-lg bg-[var(--accent)] text-[var(--primary)] flex items-center gap-1 whitespace-nowrap"><Check size={12} />Feito</button>
        )}
        {i.origem === 'evento' && !i.concluido && (
          <button onClick={() => concluirEvento(i.refId!, true)} title="Marcar como feito" className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-[var(--muted)]"><Check size={14} /></button>
        )}
        {i.origem === 'orcamento' && !i.concluido && (
          <button onClick={() => abrirItem(i)} className="text-xs font-semibold px-2.5 h-7 rounded-lg bg-[var(--accent)] text-[var(--primary)] flex items-center gap-1 whitespace-nowrap"><Check size={12} />Cobrei</button>
        )}
        {(i.origem === 'entrega' || i.origem === 'conta' || i.origem === 'receber' || (i.origem === 'orcamento' && i.concluido)) && (
          <button onClick={() => abrirItem(i)} title="Abrir" className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-[var(--muted)]"><ArrowRight size={14} /></button>
        )}
      </div>
    )
  }

  const rotinasPorGrupo = useMemo(() => {
    const grupos: { titulo: string; icone: typeof Package; itens: RotinaApiRow[]; equipamentoId?: string }[] = []
    impressoras.forEach(imp => grupos.push({ titulo: `Manutenção — ${imp.nome}`, icone: Printer, itens: rotinas.filter(r => r.equipamento_id === imp.id), equipamentoId: imp.id }))
    const outrasMaquinas = rotinas.filter(r => r.equipamento_id && !impressoras.some(i => i.id === r.equipamento_id))
    if (outrasMaquinas.length) grupos.push({ titulo: 'Manutenção — outras máquinas', icone: Wrench, itens: outrasMaquinas })
    const semMaquina = (t: TipoRotina[]) => rotinas.filter(r => !r.equipamento_id && t.includes(r.tipo))
    grupos.push({ titulo: 'Estoque', icone: Boxes, itens: semMaquina(['estoque']) })
    grupos.push({ titulo: 'Financeiro e fiscal', icone: Landmark, itens: semMaquina(['fiscal', 'financeiro']) })
    const resto = semMaquina(['manutencao', 'outro'])
    if (resto.length) grupos.push({ titulo: 'Outras rotinas', icone: Repeat, itens: resto })
    return grupos
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rotinasApi, equipApi])

  // dias da grade do mês
  const celulasMes = useMemo(() => {
    const primeiro = new Date(ano, mes, 1).getDay()
    const total = new Date(ano, mes + 1, 0).getDate()
    const c: (string | null)[] = []
    for (let i = 0; i < primeiro; i++) c.push(null)
    for (let d = 1; d <= total; d++) c.push(`${ano}-${String(mes + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`)
    while (c.length % 7) c.push(null)
    return c
  }, [ano, mes])

  const tituloPeriodo = visao === 'semana'
    ? `${formatarDataBR(semana).slice(0, 5)} a ${formatarDataBR(fimSemana)}`
    : visao === 'lista' ? 'Últimos 30 e próximos 45 dias' : `${mesesNomes[mes]} de ${ano}`

  return (
    <div>
      <div className="flex justify-between items-center mb-4 flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-semibold m-0">Agenda</h1>
          <p className="text-[var(--muted-foreground)] text-sm mt-0.5">Entregas, manutenções, estoque, contas e compromissos num lugar só</p>
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={() => novaRotina()}><Repeat size={15} />Nova rotina</Button>
          <Button variant="gradient" onClick={() => novoEvento()}><Plus size={15} />Novo compromisso</Button>
        </div>
      </div>

      {/* ---- resumo ---- */}
      <div className="flex gap-4 flex-wrap mb-5">
        {[
          { rot: 'Atrasados', n: atrasados.length, cor: atrasados.length ? 'text-red-600' : '', icone: AlertTriangle },
          { rot: 'Hoje', n: deHoje.length, cor: deHoje.length ? 'text-amber-600' : '', icone: Calendar },
          { rot: 'Próximos 7 dias', n: proximos7.length, cor: '', icone: ArrowRight },
          { rot: 'Entregas nesta semana', n: entregasSemana, cor: '', icone: Package }
        ].map(k => {
          const I = k.icone
          return (
            <Card key={k.rot} className="flex-1 min-w-[150px] !py-3">
              <div className="text-xs font-semibold text-[var(--muted-foreground)] flex items-center gap-1.5 mb-1"><I size={13} />{k.rot}</div>
              <div className={`text-2xl font-extrabold ${k.cor}`}>{k.n}</div>
            </Card>
          )
        })}
      </div>

      {/* ---- barra de controle ---- */}
      <div className="flex items-center justify-between mb-3 flex-wrap gap-3">
        <div className="flex items-center gap-2">
          {visao !== 'rotinas' && visao !== 'lista' && (
            <>
              <button onClick={voltar} className="w-8 h-8 rounded-lg border border-[var(--border)] bg-[var(--card)] flex items-center justify-center text-[var(--muted-foreground)] hover:text-[var(--primary)]"><ChevronLeft size={15} /></button>
              <div className="text-[15px] font-bold min-w-[170px] text-center">{tituloPeriodo}</div>
              <button onClick={avancar} className="w-8 h-8 rounded-lg border border-[var(--border)] bg-[var(--card)] flex items-center justify-center text-[var(--muted-foreground)] hover:text-[var(--primary)]"><ChevronRight size={15} /></button>
              <button onClick={irParaHoje} className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] text-xs font-semibold text-[var(--muted-foreground)] hover:text-[var(--primary)]">Hoje</button>
            </>
          )}
          {visao === 'lista' && <div className="text-[15px] font-bold">{tituloPeriodo}</div>}
          {visao === 'rotinas' && <div className="text-[15px] font-bold">Rotinas e cronograma de manutenção</div>}
        </div>
        <div className="flex items-center gap-1 bg-[var(--muted)] rounded-lg p-1">
          {([['mes', 'Mês'], ['semana', 'Semana'], ['lista', 'Lista'], ['rotinas', 'Rotinas']] as [Visao, string][]).map(([v, rot]) => (
            <button key={v} onClick={() => setVisao(v)} className={`px-3 py-1.5 rounded-md text-xs font-semibold ${visao === v ? 'bg-[var(--primary)] text-[var(--primary-foreground)]' : 'text-[var(--muted-foreground)]'}`}>{rot}</button>
          ))}
        </div>
      </div>

      {visao !== 'rotinas' && (
        <div className="flex gap-1.5 flex-wrap mb-4">
          {TODAS.map(c => {
            const ativo = filtros.has(c)
            const I = iconeCategoria[c]
            return (
              <button key={c} onClick={() => alternarFiltro(c)} className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-semibold border ${ativo ? categoriaInfo[c].chip + ' border-transparent' : 'bg-transparent border-[var(--border)] text-[var(--muted-foreground)] line-through opacity-60'}`}>
                <I size={12} />{categoriaInfo[c].label}
              </button>
            )
          })}
        </div>
      )}

      {visao !== 'rotinas' && (
        <Card className="p-0 mb-4">
          <div className="px-4 pt-3.5 pb-2 flex items-center justify-between">
            <span className="text-[13.5px] font-bold flex items-center gap-1.5"><AlertTriangle size={15} className="text-amber-500" />Precisa de atenção</span>
            <span className="text-xs text-[var(--muted-foreground)]">atrasados e de hoje · {atencao.length}</span>
          </div>
          {atencao.length === 0 ? (
            <div className="px-4 pb-4 text-[12.5px] text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5"><CheckCircle2 size={14} />Nada atrasado nem pra hoje.</div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 lg:gap-x-6 [&>div:first-child]:!border-t lg:[&>div:nth-child(2)]:!border-t">
              {atencao.slice(0, 10).map(i => <LinhaItem key={i.chave} i={i} mostrarData={false} />)}
            </div>
          )}
          {atencao.length > 10 && <div className="px-4 py-2 border-t border-[var(--border)] text-xs text-[var(--muted-foreground)]">+ {atencao.length - 10} na visão Lista</div>}
        </Card>
      )}

      {visao !== 'rotinas' && (
        <div>
          <div>
            {visao === 'mes' && (
              <Card className="!p-3">
                <div className="grid grid-cols-7 gap-1.5">
                  {diasSemana.map(d => <div key={d} className="text-center text-[11px] font-bold text-[var(--muted-foreground)] pb-1">{d}</div>)}
                  {celulasMes.map((d, idx) => {
                    if (!d) return <div key={idx} className="min-h-[96px]" />
                    const evs = itensDoDia(d)
                    const isHoje = d === hoje
                    return (
                      <div
                        key={idx}
                        onClick={() => setDiaAberto(d)}
                        className={`rounded-lg border p-1.5 min-h-[96px] cursor-pointer hover:border-[var(--primary)] ${isHoje ? 'border-[var(--primary)] border-[1.5px] bg-[var(--accent)]' : 'border-[var(--border)] bg-[var(--card)]'}`}
                      >
                        <div className={`text-xs font-bold mb-1 ${isHoje ? 'text-[var(--primary)]' : ''}`}>{Number(d.slice(8))}</div>
                        <div className="flex flex-col gap-0.5">
                          {evs.slice(0, 3).map(i => <Chip key={i.chave} i={i} compacto />)}
                          {evs.length > 3 && <span className="text-[10px] font-semibold text-[var(--muted-foreground)] px-1">+{evs.length - 3} mais</span>}
                        </div>
                      </div>
                    )
                  })}
                </div>
                <div className="flex items-center gap-3 mt-2.5 text-[11px] text-[var(--muted-foreground)]">
                  <span className="inline-flex items-center gap-1"><span className="w-3 h-3 rounded border border-dashed border-current" />previsto (próximas vezes da rotina)</span>
                  <span className="inline-flex items-center gap-1"><span className="w-3 h-3 rounded bg-red-200" />atrasado</span>
                </div>
              </Card>
            )}

            {visao === 'semana' && (
              <Card className="!p-3">
                <div className="grid grid-cols-7 gap-1.5">
                  {Array.from({ length: 7 }, (_, k) => somarDias(semana, k)).map(d => {
                    const evs = itensDoDia(d)
                    const isHoje = d === hoje
                    return (
                      <div key={d} className={`rounded-lg border p-2 min-h-[320px] ${isHoje ? 'border-[var(--primary)] border-[1.5px] bg-[var(--accent)]' : 'border-[var(--border)]'}`}>
                        <div className="flex items-baseline justify-between mb-2">
                          <span className="text-[11px] font-bold text-[var(--muted-foreground)]">{diasSemana[new Date(d + 'T12:00:00').getDay()]}</span>
                          <span className={`text-sm font-extrabold ${isHoje ? 'text-[var(--primary)]' : ''}`}>{Number(d.slice(8))}</span>
                        </div>
                        <div className="flex flex-col gap-1">
                          {evs.map(i => (
                            <div key={i.chave} onClick={() => abrirItem(i)} className={`rounded-md px-1.5 py-1 cursor-pointer hover:opacity-85 ${!i.concluido && !i.previsto && i.data < hoje ? 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300' : categoriaInfo[i.categoria].chip} ${i.previsto ? 'opacity-55 border border-dashed border-current bg-transparent' : ''} ${i.concluido ? 'opacity-50 line-through' : ''}`}>
                              <div className="text-[11px] font-bold leading-tight">{i.horario ? i.horario.slice(0, 5) + ' ' : ''}{i.titulo}</div>
                              {i.sub && <div className="text-[10px] opacity-80 truncate">{i.sub}</div>}
                            </div>
                          ))}
                          <button onClick={() => novoEvento(d)} className="text-[10.5px] text-[var(--muted-foreground)] hover:text-[var(--primary)] mt-1 text-left">+ adicionar</button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </Card>
            )}

            {visao === 'lista' && (
              <Card className="p-0">
                {itensVis.length === 0 ? (
                  <EstadoVazio icone={Calendar} titulo="Nada nesse período" descricao="Entregas, rotinas, contas e compromissos aparecem aqui." acaoTexto="Novo compromisso" onAcao={() => novoEvento()} />
                ) : itensVis.map(i => <LinhaItem key={i.chave} i={i} />)}
              </Card>
            )}
          </div>

        </div>
      )}

      {/* ---- rotinas ---- */}
      {visao === 'rotinas' && (
        rotinasErro ? (
          <Card><EstadoVazio icone={Repeat} titulo="Rotinas ainda não ativadas" descricao="Roda a migração 029 no Neon e recarrega a página com Ctrl+Shift+R." /></Card>
        ) : (
          <div className="flex flex-col gap-4">
            {rotinasPorGrupo.map(g => {
              const I = g.icone
              return (
                <Card key={g.titulo} className="p-0">
                  <div className="px-4 pt-3.5 pb-2.5 flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[13.5px] font-bold flex items-center gap-1.5"><I size={15} className="text-[var(--primary)]" />{g.titulo}</span>
                    <div className="flex gap-2">
                      {g.equipamentoId && g.itens.length === 0 && (
                        <button onClick={() => criarPlano(g.equipamentoId!)} className="text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--primary)]">Criar plano padrão de manutenção</button>
                      )}
                      <button
                        onClick={() => novaRotina(g.equipamentoId ? { tipo: 'manutencao', equipamento_id: g.equipamentoId } : g.titulo === 'Estoque' ? { tipo: 'estoque', intervalo: '1', unidade: 'semanas' } : g.titulo.startsWith('Financeiro') ? { tipo: 'fiscal', intervalo: '1', unidade: 'meses' } : {})}
                        className="text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-[var(--border)] text-[var(--muted-foreground)] hover:text-[var(--primary)] flex items-center gap-1"
                      >
                        <Plus size={12} />Adicionar
                      </button>
                    </div>
                  </div>
                  {g.itens.length === 0 ? (
                    <div className="px-4 pb-4 text-[12.5px] text-[var(--muted-foreground)]">Nenhuma rotina aqui ainda.</div>
                  ) : g.itens.map(r => {
                    const sit = situacao(soData(r.proxima_data))
                    return (
                      <div key={r.id} className="border-t border-[var(--border)]">
                        <div className="flex items-center gap-3 px-4 py-2.5">
                          <div className="flex-1 min-w-0">
                            <div className="text-[13.5px] font-semibold">{r.titulo}</div>
                            <div className="text-[11.5px] text-[var(--muted-foreground)] flex items-center gap-1.5 flex-wrap">
                              <Repeat size={11} />{descreverFrequencia(r.intervalo, r.unidade, r.dia_do_mes, soData(r.proxima_data))}
                              <span>·</span>
                              {r.ultima_execucao ? <>última: {formatarDataBR(r.ultima_execucao)}</> : 'nunca feita'}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-[11px] text-[var(--muted-foreground)]">próxima</div>
                            <Badge color={sit.cor}>{sit.cor === 'gray' ? sit.texto : `${formatarDataBR(r.proxima_data).slice(0, 5)} · ${sit.texto}`}</Badge>
                          </div>
                          {confirmandoId === r.id ? (
                            <InlineConfirm onCancel={() => setConfirmandoId(null)} onConfirm={() => excluirRotina(r.id)} />
                          ) : (
                            <div className="flex items-center gap-1">
                              <button onClick={() => abrirConcluir(r)} className="text-xs font-semibold px-2.5 h-7 rounded-lg bg-[var(--accent)] text-[var(--primary)] flex items-center gap-1"><Check size={12} />Feito</button>
                              <button onClick={() => setHistoricoAberto(h => (h === r.id ? null : r.id))} title="Histórico" className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-[var(--muted)]"><History size={13} /></button>
                              <button onClick={() => editarRotina(r)} title="Alterar frequência, data, nome..." className="text-xs font-semibold px-2.5 h-7 rounded-lg border border-[var(--border)] text-[var(--muted-foreground)] hover:text-[var(--primary)] flex items-center gap-1"><Pencil size={12} />Editar</button>
                              <button onClick={() => setConfirmandoId(r.id)} title="Excluir" className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-red-50 hover:text-red-600"><Trash2 size={13} /></button>
                            </div>
                          )}
                        </div>
                        {historicoAberto === r.id && (
                          <div className="px-4 pb-3 -mt-1">
                            {r.observacoes && <div className="text-[12px] text-[var(--muted-foreground)] mb-2 italic">{r.observacoes}</div>}
                            {r.historico.length === 0 ? (
                              <div className="text-[12px] text-[var(--muted-foreground)]">Ainda não foi feita nenhuma vez.</div>
                            ) : r.historico.slice(0, 10).map(h => (
                              <div key={h.id} className="flex justify-between text-[12px] py-1 border-b border-dashed border-[var(--border)] last:border-none">
                                <span><b>{formatarDataBR(h.data)}</b>{h.observacao ? ` — ${h.observacao}` : ''}</span>
                                {h.custo && Number(h.custo) > 0 && <span className="font-semibold">{formatMoney(Number(h.custo))}</span>}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </Card>
              )
            })}
          </div>
        )
      )}

      {/* ---- dia aberto (mês) ---- */}
      <Modal open={!!diaAberto} onClose={() => setDiaAberto(null)} title={diaAberto ? `${diasSemana[new Date(diaAberto + 'T12:00:00').getDay()]} · ${formatarDataBR(diaAberto)}` : ''}
        footer={<><Button variant="ghost" onClick={() => setDiaAberto(null)}>Fechar</Button><Button variant="gradient" onClick={() => { const d = diaAberto!; setDiaAberto(null); novoEvento(d) }}><Plus size={15} />Compromisso neste dia</Button></>}>
        {diaAberto && (itensDoDia(diaAberto).length === 0
          ? <div className="text-sm text-[var(--muted-foreground)] py-4 text-center">Nada neste dia.</div>
          : <div className="-mx-4 -my-2">{itensDoDia(diaAberto).map(i => <LinhaItem key={i.chave} i={i} mostrarData={false} />)}</div>)}
      </Modal>

      {/* ---- detalhe de compromisso / rotina prevista ---- */}
      <Modal open={!!itemAberto} onClose={() => { setItemAberto(null); setConfirmandoId(null) }} title="" footer={undefined}>
        {itemAberto && (
          <div>
            <div className="flex items-center justify-between mb-3 -mt-2">
              <Badge color={categoriaInfo[itemAberto.categoria].badge}>{categoriaInfo[itemAberto.categoria].label}</Badge>
              {itemAberto.origem === 'evento' && confirmandoId !== itemAberto.refId && (
                <div className="flex gap-1">
                  <button onClick={() => editarEvento(itemAberto.refId!)} className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-[var(--muted)]"><Pencil size={13} /></button>
                  <button onClick={() => setConfirmandoId(itemAberto.refId!)} className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-red-50 hover:text-red-600"><Trash2 size={13} /></button>
                </div>
              )}
            </div>
            {confirmandoId === itemAberto.refId && itemAberto.origem === 'evento' && (
              <div className="mb-3"><InlineConfirm onCancel={() => setConfirmandoId(null)} onConfirm={() => excluirEvento(itemAberto.refId!)} /></div>
            )}
            <b className={`text-lg block mb-4 ${itemAberto.concluido ? 'line-through opacity-60' : ''}`}>{itemAberto.titulo}</b>
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-[var(--muted)] rounded-lg p-3">
                <div className="text-[11px] font-semibold text-[var(--muted-foreground)]">Data</div>
                <div className="text-sm font-bold mt-0.5">{formatarDataBR(itemAberto.data)}</div>
              </div>
              <div className="bg-[var(--muted)] rounded-lg p-3">
                <div className="text-[11px] font-semibold text-[var(--muted-foreground)]">{itemAberto.origem === 'rotina' ? 'Repete' : 'Horário'}</div>
                <div className="text-sm font-bold mt-0.5">{itemAberto.origem === 'rotina' ? (itemAberto.sub ?? '—') : itemAberto.horario ? itemAberto.horario.slice(0, 5) : '— — —'}</div>
              </div>
            </div>
            {itemAberto.origem === 'evento' && itemAberto.sub && (
              <div className="bg-[var(--muted)] rounded-lg p-3 mt-3"><div className="text-[11px] font-semibold text-[var(--muted-foreground)]">Descrição</div><div className="text-sm mt-0.5">{itemAberto.sub}</div></div>
            )}
            {itemAberto.previsto && (
              <div className="text-[12.5px] text-[var(--muted-foreground)] mt-3">Data prevista: a rotina se repete. Ela vira "de verdade" quando a anterior for marcada como feita.</div>
            )}
            {itemAberto.origem === 'rotina' && itemAberto.concluido && (
              <div className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 rounded-lg p-3 mt-3 text-[13px]">
                <div className="font-bold flex items-center gap-1.5"><Check size={14} />Feito em {formatarDataBR(itemAberto.data)}</div>
                {itemAberto.sub && itemAberto.sub !== 'feito' && <div className="mt-0.5">{itemAberto.sub.replace(/^feito( — )?/, '')}</div>}
              </div>
            )}
            {itemAberto.origem === 'rotina' && !itemAberto.concluido && (() => {
              const r = rotinasApi.find(x => x.id === itemAberto.refId)
              return r ? (
                <div className="grid grid-cols-2 gap-2 mt-4">
                  <Button variant="ghost" onClick={() => editarRotina(r)}><Pencil size={14} />Alterar rotina</Button>
                  <Button variant="primary" onClick={() => abrirConcluir(r)}><Check size={14} />Já fiz</Button>
                </div>
              ) : null
            })()}
            {itemAberto.origem === 'evento' && (
              <Button variant="primary" className="w-full mt-4" onClick={() => concluirEvento(itemAberto.refId!, !itemAberto.concluido)}>
                <Check size={15} />{itemAberto.concluido ? 'Desmarcar como feito' : 'Marcar como feito'}
              </Button>
            )}
          </div>
        )}
      </Modal>

      {/* ---- cobrar orçamento ---- */}
      <Modal open={!!cobranca} onClose={() => setCobranca(null)} title={cobranca ? `Cobrar orçamento — ${cobranca.orc.cliente_nome ?? 'sem cliente'}` : ''}>
        {cobranca && (() => {
          const o = cobranca.orc
          const feitas = o.cobrancas ?? []
          const dias = Math.max(1, Math.round(lerValor(cobranca.dias)) || 5)
          return (
            <div>
              <div className="grid grid-cols-3 gap-2 mb-4">
                <div className="bg-[var(--muted)] rounded-lg p-3"><div className="text-[11px] font-semibold text-[var(--muted-foreground)]">Valor</div><div className="text-sm font-bold mt-0.5">{formatMoney(Number(o.valor_total))}</div></div>
                <div className="bg-[var(--muted)] rounded-lg p-3"><div className="text-[11px] font-semibold text-[var(--muted-foreground)]">Orçamento de</div><div className="text-sm font-bold mt-0.5">{formatarDataBR(soData(o.criado_em))}</div></div>
                <div className="bg-[var(--muted)] rounded-lg p-3"><div className="text-[11px] font-semibold text-[var(--muted-foreground)]">Lembrete</div><div className="text-sm font-bold mt-0.5">{formatarDataBR(proximaCobranca(o))}</div></div>
              </div>
              {feitas.length > 0 && (
                <div className="text-[12.5px] text-[var(--muted-foreground)] mb-3">
                  Já cobrou {feitas.length === 1 ? '1 vez' : `${feitas.length} vezes`}: {feitas.map(f => formatarDataBR(soData(f)).slice(0, 5)).join(', ')}
                </div>
              )}
              <div className="grid grid-cols-2 gap-x-4">
                <div><Label>Cobrei em</Label><Input type="date" value={cobranca.data} onChange={e => setCobranca(c => (c ? { ...c, data: e.target.value } : c))} /></div>
                <div><Label>Lembrar de novo em (dias)</Label><Input inputMode="numeric" value={cobranca.dias} onChange={e => setCobranca(c => (c ? { ...c, dias: e.target.value } : c))} /></div>
              </div>
              <Button variant="gradient" className="w-full" disabled={salvando || !cobranca.data} onClick={() => salvarCobranca('cobrei')}>
                <Check size={15} />Cobrei — lembrar de novo em {formatarDataBR(somarDias(cobranca.data || hoje, dias)).slice(0, 5)}
              </Button>
              <div className="grid grid-cols-2 gap-2 mt-2">
                <Button variant="ghost" disabled={salvando} onClick={() => salvarCobranca('adiar')} title="Só muda o lembrete, sem registrar cobrança">Adiar {dias} dias</Button>
                <Button variant="ghost" disabled={salvando} onClick={() => salvarCobranca('parar')}>Parar de lembrar</Button>
              </div>
              <button onClick={() => { setCobranca(null); navigate('/orcamento') }} className="w-full mt-3 text-[12.5px] font-semibold text-[var(--primary)] flex items-center justify-center gap-1">
                Abrir orçamentos salvos<ArrowRight size={13} />
              </button>
            </div>
          )
        })()}
      </Modal>

      {/* ---- compromisso ---- */}
      <Modal open={modalEvento} onClose={() => setModalEvento(false)} title={formEvento.id ? 'Editar compromisso' : 'Novo compromisso'}
        footer={<><Button variant="ghost" onClick={() => setModalEvento(false)}>Cancelar</Button><Button variant="gradient" disabled={salvando || !formEvento.titulo.trim()} onClick={salvarEvento}><Plus size={15} />{salvando ? 'Salvando...' : 'Salvar'}</Button></>}>
        <Label>Título</Label>
        <Input placeholder="Ex: Reunião com fornecedor, comprar filamento..." value={formEvento.titulo} onChange={e => setFormEvento(f => ({ ...f, titulo: e.target.value }))} />
        <div className="grid grid-cols-3 gap-x-4">
          <div><Label>Data</Label><Input type="date" value={formEvento.data} onChange={e => setFormEvento(f => ({ ...f, data: e.target.value }))} /></div>
          <div><Label>Horário</Label><Input type="time" value={formEvento.horario} onChange={e => setFormEvento(f => ({ ...f, horario: e.target.value }))} /></div>
          <div>
            <Label>Tipo</Label>
            <Select value={formEvento.tipo} onChange={e => setFormEvento(f => ({ ...f, tipo: e.target.value as TipoEvento }))}>
              {(Object.keys(rotuloTipoEvento) as TipoEvento[]).map(t => <option key={t} value={t}>{rotuloTipoEvento[t]}</option>)}
            </Select>
          </div>
        </div>
        <Label>Descrição</Label>
        <Input placeholder="Detalhe opcional" value={formEvento.descricao} onChange={e => setFormEvento(f => ({ ...f, descricao: e.target.value }))} />
        <div className="text-[11.5px] text-[var(--muted-foreground)]">Prazos de entrega dos pedidos já aparecem sozinhos na agenda — não precisa cadastrar aqui.</div>
      </Modal>

      {/* ---- rotina ---- */}
      <Modal open={modalRotina} onClose={() => setModalRotina(false)} title={formRotina.id ? 'Editar rotina' : 'Nova rotina'}
        footer={excluindoRotina ? (
          <div className="flex items-center gap-3 w-full justify-end">
            <span className="text-[13px] text-red-600 font-semibold mr-auto">Excluir a rotina e o histórico?</span>
            <Button variant="ghost" onClick={() => setExcluindoRotina(false)}>Não</Button>
            <Button variant="primary" className="!bg-red-600 whitespace-nowrap" onClick={() => excluirRotina(formRotina.id)}><Trash2 size={15} />Sim, excluir</Button>
          </div>
        ) : (
          <div className="flex items-center gap-2 w-full justify-end">
            {formRotina.id && <button onClick={() => setExcluindoRotina(true)} className="mr-auto text-[13px] font-semibold text-red-600 flex items-center gap-1.5 px-2 py-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40"><Trash2 size={14} />Excluir rotina</button>}
            <Button variant="ghost" onClick={() => setModalRotina(false)}>Cancelar</Button>
            <Button variant="gradient" disabled={salvando || !formRotina.titulo.trim()} onClick={salvarRotina}><Check size={15} />{salvando ? 'Salvando...' : 'Salvar'}</Button>
          </div>
        )}>
        <Label>O que fazer</Label>
        <Input placeholder="Ex: Lubrificar eixos, contar o estoque..." value={formRotina.titulo} onChange={e => setFormRotina(f => ({ ...f, titulo: e.target.value }))} />
        <div className="grid grid-cols-2 gap-x-4">
          <div>
            <Label>Tipo</Label>
            <Select value={formRotina.tipo} onChange={e => setFormRotina(f => ({ ...f, tipo: e.target.value as TipoRotina }))}>
              {(Object.keys(rotuloTipoRotina) as TipoRotina[]).map(t => <option key={t} value={t}>{rotuloTipoRotina[t]}</option>)}
            </Select>
          </div>
          {formRotina.tipo === 'manutencao' ? (
            <div>
              <Label>Máquina</Label>
              <Select value={formRotina.equipamento_id} onChange={e => setFormRotina(f => ({ ...f, equipamento_id: e.target.value }))}>
                <option value="">Nenhuma em especial</option>
                {equipApi.map(e => <option key={e.id} value={e.id}>{e.nome}</option>)}
              </Select>
            </div>
          ) : <div />}
        </div>
        <Label>Repetir</Label>
        <div className="grid grid-cols-[90px_1fr_1fr] gap-x-2 items-start">
          <Input type="number" min={1} value={formRotina.intervalo} onChange={e => setFormRotina(f => ({ ...f, intervalo: e.target.value }))} />
          <Select value={formRotina.unidade} onChange={e => setFormRotina(f => ({ ...f, unidade: e.target.value as UnidadeRotina }))}>
            <option value="dias">dia(s)</option>
            <option value="semanas">semana(s)</option>
            <option value="meses">mês(es)</option>
          </Select>
          {formRotina.unidade === 'meses' ? (
            <Select value={formRotina.dia_do_mes} onChange={e => setFormRotina(f => ({ ...f, dia_do_mes: e.target.value }))}>
              <option value="">no mesmo dia em que fizer</option>
              {Array.from({ length: 31 }, (_, k) => k + 1).map(d => <option key={d} value={d}>sempre no dia {d}</option>)}
            </Select>
          ) : formRotina.unidade === 'semanas' ? (
            <Select value={String(diaDaSemana(formRotina.proxima_data || hoje))} onChange={e => setFormRotina(f => ({ ...f, proxima_data: proximoDiaDaSemana(hoje, Number(e.target.value)) }))}>
              {NOMES_DIA_SEMANA.map((n, k) => <option key={k} value={k}>{k === 0 || k === 6 ? 'todo' : 'toda'} {n}</option>)}
            </Select>
          ) : <div />}
        </div>
        <Label>Próxima vez</Label>
        <Input type="date" value={formRotina.proxima_data} onChange={e => setFormRotina(f => ({ ...f, proxima_data: e.target.value }))} />
        {formRotina.proxima_data && (
          <div className="text-[11.5px] text-[var(--muted-foreground)] -mt-2 mb-3">
            Depois: {ocorrencias(formRotina.proxima_data, Number(formRotina.intervalo) || 1, formRotina.unidade, formRotina.unidade === 'meses' && formRotina.dia_do_mes ? Number(formRotina.dia_do_mes) : null, formRotina.proxima_data, '2100-01-01', 4).slice(1).map(d => formatarDataBR(d)).join(', ')}…
          </div>
        )}
        <Label>Como fazer (opcional)</Label>
        <Input placeholder="Ex: álcool isopropílico na mesa, graxa no fuso..." value={formRotina.observacoes} onChange={e => setFormRotina(f => ({ ...f, observacoes: e.target.value }))} />
      </Modal>

      {/* ---- concluir rotina ---- */}
      <Modal open={!!formConcluir.rotina} onClose={() => setFormConcluir(formConcluirVazio)} title={formConcluir.rotina ? `Feito: ${formConcluir.rotina.titulo}` : ''}
        footer={<><Button variant="ghost" onClick={() => setFormConcluir(formConcluirVazio)}>Cancelar</Button><Button variant="gradient" disabled={salvando} onClick={salvarConcluir}><Check size={15} />{salvando ? 'Salvando...' : 'Marcar como feito'}</Button></>}>
        {formConcluir.rotina && (
          <>
            {formConcluir.rotina.equipamento_nome && <div className="text-[13px] text-[var(--muted-foreground)] -mt-1 mb-3 flex items-center gap-1.5"><Printer size={13} />{formConcluir.rotina.equipamento_nome}</div>}
            {formConcluir.rotina.observacoes && <div className="bg-[var(--muted)] rounded-lg px-3 py-2 text-[12.5px] mb-3">{formConcluir.rotina.observacoes}</div>}
            <div className="flex items-center justify-between text-[12px] text-[var(--muted-foreground)] -mt-1 mb-2">
              <span className="flex items-center gap-1"><Repeat size={12} />{descreverFrequencia(formConcluir.rotina.intervalo, formConcluir.rotina.unidade, formConcluir.rotina.dia_do_mes, soData(formConcluir.rotina.proxima_data))}</span>
              <button onClick={() => editarRotina(formConcluir.rotina!)} className="font-semibold text-[var(--primary)] flex items-center gap-1 hover:underline"><Pencil size={12} />Alterar ou excluir rotina</button>
            </div>
            <Label>Feito em</Label>
            <Input type="date" value={formConcluir.data} onChange={e => setFormConcluir(f => ({ ...f, data: e.target.value }))} />
            <Label>Observação (opcional)</Label>
            <Input placeholder="Ex: troquei o bico 0.4, correia estava frouxa..." value={formConcluir.observacao} onChange={e => setFormConcluir(f => ({ ...f, observacao: e.target.value }))} />
            <Label>Gastou alguma coisa? (R$, opcional)</Label>
            <Input placeholder="0,00" value={formConcluir.custo} onChange={e => setFormConcluir(f => ({ ...f, custo: e.target.value }))} />
            {lerValor(formConcluir.custo) > 0 && (
              <label className="flex items-center gap-2 text-[13px] cursor-pointer -mt-1 mb-3">
                <input type="checkbox" className="w-4 h-4 accent-[var(--primary)]" checked={formConcluir.lancar} onChange={e => setFormConcluir(f => ({ ...f, lancar: e.target.checked }))} />
                Lançar como despesa no Financeiro ({categoriaDespesaRotina(formConcluir.rotina.tipo).nome})
              </label>
            )}
            <div className="text-[12.5px] bg-[var(--accent)] text-[var(--primary)] rounded-lg px-3 py-2 font-semibold">
              Próxima vez: {formatarDataBR(proximaAposConcluir(formConcluir.data || hoje, soData(formConcluir.rotina.proxima_data), formConcluir.rotina.intervalo, formConcluir.rotina.unidade, formConcluir.rotina.dia_do_mes))}
            </div>
          </>
        )}
      </Modal>
    </div>
  )
}
