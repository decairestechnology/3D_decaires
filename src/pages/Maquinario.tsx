import { useMemo, useState, FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Plus, Wrench, Banknote, AlertTriangle, Pencil, Trash2, CalendarPlus, TrendingDown, Printer, Clock, Zap,
  TrendingUp, Repeat, CheckCircle2, ArrowRight, Package, Tag, History, Gauge
} from 'lucide-react'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Money, formatMoney } from '@/components/ui/Money'
import { Modal } from '@/components/ui/Modal'
import { InlineConfirm } from '@/components/ui/InlineConfirm'
import { Label, Input, Select } from '@/components/ui/Input'
import { useApi } from '@/lib/useApi'
import { api } from '@/lib/api'
import { formatarDataBR, mesAno } from '@/lib/date'
import { hojeLocal, motivoErro, diasAte } from '@/lib/financeiro'
import { carregarPreferencias, numeroBR, desgastePorHora } from '@/lib/settings'
import { descreverFrequencia, UnidadeRotina } from '@/lib/agenda'
import { PedidoMaquina, usoPorImpressora, depreciacao, vidaEmHoras, statusNormalizado, STATUS_EQUIP } from '@/lib/maquinario'

interface EquipamentoApiRow {
  id: string; nome: string; tipo: 'impressora' | 'ferramenta'; valor: string; aquisicao: string | null; status: string
  vida_util_anos: number; potencia_w: string | null; horas_iniciais?: string | null; observacoes?: string | null
}
interface RotinaApiRow {
  id: string; titulo: string; equipamento_id: string | null; intervalo: number; unidade: UnidadeRotina; dia_do_mes: number | null
  proxima_data: string; ultima_execucao: string | null; ativo: boolean; total_execucoes?: number; total_custo?: string
  historico: { id: string; data: string; observacao: string | null; custo: string | null }[]
}
interface CatalogoApiRow { id: string; tempo_impressao_h: string | null }
interface ExtraApiRow { id: string; nome: string; codigo: string | null; unidade: string; quantidade: string; quantidade_usada: string; custo_total: string; alerta_estoque_baixo: string }

