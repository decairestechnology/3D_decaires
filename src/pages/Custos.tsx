import { useEffect, useMemo, useState, FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Plus, Pencil, Trash2, AlertTriangle, Package, Receipt, Check, ArrowDownToLine, RefreshCw, Tag, Clock, Scale,
  PieChart, Gauge, PackagePlus, MinusCircle, CheckCircle2, Info, ArrowRight
} from 'lucide-react'
import { EstadoVazio } from '@/components/ui/EstadoVazio'
import { CabecalhoPagina } from '@/components/ui/CabecalhoPagina'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Modal } from '@/components/ui/Modal'
import { InlineConfirm } from '@/components/ui/InlineConfirm'
import { Label, Input, Select } from '@/components/ui/Input'
import { formatMoney } from '@/components/ui/Money'
import { useApi } from '@/lib/useApi'
import { api } from '@/lib/api'
import { custoUnitarioExtra } from '@/lib/custo'
import { carregarPreferencias, salvarPreferencias, numeroBR } from '@/lib/settings'
import { hojeLocal, motivoErro } from '@/lib/financeiro'
import { valorMensal, totalMensal as calcTotalMensal, porCategoria, custoFixoPorHora, pontoEquilibrio, custoMedioExtra } from '@/lib/custos'

interface ExtraApiRow {
  id: string; nome: string; unidade: string; quantidade: string; quantidade_usada: string
  custo_total: string; alerta_estoque_baixo: string; observacoes: string | null; codigo?: string | null
}
interface TipoCodigoRow { id: string; prefixo: string; descricao: string }
interface CustoOpApiRow {
  id: string; descricao: string; categoria: string; valor: string; frequencia: string; observacoes: string | null
}
interface LancamentoApiRow { id: string; data: string; tipo: string; valor: string; categoria: string; status?: string; custo_operacional_id: string | null }

type Aba = 'geral' | 'fixos' | 'extras'

const categoriasCusto = ['aluguel', 'salario', 'imposto', 'internet', 'software', 'marketing', 'outros']
const rotuloCategoria: Record<string, string> = {
  aluguel: 'Aluguel', salario: 'Salário / pró-labore', imposto: 'Imposto', internet: 'Internet / telefone',
  software: 'Software / assinaturas', marketing: 'Marketing', outros: 'Outros', energia: 'Energia'
}
const corCategoria: Record<string, string> = {
  aluguel: '#06b6d4', salario: '#8b5cf6', imposto: '#ef4444', internet: '#3b82f6', software: '#10b981', marketing: '#f59e0b', outros: '#94a3b8', energia: '#eab308'
}
const frequencias = [
  { valor: 'mensal', label: 'Mensal' },
  { valor: 'anual', label: 'Anual' },
  { valor: 'unico', label: 'Único' }
]
const unidades = ['un', 'ml', 'l', 'g', 'kg', 'm', 'cm', 'par', 'pct']
const lerNum = (v: string) => Number(String(v).replace(/\./g, '').replace(',', '.')) || 0
const pct = (v: number) => `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`

const formExtraVazio = { id: '', codigo: '', nome: '', unidade: 'un', quantidade: '', quantidade_usada: '0', custo_total: '', alerta_estoque_baixo: '0', observacoes: '', lancar_despesa: false }
const formOpVazio = { id: '', descricao: '', categoria: 'outros', valor: '', frequencia: 'mensal', observacoes: '' }
const formMovVazio = { extra: null as ExtraApiRow | null, tipo: 'compra' as 'compra' | 'baixa', qtd: '', valor: '', lancar: true }

