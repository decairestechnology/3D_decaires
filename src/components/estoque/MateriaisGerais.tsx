// Materiais de uso geral: o que você usa pra trabalhar mas NÃO vai dentro da peça
// (álcool isopropílico, cola de mesa, bico, PTFE, lixa, sílica, caixa de envio...).
// Não entram no custo da peça: viram despesa quando você compra.
// Abaixo do mínimo, entram na Lista de compras do Estoque.
import { useEffect, useMemo, useState } from 'react'
import { Plus, Pencil, Trash2, AlertTriangle, PackagePlus, MinusCircle, CheckCircle2, Sparkles, Wrench, Hammer, Archive, Truck, Package, Printer, Boxes } from 'lucide-react'
import { EstadoVazio } from '@/components/ui/EstadoVazio'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Modal } from '@/components/ui/Modal'
import { InlineConfirm } from '@/components/ui/InlineConfirm'
import { Label, Input, Select } from '@/components/ui/Input'
import { formatMoney } from '@/components/ui/Money'
import { useApi } from '@/lib/useApi'
import { api } from '@/lib/api'
import { hojeLocal, motivoErro } from '@/lib/financeiro'

export interface GeralApiRow {
  id: string; nome: string; categoria: string; unidade: string; quantidade: string; minimo: string
  custo_unitario: string; equipamento_id: string | null; equipamento_nome: string | null; observacoes: string | null
}
interface EquipApiRow { id: string; nome: string; tipo: string }

export const CATEGORIAS_GERAIS: { id: string; nome: string; exemplo: string; icone: typeof Package }[] = [
  { id: 'limpeza', nome: 'Limpeza e mesa', exemplo: 'álcool isopropílico, cola bastão, spray fixador', icone: Sparkles },
  { id: 'reposicao', nome: 'Peças de reposição', exemplo: 'bico, PTFE, correia, mesa PEI, graxa', icone: Wrench },
  { id: 'ferramentas', nome: 'Ferramentas e acabamento', exemplo: 'lixa, estilete, alicate, massa, primer', icone: Hammer },
  { id: 'armazenamento', nome: 'Guardar filamento', exemplo: 'sílica gel, saco a vácuo', icone: Archive },
  { id: 'envio', nome: 'Envio', exemplo: 'caixa de papelão, fita, plástico bolha', icone: Truck },
  { id: 'outros', nome: 'Outros', exemplo: '', icone: Package }
]
const nomeCategoria = (id: string) => CATEGORIAS_GERAIS.find(c => c.id === id)?.nome ?? 'Outros'
const unidades = ['un', 'frasco', 'rolo', 'pct', 'cx', 'ml', 'l', 'g', 'kg', 'm', 'par']
const lerNum = (v: string) => Number(String(v).replace(/\./g, '').replace(',', '.')) || 0
const n2 = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',')

export const qtdGeral = (g: GeralApiRow) => Number(g.quantidade) || 0
/** Abaixo do mínimo (mínimo 0 = sem aviso). */
export const baixoGeral = (g: GeralApiRow) => Number(g.minimo) > 0 && qtdGeral(g) <= Number(g.minimo)

const formVazio = { id: '', nome: '', categoria: 'limpeza', unidade: 'un', quantidade: '', minimo: '1', custo_unitario: '', equipamento_id: '', observacoes: '' }
const movVazio = { item: null as GeralApiRow | null, tipo: 'compra' as 'compra' | 'uso', qtd: '', valor: '', lancar: true }