const corStatus: Record<string, 'green' | 'amber' | 'red' | 'gray'> = { 'Funcionando': 'green', 'Em manutenção': 'amber', 'Parada': 'red', 'Vendida': 'gray' }
const formVazio = { id: '', nome: '', tipo: 'impressora', valor: '', aquisicao: '', status: 'Funcionando', vida_util_anos: '3', potencia_w: '', horas_iniciais: '', observacoes: '' }
const formManutencaoVazio = { data: '', horario: '' }
const h = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}\u00A0h`

export function Maquinario() {
  const navigate = useNavigate()
  const hoje = hojeLocal()
  const prefs = carregarPreferencias()
  const horasAno = numeroBR(prefs.horasImpressaoAno)
  const { data, loading, error, reload } = useApi<EquipamentoApiRow[]>('/api/equipamentos', [])
  const { data: rotinasApi, error: rotinasErro, reload: reloadRotinas } = useApi<RotinaApiRow[]>('/api/agenda?recurso=rotinas', [])
  const { data: pedidosApi } = useApi<PedidoMaquina[]>('/api/pedidos', [])
  const { data: catalogoApi } = useApi<CatalogoApiRow[]>('/api/catalogo', [])
  const { data: extrasApi } = useApi<ExtraApiRow[]>('/api/custos?tipo=extras', [])
  // Peças de reposição agora ficam em Estoque → Uso geral (tipo "Peças de reposição")
  const { data: geraisApi } = useApi<{ id: string; nome: string; categoria: string; unidade: string; quantidade: string; minimo: string; equipamento_nome: string | null }[]>('/api/materiais?recurso=gerais', [])
  const [modalOpen, setModalOpen] = useState(false)
  const [modalManutencao, setModalManutencao] = useState<{ id: string; nome: string } | null>(null)
  const [formManutencao, setFormManutencao] = useState(formManutencaoVazio)
  const [detalheId, setDetalheId] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [confirmandoId, setConfirmandoId] = useState<string | null>(null)
  const [form, setForm] = useState(formVazio)

  const vazio = !loading && !error && data.length === 0
  const equipamentos = data.map(e => ({
    id: e.id, nome: e.nome, tipo: e.tipo, valor: Number(e.valor), aquisicao: e.aquisicao, status: statusNormalizado(e.status),
    statusOriginal: e.status, vidaUtilAnos: e.vida_util_anos ?? 3, potenciaW: e.potencia_w, horasIniciais: Number(e.horas_iniciais ?? 0), observacoes: e.observacoes ?? ''
  }))
  const impressoras = equipamentos.filter(e => e.tipo === 'impressora')
  const ferramentas = equipamentos.filter(e => e.tipo === 'ferramenta')
  const tempoCatalogo = useMemo(() => Object.fromEntries(catalogoApi.map(c => [c.id, Number(c.tempo_impressao_h ?? 0)])), [catalogoApi])
  const uso = useMemo(() => usoPorImpressora(pedidosApi, equipamentos, tempoCatalogo, hoje),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pedidosApi, data, tempoCatalogo, hoje])
  const rotinas = rotinasErro ? [] : rotinasApi.filter(r => r.ativo)
  const rotinasDe = (id: string) => rotinas.filter(r => r.equipamento_id === id).sort((a, b) => a.proxima_data.localeCompare(b.proxima_data))
  const atrasadas = rotinas.filter(r => r.equipamento_id && impressoras.some(i => i.id === r.equipamento_id) && r.proxima_data.slice(0, 10) < hoje)
  const gastoManutencao = (id: string) => rotinasDe(id).reduce((s, r) => s + Number(r.total_custo ?? 0), 0)
  const pecas = extrasApi.filter(e => (e.codigo ?? '').toUpperCase().startsWith('PEC'))
  const saldoPeca = (e: ExtraApiRow) => Number(e.quantidade) - Number(e.quantidade_usada)
  const pecaBaixa = (e: ExtraApiRow) => Number(e.alerta_estoque_baixo) > 0 && saldoPeca(e) <= Number(e.alerta_estoque_baixo)

  const totalInvestido = equipamentos.reduce((s, e) => s + e.valor, 0)
  const valorAtual = equipamentos.reduce((s, e) => s + depreciacao(e, hoje).valorAtual, 0)
  const horas30 = impressoras.reduce((s, e) => s + (uso[e.id]?.horas30 ?? 0), 0)
  const capacidade30 = (horasAno / 12) || 0
  const faturadoTotal = impressoras.reduce((s, e) => s + (uso[e.id]?.faturado ?? 0), 0)
  const funcionando = impressoras.filter(e => e.status === 'Funcionando').length
  const detalhe = detalheId ? impressoras.find(e => e.id === detalheId) ?? null : null

  function abrirNovo(tipo = 'impressora') { setForm({ ...formVazio, tipo }); setModalOpen(true) }
  function abrirEdicao(e: typeof equipamentos[number]) {
    setDetalheId(null)
    setForm({
      id: e.id, nome: e.nome, tipo: e.tipo, valor: String(e.valor).replace('.', ','), aquisicao: e.aquisicao?.slice(0, 10) ?? '',
      status: e.status, vida_util_anos: String(e.vidaUtilAnos), potencia_w: e.potenciaW ?? '',
      horas_iniciais: e.horasIniciais ? String(e.horasIniciais).replace('.', ',') : '', observacoes: e.observacoes
    })
    setModalOpen(true)
  }
  async function handleSalvar(ev: FormEvent) {
    ev.preventDefault()
    if (!form.nome.trim()) return
    setSalvando(true)
    try {
      const payload = {
        nome: form.nome, tipo: form.tipo, valor: numeroBR(form.valor), aquisicao: form.aquisicao || null, status: form.status,
        vida_util_anos: Number(form.vida_util_anos) || 3,
        potencia_w: form.potencia_w ? numeroBR(form.potencia_w) : null,
        horas_iniciais: form.tipo === 'impressora' ? numeroBR(form.horas_iniciais) : 0,
        observacoes: form.observacoes || null
      }
      if (form.id) await api.patch(`/api/equipamentos?id=${form.id}`, payload)
      else await api.post('/api/equipamentos', payload)
      setModalOpen(false); setForm(formVazio); reload()
    } catch (err) { alert('Não deu pra salvar.\n\nMotivo: ' + motivoErro(err)) } finally { setSalvando(false) }
  }
  async function excluir(id: string) {
    try { await api.del(`/api/equipamentos?id=${id}`); setConfirmandoId(null); setDetalheId(null); reload() }
    catch (err) { alert('Não deu pra excluir.\n\nMotivo: ' + motivoErro(err)) }
  }
  async function criarPlano(id: string) {
    try { await api.post('/api/agenda?recurso=plano', { equipamento_id: id }); reloadRotinas() }
    catch (err) { alert('Não deu pra criar o plano.\n\nMotivo: ' + motivoErro(err) + (/rotinas/.test(motivoErro(err)) ? '\n\nRoda a migração 029 no Neon.' : '')) }
  }
  async function agendarManutencao(ev: FormEvent) {
    ev.preventDefault()
    if (!modalManutencao || !formManutencao.data) return
    setSalvando(true)
    try {
      await api.post('/api/agenda', { data: formManutencao.data, horario: formManutencao.horario || null, titulo: `Manutenção — ${modalManutencao.nome}`, descricao: null, tipo: 'manutencao', equipamento_id: modalManutencao.id })
      setModalManutencao(null); setFormManutencao(formManutencaoVazio)
    } catch (err) { alert('Não deu pra agendar.\n\nMotivo: ' + motivoErro(err)) } finally { setSalvando(false) }
  }

  const btnIcone = 'w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-[var(--muted)]'
  const th = 'text-left text-[var(--muted-foreground)] font-semibold text-xs px-3 py-2.5 border-b border-[var(--border)] whitespace-nowrap'
  const td = 'px-3 py-2.5 border-b border-[var(--border)]'

  function Barra({ pct, cor }: { pct: number; cor: string }) {
    return <div className="h-1.5 rounded-full bg-[var(--border)] overflow-hidden mt-1"><div className="h-full rounded-full" style={{ width: `${Math.min(Math.max(pct, 0), 100)}%`, background: cor }} /></div>
  }

  return (
    <div>
      <div className="flex justify-between items-center mb-4 flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-semibold m-0">Maquinário</h1>
          <p className="text-[var(--muted-foreground)] text-sm mt-0.5">Quanto cada impressora trabalha, quanto já rendeu, manutenção e peças de reposição</p>
        </div>
        <Button variant="gradient" onClick={() => abrirNovo()}><Plus size={15} />Novo equipamento</Button>
      </div>

      {/* ---- resumo ---- */}
      <div className="flex gap-4 flex-wrap mb-5">
        {[
          { rot: 'Impressoras', v: `${funcionando} de ${impressoras.length}`, sub: 'funcionando', icone: Printer, cor: impressoras.length && funcionando < impressoras.length ? 'text-amber-600' : '' },
          { rot: 'Horas impressas (30 dias)', v: h(horas30), sub: capacidade30 > 0 ? `${Math.round((horas30 / (capacidade30 * Math.max(impressoras.length, 1))) * 100)}% da meta de ${Math.round(capacidade30)} h/mês por máquina` : '—', icone: Clock, cor: '' },
          { rot: 'Faturado pelas impressoras', v: formatMoney(faturadoTotal), sub: totalInvestido > 0 ? `${Math.round((faturadoTotal / totalInvestido) * 100)}% do que você investiu (${formatMoney(totalInvestido)})` : '—', icone: TrendingUp, cor: '' },
          { rot: 'Manutenções atrasadas', v: String(atrasadas.length), sub: atrasadas.length ? 'veja nos cartões abaixo' : 'tudo em dia', icone: AlertTriangle, cor: atrasadas.length ? 'text-red-600' : '' }
        ].map(k => {
          const I = k.icone
          return (
            <Card key={k.rot} className="flex-1 min-w-[210px] !py-3">
              <div className="text-xs font-semibold text-[var(--muted-foreground)] flex items-center gap-1.5 mb-1"><I size={13} />{k.rot}</div>
              <div className={`text-2xl font-extrabold ${k.cor}`}>{k.v}</div>
              <div className="text-[11.5px] text-[var(--muted-foreground)] mt-0.5">{k.sub}</div>
            </Card>
          )
        })}
      </div>

      {/* ---- impressoras ---- */}
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-[1.05rem] font-semibold m-0">Impressoras</h2>
        <span className="text-[11.5px] text-[var(--muted-foreground)]">Horas e faturamento vêm dos pedidos com a impressora escolhida</span>
      </div>
      {vazio || impressoras.length === 0 ? (
        <Card><div className="text-center py-6 text-sm text-[var(--muted-foreground)]">Nenhuma impressora cadastrada ainda.</div></Card>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {impressoras.map(e => {
            const u = uso[e.id]
            const dep = depreciacao(e, hoje)
            const vida = vidaEmHoras(e, u?.horasTotais ?? 0, horasAno)
            const rs = rotinasDe(e.id)
            const desgaste = desgastePorHora(e.valor, e.vidaUtilAnos, horasAno)
            const retornoPct = e.valor > 0 ? Math.round(((u?.faturado ?? 0) / e.valor) * 100) : null
            return (
              <Card key={e.id} className="!p-0 overflow-hidden">
                <div className="px-5 pt-4 pb-3 flex items-start gap-3">
                  <div className="w-11 h-11 rounded-xl bg-[var(--accent)] text-[var(--primary)] flex items-center justify-center flex-shrink-0"><Printer size={22} /></div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button onClick={() => setDetalheId(e.id)} className="text-[16px] font-bold hover:text-[var(--primary)]">{e.nome}</button>
                      <Badge color={corStatus[e.status] ?? 'gray'}>{e.status}</Badge>
                    </div>
                    <div className="text-[12px] text-[var(--muted-foreground)] mt-0.5 flex items-center gap-2 flex-wrap">
                      <span>{formatMoney(e.valor)}{e.aquisicao ? ` · comprada em ${formatarDataBR(e.aquisicao)}` : ''}</span>
                      {e.potenciaW && <span className="inline-flex items-center gap-0.5"><Zap size={11} />{e.potenciaW} W</span>}
                    </div>
                  </div>
                  {confirmandoId === e.id ? <InlineConfirm onCancel={() => setConfirmandoId(null)} onConfirm={() => excluir(e.id)} /> : (
                    <div className="flex">
                      <button onClick={() => abrirEdicao(e)} title="Editar" className={btnIcone}><Pencil size={13} /></button>
                      <button onClick={() => setConfirmandoId(e.id)} title="Excluir" className={`${btnIcone} hover:!bg-red-50 hover:text-red-600`}><Trash2 size={13} /></button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-4 gap-px bg-[var(--border)] border-y border-[var(--border)]">
                  {[
                    { rot: 'Horas totais', v: h(u?.horasTotais ?? 0), sub: e.horasIniciais ? `${h(e.horasIniciais)} antes do sistema` : `${u?.pedidos ?? 0} pedido(s)` },
                    { rot: 'Últimos 30 dias', v: h(u?.horas30 ?? 0), sub: formatMoney(u?.faturado30 ?? 0) },
                    { rot: 'Já faturou', v: formatMoney(u?.faturado ?? 0), sub: retornoPct !== null ? `${retornoPct}% do valor dela` : '—' },
                    { rot: 'Custa por hora', v: formatMoney(desgaste), sub: 'de desgaste' }
                  ].map(k => (
                    <div key={k.rot} className="bg-[var(--card)] px-3 py-2.5">
                      <div className="text-[10.5px] font-semibold text-[var(--muted-foreground)] uppercase tracking-wide">{k.rot}</div>
                      <div className="text-[16px] font-extrabold mt-0.5">{k.v}</div>
                      <div className="text-[10.5px] text-[var(--muted-foreground)] truncate">{k.sub}</div>
                    </div>
                  ))}
                </div>

                <div className="px-5 py-3 grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <div className="flex justify-between text-[11.5px]"><span className="text-[var(--muted-foreground)] flex items-center gap-1"><TrendingUp size={11} />Faturou vs. valor dela</span><b>{retornoPct !== null ? `${retornoPct}%` : '—'}</b></div>
                    <Barra pct={retornoPct ?? 0} cor={(retornoPct ?? 0) >= 100 ? '#10b981' : '#06b6d4'} />
                    <div className="text-[10.5px] text-[var(--muted-foreground)] mt-1">{(retornoPct ?? 0) >= 100 ? 'já faturou mais que o valor dela' : `faltam ${formatMoney(Math.max(e.valor - (u?.faturado ?? 0), 0))} em vendas`}</div>
                  </div>
                  <div>
                    <div className="flex justify-between text-[11.5px]"><span className="text-[var(--muted-foreground)] flex items-center gap-1"><TrendingDown size={11} />Depreciação</span><b>{dep.pct}%</b></div>
                    <Barra pct={dep.pct} cor="#f59e0b" />
                    <div className="text-[10.5px] text-[var(--muted-foreground)] mt-1">vale ~{formatMoney(dep.valorAtual)} · {formatMoney(dep.porMes)}/mês</div>
                  </div>
                  <div>
                    <div className="flex justify-between text-[11.5px]"><span className="text-[var(--muted-foreground)] flex items-center gap-1"><Gauge size={11} />Vida útil em horas</span><b>{vida.pct}%</b></div>
                    <Barra pct={vida.pct} cor={vida.pct >= 85 ? 'var(--destructive)' : '#8b5cf6'} />
                    <div className="text-[10.5px] text-[var(--muted-foreground)] mt-1">{h(u?.horasTotais ?? 0)} de ~{h(vida.total)}</div>
                  </div>
                </div>

                <div className="px-5 pb-4">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11.5px] font-bold text-[var(--muted-foreground)] flex items-center gap-1"><Wrench size={12} />MANUTENÇÃO {gastoManutencao(e.id) > 0 && <span className="font-normal normal-case">· gasto até hoje {formatMoney(gastoManutencao(e.id))}</span>}</span>
                    <button onClick={() => setModalManutencao({ id: e.id, nome: e.nome })} className="text-[11.5px] font-semibold text-[var(--primary)] flex items-center gap-1"><CalendarPlus size={12} />Agendar avulsa</button>
                  </div>
                  {rotinasErro ? (
                    <div className="text-[12px] text-[var(--muted-foreground)]">Rode a migração 029 pra ter o plano de manutenção.</div>
                  ) : rs.length === 0 ? (
                    <button onClick={() => criarPlano(e.id)} className="w-full text-[12.5px] font-semibold text-[var(--primary)] bg-[var(--accent)] rounded-lg py-2">Criar plano de manutenção padrão (limpeza, lubrificação, correias, bico)</button>
                  ) : (
                    <div className="flex flex-col gap-1">
                      {rs.slice(0, 4).map(r => {
                        const d = diasAte(r.proxima_data.slice(0, 10))
                        return (
                          <div key={r.id} className="flex items-center gap-2 text-[12.5px]">
                            <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${d < 0 ? 'bg-red-500' : d <= 3 ? 'bg-amber-500' : 'bg-emerald-500'}`} />
                            <span className="flex-1 truncate">{r.titulo}</span>
                            <span className="text-[11px] text-[var(--muted-foreground)] hidden md:inline">{descreverFrequencia(r.intervalo, r.unidade, r.dia_do_mes, r.proxima_data.slice(0, 10))}</span>
                            <Badge color={d < 0 ? 'red' : d <= 3 ? 'amber' : 'gray'}>{d < 0 ? `atrasada ${-d}d` : d === 0 ? 'hoje' : formatarDataBR(r.proxima_data).slice(0, 5)}</Badge>
                          </div>
                        )
                      })}
                    </div>
                  )}
                  <div className="flex items-center gap-3 mt-3 pt-3 border-t border-[var(--border)]">
                    <button onClick={() => setDetalheId(e.id)} className="text-[12px] font-semibold text-[var(--primary)] flex items-center gap-1"><History size={12} />Histórico</button>
                    <button onClick={() => navigate('/agenda')} className="text-[12px] font-semibold text-[var(--muted-foreground)] hover:text-[var(--primary)] flex items-center gap-1">Abrir na Agenda <ArrowRight size={12} /></button>
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      {/* ---- peças de reposição + ferramentas ---- */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-6">
        <Card className="p-0">
          <div className="px-4 pt-3.5 pb-2.5 flex items-center justify-between">
            <span className="text-[14px] font-bold flex items-center gap-1.5"><Package size={15} className="text-[var(--primary)]" />Peças de reposição</span>
            <button onClick={() => navigate('/estoque', { state: { aba: 'gerais' } })} className="text-xs font-semibold text-[var(--primary)] flex items-center gap-1 hover:underline">Gerenciar no Estoque <ArrowRight size={12} /></button>
          </div>
          {pecas.length === 0 && geraisApi.filter(g => g.categoria === 'reposicao').length === 0 ? (
            <div className="px-4 pb-4 text-[12.5px] text-[var(--muted-foreground)]">Cadastre bico, correia, PEI, termistor… em <b>Estoque → Uso geral</b> com o tipo <b>Peças de reposição</b>. Aparecem aqui e entram na lista de compras quando chegam no mínimo.</div>
          ) : null}
          {geraisApi.filter(g => g.categoria === 'reposicao').map(g => {
            const qtd = Number(g.quantidade) || 0
            const baixo = Number(g.minimo) > 0 && qtd <= Number(g.minimo)
            return (
              <div key={g.id} className="flex items-center gap-3 px-4 py-2.5 border-t border-[var(--border)]">
                <span className="flex-1 text-[13px] font-semibold truncate">{g.nome}{g.equipamento_nome && <span className="font-normal text-[var(--muted-foreground)]"> · {g.equipamento_nome}</span>}</span>
                <span className={`text-[13px] font-bold ${baixo ? 'text-red-600' : ''}`}>{String(qtd).replace('.', ',')} {g.unidade}</span>
                {baixo && <Badge color="red">repor</Badge>}
              </div>
            )
          })}
          {pecas.map(p => (
            <div key={p.id} className="flex items-center gap-3 px-4 py-2.5 border-t border-[var(--border)]">
              <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold bg-[var(--muted)] px-1.5 py-0.5 rounded"><Tag size={9} />{p.codigo}</span>
              <span className="flex-1 text-[13px] font-semibold truncate">{p.nome}</span>
              <span className={`text-[13px] font-bold ${pecaBaixa(p) ? 'text-red-600' : ''}`}>{saldoPeca(p)} {p.unidade}</span>
              {pecaBaixa(p) && <Badge color="red">repor</Badge>}
            </div>
          ))}
        </Card>
        <Card className="p-0">
          <div className="px-4 pt-3.5 pb-2.5 flex items-center justify-between">
            <span className="text-[14px] font-bold flex items-center gap-1.5"><Wrench size={15} className="text-[var(--primary)]" />Ferramentas</span>
            <button onClick={() => abrirNovo('ferramenta')} className="text-xs font-semibold text-[var(--primary)] flex items-center gap-1"><Plus size={12} />Adicionar</button>
          </div>
          {ferramentas.length === 0 ? (
            <div className="px-4 pb-4 text-[12.5px] text-[var(--muted-foreground)]">Nenhuma ferramenta cadastrada (espátula, alicate, estufa, lixadeira…).</div>
          ) : (
            <table className="w-full border-collapse text-[13px]">
              <thead><tr><th className={th}>Item</th><th className={`${th} text-right`}>Valor</th><th className={th}>Desde</th><th className={th}>Status</th><th className={th}></th></tr></thead>
              <tbody>
                {ferramentas.map(e => (
                  <tr key={e.id} className="[&:last-child>td]:border-b-0">
                    <td className={td}>{e.nome}</td>
                    <td className={`${td} text-right`}><Money value={e.valor} /></td>
                    <td className={td}>{e.aquisicao ? mesAno(e.aquisicao).split('-').reverse().join('/') : '—'}</td>
                    <td className={td}><Badge color={corStatus[e.status] ?? 'gray'}>{e.status}</Badge></td>
                    <td className={td}>
                      {confirmandoId === e.id ? <InlineConfirm onCancel={() => setConfirmandoId(null)} onConfirm={() => excluir(e.id)} /> : (
                        <div className="flex gap-1 justify-end">
                          <button onClick={() => abrirEdicao(e)} className={btnIcone}><Pencil size={13} /></button>
                          <button onClick={() => setConfirmandoId(e.id)} className={`${btnIcone} hover:!bg-red-50 hover:text-red-600`}><Trash2 size={13} /></button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
      <div className="text-[12px] text-[var(--muted-foreground)] mt-4 flex items-center gap-1.5"><Banknote size={13} />Investido em equipamentos: <b className="text-[var(--foreground)]">{formatMoney(totalInvestido)}</b> · valor hoje (depreciado): <b className="text-[var(--foreground)]">{formatMoney(valorAtual)}</b> — o mesmo que entra no Balanço.</div>

      {/* ---- detalhe / histórico ---- */}
      <Modal open={!!detalhe} onClose={() => setDetalheId(null)} title={detalhe ? `${detalhe.nome} — histórico` : ''} largura="lg"
        footer={detalhe && <><Button variant="ghost" onClick={() => abrirEdicao(detalhe)}><Pencil size={14} />Editar</Button><Button variant="primary" onClick={() => setDetalheId(null)}>Fechar</Button></>}>
        {detalhe && (
          <div className="flex flex-col gap-4">
            {detalhe.observacoes && <div className="text-[13px] bg-[var(--muted)] rounded-lg px-3 py-2">{detalhe.observacoes}</div>}
            <div>
              <div className="text-xs font-bold text-[var(--muted-foreground)] mb-2 flex items-center gap-1.5"><Printer size={13} />ÚLTIMOS PEDIDOS IMPRESSOS NELA</div>
              {(uso[detalhe.id]?.ultimosPedidos ?? []).length === 0 ? (
                <div className="text-[13px] text-[var(--muted-foreground)] bg-[var(--muted)] rounded-lg px-3 py-3">Nenhum pedido com essa impressora ainda. Escolha a impressora no pedido (campo "Impressora") pra começar a contar.</div>
              ) : (
                <div className="border border-[var(--border)] rounded-lg overflow-hidden">
                  {uso[detalhe.id].ultimosPedidos.map(p => (
                    <button key={p.id} onClick={() => navigate('/pedidos', { state: { abrirPedido: p.id } })} className="w-full flex items-center gap-3 text-left px-3 py-2 border-b border-[var(--border)] last:border-b-0 hover:bg-[var(--muted)] text-[13px]">
                      <span className="text-[11px] font-bold text-[var(--muted-foreground)] w-10">#{p.numero}</span>
                      <span className="flex-1 truncate">{p.peca}</span>
                      <span className="text-[var(--muted-foreground)]">{p.criado_em ? formatarDataBR(p.criado_em) : ''}</span>
                      <span className="w-14 text-right">{Number(p.horas_impressao) > 0 ? h(Number(p.horas_impressao)) : <span className="text-[var(--muted-foreground)]">~cat.</span>}</span>
                      <span className="w-24 text-right font-semibold">{formatMoney(Number(p.valor))}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div>
              <div className="text-xs font-bold text-[var(--muted-foreground)] mb-2 flex items-center gap-1.5"><Wrench size={13} />MANUTENÇÕES FEITAS</div>
              {rotinasDe(detalhe.id).flatMap(r => r.historico.map(x => ({ ...x, titulo: r.titulo }))).length === 0 ? (
                <div className="text-[13px] text-[var(--muted-foreground)] bg-[var(--muted)] rounded-lg px-3 py-3">Nenhuma registrada. Marque "Feito" nas rotinas da Agenda — fica guardado aqui, com o gasto.</div>
              ) : (
                <div className="border border-[var(--border)] rounded-lg overflow-hidden">
                  {rotinasDe(detalhe.id).flatMap(r => r.historico.map(x => ({ ...x, titulo: r.titulo }))).sort((a, b) => b.data.localeCompare(a.data)).slice(0, 10).map(x => (
                    <div key={x.id} className="flex items-center gap-3 px-3 py-2 border-b border-[var(--border)] last:border-b-0 text-[13px]">
                      <CheckCircle2 size={13} className="text-emerald-600 flex-shrink-0" />
                      <span className="w-20 text-[var(--muted-foreground)]">{formatarDataBR(x.data)}</span>
                      <span className="flex-1 truncate">{x.titulo}{x.observacao ? <span className="text-[var(--muted-foreground)]"> — {x.observacao}</span> : ''}</span>
                      <span className="font-semibold">{x.custo && Number(x.custo) > 0 ? formatMoney(Number(x.custo)) : ''}</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="text-[11.5px] text-[var(--muted-foreground)] mt-1.5 flex items-center gap-1"><Repeat size={11} />Rotinas: {rotinasDe(detalhe.id).map(r => r.titulo).join(' · ') || '—'}</div>
            </div>
          </div>
        )}
      </Modal>

      {/* ---- novo / editar ---- */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={form.id ? 'Editar equipamento' : 'Novo equipamento'}
        footer={<><Button variant="ghost" onClick={() => setModalOpen(false)}>Cancelar</Button><Button variant="gradient" disabled={salvando} onClick={handleSalvar}><Plus size={15} />{salvando ? 'Salvando...' : 'Salvar'}</Button></>}>
        <Label>Nome</Label>
        <Input placeholder="Ex: Bambu Lab A1 ou Espátula" value={form.nome} onChange={e => setForm(f => ({ ...f, nome: e.target.value }))} />
        <div className="grid grid-cols-2 gap-x-4">
          <div>
            <Label>Tipo</Label>
            <Select value={form.tipo} onChange={e => setForm(f => ({ ...f, tipo: e.target.value }))}>
              <option value="impressora">Impressora</option>
              <option value="ferramenta">Ferramenta</option>
            </Select>
          </div>
          <div>
            <Label>Status</Label>
            <Select value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value }))}>
              {[...new Set([...STATUS_EQUIP, form.status])].map(s => <option key={s} value={s}>{s}</option>)}
            </Select>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-x-3">
          <div><Label>Valor (R$)</Label><Input placeholder="0,00" value={form.valor} onChange={e => setForm(f => ({ ...f, valor: e.target.value }))} /></div>
          <div><Label>Comprada em</Label><Input type="date" value={form.aquisicao} onChange={e => setForm(f => ({ ...f, aquisicao: e.target.value }))} /></div>
          <div><Label>Vida útil (anos)</Label><Input placeholder="3" value={form.vida_util_anos} onChange={e => setForm(f => ({ ...f, vida_util_anos: e.target.value }))} /></div>
        </div>
        {form.tipo === 'impressora' && (
          <>
            <div className="grid grid-cols-2 gap-x-4">
              <div><Label>Potência média imprimindo (W)</Label><Input placeholder="120" value={form.potencia_w} onChange={e => setForm(f => ({ ...f, potencia_w: e.target.value }))} /></div>
              <div><Label>Horas já impressas antes do sistema</Label><Input placeholder="0" value={form.horas_iniciais} onChange={e => setForm(f => ({ ...f, horas_iniciais: e.target.value }))} /></div>
            </div>
            <div className="text-[11px] text-[var(--muted-foreground)] -mt-2 mb-3">Potência: mede com medidor de tomada numa impressão de verdade. Horas: a Bambu mostra em Dispositivo → Horas de impressão.</div>
          </>
        )}
        <Label>Observações</Label>
        <Input placeholder="Ex: Comprada usada, bico 0.4 hardened..." value={form.observacoes} onChange={e => setForm(f => ({ ...f, observacoes: e.target.value }))} />
      </Modal>

      <Modal open={!!modalManutencao} onClose={() => setModalManutencao(null)} title={`Agendar manutenção — ${modalManutencao?.nome ?? ''}`}
        footer={<><Button variant="ghost" onClick={() => setModalManutencao(null)}>Cancelar</Button><Button variant="gradient" disabled={salvando} onClick={agendarManutencao}><CalendarPlus size={15} />{salvando ? 'Agendando...' : 'Agendar'}</Button></>}>
        <div className="grid grid-cols-2 gap-x-4">
          <div><Label>Data</Label><Input type="date" value={formManutencao.data} onChange={e => setFormManutencao(f => ({ ...f, data: e.target.value }))} /></div>
          <div><Label>Horário (opcional)</Label><Input type="time" value={formManutencao.horario} onChange={e => setFormManutencao(f => ({ ...f, horario: e.target.value }))} /></div>
        </div>
        <div className="text-xs text-[var(--muted-foreground)]">Pra manutenção que se repete (limpeza, lubrificação…), use as rotinas — elas aparecem no cartão da impressora e na Agenda.</div>
      </Modal>
    </div>
  )
}
