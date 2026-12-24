// Materiais de produção: tudo que vai junto com a peça além do filamento
// (argola, ímã, saquinho, embalagem, etiqueta...). Entram no custo do orçamento e
// saem do estoque sozinhos quando o pedido entra em produção (ver api/pedidos).
// No banco continuam na tabela materiais_extras (rota /api/custos?tipo=extras).
import { useEffect, useState, FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Pencil, Trash2, AlertTriangle, Package, RefreshCw, Tag, PackagePlus, MinusCircle, CheckCircle2 } from 'lucide-react'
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
import { custoUnitarioExtra } from '@/lib/custo'
import { hojeLocal, motivoErro } from '@/lib/financeiro'
import { custoMedioExtra } from '@/lib/custos'

export interface ExtraApiRow {
  id: string; nome: string; unidade: string; quantidade: string; quantidade_usada: string
  custo_total: string; alerta_estoque_baixo: string; observacoes: string | null; codigo?: string | null
}
interface TipoCodigoRow { id: string; prefixo: string; descricao: string }

const unidades = ['un', 'ml', 'l', 'g', 'kg', 'm', 'cm', 'par', 'pct']
const lerNum = (v: string) => Number(String(v).replace(/\./g, '').replace(',', '.')) || 0
const formExtraVazio = { id: '', codigo: '', nome: '', unidade: 'un', quantidade: '', quantidade_usada: '0', custo_total: '', alerta_estoque_baixo: '0', observacoes: '', lancar_despesa: false }
const formMovVazio = { extra: null as ExtraApiRow | null, tipo: 'compra' as 'compra' | 'baixa', qtd: '', valor: '', lancar: true }

export function saldoExtra(e: ExtraApiRow) { return Number(e.quantidade) - Number(e.quantidade_usada) }
export function baixoExtra(e: ExtraApiRow) { const a = Number(e.alerta_estoque_baixo); return a > 0 && saldoExtra(e) <= a }

/** `novo` muda (contador) quando o botão "Novo" do topo da página é clicado. */
export function MateriaisProducao({ novo, onMudou }: { novo: number; onMudou?: () => void }) {
  const navigate = useNavigate()
  const hoje = hojeLocal()
  const { data: extrasApi, loading: extrasLoading, error: extrasError, reload } = useApi<ExtraApiRow[]>('/api/custos?tipo=extras', [])
  const { data: tiposCodigo } = useApi<TipoCodigoRow[]>('/api/custos?tipo=codigos', [])
  const reloadExtras = () => { reload(); onMudou?.() }
  const [modalExtra, setModalExtra] = useState(false)
  const [formExtra, setFormExtra] = useState(formExtraVazio)
  const [formMov, setFormMov] = useState(formMovVazio)
  const [salvando, setSalvando] = useState(false)
  const [confirmandoId, setConfirmandoId] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const extrasVazio = !extrasLoading && !extrasError && extrasApi.length === 0
  const valorExtrasEstoque = extrasApi.reduce((s, e) => s + Math.max(saldoExtra(e), 0) * custoUnitarioExtra(Number(e.custo_total), Number(e.quantidade)), 0)
  const th = 'text-left text-[var(--muted-foreground)] font-semibold text-xs px-3 py-2.5 border-b border-[var(--border)] whitespace-nowrap'
  const td = 'px-3 py-2.5 border-b border-[var(--border)]'
  const btnIcone = 'w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-[var(--muted)]'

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
  const prefixosDisponiveis = tiposCodigo.length > 0 ? tiposCodigo : [{ id: 'ext', prefixo: 'EXT', descricao: 'Material de produção (geral)' }]
  function abrirNovoExtra() { setFormExtra({ ...formExtraVazio, codigo: gerarProximoCodigoExtra() }); setModalExtra(true) }
  function abrirEdicaoExtra(e: ExtraApiRow) {
    setFormExtra({
      id: e.id, codigo: e.codigo ?? '', nome: e.nome, unidade: e.unidade, quantidade: e.quantidade,
      quantidade_usada: e.quantidade_usada, custo_total: String(e.custo_total).replace('.', ','),
      alerta_estoque_baixo: e.alerta_estoque_baixo, observacoes: e.observacoes ?? '', lancar_despesa: false
    })
    setModalExtra(true)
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

  useEffect(() => { if (novo > 0) abrirNovoExtra() }, [novo]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {aviso && (
        <div className="mb-4 flex items-center gap-2 rounded-lg px-3.5 py-2.5 text-[13px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900">
          <CheckCircle2 size={15} />{aviso}
          <button onClick={() => setAviso(null)} className="ml-auto text-xs opacity-70 hover:opacity-100">fechar</button>
        </div>
      )}
      <div className="text-[12.5px] text-[var(--muted-foreground)] mb-3">O que vai junto com a peça. Entra no custo do orçamento e sai do estoque sozinho quando o pedido entra em produção.</div>
          <div className="flex gap-4 flex-wrap mb-4">
            <Card className="flex-1 min-w-[200px] !py-3"><div className="text-xs font-semibold text-[var(--muted-foreground)] flex items-center gap-1.5 mb-1"><Package size={13} />Valor em estoque</div><div className="text-2xl font-extrabold">{formatMoney(valorExtrasEstoque)}</div><div className="text-[11.5px] text-[var(--muted-foreground)]">{extrasApi.length} item(ns) cadastrados</div></Card>
            <Card className="flex-1 min-w-[200px] !py-3"><div className="text-xs font-semibold text-[var(--muted-foreground)] flex items-center gap-1.5 mb-1"><AlertTriangle size={13} />Acabando</div><div className={`text-2xl font-extrabold ${extrasApi.some(baixoExtra) ? 'text-red-600' : ''}`}>{extrasApi.filter(baixoExtra).length}</div><div className="text-[11.5px] text-[var(--muted-foreground)]">também aparecem na Lista de compras</div></Card>
            <Card className="flex-1 min-w-[200px] !py-3 cursor-pointer hover:border-[var(--primary)]" onClick={() => navigate('/configuracoes')}><div className="text-xs font-semibold text-[var(--muted-foreground)] flex items-center gap-1.5 mb-1"><Tag size={13} />Tipos de código</div><div className="text-2xl font-extrabold">{tiposCodigo.length}</div><div className="text-[11.5px] text-[var(--muted-foreground)]">EMB, CHV, LED… criar novos em Configurações</div></Card>
          </div>
          <Card className="p-0 overflow-x-auto">
            {extrasVazio ? (
              <EstadoVazio icone={Package} titulo="Nenhum material de produção ainda" descricao="Argola, ímã, saquinho, embalagem, etiqueta — tudo que vai junto com a peça além do filamento." acaoTexto="Cadastrar primeiro material" onAcao={abrirNovoExtra} />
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
        title={formExtra.id ? 'Editar material de produção' : 'Novo material de produção'}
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
    </>
  )
}