export function Custos() {
  const navigate = useNavigate()
  const hoje = hojeLocal()
  const { data: extrasApi, loading: extrasLoading, error: extrasError, reload: reloadExtras } = useApi<ExtraApiRow[]>('/api/custos?tipo=extras', [])
  const { data: tiposCodigo } = useApi<TipoCodigoRow[]>('/api/custos?tipo=codigos', [])
  const { data: opsApi, loading: opsLoading, error: opsError, reload: reloadOps } = useApi<CustoOpApiRow[]>('/api/custos?tipo=operacionais', [])
  const { data: lancamentosApi, reload: reloadLancamentos } = useApi<LancamentoApiRow[]>('/api/lancamentos', [])
  const [lancando, setLancando] = useState<string | null>(null)

  const [aba, setAba] = useState<Aba>('geral')
  const [modalExtra, setModalExtra] = useState(false)
  const [modalOp, setModalOp] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [confirmandoId, setConfirmandoId] = useState<string | null>(null)
  const [formExtra, setFormExtra] = useState(formExtraVazio)
  const [formOp, setFormOp] = useState(formOpVazio)
  const [formMov, setFormMov] = useState(formMovVazio)
  const [prefs, setPrefs] = useState(carregarPreferencias)
  const [aviso, setAviso] = useState<string | null>(null)

  const extrasVazio = !extrasLoading && !extrasError && extrasApi.length === 0
  const opsVazio = !opsLoading && !opsError && opsApi.length === 0

  function saldoExtra(e: ExtraApiRow) { return Number(e.quantidade) - Number(e.quantidade_usada) }
  function baixoExtra(e: ExtraApiRow) { const a = Number(e.alerta_estoque_baixo); return a > 0 && saldoExtra(e) <= a }

  // ---- contas
  const totalMensal = calcTotalMensal(opsApi)
  const horasAno = numeroBR(prefs.horasImpressaoAno)
  const fixoHora = custoFixoPorHora(totalMensal, horasAno)
  const categorias = porCategoria(opsApi)
  const pe = useMemo(() => pontoEquilibrio(totalMensal, lancamentosApi, hoje), [totalMensal, lancamentosApi, hoje])
  const valorExtrasEstoque = extrasApi.reduce((s, e) => s + Math.max(saldoExtra(e), 0) * custoUnitarioExtra(Number(e.custo_total), Number(e.quantidade)), 0)
  const fixoNoPreco = !!prefs.incluirCustoFixo

  // Se o custo fixo está no preço, mantém o R$/hora salvo igual ao calculado aqui
  useEffect(() => {
    if (!fixoNoPreco || opsLoading) return
    const atual = numeroBR(prefs.custoFixoHora ?? '0')
    if (Math.abs(atual - fixoHora) > 0.004) {
      const novo = { ...prefs, custoFixoHora: String(fixoHora).replace('.', ',') }
      salvarPreferencias(novo); setPrefs(novo)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fixoHora, fixoNoPreco, opsLoading])
  function alternarFixoNoPreco() {
    const novo = { ...prefs, incluirCustoFixo: !fixoNoPreco, custoFixoHora: String(fixoHora).replace('.', ',') }
    salvarPreferencias(novo); setPrefs(novo)
    setAviso(!fixoNoPreco
      ? `Pronto: Orçamento e Catálogo agora somam ${formatMoney(fixoHora)} por hora de impressão no custo das peças.`
      : 'Custo fixo removido do preço das peças.')
  }

  const mesAtual = hoje.slice(0, 7)
  function jaLancadoNoMes(custoId: string) {
    return lancamentosApi.some(l => l.custo_operacional_id === custoId && l.data.slice(0, 7) === mesAtual)
  }
  const mensais = opsApi.filter(o => o.frequencia === 'mensal')
  const faltamLancar = mensais.filter(o => !jaLancadoNoMes(o.id))

  /** Categoria do Financeiro pra cada tipo de custo fixo (mesma lista do Financeiro). */
  function categoriaFinanceira(c: string) {
    if (c === 'imposto') return 'impostos'
    if (c === 'salario') return 'prolabore'
    if (c === 'marketing') return 'anuncios'
    if (c === 'software') return 'assinaturas'
    if (c === 'energia') return 'energia'
    return 'outros'
  }
  async function lancarNoFinanceiro(o: CustoOpApiRow) {
    setLancando(o.id)
    try {
      await api.post('/api/lancamentos', { data: hoje, descricao: o.descricao, tipo: 'despesa', valor: Number(o.valor), categoria: categoriaFinanceira(o.categoria), custo_operacional_id: o.id })
      reloadLancamentos()
    } catch (err) { alert('Não deu pra lançar no Financeiro.\n\nMotivo: ' + motivoErro(err)) } finally { setLancando(null) }
  }
  async function lancarTodosDoMes() {
    if (faltamLancar.length === 0) return
    setLancando('todos')
    try {
      for (const o of faltamLancar) {
        await api.post('/api/lancamentos', { data: hoje, descricao: o.descricao, tipo: 'despesa', valor: Number(o.valor), categoria: categoriaFinanceira(o.categoria), custo_operacional_id: o.id })
      }
      reloadLancamentos()
      setAviso(`${faltamLancar.length} custo(s) fixo(s) lançado(s) no Financeiro.`)
    } catch (err) { alert('Não deu pra lançar tudo.\n\nMotivo: ' + motivoErro(err)) } finally { setLancando(null) }
  }

  /** Próximo número livre dentro do prefixo: CHV-001, CHV-002... */
  function gerarProximoCodigoExtra(prefixo = 'EXT') {
    const numeros = extrasApi
      .map(e => (e.codigo ?? '').match(/^([A-Z0-9]+)-(\d+)$/))
      .filter((m): m is RegExpMatchArray => !!m && m[1] === prefixo)
      .map(m => Number(m[2]))
    const proximo = numeros.length > 0 ? Math.max(...numeros) + 1 : 1
    return `${prefixo}-${String(proximo).padStart(3, '0')}`
  }
  const prefixoDoForm = (formExtra.codigo.match(/^([A-Z0-9]+)-/)?.[1]) ?? ''
  const prefixosDisponiveis = tiposCodigo.length > 0 ? tiposCodigo : [{ id: 'ext', prefixo: 'EXT', descricao: 'Material extra (geral)' }]
  function abrirNovoExtra() { setFormExtra({ ...formExtraVazio, codigo: gerarProximoCodigoExtra() }); setModalExtra(true) }
  function abrirEdicaoExtra(e: ExtraApiRow) {
    setFormExtra({
      id: e.id, codigo: e.codigo ?? '', nome: e.nome, unidade: e.unidade, quantidade: e.quantidade,
      quantidade_usada: e.quantidade_usada, custo_total: String(e.custo_total).replace('.', ','),
      alerta_estoque_baixo: e.alerta_estoque_baixo, observacoes: e.observacoes ?? '', lancar_despesa: false
    })
    setModalExtra(true)
  }
  function abrirNovoOp() { setFormOp(formOpVazio); setModalOp(true) }
  function abrirEdicaoOp(o: CustoOpApiRow) {
    setFormOp({ id: o.id, descricao: o.descricao, categoria: o.categoria, valor: String(o.valor).replace('.', ','), frequencia: o.frequencia, observacoes: o.observacoes ?? '' })
    setModalOp(true)
  }

  async function salvarExtra(ev: FormEvent) {
    ev.preventDefault()
    if (!formExtra.nome.trim()) return
    setSalvando(true)
    try {
      const payload = {
        nome: formExtra.nome, codigo: formExtra.codigo.trim().toUpperCase() || null, unidade: formExtra.unidade,
        quantidade: Number(formExtra.quantidade.replace(',', '.')) || 0,
        quantidade_usada: Number(formExtra.quantidade_usada.replace(',', '.')) || 0,
        custo_total: Number(formExtra.custo_total.replace(',', '.')) || 0,
        alerta_estoque_baixo: Number(formExtra.alerta_estoque_baixo.replace(',', '.')) || 0,
        observacoes: formExtra.observacoes || null
      }
      if (formExtra.id) await api.patch(`/api/custos?tipo=extras&id=${formExtra.id}`, payload)
      else {
        await api.post('/api/custos?tipo=extras', payload)
        if (formExtra.lancar_despesa && payload.custo_total > 0) {
          await api.post('/api/lancamentos', { data: hoje, descricao: `Compra de material — ${formExtra.nome}`, tipo: 'despesa', valor: payload.custo_total, categoria: 'materiais' })
        }
      }
      setModalExtra(false); setFormExtra(formExtraVazio); reloadExtras()
    } catch (err) { alert('Não deu pra salvar.\n\nMotivo: ' + motivoErro(err)) } finally { setSalvando(false) }
  }

  async function salvarOp(ev: FormEvent) {
    ev.preventDefault()
    if (!formOp.descricao.trim()) return
    setSalvando(true)
    try {
      const payload = { descricao: formOp.descricao, categoria: formOp.categoria, valor: lerNum(formOp.valor), frequencia: formOp.frequencia, observacoes: formOp.observacoes || null }
      if (formOp.id) await api.patch(`/api/custos?tipo=operacionais&id=${formOp.id}`, payload)
      else await api.post('/api/custos?tipo=operacionais', payload)
      setModalOp(false); setFormOp(formOpVazio); reloadOps()
    } catch (err) { alert('Não deu pra salvar.\n\nMotivo: ' + motivoErro(err)) } finally { setSalvando(false) }
  }

  // ---- entrada / baixa de extra
  const movExtra = formMov.extra
  const custoMedioPrevisto = movExtra && formMov.tipo === 'compra'
    ? custoMedioExtra(Number(movExtra.quantidade), Number(movExtra.custo_total), lerNum(formMov.qtd), lerNum(formMov.valor)) : 0
  async function salvarMov() {
    const e = formMov.extra
    const q = lerNum(formMov.qtd)
    if (!e || !(q > 0)) return
    setSalvando(true)
    try {
      if (formMov.tipo === 'compra') {
        const valor = lerNum(formMov.valor)
        await api.patch(`/api/custos?tipo=extras&id=${e.id}`, { quantidade: Number(e.quantidade) + q, custo_total: Math.round((Number(e.custo_total) + valor) * 100) / 100 })
        if (formMov.lancar && valor > 0) {
          await api.post('/api/lancamentos', { data: hoje, descricao: `Compra de material — ${e.nome}`, tipo: 'despesa', valor, categoria: e.codigo?.startsWith('EMB') ? 'embalagem' : 'materiais' })
        }
        setAviso(`${e.nome}: +${q} ${e.unidade}${valor > 0 ? ` · custo médio ${formatMoney(custoMedioPrevisto)}/${e.unidade}` : ''}${formMov.lancar && valor > 0 ? ' · despesa lançada no Financeiro' : ''}`)
      } else {
        await api.patch(`/api/custos?tipo=extras&id=${e.id}`, { quantidade_usada: Number(e.quantidade_usada) + q })
        setAviso(`${e.nome}: baixa de ${q} ${e.unidade} · sobram ${saldoExtra(e) - q} ${e.unidade}`)
      }
      setFormMov(formMovVazio); reloadExtras()
    } catch (err) { alert('Não deu pra salvar.\n\nMotivo: ' + motivoErro(err)) } finally { setSalvando(false) }
  }

  async function excluirExtra(id: string) {
    try { await api.del(`/api/custos?tipo=extras&id=${id}`); setConfirmandoId(null); reloadExtras() }
    catch (err) { alert('Não deu pra excluir.\n\nMotivo: ' + motivoErro(err)) }
  }
  async function excluirOp(id: string) {
    try { await api.del(`/api/custos?tipo=operacionais&id=${id}`); setConfirmandoId(null); reloadOps() }
    catch (err) { alert('Não deu pra excluir.\n\nMotivo: ' + motivoErro(err)) }
  }

  const th = 'text-left text-[var(--muted-foreground)] font-semibold text-xs px-3 py-2.5 border-b border-[var(--border)] whitespace-nowrap'
  const td = 'px-3 py-2.5 border-b border-[var(--border)]'
  const btnIcone = 'w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-[var(--muted)]'
  const exemploHoras = 5

  return (
    <div>
      <CabecalhoPagina
        titulo="Custos"
        descricao="Quanto custa manter a empresa aberta, quanto vender pra empatar e os materiais extras"
        acao={
          <Button variant="gradient" onClick={aba === 'extras' ? abrirNovoExtra : abrirNovoOp}>
            <Plus size={15} />{aba === 'extras' ? 'Novo material extra' : 'Novo custo fixo'}
          </Button>
        }
      />

      {aviso && (
        <div className="mb-4 flex items-center gap-2 rounded-lg px-3.5 py-2.5 text-[13px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900">
          <CheckCircle2 size={15} />{aviso}
          <button onClick={() => setAviso(null)} className="ml-auto text-xs opacity-70 hover:opacity-100">fechar</button>
        </div>
      )}

      <div className="flex items-center gap-1 bg-[var(--muted)] rounded-lg p-1 mb-5 w-fit">
        {([['geral', 'Visão geral', Gauge], ['fixos', 'Custos fixos', Receipt], ['extras', 'Materiais extras', Package]] as [Aba, string, typeof Gauge][]).map(([a, rot, I]) => (
          <button key={a} onClick={() => setAba(a)} className={`px-3.5 py-1.5 rounded-md text-[13px] font-semibold flex items-center gap-1.5 ${aba === a ? 'bg-[var(--primary)] text-[var(--primary-foreground)]' : 'text-[var(--muted-foreground)]'}`}>
            <I size={14} />{rot}
            {a === 'extras' && extrasApi.some(baixoExtra) && <span className={`text-[10.5px] rounded-full px-1.5 ${aba === a ? 'bg-white/25' : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'}`}>{extrasApi.filter(baixoExtra).length}</span>}
            {a === 'fixos' && faltamLancar.length > 0 && <span className={`text-[10.5px] rounded-full px-1.5 ${aba === a ? 'bg-white/25' : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'}`}>{faltamLancar.length}</span>}
          </button>
        ))}
      </div>

      {/* ================= VISÃO GERAL ================= */}
      {aba === 'geral' && (
        <>
          <div className="flex gap-4 flex-wrap mb-4">
            {[
              { rot: 'Custo fixo do mês', v: formatMoney(totalMensal), sub: `${opsApi.filter(o => valorMensal(o) > 0).length} custo(s) · anuais já divididos por 12`, icone: Receipt },
              { rot: 'Por hora de impressão', v: formatMoney(fixoHora), sub: `${Math.round(horasAno / 12)} h impressas por mês (Configurações)`, icone: Clock },
              { rot: 'Ponto de equilíbrio', v: pe.equilibrioMes !== null ? formatMoney(pe.equilibrioMes) : '—', sub: pe.equilibrioMes !== null ? 'de vendas por mês pra empatar' : 'precisa de vendas lançadas pra calcular', icone: Scale },
              { rot: 'Margem de contribuição', v: pe.margemContribuicao !== null ? pct(pe.margemContribuicao * 100) : '—', sub: 'sobra de cada venda depois do material, energia e taxas', icone: PieChart }
            ].map(k => {
              const I = k.icone
              return (
                <Card key={k.rot} className="flex-1 min-w-[210px] !py-3">
                  <div className="text-xs font-semibold text-[var(--muted-foreground)] flex items-center gap-1.5 mb-1"><I size={13} />{k.rot}</div>
                  <div className="text-2xl font-extrabold">{k.v}</div>
                  <div className="text-[11.5px] text-[var(--muted-foreground)] mt-0.5">{k.sub}</div>
                </Card>
              )
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-4 mb-4">
            <Card className="!p-5">
              <div className="text-[14px] font-bold flex items-center gap-1.5 mb-1"><Scale size={16} className="text-[var(--primary)]" />Este mês já pagou o fixo?</div>
              {pe.equilibrioMes === null ? (
                <div className="text-[13px] text-[var(--muted-foreground)] py-4">
                  {totalMensal === 0 ? 'Cadastre seus custos fixos (aba Custos fixos) pra ver quanto precisa vender por mês.' : 'Assim que tiver vendas e despesas lançadas no Financeiro (últimos 90 dias), aparece aqui quanto precisa vender pra empatar.'}
                </div>
              ) : (
                <>
                  <div className="text-[12.5px] text-[var(--muted-foreground)] mb-4">Vendas do mês comparadas com o que precisa vender pra cobrir {formatMoney(totalMensal)} de custo fixo.</div>
                  <div className="flex items-end justify-between mb-1.5">
                    <div><div className="text-[11px] font-semibold text-[var(--muted-foreground)]">Vendido no mês</div><div className="text-[26px] font-extrabold leading-tight">{formatMoney(pe.vendidoMes)}</div></div>
                    <div className="text-right"><div className="text-[11px] font-semibold text-[var(--muted-foreground)]">Meta pra empatar</div><div className="text-[18px] font-bold">{formatMoney(pe.equilibrioMes)}</div></div>
                  </div>
                  <div className="h-4 rounded-full bg-[var(--border)] overflow-hidden relative">
                    <div className="h-full rounded-full" style={{ width: `${Math.min(pe.progresso ?? 0, 100)}%`, background: (pe.progresso ?? 0) >= 100 ? '#10b981' : 'linear-gradient(90deg,#06b6d4,#8b5cf6)' }} />
                  </div>
                  <div className="flex justify-between text-[11.5px] text-[var(--muted-foreground)] mt-1"><span>{pct(pe.progresso ?? 0)}</span><span>100% = fixo pago</span></div>
                  <div className={`mt-4 rounded-lg px-3.5 py-2.5 text-[13px] font-semibold ${(pe.progresso ?? 0) >= 100 ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-[var(--accent)] text-[var(--primary)]'}`}>
                    {(pe.progresso ?? 0) >= 100
                      ? `O fixo do mês já está pago. Cada venda daqui pra frente deixa ~${pct((pe.margemContribuicao ?? 0) * 100)} de lucro.`
                      : `Faltam ${formatMoney(Math.max(pe.equilibrioMes - pe.vendidoMes, 0))} em vendas pra cobrir o fixo deste mês.`}
                  </div>
                  <div className="text-[11px] text-[var(--muted-foreground)] mt-2 flex items-start gap-1"><Info size={11} className="mt-0.5 flex-shrink-0" />Conta: custo fixo ÷ margem de contribuição. A margem sai dos lançamentos pagos dos últimos 90 dias ({formatMoney(pe.receita90)} de vendas, {formatMoney(pe.variaveis90)} de custos variáveis).</div>
                </>
              )}
            </Card>
            <Card className="!p-5">
              <div className="text-[14px] font-bold flex items-center gap-1.5 mb-3"><PieChart size={16} className="text-[var(--primary)]" />Pra onde vai o fixo</div>
              {categorias.length === 0 ? (
                <div className="text-[13px] text-[var(--muted-foreground)]">Nenhum custo fixo cadastrado.</div>
              ) : (
                <>
                  <div className="flex h-3 rounded-full overflow-hidden mb-4">
                    {categorias.map(c => <div key={c.categoria} title={rotuloCategoria[c.categoria] ?? c.categoria} style={{ width: `${(c.valor / totalMensal) * 100}%`, background: corCategoria[c.categoria] ?? '#94a3b8' }} />)}
                  </div>
                  <div className="space-y-2.5">
                    {categorias.map(c => (
                      <div key={c.categoria} className="flex items-center gap-2.5 text-[13px]">
                        <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: corCategoria[c.categoria] ?? '#94a3b8' }} />
                        <span className="flex-1">{rotuloCategoria[c.categoria] ?? c.categoria}<span className="text-[var(--muted-foreground)]"> · {c.itens}</span></span>
                        <span className="text-[var(--muted-foreground)] text-[12px]">{pct((c.valor / totalMensal) * 100)}</span>
                        <span className="font-semibold w-24 text-right">{formatMoney(c.valor)}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="!p-5">
              <div className="flex items-start gap-3">
                <div className="flex-1">
                  <div className="text-[14px] font-bold flex items-center gap-1.5"><Clock size={16} className="text-[var(--primary)]" />Custo fixo no preço das peças</div>
                  <div className="text-[12.5px] text-[var(--muted-foreground)] mt-1">
                    Ligado, cada hora de impressão leva <b className="text-[var(--foreground)]">{formatMoney(fixoHora)}</b> a mais no custo (Orçamento e Catálogo). Ex.: peça de {exemploHoras}h → +{formatMoney(fixoHora * exemploHoras)}.
                  </div>
                </div>
                <button onClick={alternarFixoNoPreco} disabled={fixoHora <= 0} role="switch" aria-checked={fixoNoPreco}
                  className={`w-12 h-7 rounded-full relative flex-shrink-0 transition-colors disabled:opacity-40 ${fixoNoPreco ? 'bg-[var(--primary)]' : 'bg-[var(--border)]'}`}>
                  <span className={`absolute top-1 w-5 h-5 rounded-full bg-white shadow transition-all ${fixoNoPreco ? 'left-6' : 'left-1'}`} />
                </button>
              </div>
              <div className={`mt-3 text-[12px] rounded-lg px-3 py-2 ${fixoNoPreco ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-[var(--muted)] text-[var(--muted-foreground)]'}`}>
                {fixoNoPreco ? 'Ligado: seus preços já cobrem o aluguel, internet e o resto do fixo.' : 'Desligado: o fixo é pago pelo lucro (markup). Ligue se quiser que cada peça pague a sua parte.'}
              </div>
            </Card>
            <Card className="!p-5">
              <div className="text-[14px] font-bold flex items-center gap-1.5"><ArrowDownToLine size={16} className="text-[var(--primary)]" />Lançamentos deste mês</div>
              <div className="text-[12.5px] text-[var(--muted-foreground)] mt-1 mb-3">Custos mensais que já foram pra Financeiro.</div>
              <div className="flex items-baseline gap-1.5 mb-2"><span className="text-[26px] font-extrabold">{mensais.length - faltamLancar.length}</span><span className="text-[var(--muted-foreground)]">de {mensais.length} lançados</span></div>
              <div className="h-2 rounded-full bg-[var(--border)] overflow-hidden mb-3"><div className="h-full bg-emerald-500 rounded-full" style={{ width: `${mensais.length ? ((mensais.length - faltamLancar.length) / mensais.length) * 100 : 0}%` }} /></div>
              {faltamLancar.length > 0 ? (
                <div className="flex items-center gap-2 flex-wrap">
                  <Button variant="primary" disabled={lancando === 'todos'} onClick={lancarTodosDoMes}><ArrowDownToLine size={14} />{lancando === 'todos' ? 'Lançando...' : `Lançar os ${faltamLancar.length} que faltam (${formatMoney(faltamLancar.reduce((s, o) => s + Number(o.valor), 0))})`}</Button>
                  <button onClick={() => setAba('fixos')} className="text-xs font-semibold text-[var(--primary)] flex items-center gap-1 hover:underline">ver quais <ArrowRight size={12} /></button>
                </div>
              ) : mensais.length > 0 ? (
                <div className="text-[13px] text-emerald-700 dark:text-emerald-400 font-semibold flex items-center gap-1.5"><CheckCircle2 size={14} />Tudo lançado este mês.</div>
              ) : null}
            </Card>
          </div>
        </>
      )}

      {/* ================= CUSTOS FIXOS ================= */}
      {aba === 'fixos' && (
        <>
          <p className="text-[var(--muted-foreground)] text-sm mb-4">Aluguel, internet, assinaturas, pró-labore — o que você paga produzindo ou não. Use "Lançar" pra jogar a despesa no Financeiro do mês.</p>
          <Card className="p-0 overflow-x-auto">
            {opsVazio ? (
              <EstadoVazio icone={Receipt} titulo="Nenhum custo fixo ainda" descricao="Aluguel, salário, imposto — o que você paga todo mês independente de produzir." acaoTexto="Cadastrar primeiro custo" onAcao={abrirNovoOp} />
            ) : (
              <table className="w-full border-collapse text-[13.5px]">
                <thead><tr>
                  <th className={th}>Descrição</th><th className={th}>Categoria</th><th className={`${th} text-right`}>Valor</th><th className={th}>Frequência</th>
                  <th className={`${th} text-right`}>Por mês</th><th className={`${th} text-right`}>% do fixo</th><th className={th}>Este mês</th><th className={th}></th>
                </tr></thead>
                <tbody>
                  {[...opsApi].sort((a, b) => valorMensal(b) - valorMensal(a)).map(o => {
                    const mes = valorMensal(o)
                    return (
                      <tr key={o.id} className="hover:bg-[var(--muted)]">
                        <td className={td}>{o.descricao}{o.observacoes && <div className="text-xs text-[var(--muted-foreground)]">{o.observacoes}</div>}</td>
                        <td className={td}><span className="inline-flex items-center gap-1.5 text-[12.5px]"><span className="w-2 h-2 rounded-full" style={{ background: corCategoria[o.categoria] ?? '#94a3b8' }} />{rotuloCategoria[o.categoria] ?? o.categoria}</span></td>
                        <td className={`${td} text-right font-semibold whitespace-nowrap`}>{formatMoney(Number(o.valor))}</td>
                        <td className={td}>{frequencias.find(f => f.valor === o.frequencia)?.label ?? o.frequencia}</td>
                        <td className={`${td} text-right whitespace-nowrap`}>{mes > 0 ? formatMoney(mes) : <span className="text-[var(--muted-foreground)]">—</span>}</td>
                        <td className={`${td} text-right text-[var(--muted-foreground)]`}>{mes > 0 && totalMensal > 0 ? pct((mes / totalMensal) * 100) : '—'}</td>
                        <td className={td}>
                          {o.frequencia !== 'mensal' ? <span className="text-xs text-[var(--muted-foreground)]">—</span>
                            : jaLancadoNoMes(o.id) ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400"><Check size={13} />Lançado</span>
                            : <button onClick={() => lancarNoFinanceiro(o)} disabled={lancando === o.id} className="text-xs font-semibold text-[var(--primary)] flex items-center gap-1 hover:underline"><ArrowDownToLine size={12} />{lancando === o.id ? 'Lançando...' : 'Lançar'}</button>}
                        </td>
                        <td className={td}>
                          {confirmandoId === o.id ? <InlineConfirm onCancel={() => setConfirmandoId(null)} onConfirm={() => excluirOp(o.id)} /> : (
                            <div className="flex gap-1 justify-end">
                              <button onClick={() => abrirEdicaoOp(o)} className={btnIcone}><Pencil size={13} /></button>
                              <button onClick={() => setConfirmandoId(o.id)} className={`${btnIcone} hover:!bg-red-50 hover:text-red-600`}><Trash2 size={13} /></button>
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                  <tr>
                    <td className="px-3 py-3 font-bold" colSpan={4}>Total por mês</td>
                    <td className="px-3 py-3 text-right font-extrabold text-[15px]">{formatMoney(totalMensal)}</td>
                    <td className="px-3 py-3 text-right text-[var(--muted-foreground)] text-[12px]" colSpan={3}>{formatMoney(fixoHora)} por hora de impressão</td>
                  </tr>
                </tbody>
              </table>
            )}
          </Card>
        </>
      )}

      {/* ================= MATERIAIS EXTRAS ================= */}
      {aba === 'extras' && (
        <>
          <div className="flex gap-4 flex-wrap mb-4">
            <Card className="flex-1 min-w-[200px] !py-3"><div className="text-xs font-semibold text-[var(--muted-foreground)] flex items-center gap-1.5 mb-1"><Package size={13} />Valor em extras</div><div className="text-2xl font-extrabold">{formatMoney(valorExtrasEstoque)}</div><div className="text-[11.5px] text-[var(--muted-foreground)]">{extrasApi.length} item(ns) cadastrados</div></Card>
            <Card className="flex-1 min-w-[200px] !py-3"><div className="text-xs font-semibold text-[var(--muted-foreground)] flex items-center gap-1.5 mb-1"><AlertTriangle size={13} />Acabando</div><div className={`text-2xl font-extrabold ${extrasApi.some(baixoExtra) ? 'text-red-600' : ''}`}>{extrasApi.filter(baixoExtra).length}</div><div className="text-[11.5px] text-[var(--muted-foreground)]">também aparecem na Lista de compras do Estoque</div></Card>
            <Card className="flex-1 min-w-[200px] !py-3 cursor-pointer hover:border-[var(--primary)]" onClick={() => navigate('/configuracoes')}><div className="text-xs font-semibold text-[var(--muted-foreground)] flex items-center gap-1.5 mb-1"><Tag size={13} />Tipos de código</div><div className="text-2xl font-extrabold">{tiposCodigo.length}</div><div className="text-[11.5px] text-[var(--muted-foreground)]">EMB, CHV, LED… criar novos em Configurações</div></Card>
          </div>
          <Card className="p-0 overflow-x-auto">
            {extrasVazio ? (
              <EstadoVazio icone={Package} titulo="Nenhum material extra ainda" descricao="Parafuso, ímã, tinta, embalagem — tudo que entra na peça além do filamento." acaoTexto="Cadastrar primeiro material" onAcao={abrirNovoExtra} />
            ) : (
              <table className="w-full border-collapse text-[13.5px]">
                <thead><tr>
                  <th className={th}>Material</th><th className={th}>Saldo</th><th className={`${th} text-right`}>Custo médio</th><th className={`${th} text-right`}>Valor em estoque</th><th className={th}></th>
                </tr></thead>
                <tbody>
                  {extrasApi.map(e => {
                    const saldo = saldoExtra(e)
                    const comprado = Number(e.quantidade)
                    const custoUn = custoUnitarioExtra(Number(e.custo_total), comprado)
                    const baixo = baixoExtra(e)
                    return (
                      <tr key={e.id} className="hover:bg-[var(--muted)] [&:last-child>td]:border-b-0">
                        <td className={td}>
                          <div className="flex items-center gap-2">
                            {e.codigo && <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold bg-[var(--muted)] px-1.5 py-0.5 rounded"><Tag size={9} />{e.codigo}</span>}
                            <span className="font-semibold">{e.nome}</span>
                          </div>
                          {e.observacoes && <div className="text-xs text-[var(--muted-foreground)]">{e.observacoes}</div>}
                        </td>
                        <td className={`${td} min-w-[200px]`}>
                          <div className="flex items-center gap-2">
                            <span className={`font-bold ${saldo <= 0 ? 'text-red-600' : ''}`}>{saldo} {e.unidade}</span>
                            {baixo && <Badge color="red">Baixo</Badge>}
                            <span className="text-[11px] text-[var(--muted-foreground)]">de {comprado}</span>
                          </div>
                          <div className="h-1.5 rounded-full bg-[var(--border)] overflow-hidden mt-1 w-[160px]"><div className="h-full rounded-full" style={{ width: `${comprado > 0 ? Math.max(0, Math.min(100, (saldo / comprado) * 100)) : 0}%`, background: baixo ? 'var(--destructive)' : '#10B981' }} /></div>
                        </td>
                        <td className={`${td} text-right whitespace-nowrap`}>{formatMoney(custoUn)}<span className="text-[var(--muted-foreground)] text-[11.5px]">/{e.unidade}</span></td>
                        <td className={`${td} text-right whitespace-nowrap font-semibold`}>{formatMoney(Math.max(saldo, 0) * custoUn)}</td>
                        <td className={td}>
                          {confirmandoId === e.id ? <InlineConfirm onCancel={() => setConfirmandoId(null)} onConfirm={() => excluirExtra(e.id)} /> : (
                            <div className="flex gap-1 justify-end items-center">
                              <button onClick={() => setFormMov({ extra: e, tipo: 'compra', qtd: '', valor: '', lancar: true })} className="text-xs font-semibold px-2.5 h-7 rounded-lg bg-[var(--accent)] text-[var(--primary)] flex items-center gap-1 whitespace-nowrap"><PackagePlus size={12} />Chegou</button>
                              <button onClick={() => setFormMov({ extra: e, tipo: 'baixa', qtd: '1', valor: '', lancar: false })} className="text-xs font-semibold px-2.5 h-7 rounded-lg border border-[var(--border)] text-[var(--muted-foreground)] hover:text-[var(--primary)] flex items-center gap-1 whitespace-nowrap"><MinusCircle size={12} />Dar baixa</button>
                              <button onClick={() => abrirEdicaoExtra(e)} title="Editar" className={btnIcone}><Pencil size={13} /></button>
                              <button onClick={() => setConfirmandoId(e.id)} title="Excluir" className={`${btnIcone} hover:!bg-red-50 hover:text-red-600`}><Trash2 size={13} /></button>
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </Card>
        </>
      )}

      {/* ---- MODAL: entrada / baixa de extra ---- */}
      <Modal open={!!movExtra} onClose={() => setFormMov(formMovVazio)} title={movExtra ? `${formMov.tipo === 'compra' ? 'Chegou' : 'Dar baixa'}: ${movExtra.nome}` : ''}
        footer={<>
          <Button variant="ghost" onClick={() => setFormMov(formMovVazio)}>Cancelar</Button>
          <Button variant="gradient" disabled={salvando || !(lerNum(formMov.qtd) > 0)} onClick={salvarMov}>{formMov.tipo === 'compra' ? <PackagePlus size={15} /> : <MinusCircle size={15} />}{salvando ? 'Salvando...' : formMov.tipo === 'compra' ? 'Somar no estoque' : 'Dar baixa'}</Button>
        </>}>
        {movExtra && (
          <>
            <div className="text-[13px] text-[var(--muted-foreground)] -mt-1 mb-3">Tem hoje: <b className="text-[var(--foreground)]">{saldoExtra(movExtra)} {movExtra.unidade}</b> · custo médio {formatMoney(custoUnitarioExtra(Number(movExtra.custo_total), Number(movExtra.quantidade)))}/{movExtra.unidade}</div>
            {formMov.tipo === 'compra' ? (
              <>
                <div className="grid grid-cols-2 gap-x-4">
                  <div><Label>Quantidade que chegou ({movExtra.unidade})</Label><Input placeholder="100" value={formMov.qtd} onChange={e => setFormMov(f => ({ ...f, qtd: e.target.value }))} /></div>
                  <div><Label>Valor pago (R$)</Label><Input placeholder="0,00" value={formMov.valor} onChange={e => setFormMov(f => ({ ...f, valor: e.target.value }))} /></div>
                </div>
                {lerNum(formMov.qtd) > 0 && (
                  <div className="rounded-lg bg-[var(--accent)] px-3 py-2.5 text-[12.5px] mb-3 space-y-0.5">
                    <div>Saldo: <b>{saldoExtra(movExtra)}</b> → <b>{saldoExtra(movExtra) + lerNum(formMov.qtd)} {movExtra.unidade}</b></div>
                    {lerNum(formMov.valor) > 0 && <div>Custo médio: {formatMoney(custoUnitarioExtra(Number(movExtra.custo_total), Number(movExtra.quantidade)))} → <b className="text-[var(--primary)]">{formatMoney(custoMedioPrevisto)}/{movExtra.unidade}</b> <span className="text-[var(--muted-foreground)]">(usado no custo das peças)</span></div>}
                  </div>
                )}
                <label className="flex items-center gap-2 text-[13px] font-semibold cursor-pointer">
                  <input type="checkbox" className="w-4 h-4" checked={formMov.lancar} onChange={e => setFormMov(f => ({ ...f, lancar: e.target.checked }))} />
                  Lançar como despesa no Financeiro
                </label>
              </>
            ) : (
              <>
                <Label>Quantidade usada ({movExtra.unidade})</Label>
                <Input value={formMov.qtd} onChange={e => setFormMov(f => ({ ...f, qtd: e.target.value }))} />
                <div className="text-[12px] text-[var(--muted-foreground)] -mt-2">Fica: <b>{saldoExtra(movExtra) - lerNum(formMov.qtd)} {movExtra.unidade}</b>{Number(movExtra.alerta_estoque_baixo) > 0 && saldoExtra(movExtra) - lerNum(formMov.qtd) <= Number(movExtra.alerta_estoque_baixo) ? ' — vai entrar na lista de compras' : ''}</div>
              </>
            )}
          </>
        )}
      </Modal>

      <Modal
        open={modalExtra}
        onClose={() => setModalExtra(false)}
        title={formExtra.id ? 'Editar material extra' : 'Novo material extra'}
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalExtra(false)}>Cancelar</Button>
            <Button variant="gradient" disabled={salvando} onClick={salvarExtra}><Plus size={15} />{salvando ? 'Salvando...' : 'Salvar'}</Button>
          </>
        }
      >
        <Label>Tipo de material</Label>
        <Select
          value={prefixosDisponiveis.some(t => t.prefixo === prefixoDoForm) ? prefixoDoForm : ''}
          onChange={e => { const px = e.target.value; if (px) setFormExtra(f => ({ ...f, codigo: gerarProximoCodigoExtra(px) })) }}
        >
          <option value="">Outro (digitar o código)</option>
          {prefixosDisponiveis.map(t => <option key={t.id} value={t.prefixo}>{t.prefixo} — {t.descricao}</option>)}
        </Select>
        <div className="text-[11px] text-[var(--muted-foreground)] -mt-2 mb-3">
          Escolhe o tipo e o código sai sozinho. Pra criar tipos novos (CHV, EMB, LED...), vai em Configurações → Códigos de material.
        </div>
        <Label>Código de referência</Label>
        <div className="flex gap-2">
          <Input placeholder="Ex: EXT-001" value={formExtra.codigo} onChange={e => setFormExtra(f => ({ ...f, codigo: e.target.value.toUpperCase() }))} />
          <button
            type="button"
            onClick={() => setFormExtra(f => ({ ...f, codigo: gerarProximoCodigoExtra(prefixoDoForm || 'EXT') }))}
            title="Gerar código automático"
            className="w-9 h-9 rounded-lg bg-[var(--muted)] text-[var(--muted-foreground)] flex items-center justify-center flex-shrink-0 mb-3"
          >
            <RefreshCw size={14} />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-x-4">
          <div><Label>Nome</Label><Input placeholder="Ex: Parafuso M3" value={formExtra.nome} onChange={e => setFormExtra(f => ({ ...f, nome: e.target.value }))} /></div>
          <div>
            <Label>Unidade</Label>
            <Select value={formExtra.unidade} onChange={e => setFormExtra(f => ({ ...f, unidade: e.target.value }))}>
              {unidades.map(u => <option key={u} value={u}>{u}</option>)}
            </Select>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-x-4">
          <div>
            <Label>Quantidade comprada</Label>
            <Input placeholder="100" value={formExtra.quantidade} onChange={e => setFormExtra(f => ({ ...f, quantidade: e.target.value }))} />
          </div>
          <div>
            <Label>Quantidade já usada</Label>
            <Input placeholder="0" value={formExtra.quantidade_usada} onChange={e => setFormExtra(f => ({ ...f, quantidade_usada: e.target.value }))} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-x-4">
          <div>
            <Label>Custo total pago (R$)</Label>
            <Input placeholder="0,00" value={formExtra.custo_total} onChange={e => setFormExtra(f => ({ ...f, custo_total: e.target.value }))} />
          </div>
          <div>
            <Label>Alerta de estoque baixo</Label>
            <Input placeholder="0" value={formExtra.alerta_estoque_baixo} onChange={e => setFormExtra(f => ({ ...f, alerta_estoque_baixo: e.target.value }))} />
          </div>
        </div>
        {formExtra.quantidade && formExtra.custo_total && (
          <div className="text-[11px] text-[var(--muted-foreground)] -mt-2 mb-3">
            Custo unitário: {formatMoney(custoUnitarioExtra(Number(formExtra.custo_total.replace(',', '.')) || 0, Number(formExtra.quantidade.replace(',', '.')) || 0))} por {formExtra.unidade}
          </div>
        )}
        {!formExtra.id && (
          <label className="flex items-center gap-2 text-[13px] font-semibold cursor-pointer bg-[var(--muted)] rounded-lg p-3 mb-3">
            <input
              type="checkbox"
              checked={formExtra.lancar_despesa}
              onChange={e => setFormExtra(f => ({ ...f, lancar_despesa: e.target.checked }))}
              className="w-4 h-4"
            />
            Lançar essa compra como despesa no Financeiro
          </label>
        )}
        <Label>Observações</Label>
        <Input placeholder="Detalhe opcional" value={formExtra.observacoes} onChange={e => setFormExtra(f => ({ ...f, observacoes: e.target.value }))} />
      </Modal>

      <Modal
        open={modalOp}
        onClose={() => setModalOp(false)}
        title={formOp.id ? 'Editar custo fixo' : 'Novo custo fixo'}
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOp(false)}>Cancelar</Button>
            <Button variant="gradient" disabled={salvando} onClick={salvarOp}><Plus size={15} />{salvando ? 'Salvando...' : 'Salvar'}</Button>
          </>
        }
      >
        <Label>Descrição</Label>
        <Input placeholder="Ex: Aluguel do espaço" value={formOp.descricao} onChange={e => setFormOp(f => ({ ...f, descricao: e.target.value }))} />
        <div className="grid grid-cols-2 gap-x-4">
          <div>
            <Label>Categoria</Label>
            <Select value={formOp.categoria} onChange={e => setFormOp(f => ({ ...f, categoria: e.target.value }))}>
              {categoriasCusto.map(c => <option key={c} value={c}>{rotuloCategoria[c] ?? c}</option>)}
            </Select>
          </div>
          <div>
            <Label>Frequência</Label>
            <Select value={formOp.frequencia} onChange={e => setFormOp(f => ({ ...f, frequencia: e.target.value }))}>
              {frequencias.map(f => <option key={f.valor} value={f.valor}>{f.label}</option>)}
            </Select>
          </div>
        </div>
        <Label>Valor (R$)</Label>
        <Input placeholder="0,00" value={formOp.valor} onChange={e => setFormOp(f => ({ ...f, valor: e.target.value }))} />
        <Label>Observações</Label>
        <Input placeholder="Detalhe opcional" value={formOp.observacoes} onChange={e => setFormOp(f => ({ ...f, observacoes: e.target.value }))} />
      </Modal>
    </div>
  )
}
