import { useMemo, useState, FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Plus, Pencil, Trash2, Mail, MapPin, FileText, Phone, Search, Users, MessageCircle, Wallet, UserX, UserPlus,
  ShoppingBag, ArrowRight, Package, ExternalLink, Repeat, TrendingUp
} from 'lucide-react'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Modal } from '@/components/ui/Modal'
import { InlineConfirm } from '@/components/ui/InlineConfirm'
import { Label, Input } from '@/components/ui/Input'
import { Money, formatMoney } from '@/components/ui/Money'
import { EstadoVazio } from '@/components/ui/EstadoVazio'
import { useApi } from '@/lib/useApi'
import { api } from '@/lib/api'
import { formatarDataBR } from '@/lib/date'
import { carregarPreferencias, nomeEmpresa, prazo } from '@/lib/settings'
import { hojeLocal } from '@/lib/financeiro'
import {
  PedidoBase, resumoCliente, saldoPedido, linkWhatsApp, mensagemCobranca, diasDesde, textoHaDias, itensDe
} from '@/lib/pedidos'

interface PedidoApiRow extends PedidoBase { numero: number; cliente_nome: string }
interface OrcamentoApiRow {
  id: string; cliente_id: string | null; itens: { nome: string }[]; valor_total: string; convertido: boolean; criado_em: string
}
interface ClienteApiRow {
  id: string; nome: string; contato: string | null; email: string | null; endereco: string | null
  observacoes: string | null; criado_em?: string
}

const statusBadge: Record<string, { color: 'cyan' | 'amber' | 'green' | 'gray'; label: string }> = {
  producao: { color: 'cyan', label: 'Em produção' },
  orcamento: { color: 'amber', label: 'Pedido realizado' },
  pronto: { color: 'green', label: 'Pronto' },
  entregue: { color: 'gray', label: 'Entregue' }
}

/** Cliente cadastrado há até isso = "novo". ("Sumido" vem de Configurações → Prazos e avisos.) */
const DIAS_NOVO = 30

type FiltroClientes = 'todos' | 'devendo' | 'sumidos' | 'novos'
type Ordem = 'recentes' | 'nome' | 'comprado' | 'devendo'

function iniciais(nome: string) {
  return nome.split(' ').filter(Boolean).map(p => p[0]).slice(0, 2).join('').toUpperCase()
}

const formVazio = { id: '', nome: '', contato: '', email: '', endereco: '', observacoes: '' }