/** `novo` muda (contador) quando o botão "Novo" do topo da página é clicado. */
export function MateriaisGerais({ novo, onMudou }: { novo: number; onMudou?: () => void }) {
  const hoje = hojeLocal()
  const { data: gerais, loading, error, reload } = useApi<GeralApiRow[]>('/api/materiais?recurso=gerais', [])
  const { data: equipApi } = useApi<EquipApiRow[]>('/api/equipamentos', [])
  const impressoras = equipApi.filter(e => e.tipo === 'impressora')
  const recarregar = () => { reload(); onMudou?.() }
  const [filtro, setFiltro] = useState<string>('todas')
  const [modal, setModal] = useState(false)
  const [form, setForm] = useState(formVazio)
  const [mov, setMov] = useState(movVazio)
  const [salvando, setSalvando] = useState(false)
  const [confirmandoId, setConfirmandoId] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  useEffect(() => { if (novo > 0) abrirNovo() }, [novo]) // eslint-disable-line react-hooks/exhaustive-deps

  const baixos = gerais.filter(baixoGeral)
  const valorEstoque = gerais.reduce((s, g) => s + qtdGeral(g) * Number(g.custo_unitario), 0)
  const visiveis = filtro === 'todas' ? gerais : filtro === 'baixos' ? baixos : gerais.filter(g => g.categoria === filtro)
  const grupos = useMemo(() => CATEGORIAS_GERAIS
    .map(c => ({ ...c, itens: visiveis.filter(g => (CATEGORIAS_GERAIS.some(x => x.id === g.categoria) ? g.categoria : 'outros') === c.id) }))
    .filter(c => c.itens.length > 0), [visiveis])

  function abrirNovo(categoria = 'limpeza') { setForm({ ...formVazio, categoria }); setModal(true) }
  function abrirEdicao(g: GeralApiRow) {
    setForm({
      id: g.id, nome: g.nome, categoria: g.categoria, unidade: g.unidade, quantidade: n2(qtdGeral(g)), minimo: n2(Number(g.minimo)),
      custo_unitario: Number(g.custo_unitario) > 0 ? n2(Number(g.custo_unitario)) : '', equipamento_id: g.equipamento_id ?? '', observacoes: g.observacoes ?? ''
    })
    setModal(true)
  }
  async function salvar() {
    if (!form.nome.trim()) return
    setSalvando(true)
    try {
      const payload = {
        nome: form.nome.trim(), categoria: form.categoria, unidade: form.unidade, quantidade: lerNum(form.quantidade),
        minimo: lerNum(form.minimo), custo_unitario: lerNum(form.custo_unitario),
        equipamento_id: form.categoria === 'reposicao' && form.equipamento_id ? form.equipamento_id : null, observacoes: form.observacoes || null
      }
      if (form.id) await api.patch(`/api/materiais?recurso=gerais&id=${form.id}`, payload)
      else await api.post('/api/materiais?recurso=gerais', payload)
      setModal(false); recarregar()
    } catch (err) { alert('Não deu pra salvar.\n\nMotivo: ' + motivoErro(err)) } finally { setSalvando(false) }
  }
  async function salvarMov() {
    const g = mov.item
    const q = lerNum(mov.qtd)
    if (!g || !(q > 0)) return
    setSalvando(true)
    try {
      if (mov.tipo === 'compra') {
        const valor = lerNum(mov.valor)
        await api.post(`/api/materiais?recurso=gerais&acao=compra&id=${g.id}`, { quantidade: q, valor_pago: valor, data: hoje, lancar_despesa: mov.lancar })
        setAviso(`${g.nome}: +${n2(q)} ${g.unidade}${mov.lancar && valor > 0 ? ' · despesa lançada no Financeiro' : ''}`)
      } else {
        await api.post(`/api/materiais?recurso=gerais&acao=uso&id=${g.id}`, { quantidade: q })
        const fica = Math.max(qtdGeral(g) - q, 0)
        setAviso(`${g.nome}: usou ${n2(q)} ${g.unidade} · ficam ${n2(fica)}${Number(g.minimo) > 0 && fica <= Number(g.minimo) ? ' — entrou na lista de compras' : ''}`)
      }
      setMov(movVazio); recarregar()
    } catch (err) { alert('Não deu pra salvar.\n\nMotivo: ' + motivoErro(err)) } finally { setSalvando(false) }
  }
  async function excluir(id: string) {
    try { await api.del(`/api/materiais?recurso=gerais&id=${id}`); setConfirmandoId(null); recarregar() }
    catch (err) { alert('Não deu pra excluir.\n\nMotivo: ' + motivoErro(err)) }
  }

  const btnIcone = 'w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-[var(--muted)]'
  const semTabela = !loading && !!error

  return (
    <>
      {aviso && (
        <div className="mb-4 flex items-center gap-2 rounded-lg px-3.5 py-2.5 text-[13px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900">
          <CheckCircle2 size={15} />{aviso}
          <button onClick={() => setAviso(null)} className="ml-auto text-xs opacity-70 hover:opacity-100">fechar</button>
        </div>
      )}
      <div className="text-[12.5px] text-[var(--muted-foreground)] mb-3">O que você usa pra trabalhar mas não vai dentro da peça. Não entra no custo do orçamento: vira despesa quando você compra.</div>

      {semTabela ? (
        <Card><div className="text-[13px] text-amber-700 dark:text-amber-300 flex items-center gap-2"><AlertTriangle size={15} />Não deu pra carregar. Rode a migração 034 no Neon e recarregue a página.</div></Card>
      ) : (
        <>
          <div className="flex gap-4 flex-wrap mb-4">
            <Card className="flex-1 min-w-[180px] !py-3"><div className="text-xs font-semibold text-[var(--muted-foreground)] flex items-center gap-1.5 mb-1"><Boxes size={13} />Itens cadastrados</div><div className="text-2xl font-extrabold">{gerais.length}</div><div className="text-[11.5px] text-[var(--muted-foreground)]">{formatMoney(valorEstoque)} em estoque (pelo último preço)</div></Card>
            <Card onClick={() => setFiltro(f => (f === 'baixos' ? 'todas' : 'baixos'))} className={`flex-1 min-w-[180px] !py-3 cursor-pointer hover:border-[var(--primary)] ${filtro === 'baixos' ? '!border-[var(--primary)] ring-1 ring-[var(--primary)]' : ''}`}>
              <div className="text-xs font-semibold text-[var(--muted-foreground)] flex items-center gap-1.5 mb-1"><AlertTriangle size={13} />Abaixo do mínimo</div>
              <div className={`text-2xl font-extrabold ${baixos.length ? 'text-amber-600 dark:text-amber-400' : ''}`}>{baixos.length}</div>
              <div className="text-[11.5px] text-[var(--muted-foreground)]">também aparecem na Lista de compras</div>
            </Card>
            <Card className="flex-1 min-w-[180px] !py-3"><div className="text-xs font-semibold text-[var(--muted-foreground)] flex items-center gap-1.5 mb-1"><Printer size={13} />Peças de reposição</div><div className="text-2xl font-extrabold">{gerais.filter(g => g.categoria === 'reposicao').length}</div><div className="text-[11.5px] text-[var(--muted-foreground)]">aparecem também em Maquinário</div></Card>
          </div>

          <div className="flex flex-wrap gap-1.5 mb-3">
            {[{ id: 'todas', nome: 'Todas' }, ...CATEGORIAS_GERAIS].map(c => {
              const qtd = c.id === 'todas' ? gerais.length : gerais.filter(g => g.categoria === c.id).length
              if (c.id !== 'todas' && qtd === 0) return null
              return (
                <button key={c.id} onClick={() => setFiltro(c.id)} className={`text-[12.5px] font-semibold rounded-full px-3 py-1 border ${filtro === c.id ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-transparent' : 'border-[var(--border)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]'}`}>
                  {c.nome} <span className="opacity-70">{qtd}</span>
                </button>
              )
            })}
          </div>

          {gerais.length === 0 && !loading ? (
            <Card>
              <EstadoVazio icone={Package} titulo="Nenhum material de uso geral ainda" descricao="Cadastre o que você usa no dia a dia pra saber quando comprar de novo." acaoTexto="Cadastrar primeiro material" onAcao={() => abrirNovo()} />
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 mt-2">
                {CATEGORIAS_GERAIS.filter(c => c.exemplo).map(c => {
                  const I = c.icone
                  return (
                    <button key={c.id} onClick={() => abrirNovo(c.id)} className="text-left rounded-lg border border-[var(--border)] px-3 py-2.5 hover:border-[var(--primary)] hover:bg-[var(--accent)]">
                      <div className="text-[13px] font-bold flex items-center gap-1.5"><I size={14} className="text-[var(--primary)]" />{c.nome}</div>
                      <div className="text-[11.5px] text-[var(--muted-foreground)]">{c.exemplo}</div>
                    </button>
                  )
                })}
              </div>
            </Card>
          ) : (
            <div className="flex flex-col gap-4">
              {grupos.map(c => {
                const I = c.icone
                return (
                  <Card key={c.id} className="p-0 overflow-x-auto">
                    <div className="px-4 pt-3 pb-2 flex items-center justify-between">
                      <div className="text-[13.5px] font-bold flex items-center gap-1.5"><I size={15} className="text-[var(--primary)]" />{c.nome}</div>
                      <button onClick={() => abrirNovo(c.id)} className="text-xs font-semibold text-[var(--primary)] flex items-center gap-1"><Plus size={12} />Adicionar</button>
                    </div>
                    {c.itens.map(g => {
                      const qtd = qtdGeral(g)
                      const baixo = baixoGeral(g)
                      return (
                        <div key={g.id} className="flex items-center gap-3 px-4 py-2.5 border-t border-[var(--border)] flex-wrap sm:flex-nowrap">
                          <div className="flex-1 min-w-[160px]">
                            <div className="text-[13.5px] font-semibold">{g.nome}</div>
                            <div className="text-[11.5px] text-[var(--muted-foreground)]">
                              {g.equipamento_nome ? <span className="inline-flex items-center gap-1"><Printer size={10} />{g.equipamento_nome}</span> : null}
                              {g.equipamento_nome && (Number(g.custo_unitario) > 0 || g.observacoes) ? ' · ' : ''}
                              {Number(g.custo_unitario) > 0 ? `último preço ${formatMoney(Number(g.custo_unitario))}/${g.unidade}` : ''}
                              {Number(g.custo_unitario) > 0 && g.observacoes ? ' · ' : ''}{g.observacoes ?? ''}
                            </div>
                          </div>
                          <div className="text-right w-[110px]">
                            <div className={`text-[14px] font-extrabold ${qtd <= 0 ? 'text-red-600' : baixo ? 'text-amber-600 dark:text-amber-400' : ''}`}>{n2(qtd)} {g.unidade}</div>
                            <div className="text-[11px] text-[var(--muted-foreground)]">{Number(g.minimo) > 0 ? `mínimo ${n2(Number(g.minimo))}` : 'sem mínimo'}</div>
                          </div>
                          <div className="w-[64px]">{baixo && <Badge color={qtd <= 0 ? 'red' : 'amber'}>{qtd <= 0 ? 'acabou' : 'comprar'}</Badge>}</div>
                          {confirmandoId === g.id ? <InlineConfirm onCancel={() => setConfirmandoId(null)} onConfirm={() => excluir(g.id)} /> : (
                            <div className="flex gap-1 items-center">
                              <button onClick={() => setMov({ item: g, tipo: 'compra', qtd: '', valor: '', lancar: true })} className="text-xs font-semibold px-2.5 h-7 rounded-lg bg-[var(--accent)] text-[var(--primary)] flex items-center gap-1 whitespace-nowrap"><PackagePlus size={12} />Comprei</button>
                              <button onClick={() => setMov({ item: g, tipo: 'uso', qtd: '1', valor: '', lancar: false })} disabled={qtd <= 0} className="text-xs font-semibold px-2.5 h-7 rounded-lg border border-[var(--border)] text-[var(--muted-foreground)] hover:text-[var(--primary)] flex items-center gap-1 whitespace-nowrap disabled:opacity-40"><MinusCircle size={12} />Usei</button>
                              <button onClick={() => abrirEdicao(g)} title="Editar" className={btnIcone}><Pencil size={13} /></button>
                              <button onClick={() => setConfirmandoId(g.id)} title="Excluir" className={`${btnIcone} hover:!bg-red-50 hover:text-red-600`}><Trash2 size={13} /></button>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </Card>
                )
              })}
            </div>
          )}
        </>
      )}

      {/* ---- Comprei / Usei ---- */}
      <Modal open={!!mov.item} onClose={() => setMov(movVazio)} title={mov.item ? `${mov.tipo === 'compra' ? 'Comprei' : 'Usei'}: ${mov.item.nome}` : ''}
        footer={<>
          <Button variant="ghost" onClick={() => setMov(movVazio)}>Cancelar</Button>
          <Button variant="gradient" disabled={salvando || !(lerNum(mov.qtd) > 0)} onClick={salvarMov}>{mov.tipo === 'compra' ? <PackagePlus size={15} /> : <MinusCircle size={15} />}{salvando ? 'Salvando...' : mov.tipo === 'compra' ? 'Somar no estoque' : 'Tirar do estoque'}</Button>
        </>}>
        {mov.item && (
          <>
            <div className="text-[13px] text-[var(--muted-foreground)] -mt-1 mb-3">Tem hoje: <b className="text-[var(--foreground)]">{n2(qtdGeral(mov.item))} {mov.item.unidade}</b>{Number(mov.item.minimo) > 0 ? ` · mínimo ${n2(Number(mov.item.minimo))}` : ''}</div>
            {mov.tipo === 'compra' ? (
              <>
                <div className="grid grid-cols-2 gap-x-4">
                  <div><Label>Quantidade ({mov.item.unidade})</Label><Input placeholder="1" value={mov.qtd} onChange={e => setMov(m => ({ ...m, qtd: e.target.value }))} /></div>
                  <div><Label>Valor pago (R$)</Label><Input placeholder="0,00" value={mov.valor} onChange={e => setMov(m => ({ ...m, valor: e.target.value }))} /></div>
                </div>
                {lerNum(mov.qtd) > 0 && lerNum(mov.valor) > 0 && (
                  <div className="text-[12px] text-[var(--muted-foreground)] -mt-1 mb-3">Sai {formatMoney(lerNum(mov.valor) / lerNum(mov.qtd))} por {mov.item.unidade}.</div>
                )}
                <label className="flex items-center gap-2 text-[13px] font-semibold cursor-pointer">
                  <input type="checkbox" className="w-4 h-4" checked={mov.lancar} onChange={e => setMov(m => ({ ...m, lancar: e.target.checked }))} />
                  Lançar como despesa no Financeiro ({mov.item.categoria === 'envio' ? 'Materiais' : 'Manutenção'})
                </label>
              </>
            ) : (
              <>
                <Label>Quanto usou ({mov.item.unidade})</Label>
                <Input value={mov.qtd} onChange={e => setMov(m => ({ ...m, qtd: e.target.value }))} />
                <div className="text-[12px] text-[var(--muted-foreground)] -mt-2">Ficam: <b>{n2(Math.max(qtdGeral(mov.item) - lerNum(mov.qtd), 0))} {mov.item.unidade}</b>{Number(mov.item.minimo) > 0 && qtdGeral(mov.item) - lerNum(mov.qtd) <= Number(mov.item.minimo) ? ' — vai entrar na lista de compras' : ''}</div>
              </>
            )}
          </>
        )}
      </Modal>

      {/* ---- cadastro ---- */}
      <Modal open={modal} onClose={() => setModal(false)} title={form.id ? 'Editar material de uso geral' : 'Novo material de uso geral'}
        footer={<>
          <Button variant="ghost" onClick={() => setModal(false)}>Cancelar</Button>
          <Button variant="gradient" disabled={salvando || !form.nome.trim()} onClick={salvar}><Plus size={15} />{salvando ? 'Salvando...' : 'Salvar'}</Button>
        </>}>
        <Label>Tipo</Label>
        <Select value={form.categoria} onChange={e => setForm(f => ({ ...f, categoria: e.target.value }))}>
          {CATEGORIAS_GERAIS.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
        </Select>
        {CATEGORIAS_GERAIS.find(c => c.id === form.categoria)?.exemplo && (
          <div className="text-[11px] text-[var(--muted-foreground)] -mt-2 mb-3">Ex.: {CATEGORIAS_GERAIS.find(c => c.id === form.categoria)?.exemplo}</div>
        )}
        <div className="grid grid-cols-[1fr_120px] gap-x-4">
          <div><Label>Nome</Label><Input placeholder="Ex: Álcool isopropílico 1L" value={form.nome} onChange={e => setForm(f => ({ ...f, nome: e.target.value }))} /></div>
          <div>
            <Label>Unidade</Label>
            <Select value={form.unidade} onChange={e => setForm(f => ({ ...f, unidade: e.target.value }))}>
              {unidades.map(u => <option key={u} value={u}>{u}</option>)}
            </Select>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-x-4">
          <div><Label>Tem agora</Label><Input placeholder="0" value={form.quantidade} onChange={e => setForm(f => ({ ...f, quantidade: e.target.value }))} /></div>
          <div><Label>Mínimo</Label><Input placeholder="1" value={form.minimo} onChange={e => setForm(f => ({ ...f, minimo: e.target.value }))} /></div>
          <div><Label>Preço por {form.unidade} (R$)</Label><Input placeholder="0,00" value={form.custo_unitario} onChange={e => setForm(f => ({ ...f, custo_unitario: e.target.value }))} /></div>
        </div>
        <div className="text-[11px] text-[var(--muted-foreground)] -mt-2 mb-3">Quando ficar no mínimo ou abaixo, entra na Lista de compras. Deixe 0 pra não avisar.</div>
        {form.categoria === 'reposicao' && (
          <>
            <Label>De qual impressora?</Label>
            <Select value={form.equipamento_id} onChange={e => setForm(f => ({ ...f, equipamento_id: e.target.value }))}>
              <option value="">Serve pra todas</option>
              {impressoras.map(i => <option key={i.id} value={i.id}>{i.nome}</option>)}
            </Select>
          </>
        )}
        <Label>Observações</Label>
        <Input placeholder="Onde compra, medida, marca..." value={form.observacoes} onChange={e => setForm(f => ({ ...f, observacoes: e.target.value }))} />
      </Modal>
    </>
  )
}
