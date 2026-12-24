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

type Aba = 'geral' | 'fixos'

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

const formOpVazio = { id: '', descricao: '', categoria: 'outros', valor: '', frequencia: 'mensal', observacoes: '' }

export function Custos() {
  const navigate = useNavigate()
  const hoje = hojeLocal()
  const { data: opsApi, loading: opsLoading, error: opsError, reload: reloadOps } = useApi<CustoOpApiRow[]>('/api/custos?tipo=operacionais', [])
  const { data: lancamentosApi, reload: reloadLancamentos } = useApi<LancamentoApiRow[]>('/api/lancamentos', [])
  const [lancando, setLancando] = useState<string | null>(null)

  const [aba, setAba] = useState<Aba>('geral')
  const [modalOp, setModalOp] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [confirmandoId, setConfirmandoId] = useState<string | null>(null)
  const [formOp, setFormOp] = useState(formOpVazio)
  const [prefs, setPrefs] = useState(carregarPreferencias)
  const [aviso, setAviso] = useState<string | null>(null)

  const opsVazio = !opsLoading && !opsError && opsApi.length === 0


  // ---- contas
  const totalMensal = calcTotalMensal(opsApi)
  const horasAno = numeroBR(prefs.horasImpressaoAno)
  const fixoHora = custoFixoPorHora(totalMensal, horasAno)
  const categorias = porCategoria(opsApi)
  const pe = useMemo(() => pontoEquilibrio(totalMensal, lancamentosApi, hoje), [totalMensal, lancamentosApi, hoje])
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

  function abrirNovoOp() { setFormOp(formOpVazio); setModalOp(true) }
  function abrirEdicaoOp(o: CustoOpApiRow) {
    setFormOp({ id: o.id, descricao: o.descricao, categoria: o.categoria, valor: String(o.valor).replace('.', ','), frequencia: o.frequencia, observacoes: o.observacoes ?? '' })
    setModalOp(true)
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
        descricao="Quanto custa manter a empresa aberta e quanto vender pra empatar"
        acao={
          <Button variant="gradient" onClick={abrirNovoOp}>
            <Plus size={15} />Novo custo fixo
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
        {([['geral', 'Visão geral', Gauge], ['fixos', 'Custos fixos', Receipt]] as [Aba, string, typeof Gauge][]).map(([a, rot, I]) => (
          <button key={a} onClick={() => setAba(a)} className={`px-3.5 py-1.5 rounded-md text-[13px] font-semibold flex items-center gap-1.5 ${aba === a ? 'bg-[var(--primary)] text-[var(--primary-foreground)]' : 'text-[var(--muted-foreground)]'}`}>
            <I size={14} />{rot}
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