export function Clientes() {
  const navigate = useNavigate()
  const hoje = hojeLocal()
  const DIAS_SUMIDO = prazo('clienteSumido')
  const { data, loading, error, reload } = useApi<ClienteApiRow[]>('/api/clientes', [])
  const { data: pedidosApi } = useApi<PedidoApiRow[]>('/api/pedidos', [])
  const { data: orcamentosApi } = useApi<OrcamentoApiRow[]>('/api/orcamentos', [])

  const [modalOpen, setModalOpen] = useState(false)
  const [fichaId, setFichaId] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [confirmandoId, setConfirmandoId] = useState<string | null>(null)
  const [form, setForm] = useState(formVazio)
  const [busca, setBusca] = useState('')
  const [filtro, setFiltro] = useState<FiltroClientes>('todos')
  const [ordem, setOrdem] = useState<Ordem>('recentes')

  const vazio = !loading && !error && data.length === 0

  // Cada cliente com o resumo calculado dos pedidos dele (mesma conta do Financeiro/Dashboard).
  const clientes = useMemo(() => data.map(c => {
    const pedidos = pedidosApi.filter(p => p.cliente_id === c.id)
    const r = resumoCliente(pedidos, hoje)
    const diasCadastro = c.criado_em ? diasDesde(c.criado_em, hoje) : null
    return {
      ...c, r, pedidosLista: pedidos,
      orcamentos: orcamentosApi.filter(o => o.cliente_id === c.id),
      sumido: r.diasSemComprar !== null && r.diasSemComprar > DIAS_SUMIDO,
      novo: diasCadastro !== null && diasCadastro <= DIAS_NOVO
    }
  }), [data, pedidosApi, orcamentosApi, hoje])

  const passa: Record<FiltroClientes, (c: (typeof clientes)[number]) => boolean> = {
    todos: () => true,
    devendo: c => c.r.emAberto > 0.005,
    sumidos: c => c.sumido,
    novos: c => c.novo
  }
  const termo = busca.trim().toLowerCase()
  const clientesBusca = termo
    ? clientes.filter(c =>
        c.nome.toLowerCase().includes(termo) ||
        (c.contato ?? '').toLowerCase().includes(termo) ||
        (c.email ?? '').toLowerCase().includes(termo) ||
        c.r.produtos.some(p => p.nome.toLowerCase().includes(termo)))
    : clientes
  const clientesFiltrados = clientesBusca.filter(passa[filtro]).sort((a, b) => {
    if (ordem === 'nome') return a.nome.localeCompare(b.nome)
    if (ordem === 'comprado') return b.r.comprado - a.r.comprado
    if (ordem === 'devendo') return b.r.emAberto - a.r.emAberto
    return (b.r.ultimo ?? b.criado_em ?? '').localeCompare(a.r.ultimo ?? a.criado_em ?? '')
  })

  const totalDevendo = clientes.reduce((s, c) => s + c.r.emAberto, 0)
  const ativos = clientes.filter(c => c.r.diasSemComprar !== null && c.r.diasSemComprar <= DIAS_SUMIDO).length
  const ficha = fichaId ? clientes.find(c => c.id === fichaId) ?? null : null

  // ---- ações
  function abrirNovo() { setForm(formVazio); setModalOpen(true) }
  function abrirEdicao(c: ClienteApiRow) {
    setForm({ id: c.id, nome: c.nome, contato: c.contato ?? '', email: c.email ?? '', endereco: c.endereco ?? '', observacoes: c.observacoes ?? '' })
    setModalOpen(true)
  }
  async function handleSalvar(e?: FormEvent) {
    e?.preventDefault()
    if (!form.nome.trim()) return
    setSalvando(true)
    try {
      const payload = { nome: form.nome, contato: form.contato || null, email: form.email || null, endereco: form.endereco || null, observacoes: form.observacoes || null }
      if (form.id) await api.patch(`/api/clientes?id=${form.id}`, payload)
      else await api.post('/api/clientes', payload)
      setModalOpen(false); setForm(formVazio); reload()
    } catch (err) {
      console.error('[Salvar] erro:', err)
      alert('Não deu pra salvar — confere se o banco (Neon) está conectado.')
    } finally { setSalvando(false) }
  }
  async function excluir(id: string) {
    try { await api.del(`/api/clientes?id=${id}`); setConfirmandoId(null); setFichaId(null); reload() }
    catch (err) {
      console.error('[Excluir] erro:', err)
      alert('Não deu pra excluir — se esse cliente já tem pedido vinculado, não dá pra remover.')
    }
  }
  function cobrar(c: (typeof clientes)[number]) {
    const pedidos = c.pedidosLista.filter(p => saldoPedido(p) > 0.005).map(p => ({ id: p.id, numero: p.numero, peca: p.peca, falta: saldoPedido(p), status: p.status }))
    window.open(linkWhatsApp(c.contato, mensagemCobranca({ nome: c.nome, total: c.r.emAberto, pedidos }, carregarPreferencias().empresa)), '_blank')
  }
  function conversar(c: ClienteApiRow) {
    window.open(linkWhatsApp(c.contato, `Oi, ${c.nome.trim().split(/\s+/)[0]}! Tudo bem? Aqui é da ${nomeEmpresa()}.`), '_blank')
  }
  const abrirPedido = (id: string) => navigate('/pedidos', { state: { abrirPedido: id } })
  const novoPedido = (clienteId: string) => navigate('/pedidos', { state: { abrirModal: true, clienteId } })

  const th = 'text-left text-[var(--muted-foreground)] font-semibold text-xs px-3 py-2.5 border-b border-[var(--border)] whitespace-nowrap'
  const td = 'px-3 py-2.5 border-b border-[var(--border)]'

  return (
    <div>
      <div className="flex justify-between items-center mb-4 flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-semibold m-0">Clientes</h1>
          <p className="text-[var(--muted-foreground)] text-sm mt-0.5">Quem compra, o que compra e quem está devendo</p>
        </div>
        <Button variant="gradient" onClick={abrirNovo}><Plus size={15} />Novo cliente</Button>
      </div>

      {/* ---- resumo ---- */}
      <div className="flex gap-4 flex-wrap mb-5">
        {[
          { f: 'todos' as FiltroClientes, rot: 'Clientes', valor: String(clientes.length), sub: `${ativos} compraram nos últimos ${DIAS_SUMIDO} dias`, icone: Users, cor: '' },
          { f: 'devendo' as FiltroClientes, rot: 'Devendo', valor: formatMoney(totalDevendo), sub: `${clientes.filter(passa.devendo).length} cliente(s)`, icone: Wallet, cor: totalDevendo > 0 ? 'text-amber-600 dark:text-amber-400' : '' },
          { f: 'sumidos' as FiltroClientes, rot: 'Sumidos', valor: String(clientes.filter(passa.sumidos).length), sub: `sem comprar há +${DIAS_SUMIDO} dias`, icone: UserX, cor: '' },
          { f: 'novos' as FiltroClientes, rot: 'Novos', valor: String(clientes.filter(passa.novos).length), sub: `cadastrados nos últimos ${DIAS_NOVO} dias`, icone: UserPlus, cor: '' }
        ].map(k => {
          const I = k.icone
          return (
            <Card key={k.rot} onClick={() => setFiltro(k.f)} className={`flex-1 min-w-[190px] !py-3 cursor-pointer hover:border-[var(--primary)] ${filtro === k.f ? '!border-[var(--primary)] ring-1 ring-[var(--primary)]' : ''}`}>
              <div className="text-xs font-semibold text-[var(--muted-foreground)] flex items-center gap-1.5 mb-1"><I size={13} />{k.rot}</div>
              <div className={`text-2xl font-extrabold ${k.cor}`}>{k.valor}</div>
              <div className="text-[11.5px] text-[var(--muted-foreground)] mt-0.5">{k.sub}</div>
            </Card>
          )
        })}
      </div>

      {/* ---- busca, filtro e ordem ---- */}
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <div className="relative w-[320px] max-w-full">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]" />
          <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar por nome, telefone ou produto..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--muted)] text-sm" />
        </div>
        <div className="flex items-center gap-1 bg-[var(--muted)] rounded-lg p-1">
          {([['todos', 'Todos'], ['devendo', 'Devendo'], ['sumidos', 'Sumidos'], ['novos', 'Novos']] as [FiltroClientes, string][]).map(([f, rot]) => (
            <button key={f} onClick={() => setFiltro(f)} className={`px-3 py-1.5 rounded-md text-xs font-semibold ${filtro === f ? 'bg-[var(--primary)] text-[var(--primary-foreground)]' : 'text-[var(--muted-foreground)]'}`}>
              {rot} <span className="opacity-70">{clientesBusca.filter(passa[f]).length}</span>
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
          Ordenar
          <select value={ordem} onChange={e => setOrdem(e.target.value as Ordem)} className="px-2 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] text-[13px] text-[var(--foreground)]">
            <option value="recentes">Compra mais recente</option>
            <option value="comprado">Quem mais comprou</option>
            <option value="devendo">Quem mais deve</option>
            <option value="nome">Nome (A–Z)</option>
          </select>
        </div>
      </div>

      <Card className="p-0 overflow-x-auto">
        {vazio ? (
          <EstadoVazio icone={Users} titulo="Nenhum cliente cadastrado" descricao="Cadastre seus clientes pra vincular em pedidos e orçamentos." acaoTexto="Cadastrar primeiro cliente" onAcao={abrirNovo} />
        ) : clientesFiltrados.length === 0 ? (
          <div className="text-center py-10 text-sm text-[var(--muted-foreground)]">Nenhum cliente nesse filtro{busca ? ` com "${busca}"` : ''}.</div>
        ) : (
          <table className="w-full border-collapse text-[13.5px]">
            <thead>
              <tr>
                <th className={th}>Cliente</th>
                <th className={th}>Contato</th>
                <th className={th}>Comprou</th>
                <th className={`${th} text-right`}>Total comprado</th>
                <th className={`${th} text-right`}>Em aberto</th>
                <th className={th}>Último pedido</th>
                <th className={th}></th>
              </tr>
            </thead>
            <tbody>
              {clientesFiltrados.map(c => (
                <tr key={c.id} onClick={() => setFichaId(c.id)} className="cursor-pointer hover:bg-[var(--muted)] [&:last-child>td]:border-b-0">
                  <td className={td}>
                    <div className="flex items-center gap-2.5">
                      <div className="w-[32px] h-[32px] rounded-full bg-gradient-to-br from-cyan-500 to-violet-600 text-white flex items-center justify-center text-xs font-extrabold flex-shrink-0">{iniciais(c.nome)}</div>
                      <div className="min-w-0">
                        <div className="font-semibold flex items-center gap-1.5">
                          {c.nome}
                          {c.novo && <Badge color="cyan">novo</Badge>}
                          {c.sumido && <Badge color="gray">sumido</Badge>}
                        </div>
                        <div className="text-[11.5px] text-[var(--muted-foreground)] truncate max-w-[260px]">
                          {c.r.produtos.length ? c.r.produtos.slice(0, 3).map(p => p.nome).join(' · ') : (c.email || 'ainda não comprou')}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className={td} onClick={e => e.stopPropagation()}>
                    {c.contato ? (
                      <button onClick={() => conversar(c)} title="Abrir no WhatsApp" className="flex items-center gap-1.5 text-[13px] hover:text-emerald-600 whitespace-nowrap">
                        <MessageCircle size={13} className="text-emerald-600" />{c.contato}
                      </button>
                    ) : <span className="text-[var(--muted-foreground)]">—</span>}
                  </td>
                  <td className={`${td} whitespace-nowrap`}>{c.r.pedidos} pedido{c.r.pedidos === 1 ? '' : 's'}</td>
                  <td className={`${td} text-right font-semibold whitespace-nowrap`}><Money value={c.r.comprado} /></td>
                  <td className={`${td} text-right whitespace-nowrap`}>
                    {c.r.emAberto > 0.005 ? <span className="font-bold text-amber-600 dark:text-amber-400">{formatMoney(c.r.emAberto)}</span> : <span className="text-[var(--muted-foreground)]">—</span>}
                  </td>
                  <td className={`${td} whitespace-nowrap`}>
                    {c.r.ultimo ? (
                      <><div>{formatarDataBR(c.r.ultimo)}</div><div className={`text-[11.5px] ${c.sumido ? 'text-red-600' : 'text-[var(--muted-foreground)]'}`}>{textoHaDias(c.r.diasSemComprar ?? 0)}</div></>
                    ) : <span className="text-[var(--muted-foreground)]">—</span>}
                  </td>
                  <td className={td} onClick={e => e.stopPropagation()}>
                    {confirmandoId === c.id ? (
                      <InlineConfirm onCancel={() => setConfirmandoId(null)} onConfirm={() => excluir(c.id)} />
                    ) : (
                      <div className="flex gap-1 justify-end items-center">
                        {c.r.emAberto > 0.005 && (
                          <button onClick={() => cobrar(c)} title="Cobrar no WhatsApp" className="text-xs font-semibold px-2 h-7 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900 flex items-center gap-1 mr-1">
                            <MessageCircle size={12} />Cobrar
                          </button>
                        )}
                        <button onClick={() => abrirEdicao(c)} title="Editar" className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-[var(--muted)]"><Pencil size={13} /></button>
                        <button onClick={() => setConfirmandoId(c.id)} title="Excluir" className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-red-50 hover:text-red-600"><Trash2 size={13} /></button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {/* ---- FICHA DO CLIENTE ---- */}
      <Modal open={!!ficha} onClose={() => setFichaId(null)} title={ficha?.nome ?? ''} largura="xl"
        footer={ficha && (
          <div className="flex items-center gap-2 w-full flex-wrap">
            <Button variant="ghost" onClick={() => { const c = ficha; setFichaId(null); abrirEdicao(c) }}><Pencil size={14} />Editar dados</Button>
            <div className="ml-auto flex gap-2">
              {ficha.r.emAberto > 0.005 && <Button variant="ghost" onClick={() => cobrar(ficha)}><MessageCircle size={14} />Cobrar {formatMoney(ficha.r.emAberto)}</Button>}
              <Button variant="gradient" onClick={() => novoPedido(ficha.id)}><Plus size={15} />Novo pedido pra {ficha.nome.split(' ')[0]}</Button>
            </div>
          </div>
        )}>
        {ficha && (
          <div>
            {/* contato */}
            <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-[13px] mb-4 -mt-1">
              {ficha.contato && (
                <button onClick={() => conversar(ficha)} className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-semibold hover:underline">
                  <Phone size={13} />{ficha.contato}<ExternalLink size={11} />
                </button>
              )}
              {ficha.email && <a href={`mailto:${ficha.email}`} className="flex items-center gap-1.5 hover:underline"><Mail size={13} className="text-[var(--muted-foreground)]" />{ficha.email}</a>}
              {ficha.endereco && (
                <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ficha.endereco)}`} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 hover:underline">
                  <MapPin size={13} className="text-[var(--muted-foreground)]" />{ficha.endereco}
                </a>
              )}
              {ficha.criado_em && <span className="text-[var(--muted-foreground)]">cliente desde {formatarDataBR(ficha.criado_em)}</span>}
            </div>
            {ficha.observacoes && (
              <div className="flex items-start gap-2 text-[13px] bg-[var(--muted)] rounded-lg px-3 py-2 mb-4"><FileText size={13} className="text-[var(--muted-foreground)] mt-0.5" />{ficha.observacoes}</div>
            )}

            {/* números */}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-5">
              {[
                { rot: 'Total comprado', v: formatMoney(ficha.r.comprado), cor: '' },
                { rot: 'Já pagou', v: formatMoney(ficha.r.pago), cor: 'text-emerald-600 dark:text-emerald-400' },
                { rot: 'Em aberto', v: formatMoney(ficha.r.emAberto), cor: ficha.r.emAberto > 0.005 ? 'text-amber-600 dark:text-amber-400' : '' },
                { rot: 'Ticket médio', v: formatMoney(ficha.r.ticketMedio), cor: '' },
                { rot: 'Último pedido', v: ficha.r.ultimo ? textoHaDias(ficha.r.diasSemComprar ?? 0) : '—', cor: ficha.sumido ? 'text-red-600' : '' }
              ].map(k => (
                <div key={k.rot} className="bg-[var(--muted)] rounded-lg p-3">
                  <div className="text-[11px] font-semibold text-[var(--muted-foreground)]">{k.rot}</div>
                  <div className={`text-[17px] font-extrabold mt-0.5 ${k.cor}`}>{k.v}</div>
                </div>
              ))}
            </div>

            {/* produtos que já comprou */}
            <div className="text-xs font-bold text-[var(--muted-foreground)] mb-2 flex items-center gap-1.5"><ShoppingBag size={13} />PRODUTOS QUE JÁ COMPROU</div>
            {ficha.r.produtos.length === 0 ? (
              <div className="text-sm text-[var(--muted-foreground)] py-3 text-center bg-[var(--muted)] rounded-lg mb-5">Ainda não comprou nada.</div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mb-5">
                {ficha.r.produtos.map(p => (
                  <button key={p.nome} onClick={() => abrirPedido(p.ultimoPedidoId)} title="Abrir o último pedido com esse produto"
                    className="group flex items-center gap-3 text-left bg-[var(--card)] border border-[var(--border)] rounded-lg px-3 py-2 hover:border-[var(--primary)]">
                    <div className="w-8 h-8 rounded-lg bg-[var(--accent)] text-[var(--primary)] flex items-center justify-center flex-shrink-0"><Package size={15} /></div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[13.5px] font-semibold truncate text-[var(--primary)] group-hover:underline">{p.nome}</div>
                      <div className="text-[11.5px] text-[var(--muted-foreground)]">
                        {p.quantidade} un. · {p.vezes === 1 ? '1 pedido' : `${p.vezes} pedidos`}{p.ultimaData ? ` · último ${formatarDataBR(p.ultimaData)}` : ''}
                      </div>
                    </div>
                    {p.vezes > 1 && <Badge color="green"><Repeat size={10} className="inline mr-0.5" />recompra</Badge>}
                    <ArrowRight size={14} className="text-[var(--muted-foreground)] group-hover:text-[var(--primary)]" />
                  </button>
                ))}
              </div>
            )}

            {/* pedidos */}
            <div className="text-xs font-bold text-[var(--muted-foreground)] mb-2 flex items-center gap-1.5"><TrendingUp size={13} />PEDIDOS ({ficha.pedidosLista.length})</div>
            {ficha.pedidosLista.length === 0 ? (
              <div className="text-sm text-[var(--muted-foreground)] py-3 text-center bg-[var(--muted)] rounded-lg mb-5">Nenhum pedido ainda.</div>
            ) : (
              <div className="border border-[var(--border)] rounded-lg overflow-hidden mb-5">
                {ficha.pedidosLista.map(p => {
                  const falta = saldoPedido(p)
                  const itens = itensDe(p)
                  return (
                    <button key={p.id} onClick={() => abrirPedido(p.id)} className="group w-full flex items-center gap-3 text-left px-3 py-2.5 border-b border-[var(--border)] last:border-b-0 hover:bg-[var(--muted)]">
                      <span className="text-[11px] font-bold text-[var(--muted-foreground)] w-10">#{p.numero}</span>
                      <div className="flex-1 min-w-0">
                        <div className="text-[13.5px] font-semibold truncate text-[var(--primary)] group-hover:underline">{p.peca}</div>
                        <div className="text-[11.5px] text-[var(--muted-foreground)]">
                          {p.criado_em ? formatarDataBR(p.criado_em) : '—'}{itens.length > 1 ? ` · ${itens.length} itens` : ''}{p.prazo ? ` · prazo ${formatarDataBR(p.prazo)}` : ''}
                        </div>
                      </div>
                      <Badge color={statusBadge[p.status]?.color ?? 'gray'}>{statusBadge[p.status]?.label ?? p.status}</Badge>
                      <div className="text-right w-28">
                        <div className="text-[13.5px] font-semibold">{formatMoney(Number(p.valor))}</div>
                        {falta > 0.005 ? <div className="text-[11px] font-bold text-amber-600 dark:text-amber-400">falta {formatMoney(falta)}</div>
                          : p.status !== 'orcamento' ? <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">pago</div> : null}
                      </div>
                    </button>
                  )
                })}
              </div>
            )}

            {/* orçamentos */}
            {ficha.orcamentos.length > 0 && (
              <>
                <div className="text-xs font-bold text-[var(--muted-foreground)] mb-2 flex items-center gap-1.5"><FileText size={13} />ORÇAMENTOS SALVOS ({ficha.orcamentos.length})</div>
                <div className="border border-[var(--border)] rounded-lg overflow-hidden">
                  {ficha.orcamentos.map(o => (
                    <button key={o.id} onClick={() => navigate('/orcamento')} className="group w-full flex items-center gap-3 text-left px-3 py-2.5 border-b border-[var(--border)] last:border-b-0 hover:bg-[var(--muted)]">
                      <div className="flex-1 min-w-0">
                        <div className="text-[13.5px] font-semibold truncate group-hover:underline">{o.itens.map(it => it.nome).join(', ') || 'Orçamento'}</div>
                        <div className="text-[11.5px] text-[var(--muted-foreground)]">{formatarDataBR(o.criado_em)}</div>
                      </div>
                      <Badge color={o.convertido ? 'green' : 'amber'}>{o.convertido ? 'Virou pedido' : 'Em aberto'}</Badge>
                      <span className="text-[13.5px] font-semibold w-24 text-right">{formatMoney(Number(o.valor_total))}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </Modal>

      {/* ---- NOVO / EDITAR ---- */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={form.id ? 'Editar cliente' : 'Novo cliente'}
        footer={<>
          <Button variant="ghost" onClick={() => setModalOpen(false)}>Cancelar</Button>
          <Button variant="gradient" disabled={salvando || !form.nome.trim()} onClick={() => handleSalvar()}><Plus size={15} />{salvando ? 'Salvando...' : 'Salvar'}</Button>
        </>}>
        <Label>Nome</Label>
        <Input placeholder="Nome do cliente" value={form.nome} onChange={e => setForm(f => ({ ...f, nome: e.target.value }))} />
        <div className="grid grid-cols-2 gap-x-4">
          <div><Label>Telefone / WhatsApp</Label><Input placeholder="(16) 99999-9999" value={form.contato} onChange={e => setForm(f => ({ ...f, contato: e.target.value }))} /></div>
          <div><Label>Email</Label><Input placeholder="cliente@email.com" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} /></div>
        </div>
        <Label>Endereço</Label>
        <Input placeholder="Rua, número, bairro, cidade" value={form.endereco} onChange={e => setForm(f => ({ ...f, endereco: e.target.value }))} />
        <Label>Observações</Label>
        <Input placeholder="Preferências, histórico, o que for útil lembrar" value={form.observacoes} onChange={e => setForm(f => ({ ...f, observacoes: e.target.value }))} />
      </Modal>
    </div>
  )
}
