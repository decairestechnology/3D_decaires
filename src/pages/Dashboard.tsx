import { useMemo, useState } from 'react'
import { nomeEmpresa } from '@/lib/settings'
import { useNavigate } from 'react-router-dom'
import {
  Package, Banknote, TrendingUp, TrendingDown, AlertTriangle, Printer, Trophy, ChevronRight, Wallet, Receipt,
  Users, ShoppingBag, Percent, PiggyBank, Landmark, CalendarClock, CheckCircle2, Boxes, Factory, PackageCheck,
  FileText, RefreshCw
} from 'lucide-react'
import { ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts'
import { Card } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Input'
import { Money, formatMoney } from '@/components/ui/Money'
import { useApi } from '@/lib/useApi'
import { carregarPreferencias, numeroBR } from '@/lib/settings'
import {
  LancamentoApiRow, InvestimentoApiRow, MovimentoApiRow, normalizarLancamento, calcularAReceber, valorRecebidoPedido,
  hojeLocal, diasAte
} from '@/lib/financeiro'
import { montarDre, saldoCaixaAte, montarMei, LancDemo, MovDemo, EquipDemo } from '@/lib/demonstrativos'
import { intervaloDash, variacao, ultimos12Meses, contarVendas, PeriodoDash } from '@/lib/dashboard'
import { formatarDataBR, soData } from '@/lib/date'

interface PedidoApiRow {
  id: string; numero: number; cliente_id: string; cliente_nome: string; peca: string; valor: string; prazo: string | null; status: string
  status_pagamento?: string | null; valor_pago?: string | null; criado_em?: string | null
}
interface MaterialApiRow { nome: string; codigo?: string | null; estoque_g: string; capacidade_g: string; alerta_estoque_g: string | null; preco_kg: string }
interface EquipamentoApiRow { id: string; nome: string; tipo: 'impressora' | 'ferramenta'; status: string; valor?: string | null; aquisicao?: string | null; vida_util_anos?: number | null }
interface ClienteApiRow { id: string; criado_em?: string | null }
interface OrcamentoApiRow { id: string; valor_total: string; convertido: boolean; criado_em: string }
interface ProdutoProntoApiRow { nome: string; quantidade: number | string; custo_unitario: string | null; preco_venda?: string | null }

type Cor = 'red' | 'amber' | 'cyan' | 'green' | 'gray' | 'purple'

/** R$ 2,4 mil / R$ 850 — cabe no eixo do gráfico. */
function moedaCurta(v: number) {
  const a = Math.abs(v)
  if (a >= 1000) return `R$ ${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`
  return `R$ ${Math.round(v)}`
}

function situacaoPrazo(prazoISO: string): { color: 'red' | 'amber' | 'cyan'; label: string } {
  const d = diasAte(soData(prazoISO))
  if (d < 0) return { color: 'red', label: `Atrasado ${-d}d` }
  if (d === 0) return { color: 'amber', label: 'Hoje' }
  if (d <= 3) return { color: 'amber', label: `Em ${d}d` }
  return { color: 'cyan', label: formatarDataBR(prazoISO).slice(0, 5) }
}

function Delta({ v, inverter = false }: { v: number | null; inverter?: boolean }) {
  if (v === null) return <span className="text-[11px] text-[var(--muted-foreground)]">sem base pra comparar</span>
  const bom = inverter ? v <= 0 : v >= 0
  const I = v >= 0 ? TrendingUp : TrendingDown
  return (
    <span className={`inline-flex items-center gap-1 text-[11.5px] font-semibold ${bom ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}`}>
      <I size={12} />{v >= 0 ? '+' : ''}{(Math.round(v * 10) / 10).toLocaleString('pt-BR')}%
    </span>
  )
}

function Kpi({ icone: I, titulo, valor, delta, sub, onClick, inverter }: {
  icone: typeof Package; titulo: string; valor: React.ReactNode; delta?: number | null; sub?: React.ReactNode; onClick?: () => void; inverter?: boolean
}) {
  return (
    <Card className={`flex-1 min-w-[170px] ${onClick ? 'cursor-pointer hover:border-[var(--primary)]' : ''}`} onClick={onClick}>
      <div className="text-xs font-semibold text-[var(--muted-foreground)] flex items-center gap-1.5 mb-2"><I size={14} />{titulo}</div>
      <div className="text-[1.45rem] leading-tight font-extrabold">{valor}</div>
      <div className="mt-1 flex items-center gap-2 flex-wrap">
        {delta !== undefined && <Delta v={delta} inverter={inverter} />}
        {sub && <span className="text-[11px] text-[var(--muted-foreground)]">{sub}</span>}
      </div>
    </Card>
  )
}

function Linha({ rotulo, valor, cor, forte }: { rotulo: React.ReactNode; valor: React.ReactNode; cor?: string; forte?: boolean }) {
  return (
    <div className="flex justify-between items-center py-1.5 text-[13px] border-b border-[var(--border)] last:border-none">
      <span className="text-[var(--muted-foreground)]">{rotulo}</span>
      <span className={`${forte ? 'font-extrabold' : 'font-semibold'} ${cor ?? ''}`}>{valor}</span>
    </div>
  )
}

export function Dashboard() {
  const navigate = useNavigate()
  const hoje = hojeLocal()
  const prefs = carregarPreferencias()
  const [periodo, setPeriodo] = useState<PeriodoDash>('mes')

  const { data: pedidosApi } = useApi<PedidoApiRow[]>('/api/pedidos', [])
  const { data: lancApi } = useApi<LancamentoApiRow[]>('/api/lancamentos?todos=1', [])
  const { data: matData } = useApi<MaterialApiRow[]>('/api/materiais', [])
  const { data: equipData } = useApi<EquipamentoApiRow[]>('/api/equipamentos', [])
  const { data: clientesApi } = useApi<ClienteApiRow[]>('/api/clientes', [])
  const { data: orcApi } = useApi<OrcamentoApiRow[]>('/api/orcamentos', [])
  const { data: invApi, error: invErro } = useApi<InvestimentoApiRow[]>('/api/lancamentos?recurso=investimentos', [])
  const { data: movApi } = useApi<MovimentoApiRow[]>('/api/lancamentos?recurso=movimentos', [])
  const { data: prontosApi } = useApi<ProdutoProntoApiRow[]>('/api/produtos-prontos', [])

  // ---- dados no formato das contas da DRE / caixa
  const lancs: (LancDemo & { id: string })[] = useMemo(() => lancApi.map(raw => {
    const l = normalizarLancamento(raw)
    return { id: l.id, data: l.data, tipo: l.tipo, valor: l.valor, categoria: l.categoria, status: l.status, vencimento: l.vencimento, descricao: l.descricao, pedidoId: raw.pedido_id ?? null }
  }), [lancApi])
  const movs: MovDemo[] = useMemo(() => movApi.map(m => ({ tipo: m.tipo, valor: Number(m.valor), data: m.data.slice(0, 10), afeta_caixa: m.afeta_caixa })), [movApi])
  const equips: EquipDemo[] = useMemo(() => equipData.filter(e => numeroBR(e.valor) > 0).map(e => ({
    nome: e.nome, valor: numeroBR(e.valor), aquisicao: e.aquisicao ? e.aquisicao.slice(0, 10) : null, vida_util_anos: Number(e.vida_util_anos) || 0
  })), [equipData])
  const nome = (k: string) => k

  // ---- período e comparação
  const per = intervaloDash(periodo, hoje)
  const resumo = (de: string, ate: string) => {
    const dre = montarDre({ lancamentos: lancs, movimentos: movs, equipamentos: equips, de, ate, nomeCategoria: nome })
    const receitas = lancs.filter(l => l.status === 'pago' && l.tipo === 'receita' && l.data >= de && l.data <= ate)
    const vendas = contarVendas(receitas)
    const clientesNovos = clientesApi.filter(c => c.criado_em && soData(c.criado_em) >= de && soData(c.criado_em) <= ate).length
    return {
      faturamento: dre.receitaBruta,
      lucro: dre.resultadoLiquido,
      margem: dre.receitaBruta > 0 ? (dre.resultadoLiquido / dre.receitaBruta) * 100 : 0,
      vendas,
      ticket: vendas > 0 ? dre.receitaBruta / vendas : 0,
      clientesNovos
    }
  }
  const atual = useMemo(() => resumo(per.de, per.ate),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lancs, movs, equips, clientesApi, per.de, per.ate])
  const antes = useMemo(() => resumo(per.anterior.de, per.anterior.ate),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lancs, movs, equips, clientesApi, per.anterior.de, per.anterior.ate])

  // ---- tendência: 12 meses
  const tendencia = useMemo(() => ultimos12Meses(hoje).map(m => {
    const dre = montarDre({ lancamentos: lancs, movimentos: movs, equipamentos: equips, de: m.de, ate: m.ate, nomeCategoria: nome })
    return {
      mes: m.rotulo,
      Receita: Math.round(dre.receitaBruta * 100) / 100,
      'Custos e despesas': Math.round((dre.receitaBruta - dre.resultadoOperacional) * 100) / 100,
      Lucro: Math.round(dre.resultadoLiquido * 100) / 100
    }
  }), [lancs, movs, equips, hoje])
  const temTendencia = tendencia.some(t => t.Receita !== 0 || t['Custos e despesas'] !== 0)

  // ---- funil
  const orcAbertos = orcApi.filter(o => !o.convertido)
  const orcDoPeriodo = orcApi.filter(o => soData(o.criado_em) >= per.de && soData(o.criado_em) <= per.ate)
  const conversao = orcDoPeriodo.length > 0 ? (orcDoPeriodo.filter(o => o.convertido).length / orcDoPeriodo.length) * 100 : null
  const porStatus = (s: string) => pedidosApi.filter(p => p.status === s)
  const entreguesPeriodo = porStatus('entregue').filter(p => p.criado_em && soData(p.criado_em) >= per.de && soData(p.criado_em) <= per.ate)
  const somaValor = (xs: { valor: string }[]) => xs.reduce((s, p) => s + Number(p.valor), 0)
  const funil = [
    { rotulo: 'Orçamentos em aberto', qtd: orcAbertos.length, valor: orcAbertos.reduce((s, o) => s + Number(o.valor_total), 0), cor: 'bg-amber-400', rota: '/orcamento' },
    { rotulo: 'Pedidos aguardando', qtd: porStatus('orcamento').length, valor: somaValor(porStatus('orcamento')), cor: 'bg-amber-500', rota: '/pedidos' },
    { rotulo: 'Em produção', qtd: porStatus('producao').length, valor: somaValor(porStatus('producao')), cor: 'bg-cyan-500', rota: '/pedidos' },
    { rotulo: 'Prontos', qtd: porStatus('pronto').length, valor: somaValor(porStatus('pronto')), cor: 'bg-violet-500', rota: '/pedidos' },
    { rotulo: `Entregues (${per.rotulo})`, qtd: entreguesPeriodo.length, valor: somaValor(entreguesPeriodo), cor: 'bg-emerald-500', rota: '/pedidos' }
  ]
  const maxFunil = Math.max(...funil.map(f => f.valor), 1)

  // ---- saúde financeira (mesmas contas do Financeiro)
  const investimentos = invErro ? [] : invApi
  const caixa = saldoCaixaAte(lancs, movs, hoje)
  const investido = investimentos.reduce((s, i) => s + Number(i.saldo), 0)
  const aReceber = calcularAReceber(pedidosApi)
  const despesasPendentes = lancs.filter(l => l.status === 'pendente' && l.tipo === 'despesa')
  const vencidas = despesasPendentes.filter(l => diasAte(l.vencimento) < 0)
  const prox7 = despesasPendentes.filter(l => { const d = diasAte(l.vencimento); return d >= 0 && d <= 7 })
  const aPagarTotal = despesasPendentes.reduce((s, l) => s + l.valor, 0)
  const receitasPendentes = lancs.filter(l => l.status === 'pendente' && l.tipo === 'receita').reduce((s, l) => s + l.valor, 0)
  const projetado = caixa + aReceber.total + receitasPendentes - aPagarTotal
  const [anoHoje, mesHoje] = hoje.split('-').map(Number)
  const mei = montarMei(lancs, anoHoje, mesHoje)
  const limiteMei = numeroBR(prefs.limiteMei) || 81000
  const pctMei = (mei.acumuladoAno / limiteMei) * 100

  // ---- produção e estoque
  const emProducao = porStatus('producao').sort((a, b) => (a.prazo ?? '9999').localeCompare(b.prazo ?? '9999'))
  const prontos = porStatus('pronto')
  const materiaisBaixos = matData.filter(m => {
    const alerta = m.alerta_estoque_g ? Number(m.alerta_estoque_g) : null
    if (alerta && alerta > 0) return Number(m.estoque_g) <= alerta
    return (Number(m.estoque_g) / (Number(m.capacidade_g) || 1000)) * 100 <= 25
  })
  const valorFilamento = matData.reduce((s, m) => s + (Math.max(Number(m.estoque_g), 0) / 1000) * Number(m.preco_kg), 0)
  const kgFilamento = matData.reduce((s, m) => s + Math.max(Number(m.estoque_g), 0), 0) / 1000
  const unidadesProntas = prontosApi.reduce((s, p) => s + Math.max(numeroBR(p.quantidade), 0), 0)
  const custoProntos = prontosApi.reduce((s, p) => s + Math.max(numeroBR(p.quantidade), 0) * numeroBR(p.custo_unitario), 0)
  const vendaProntos = prontosApi.reduce((s, p) => s + Math.max(numeroBR(p.quantidade), 0) * numeroBR(p.preco_venda), 0)
  const impressoras = equipData.filter(e => e.tipo === 'impressora')
  const impressoraOk = (s: string) => s.toLowerCase().includes('funcionando') || s === 'OK'

  const topProdutos = useMemo(() => {
    const totais: Record<string, number> = {}
    pedidosApi.filter(p => p.status !== 'orcamento').forEach(p => { totais[p.peca] = (totais[p.peca] ?? 0) + Number(p.valor) })
    return Object.entries(totais).sort((a, b) => b[1] - a[1]).slice(0, 5)
  }, [pedidosApi])

  // ---- central de alertas
  const atrasados = pedidosApi.filter(p => p.status !== 'entregue' && p.status !== 'orcamento' && p.prazo && diasAte(soData(p.prazo)) < 0)
  const entreguesSemPagar = porStatus('entregue').filter(p => valorRecebidoPedido(p) < Number(p.valor) - 0.005)
  const invParados = investimentos.filter(i => i.ativo && i.ultimo_movimento && -diasAte(i.ultimo_movimento.slice(0, 10)) > 30)
  const impParadas = impressoras.filter(e => !impressoraOk(e.status))
  const alertas: { texto: string; cor: Cor; rota: string; icone: typeof AlertTriangle }[] = []
  if (vencidas.length) alertas.push({ texto: `${vencidas.length} conta(s) vencida(s) — ${formatMoney(vencidas.reduce((s, l) => s + l.valor, 0))}`, cor: 'red', rota: '/financeiro', icone: CalendarClock })
  if (atrasados.length) alertas.push({ texto: `${atrasados.length} pedido(s) atrasado(s)`, cor: 'red', rota: '/pedidos', icone: Package })
  if (entreguesSemPagar.length) alertas.push({ texto: `${entreguesSemPagar.length} entregue(s) sem pagamento — ${formatMoney(entreguesSemPagar.reduce((s, p) => s + Number(p.valor) - valorRecebidoPedido(p), 0))}`, cor: 'amber', rota: '/pedidos', icone: Wallet })
  if (prox7.length) alertas.push({ texto: `${prox7.length} conta(s) vencendo em 7 dias`, cor: 'amber', rota: '/financeiro', icone: CalendarClock })
  if (materiaisBaixos.length) alertas.push({ texto: `${materiaisBaixos.length} filamento(s) acabando`, cor: 'amber', rota: '/estoque', icone: Boxes })
  if (impParadas.length) alertas.push({ texto: `${impParadas.length} impressora(s) parada(s)`, cor: 'amber', rota: '/maquinario', icone: Printer })
  if (invParados.length) alertas.push({ texto: `${invParados.length} investimento(s) sem atualizar há 30+ dias`, cor: 'gray', rota: '/financeiro', icone: RefreshCw })
  if (pctMei >= 80) alertas.push({ texto: `Limite do MEI em ${Math.round(pctMei)}%`, cor: pctMei >= 95 ? 'red' : 'amber', rota: '/relatorios', icone: Landmark })

  const corAlerta: Record<Cor, string> = {
    red: 'bg-red-50 border-red-300 text-red-800 dark:bg-red-950/40 dark:text-red-300',
    amber: 'bg-amber-50 border-amber-300 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
    gray: 'bg-[var(--muted)] border-[var(--border)] text-[var(--muted-foreground)]',
    cyan: '', green: '', purple: ''
  }

  return (
    <div>
      <div className="flex justify-between items-center mb-4 gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold m-0">Dashboard</h1>
          <p className="text-[var(--muted-foreground)] text-sm mt-0.5">Visão geral da {nomeEmpresa()} · comparando {per.rotulo} com {per.rotuloAnterior}</p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={periodo} onChange={e => setPeriodo(e.target.value as PeriodoDash)} className="!mb-0 !w-auto min-w-[160px]">
            <option value="mes">Este mês</option>
            <option value="mes_anterior">Mês passado</option>
            <option value="trimestre">Este trimestre</option>
            <option value="ano">Este ano</option>
          </Select>
          <Button variant="gradient" onClick={() => navigate('/pedidos', { state: { abrirModal: true } })}><Package size={15} />Novo pedido</Button>
        </div>
      </div>

      {/* ---- Central de alertas ---- */}
      <div className="flex gap-2 flex-wrap mb-5">
        {alertas.length === 0 ? (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 px-3.5 py-2 text-[13px] font-semibold">
            <CheckCircle2 size={15} />Tudo em dia: nada vencido, atrasado ou acabando.
          </div>
        ) : alertas.map((a, i) => {
          const I = a.icone
          return (
            <button key={i} onClick={() => navigate(a.rota)} className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold hover:opacity-85 ${corAlerta[a.cor]}`}>
              <I size={14} />{a.texto}<ChevronRight size={13} />
            </button>
          )
        })}
      </div>

      {/* ---- Período ---- */}
      <div className="flex gap-4 flex-wrap">
        <Kpi icone={Banknote} titulo="Faturamento" valor={<Money value={atual.faturamento} />} delta={variacao(atual.faturamento, antes.faturamento)} />
        <Kpi icone={TrendingUp} titulo="Lucro (igual à DRE)" valor={<span className={atual.lucro < 0 ? 'text-red-600' : ''}><Money value={atual.lucro} /></span>} delta={variacao(atual.lucro, antes.lucro)} onClick={() => navigate('/relatorios')} />
        <Kpi icone={Percent} titulo="Margem líquida" valor={`${(Math.round(atual.margem * 10) / 10).toLocaleString('pt-BR')}%`} sub={`era ${(Math.round(antes.margem * 10) / 10).toLocaleString('pt-BR')}%`} />
        <Kpi icone={ShoppingBag} titulo="Vendas" valor={atual.vendas} delta={variacao(atual.vendas, antes.vendas)} />
        <Kpi icone={Receipt} titulo="Ticket médio" valor={<Money value={atual.ticket} />} delta={variacao(atual.ticket, antes.ticket)} />
        <Kpi icone={Users} titulo="Clientes novos" valor={atual.clientesNovos} delta={variacao(atual.clientesNovos, antes.clientesNovos)} onClick={() => navigate('/clientes')} />
      </div>

      {/* ---- Tendência ---- */}
      <div className="flex gap-4 flex-wrap items-stretch mt-6">
        <div className="flex-[3] min-w-[420px] flex flex-col">
          <h2 className="text-[1.05rem] font-semibold mb-3">Últimos 12 meses</h2>
          <Card className="flex-1">
            {temTendencia ? (
              <div style={{ width: '100%', height: 260 }}>
                <ResponsiveContainer>
                  <ComposedChart data={tendencia} margin={{ left: -6, right: 6 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="mes" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} axisLine={false} tickLine={false} width={84} tickFormatter={moedaCurta} />
                    <Tooltip formatter={(v: number) => formatMoney(v)} contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="Receita" fill="#10B981" radius={[4, 4, 0, 0]} maxBarSize={22} />
                    <Bar dataKey="Custos e despesas" fill="#F87171" radius={[4, 4, 0, 0]} maxBarSize={22} />
                    <Line type="monotone" dataKey="Lucro" stroke="#7C3AED" strokeWidth={2.5} dot={{ r: 3 }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="text-center py-16 text-xs text-[var(--muted-foreground)]">O gráfico aparece conforme as vendas e despesas forem lançadas.</div>
            )}
          </Card>
        </div>
        <div className="flex-[2] min-w-[320px] flex flex-col">
          <h2 className="text-[1.05rem] font-semibold mb-3">Funil de vendas</h2>
          <Card className="flex-1">
            {funil.map(f => (
              <button key={f.rotulo} onClick={() => navigate(f.rota)} className="w-full text-left py-1.5 group">
                <div className="flex justify-between items-baseline text-[13px]">
                  <span className="group-hover:text-[var(--primary)]">{f.rotulo} <span className="text-[var(--muted-foreground)]">({f.qtd})</span></span>
                  <span className="font-semibold">{formatMoney(f.valor)}</span>
                </div>
                <div className="h-2 rounded-full bg-[var(--border)] overflow-hidden mt-1">
                  <div className={`h-full rounded-full ${f.cor}`} style={{ width: `${Math.max((f.valor / maxFunil) * 100, f.qtd > 0 ? 3 : 0)}%` }} />
                </div>
              </button>
            ))}
            <div className="mt-3 pt-3 border-t border-[var(--border)] text-[12.5px] text-[var(--muted-foreground)] flex items-center gap-1.5">
              <FileText size={13} />
              {conversao === null
                ? `Nenhum orçamento salvo ${per.rotulo}.`
                : <>Conversão {per.rotulo}: <b className="text-[var(--foreground)]">{Math.round(conversao)}%</b> dos orçamentos viraram pedido ({orcDoPeriodo.filter(o => o.convertido).length} de {orcDoPeriodo.length})</>}
            </div>
          </Card>
        </div>
      </div>

      {/* ---- Saúde financeira ---- */}
      <h2 className="text-[1.05rem] font-semibold mt-6 mb-3">Saúde financeira <span className="text-xs font-normal text-[var(--muted-foreground)]">hoje</span></h2>
      <div className="flex gap-4 flex-wrap items-stretch">
        <Kpi icone={Wallet} titulo="Caixa" valor={<span className={caixa < 0 ? 'text-red-600' : ''}><Money value={caixa} /></span>} sub={<>projetado <b><Money value={projetado} /></b></>} onClick={() => navigate('/financeiro')} />
        <Kpi icone={PiggyBank} titulo="Investido" valor={<span className="text-violet-700 dark:text-violet-400"><Money value={investido} /></span>} sub={<>patrimônio <b><Money value={caixa + investido} /></b></>} onClick={() => navigate('/financeiro')} />
        <Kpi icone={Banknote} titulo="A receber" valor={<Money value={aReceber.total} />} sub={`de ${aReceber.pedidosEmAberto} pedido(s)`} onClick={() => navigate('/pedidos', { state: { filtro: 'receber' } })} />
        <Kpi
          icone={CalendarClock}
          titulo="A pagar em 7 dias"
          valor={<Money value={prox7.reduce((s, l) => s + l.valor, 0) + vencidas.reduce((s, l) => s + l.valor, 0)} />}
          sub={vencidas.length ? <span className="text-red-600 font-semibold">{vencidas.length} vencida(s)</span> : `${prox7.length} conta(s)`}
          onClick={() => navigate('/financeiro')}
        />
        <Card className="flex-1 min-w-[220px] cursor-pointer hover:border-[var(--primary)]" onClick={() => navigate('/relatorios')}>
          <div className="text-xs font-semibold text-[var(--muted-foreground)] flex items-center gap-1.5 mb-2"><Landmark size={14} />Limite do MEI ({anoHoje})</div>
          <div className="text-[1.45rem] leading-tight font-extrabold"><Money value={mei.acumuladoAno} /></div>
          <div className="h-2 rounded-full bg-[var(--border)] overflow-hidden mt-2">
            <div className={`h-full rounded-full ${pctMei >= 90 ? 'bg-red-500' : pctMei >= 70 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${Math.min(pctMei, 100)}%` }} />
          </div>
          <div className="text-[11px] text-[var(--muted-foreground)] mt-1">{(Math.round(pctMei * 10) / 10).toLocaleString('pt-BR')}% de {formatMoney(limiteMei)}</div>
        </Card>
      </div>

      {/* ---- Produção e estoque ---- */}
      <h2 className="text-[1.05rem] font-semibold mt-6 mb-3">Produção e estoque</h2>
      <div className="flex gap-4 flex-wrap items-stretch">
        <Card className="p-0 flex-1 min-w-[300px]">
          <div className="px-4 pt-3.5 pb-2 flex items-center justify-between">
            <span className="text-[13px] font-bold flex items-center gap-1.5"><Factory size={15} className="text-cyan-600" />Em produção</span>
            <Badge color="cyan">{emProducao.length}</Badge>
          </div>
          {emProducao.length === 0 ? (
            <div className="text-center py-6 text-xs text-[var(--muted-foreground)]">Nada sendo impresso agora.</div>
          ) : emProducao.slice(0, 6).map(p => {
            const sit = p.prazo ? situacaoPrazo(p.prazo) : null
            return (
              <div key={p.id} onClick={() => navigate('/pedidos')} className="flex items-center gap-2 px-4 py-2 border-t border-[var(--border)] text-[13px] cursor-pointer hover:bg-[var(--muted)]">
                <div className="flex-1 min-w-0">
                  <div className="font-semibold truncate">{p.peca}</div>
                  <div className="text-[11.5px] text-[var(--muted-foreground)] truncate">#{p.numero} · {p.cliente_nome}</div>
                </div>
                {sit ? <Badge color={sit.color}>{sit.label}</Badge> : <span className="text-[11px] text-[var(--muted-foreground)]">sem prazo</span>}
              </div>
            )
          })}
          {emProducao.length > 6 && <div className="px-4 py-2 border-t border-[var(--border)] text-xs text-[var(--primary)] font-semibold">+ {emProducao.length - 6} pedido(s)</div>}
        </Card>

        <Card className="p-0 flex-1 min-w-[300px]">
          <div className="px-4 pt-3.5 pb-2 flex items-center justify-between">
            <span className="text-[13px] font-bold flex items-center gap-1.5"><PackageCheck size={15} className="text-violet-600" />Prontos para entregar</span>
            <Badge color="purple">{prontos.length}</Badge>
          </div>
          {prontos.length === 0 ? (
            <div className="text-center py-6 text-xs text-[var(--muted-foreground)]">Nenhum pedido esperando entrega.</div>
          ) : prontos.slice(0, 6).map(p => {
            const falta = Number(p.valor) - valorRecebidoPedido(p)
            return (
              <div key={p.id} onClick={() => navigate('/pedidos')} className="flex items-center gap-2 px-4 py-2 border-t border-[var(--border)] text-[13px] cursor-pointer hover:bg-[var(--muted)]">
                <div className="flex-1 min-w-0">
                  <div className="font-semibold truncate">{p.peca}</div>
                  <div className="text-[11.5px] text-[var(--muted-foreground)] truncate">#{p.numero} · {p.cliente_nome}</div>
                </div>
                {falta > 0.005
                  ? <span className="text-[11.5px] font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap">falta {formatMoney(falta)}</span>
                  : <Badge color="green">Pago</Badge>}
              </div>
            )
          })}
        </Card>

        <Card className="flex-1 min-w-[260px] cursor-pointer hover:border-[var(--primary)]" onClick={() => navigate('/estoque')}>
          <div className="text-[13px] font-bold flex items-center gap-1.5 mb-2"><Boxes size={15} className="text-[var(--primary)]" />Estoque</div>
          <Linha rotulo={`Filamento (${kgFilamento.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} kg)`} valor={formatMoney(valorFilamento)} />
          <Linha rotulo={`Produtos prontos (${unidadesProntas} un.)`} valor={formatMoney(custoProntos)} />
          {vendaProntos > 0 && <Linha rotulo="…vendidos pelo preço de venda" valor={formatMoney(vendaProntos)} cor="text-emerald-700 dark:text-emerald-400" />}
          <Linha rotulo="Parado em estoque" valor={formatMoney(valorFilamento + custoProntos)} forte />
          {materiaisBaixos.length > 0 ? (
            <div className="mt-2.5">
              <div className="text-[11.5px] font-semibold text-red-600 mb-1">Acabando:</div>
              {materiaisBaixos.slice(0, 4).map(m => (
                <div key={m.nome} className="flex justify-between text-[12px] py-0.5">
                  <span className="truncate">{m.codigo ? `${m.codigo} ` : ''}{m.nome}</span>
                  <span className="text-red-600 font-semibold whitespace-nowrap ml-2">{Math.round(Number(m.estoque_g))} g</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-[12px] text-emerald-700 dark:text-emerald-400 mt-2.5 flex items-center gap-1"><CheckCircle2 size={13} />Nenhum filamento acabando</div>
          )}
        </Card>
      </div>

      <div className="flex gap-4 flex-wrap items-stretch mt-4">
        <Card className="p-0 flex-1 min-w-[300px]">
          <div className="px-4 pt-3.5 pb-2 text-[13px] font-bold flex items-center gap-1.5"><Printer size={15} />Impressoras</div>
          {impressoras.length === 0 ? (
            <div className="text-center py-6 text-xs text-[var(--muted-foreground)]">Cadastre suas impressoras em Maquinário.</div>
          ) : impressoras.map(e => (
            <div key={e.id} className="flex items-center gap-3 px-4 py-2.5 border-t border-[var(--border)]">
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${impressoraOk(e.status) ? 'bg-[var(--accent)] text-[var(--primary)]' : 'bg-[var(--muted)] text-[var(--muted-foreground)]'}`}><Printer size={15} /></div>
              <div className="flex-1 text-[13px] font-semibold">{e.nome}</div>
              <Badge color={impressoraOk(e.status) ? 'green' : 'amber'}>{e.status}</Badge>
            </div>
          ))}
        </Card>
        <Card className="flex-1 min-w-[300px] cursor-pointer hover:border-[var(--primary)]" onClick={() => navigate('/relatorios/ranking-produtos')}>
          <div className="text-[13px] font-bold flex items-center gap-1.5 mb-1.5"><Trophy size={15} className="text-amber-500" />Mais vendidos</div>
          {topProdutos.length === 0 ? (
            <div className="text-center py-6 text-xs text-[var(--muted-foreground)]">Nenhum pedido fechado ainda.</div>
          ) : topProdutos.map(([nomeP, valor], i) => (
            <Linha key={nomeP} rotulo={<span className="text-[var(--foreground)]">{i + 1}º {nomeP}</span>} valor={formatMoney(valor)} />
          ))}
        </Card>
      </div>
    </div>
  )
}
