import { useState, FormEvent } from 'react'
import { Plus, Pencil, Trash2, Tag, RefreshCw, ImageOff, Link as LinkIcon, X, Search, Copy, TrendingUp } from 'lucide-react'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { InlineConfirm } from '@/components/ui/InlineConfirm'
import { Label, Input, Select } from '@/components/ui/Input'
import { formatMoney } from '@/components/ui/Money'
import { EstadoVazio } from '@/components/ui/EstadoVazio'
import { useApi } from '@/lib/useApi'
import { api } from '@/lib/api'
import { carregarPreferencias, desgastePorHora, numeroBR } from '@/lib/settings'
import { calcularCusto } from '@/lib/custo'

interface MaterialPadrao { material_id: string; peso_g: number }
interface ProdutoApiRow {
  id: string; codigo: string; nome: string; material_id: string | null; material_nome: string | null
  peso_padrao_g: string | null; tempo_impressao_h: string | null; preco_padrao: string | null
  descricao: string | null; ativo: boolean; imagem_url: string | null; link_arquivo: string | null
  categoria: string | null; materiais_padrao: MaterialPadrao[] | null
  extras_padrao: ExtraPadrao[] | null; custo_producao: string | null
}
interface ExtraPadrao { extra_id: string; quantidade: number }
interface ExtraApiRow { id: string; nome: string; unidade: string; quantidade: string; custo_total: string; codigo?: string | null }
interface MaterialApiRow { id: string; nome: string; preco_kg: string; codigo?: string | null }
interface ItemPedido { catalogo_produto_id?: string | null; quantidade: number }
interface PedidoApiRow {
  catalogo_produto_id: string | null
  itens: ItemPedido[] | null
}

interface LinhaMaterial { id: string; material_id: string; peso_g: string }
interface LinhaExtra { id: string; extra_id: string; quantidade: string }
function novaLinhaMaterial(): LinhaMaterial { return { id: crypto.randomUUID(), material_id: '', peso_g: '' } }
function novaLinhaExtra(): LinhaExtra { return { id: crypto.randomUUID(), extra_id: '', quantidade: '1' } }

const formVazio = { id: '', codigo: '', nome: '', tempo_impressao_h: '', preco_padrao: '', descricao: '', imagem_url: '', link_arquivo: '', categoria: '' }

// pega materiais de um produto do catálogo (novo formato lista, ou o antigo de 1 material só)
function materiaisDoProduto(p: ProdutoApiRow): LinhaMaterial[] {
  if (p.materiais_padrao && p.materiais_padrao.length > 0) {
    return p.materiais_padrao.map(m => ({ id: crypto.randomUUID(), material_id: m.material_id, peso_g: String(m.peso_g) }))
  }
  if (p.material_id && p.peso_padrao_g) {
    return [{ id: crypto.randomUUID(), material_id: p.material_id, peso_g: p.peso_padrao_g }]
  }
  return []
}

export function Catalogo() {
  const { data, loading, error, reload } = useApi<ProdutoApiRow[]>('/api/catalogo', [])
  const { data: materiaisApi } = useApi<MaterialApiRow[]>('/api/materiais', [])
  const { data: pedidosApi } = useApi<PedidoApiRow[]>('/api/pedidos', [])
  const { data: extrasApi } = useApi<ExtraApiRow[]>('/api/custos?tipo=extras', [])
  const { data: equipApi } = useApi<{ tipo: string; valor?: string | null; vida_util_anos?: number | null }[]>('/api/equipamentos', [])
  /** Desgaste médio das impressoras (R$/h) — mesmo critério do Orçamento sem impressora escolhida. */
  const desgasteMedio = (() => {
    const horasAno = numeroBR(carregarPreferencias().horasImpressaoAno)
    const v = equipApi.filter(e => e.tipo === 'impressora')
      .map(e => desgastePorHora(numeroBR(e.valor), Number(e.vida_util_anos) || 0, horasAno)).filter(x => x > 0)
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0
  })()
  const extrasCalc = extrasApi.map(e => ({ id: e.id, custoUnitario: Number(e.quantidade) > 0 ? Number(e.custo_total) / Number(e.quantidade) : 0 }))
  const [modalOpen, setModalOpen] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [confirmandoId, setConfirmandoId] = useState<string | null>(null)
  const [form, setForm] = useState(formVazio)
  const [materiaisLinhas, setMateriaisLinhas] = useState<LinhaMaterial[]>([novaLinhaMaterial()])
  const [extrasLinhas, setExtrasLinhas] = useState<LinhaExtra[]>([])
  const [custoCalculado, setCustoCalculado] = useState(0)
  const [imagemAmpliada, setImagemAmpliada] = useState<string | null>(null)
  const [fichaAberta, setFichaAberta] = useState<ProdutoApiRow | null>(null)
  const [busca, setBusca] = useState('')
  const [filtroCategoria, setFiltroCategoria] = useState('')
  const [ordenacao, setOrdenacao] = useState<'recente' | 'vendido' | 'preco_asc' | 'preco_desc' | 'nome'>('recente')

  const usandoMock = !loading && !!error
  const vazio = !loading && !error && data.length === 0
  const produtos = usandoMock ? [] : data

  /**
   * Quantas unidades desse produto já foram pedidas. Varre os itens de cada pedido
   * (formato novo) e cai no campo antigo pra pedidos de antes do multi-item.
   */
  function contagemUso(produtoId: string) {
    return pedidosApi.reduce((total, p) => {
      if (p.itens && p.itens.length > 0) {
        return total + p.itens
          .filter(i => i.catalogo_produto_id === produtoId)
          .reduce((s, i) => s + (Number(i.quantidade) || 1), 0)
      }
      return total + (p.catalogo_produto_id === produtoId ? 1 : 0)
    }, 0)
  }

  function nomesMateriais(p: ProdutoApiRow) {
    return materiaisDoProduto(p).map(l => materiaisApi.find(m => m.id === l.material_id)?.nome).filter(Boolean).join(' + ') || p.material_nome || '—'
  }

  const categorias = Array.from(new Set(produtos.map(p => p.categoria).filter((c): c is string => !!c))).sort()

  const produtosFiltrados = produtos
    .filter(p => !busca || p.nome.toLowerCase().includes(busca.toLowerCase()) || p.codigo.toLowerCase().includes(busca.toLowerCase()))
    .filter(p => !filtroCategoria || p.categoria === filtroCategoria)
    .sort((a, b) => {
      if (ordenacao === 'vendido') return contagemUso(b.id) - contagemUso(a.id)
      if (ordenacao === 'preco_asc') return Number(a.preco_padrao ?? 0) - Number(b.preco_padrao ?? 0)
      if (ordenacao === 'preco_desc') return Number(b.preco_padrao ?? 0) - Number(a.preco_padrao ?? 0)
      if (ordenacao === 'nome') return a.nome.localeCompare(b.nome)
      return 0
    })

  function gerarProximoCodigo() {
    const numeros = produtos
      .map(p => p.codigo.match(/^PRD-(\d+)$/))
      .filter((m): m is RegExpMatchArray => !!m)
      .map(m => Number(m[1]))
    const proximo = numeros.length > 0 ? Math.max(...numeros) + 1 : 1
    return `PRD-${String(proximo).padStart(3, '0')}`
  }

  function calcularPrecoSugerido(linhas: LinhaMaterial[], horasStr: string, extras: LinhaExtra[] = extrasLinhas) {
    const prefs = carregarPreferencias()
    const temMaterial = linhas.some(l => l.material_id && l.peso_g)
    if (!temMaterial) return null
    const r = calcularCusto({
      materiaisLinhas: linhas.map(l => ({ materialId: l.material_id, peso: l.peso_g })),
      extrasLinhas: extras.filter(e => e.extra_id).map(e => ({ extraId: e.extra_id, quantidade: e.quantidade })),
      horasImpressao: horasStr,
      materiais: materiaisApi.map(m => ({ id: m.id, precoKg: Number(m.preco_kg) })),
      extras: extrasCalc,
      margem: prefs.margemPadrao,
      tarifaKwh: prefs.tarifaKwh,
      desgasteHora: desgasteMedio
    })
    setCustoCalculado(r.custoTotal)
    return r.precoUnitario > 0 ? r.precoUnitario : null
  }

  function atualizarExtra(id: string, campo: 'extra_id' | 'quantidade', valor: string) {
    setExtrasLinhas(lista => {
      const nova = lista.map(l => (l.id === id ? { ...l, [campo]: valor } : l))
      const sugerido = calcularPrecoSugerido(materiaisLinhas, form.tempo_impressao_h, nova)
      if (sugerido) setForm(f => ({ ...f, preco_padrao: sugerido.toFixed(2).replace('.', ',') }))
      return nova
    })
  }

  function recalcularPreco(linhas: LinhaMaterial[], horas: string) {
    const sugerido = calcularPrecoSugerido(linhas, horas, extrasLinhas)
    if (sugerido) setForm(f => ({ ...f, preco_padrao: sugerido.toFixed(2).replace('.', ',') }))
  }

  function abrirNovo() {
    setForm({ ...formVazio, codigo: gerarProximoCodigo() })
    setMateriaisLinhas([novaLinhaMaterial()])
    setExtrasLinhas([])
    setCustoCalculado(0)
    setModalOpen(true)
  }
  function abrirDuplicado(p: ProdutoApiRow) {
    setForm({
      id: '', codigo: gerarProximoCodigo(), nome: `${p.nome} (cópia)`,
      tempo_impressao_h: p.tempo_impressao_h ?? '',
      preco_padrao: p.preco_padrao ? String(p.preco_padrao).replace('.', ',') : '', descricao: p.descricao ?? '',
      imagem_url: p.imagem_url ?? '', link_arquivo: p.link_arquivo ?? '', categoria: p.categoria ?? ''
    })
    const linhas = materiaisDoProduto(p)
    setMateriaisLinhas(linhas.length > 0 ? linhas.map(l => ({ ...l, id: crypto.randomUUID() })) : [novaLinhaMaterial()])
    setExtrasLinhas((p.extras_padrao ?? []).map(e => ({ id: crypto.randomUUID(), extra_id: e.extra_id, quantidade: String(e.quantidade) })))
    setCustoCalculado(Number(p.custo_producao ?? 0))
    setModalOpen(true)
  }
  function abrirEdicao(p: ProdutoApiRow) {
    setFichaAberta(null)
    setForm({
      id: p.id, codigo: p.codigo, nome: p.nome, tempo_impressao_h: p.tempo_impressao_h ?? '',
      preco_padrao: p.preco_padrao ? String(p.preco_padrao).replace('.', ',') : '', descricao: p.descricao ?? '',
      imagem_url: p.imagem_url ?? '', link_arquivo: p.link_arquivo ?? '', categoria: p.categoria ?? ''
    })
    const linhas = materiaisDoProduto(p)
    setMateriaisLinhas(linhas.length > 0 ? linhas : [novaLinhaMaterial()])
    setExtrasLinhas((p.extras_padrao ?? []).map(e => ({ id: crypto.randomUUID(), extra_id: e.extra_id, quantidade: String(e.quantidade) })))
    setCustoCalculado(Number(p.custo_producao ?? 0))
    setModalOpen(true)
  }

  function atualizarLinha(id: string, campo: keyof LinhaMaterial, valor: string) {
    setMateriaisLinhas(lista => {
      const nova = lista.map(l => (l.id === id ? { ...l, [campo]: valor } : l))
      recalcularPreco(nova, form.tempo_impressao_h)
      return nova
    })
  }
  function removerLinha(id: string) {
    setMateriaisLinhas(lista => (lista.length > 1 ? lista.filter(l => l.id !== id) : lista))
  }

  async function handleSalvar(e: FormEvent) {
    e.preventDefault()
    if (!form.codigo.trim() || !form.nome.trim()) return
    setSalvando(true)
    try {
      const linhasValidas = materiaisLinhas.filter(l => l.material_id && l.peso_g)
      const materiaisPadrao = linhasValidas.map(l => ({ material_id: l.material_id, peso_g: Number(l.peso_g) }))
      const payload = {
        codigo: form.codigo.trim().toUpperCase(), nome: form.nome,
        materiais_padrao: materiaisPadrao,
        tempo_impressao_h: form.tempo_impressao_h ? Number(form.tempo_impressao_h.replace(',', '.')) : null,
        preco_padrao: form.preco_padrao ? Number(form.preco_padrao.replace(',', '.')) : null,
        descricao: form.descricao || null, imagem_url: form.imagem_url || null, link_arquivo: form.link_arquivo || null,
        categoria: form.categoria || null,
        extras_padrao: extrasLinhas.filter(e => e.extra_id && e.quantidade).map(e => ({ extra_id: e.extra_id, quantidade: Number(e.quantidade) })),
        custo_producao: custoCalculado > 0 ? custoCalculado : null
      }
      if (form.id) await api.patch(`/api/catalogo?id=${form.id}`, payload)
      else await api.post('/api/catalogo', payload)
      setModalOpen(false)
      setForm(formVazio)
      setMateriaisLinhas([novaLinhaMaterial()])
      setExtrasLinhas([])
      reload()
    } catch (err) {
      console.error('[Salvar] erro:', err)
      const detalhe = err instanceof Error ? err.message : ''
      alert(`Não deu pra salvar. ${detalhe.slice(0, 200) || 'Confere o console (F12) pra mais detalhe.'}`)
    } finally {
      setSalvando(false)
    }
  }

  async function excluir(id: string) {
    try { await api.del(`/api/catalogo?id=${id}`); setConfirmandoId(null); reload() }
    catch (err) { console.error('[Excluir] erro:', err); alert('Não deu pra excluir. Confere a conexão com o banco.') }
  }

  return (
    <div>
      <div className="flex justify-between items-center mb-4">
        <div>
          <h1 className="text-2xl font-semibold m-0">Catálogo</h1>
          <p className="text-[var(--muted-foreground)] text-sm mt-0.5">Produtos com código de referência — usa em Pedido ou Orçamento sem digitar tudo de novo {usandoMock && '(sem conexão com o banco)'}</p>
        </div>
        <Button variant="gradient" onClick={abrirNovo}><Plus size={15} />Novo produto</Button>
      </div>

      <div className="flex items-center gap-2 mb-4 flex-wrap">
        <div className="relative max-w-[280px] flex-1">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]" />
          <input
            value={busca}
            onChange={e => setBusca(e.target.value)}
            placeholder="Buscar por nome ou código..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--muted)] text-sm"
          />
        </div>
        {categorias.length > 0 && (
          <Select value={filtroCategoria} onChange={e => setFiltroCategoria(e.target.value)} className="!mb-0 !w-auto min-w-[160px]">
            <option value="">Todas categorias</option>
            {categorias.map(c => <option key={c} value={c}>{c}</option>)}
          </Select>
        )}
        <Select value={ordenacao} onChange={e => setOrdenacao(e.target.value as typeof ordenacao)} className="!mb-0 !w-auto min-w-[160px]">
          <option value="recente">Mais recente</option>
          <option value="vendido">Mais vendido</option>
          <option value="preco_asc">Preço venda: menor primeiro</option>
          <option value="preco_desc">Preço venda: maior primeiro</option>
          <option value="nome">Nome (A-Z)</option>
        </Select>
      </div>

      {vazio ? (
        <Card><EstadoVazio icone={Tag} titulo="Catálogo vazio" descricao="Cadastre produtos com código de referência pra reaproveitar em pedidos e orçamentos." acaoTexto="Cadastrar primeiro produto" onAcao={abrirNovo} /></Card>
      ) : produtosFiltrados.length === 0 ? (
        <Card><div className="text-center py-10 text-sm text-[var(--muted-foreground)]">Nenhum produto encontrado pra "{busca}".</div></Card>
      ) : (
        <Card className="p-0">
          <table className="w-full border-collapse text-[13.5px]">
            <thead>
              <tr>
                <th className="text-left text-[var(--muted-foreground)] font-semibold text-xs px-3 py-2.5 border-b border-[var(--border)]"></th>
                <th className="text-left text-[var(--muted-foreground)] font-semibold text-xs px-3 py-2.5 border-b border-[var(--border)]">Código</th>
                <th className="text-left text-[var(--muted-foreground)] font-semibold text-xs px-3 py-2.5 border-b border-[var(--border)]">Nome</th>
                <th className="text-left text-[var(--muted-foreground)] font-semibold text-xs px-3 py-2.5 border-b border-[var(--border)]">Materiais</th>
                <th className="text-left text-[var(--muted-foreground)] font-semibold text-xs px-3 py-2.5 border-b border-[var(--border)]">Custo produção</th>
                <th className="text-left text-[var(--muted-foreground)] font-semibold text-xs px-3 py-2.5 border-b border-[var(--border)]">Preço venda</th>
                <th className="text-left text-[var(--muted-foreground)] font-semibold text-xs px-3 py-2.5 border-b border-[var(--border)]">Vendidos</th>
                <th className="text-left text-[var(--muted-foreground)] font-semibold text-xs px-3 py-2.5 border-b border-[var(--border)]"></th>
              </tr>
            </thead>
            <tbody>
              {produtosFiltrados.map((p, i) => {
                const last = i === produtosFiltrados.length - 1
                return (
                  <tr key={p.id}>
                    <td className={`px-3 py-2.5 ${!last ? 'border-b border-[var(--border)]' : ''}`}>
                      <div
                        className={`w-9 h-9 rounded-lg bg-[var(--muted)] overflow-hidden flex items-center justify-center flex-shrink-0 ${p.imagem_url ? 'cursor-pointer hover:opacity-80' : ''}`}
                        onClick={() => p.imagem_url && setImagemAmpliada(p.imagem_url)}
                      >
                        {p.imagem_url ? (
                          <img src={p.imagem_url} alt={p.nome} className="w-full h-full object-cover" onError={ev => { (ev.target as HTMLImageElement).style.display = 'none' }} />
                        ) : (
                          <ImageOff size={14} className="text-[var(--muted-foreground)]" />
                        )}
                      </div>
                    </td>
                    <td className={`px-3 py-2.5 ${!last ? 'border-b border-[var(--border)]' : ''}`}>
                      <span className="inline-flex items-center gap-1 font-mono text-xs font-bold bg-[var(--muted)] px-2 py-1 rounded"><Tag size={11} />{p.codigo}</span>
                    </td>
                    <td className={`px-3 py-2.5 ${!last ? 'border-b border-[var(--border)]' : ''}`}>
                      <button onClick={() => setFichaAberta(p)} className="flex items-center gap-1.5 hover:text-[var(--primary)] hover:underline underline-offset-2">
                        {p.nome}
                        {p.link_arquivo && <LinkIcon size={11} className="text-[var(--muted-foreground)]" />}
                      </button>
                    </td>
                    <td className={`px-3 py-2.5 ${!last ? 'border-b border-[var(--border)]' : ''}`}>{nomesMateriais(p)}</td>
                    <td className={`px-3 py-2.5 text-[var(--muted-foreground)] ${!last ? 'border-b border-[var(--border)]' : ''}`}>{p.custo_producao ? formatMoney(Number(p.custo_producao)) : '—'}</td>
                    <td className={`px-3 py-2.5 font-semibold ${!last ? 'border-b border-[var(--border)]' : ''}`}>{p.preco_padrao ? formatMoney(Number(p.preco_padrao)) : '—'}</td>
                    <td className={`px-3 py-2.5 ${!last ? 'border-b border-[var(--border)]' : ''}`}>
                      {contagemUso(p.id) > 0 ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400"><TrendingUp size={12} />{contagemUso(p.id)}x</span>
                      ) : (
                        <span className="text-xs text-[var(--muted-foreground)]">—</span>
                      )}
                    </td>
                    <td className={`px-3 py-2.5 ${!last ? 'border-b border-[var(--border)]' : ''}`}>
                      {confirmandoId === p.id ? (
                        <InlineConfirm onCancel={() => setConfirmandoId(null)} onConfirm={() => excluir(p.id)} />
                      ) : (
                        <div className="flex gap-1">
                          <button onClick={() => abrirDuplicado(p)} title="Duplicar" className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-[var(--muted)]"><Copy size={13} /></button>
                          <button onClick={() => abrirEdicao(p)} className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-[var(--muted)]"><Pencil size={13} /></button>
                          <button onClick={() => setConfirmandoId(p.id)} className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-red-50 hover:text-red-600"><Trash2 size={13} /></button>
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Card>
      )}

      {/* FICHA DO PRODUTO (view) */}
      <Modal
        open={!!fichaAberta}
        onClose={() => setFichaAberta(null)}
        title={fichaAberta?.nome ?? ''}
        footer={
          <>
            <Button variant="ghost" onClick={() => setFichaAberta(null)}>Fechar</Button>
            {fichaAberta && <Button variant="primary" onClick={() => abrirEdicao(fichaAberta)}><Pencil size={14} />Editar</Button>}
          </>
        }
      >
        {fichaAberta && (
          <div className="flex flex-col gap-3">
            {fichaAberta.imagem_url && (
              <img
                src={fichaAberta.imagem_url}
                alt={fichaAberta.nome}
                className="w-full h-40 object-cover rounded-lg cursor-pointer hover:opacity-90"
                onClick={() => setImagemAmpliada(fichaAberta.imagem_url)}
                onError={ev => { (ev.target as HTMLImageElement).style.display = 'none' }}
              />
            )}
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 font-mono text-xs font-bold bg-[var(--muted)] px-2 py-1 rounded w-fit"><Tag size={11} />{fichaAberta.codigo}</span>
              {fichaAberta.categoria && <span className="text-xs font-semibold bg-[var(--accent)] text-[var(--primary)] px-2 py-1 rounded-full">{fichaAberta.categoria}</span>}
              {contagemUso(fichaAberta.id) > 0 && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400"><TrendingUp size={12} />vendido {contagemUso(fichaAberta.id)}x</span>
              )}
            </div>
            <div>
              <div className="text-[11px] font-semibold text-[var(--muted-foreground)] mb-1">Materiais</div>
              {materiaisDoProduto(fichaAberta).length === 0 ? (
                <div className="text-sm">—</div>
              ) : (
                <div className="flex flex-col gap-1">
                  {materiaisDoProduto(fichaAberta).map(l => (
                    <div key={l.id} className="flex justify-between bg-[var(--muted)] rounded px-2.5 py-1.5 text-[13px]">
                      <span>{materiaisApi.find(m => m.id === l.material_id)?.nome ?? '—'}</span>
                      <span className="text-[var(--muted-foreground)]">{l.peso_g}g</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="bg-[var(--muted)] rounded-lg p-3">
                <div className="text-[11px] font-semibold text-[var(--muted-foreground)]">Custo de produção</div>
                <div className="font-bold mt-0.5">{fichaAberta.custo_producao ? formatMoney(Number(fichaAberta.custo_producao)) : '—'}</div>
              </div>
              <div className="bg-[var(--accent)] rounded-lg p-3">
                <div className="text-[11px] font-semibold text-[var(--muted-foreground)]">Preço de venda</div>
                <div className="font-bold mt-0.5 text-[var(--secondary)]">{fichaAberta.preco_padrao ? formatMoney(Number(fichaAberta.preco_padrao)) : '—'}</div>
              </div>
              <div className="bg-[var(--muted)] rounded-lg p-3">
                <div className="text-[11px] font-semibold text-[var(--muted-foreground)]">Tempo de impressão</div>
                <div className="font-bold mt-0.5">{fichaAberta.tempo_impressao_h ? `${fichaAberta.tempo_impressao_h}h` : '—'}</div>
              </div>
            </div>
            {fichaAberta.link_arquivo && (
              <a href={fichaAberta.link_arquivo} target="_blank" rel="noreferrer" className="text-[var(--primary)] underline text-sm flex items-center gap-1.5">
                <LinkIcon size={13} />Abrir arquivo de impressão
              </a>
            )}
            {fichaAberta.descricao && (
              <div className="text-sm text-[var(--muted-foreground)]">{fichaAberta.descricao}</div>
            )}
          </div>
        )}
      </Modal>

      {/* NOVO / EDITAR */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={form.id ? 'Editar produto do catálogo' : 'Novo produto no catálogo'}
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>Cancelar</Button>
            <Button variant="gradient" disabled={salvando} onClick={handleSalvar}><Plus size={15} />{salvando ? 'Salvando...' : 'Salvar'}</Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-x-4">
          <div>
            <Label>Código de referência</Label>
            <div className="flex gap-2">
              <Input placeholder="Ex: PRD-001" value={form.codigo} onChange={e => setForm(f => ({ ...f, codigo: e.target.value.toUpperCase() }))} />
              <button
                type="button"
                onClick={() => setForm(f => ({ ...f, codigo: gerarProximoCodigo() }))}
                title="Gerar código automático"
                className="w-9 h-9 rounded-lg bg-[var(--muted)] text-[var(--muted-foreground)] flex items-center justify-center flex-shrink-0 mb-3"
              >
                <RefreshCw size={14} />
              </button>
            </div>
          </div>
          <div><Label>Nome do produto</Label><Input placeholder="Ex: Vaso decorativo P" value={form.nome} onChange={e => setForm(f => ({ ...f, nome: e.target.value }))} /></div>
        </div>
        <Label>Categoria (opcional)</Label>
        <Input placeholder="Ex: Vaso, Chaveiro, Suporte..." value={form.categoria} onChange={e => setForm(f => ({ ...f, categoria: e.target.value }))} />

        <Label>Materiais (uma linha por cor/filamento)</Label>
        <div className="flex flex-col gap-2 mb-3">
          {materiaisLinhas.map(l => (
            <div key={l.id} className="grid grid-cols-[1fr_90px_28px] gap-2 items-start">
              <Select value={l.material_id} onChange={e => atualizarLinha(l.id, 'material_id', e.target.value)} className="!mb-0">
                <option value="">Selecione o material...</option>
                {materiaisApi.map(m => <option key={m.id} value={m.id}>{m.codigo ? `${m.codigo} — ` : ''}{m.nome}</option>)}
              </Select>
              <Input placeholder="Peso (g)" value={l.peso_g} onChange={e => atualizarLinha(l.id, 'peso_g', e.target.value)} className="!mb-0" />
              <button
                type="button"
                onClick={() => removerLinha(l.id)}
                disabled={materiaisLinhas.length === 1}
                className="w-7 h-9 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:text-red-600 disabled:opacity-20"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setMateriaisLinhas(l => [...l, novaLinhaMaterial()])}
          className="text-xs font-semibold text-[var(--primary)] flex items-center gap-1 mb-3 -mt-1"
        >
          <Plus size={13} />Adicionar outro material/cor
        </button>

        {extrasApi.length > 0 && (
          <>
            <Label>Materiais extras (parafuso, ímã, embalagem...)</Label>
            {extrasLinhas.length > 0 && (
              <div className="flex flex-col gap-2 mb-2">
                {extrasLinhas.map(l => {
                  const ex = extrasApi.find(e => e.id === l.extra_id)
                  return (
                    <div key={l.id} className="grid grid-cols-[1fr_90px_28px] gap-2 items-start">
                      <Select value={l.extra_id} onChange={e => atualizarExtra(l.id, 'extra_id', e.target.value)} className="!mb-0">
                        <option value="">Selecione...</option>
                        {extrasApi.map(e => <option key={e.id} value={e.id}>{e.codigo ? `${e.codigo} — ` : ''}{e.nome} ({e.unidade})</option>)}
                      </Select>
                      <Input placeholder={ex?.unidade ?? 'qtd'} value={l.quantidade} onChange={e => atualizarExtra(l.id, 'quantidade', e.target.value)} className="!mb-0" />
                      <button
                        type="button"
                        onClick={() => setExtrasLinhas(lista => lista.filter(x => x.id !== l.id))}
                        className="w-7 h-9 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:text-red-600"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
            <button
              type="button"
              onClick={() => setExtrasLinhas(l => [...l, novaLinhaExtra()])}
              className="text-xs font-semibold text-[var(--primary)] flex items-center gap-1 mb-3"
            >
              <Plus size={13} />Adicionar material extra
            </button>
          </>
        )}

        <div className="grid grid-cols-2 gap-x-4">
          <div>
            <Label>Tempo impressão (h)</Label>
            <Input
              placeholder="6"
              value={form.tempo_impressao_h}
              onChange={e => {
                setForm(f => ({ ...f, tempo_impressao_h: e.target.value }))
                recalcularPreco(materiaisLinhas, e.target.value)
              }}
            />
          </div>
          <div>
            <Label>Preço de venda (R$)</Label>
            <Input placeholder="0,00" value={form.preco_padrao} onChange={e => setForm(f => ({ ...f, preco_padrao: e.target.value }))} />
          </div>
        </div>
        {custoCalculado > 0 && (
          <div className="flex justify-between items-center bg-[var(--muted)] rounded-lg px-3 py-2 mb-3 text-[13px]">
            <span className="text-[var(--muted-foreground)]">Custo de produção</span>
            <span className="font-semibold">{formatMoney(custoCalculado)}</span>
            <span className="text-[var(--muted-foreground)]">Lucro</span>
            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
              {formatMoney((Number(form.preco_padrao.replace(',', '.')) || 0) - custoCalculado)}
            </span>
          </div>
        )}
        {materiaisLinhas.some(l => l.material_id) ? (
          <div className="text-[11px] text-[var(--muted-foreground)] -mt-2 mb-3">Calculado com seu lucro sobre o custo e custo de energia padrão (Configurações) — pode ajustar na mão.</div>
        ) : (
          <div className="text-[11px] text-amber-600 -mt-2 mb-3">Escolhe um material acima pra calcular o preço sugerido automaticamente.</div>
        )}
        <Label>Link da imagem (opcional)</Label>
        <Input placeholder="https://..." value={form.imagem_url} onChange={e => setForm(f => ({ ...f, imagem_url: e.target.value }))} />
        {form.imagem_url && (
          <img
            src={form.imagem_url}
            alt="Pré-visualização"
            className="w-full h-32 object-cover rounded-lg mb-3 cursor-pointer hover:opacity-80"
            onClick={() => setImagemAmpliada(form.imagem_url)}
            onError={ev => { (ev.target as HTMLImageElement).style.display = 'none' }}
          />
        )}
        <Label>Link do arquivo de impressão (STL/3MF)</Label>
        <Input placeholder="https://..." value={form.link_arquivo} onChange={e => setForm(f => ({ ...f, link_arquivo: e.target.value }))} />
        <Label>Descrição</Label>
        <Input placeholder="Detalhe opcional" value={form.descricao} onChange={e => setForm(f => ({ ...f, descricao: e.target.value }))} />
      </Modal>

      {imagemAmpliada && (
        <div
          className="fixed inset-0 bg-black/80 z-[60] flex items-center justify-center p-8"
          onClick={() => setImagemAmpliada(null)}
        >
          <button
            onClick={() => setImagemAmpliada(null)}
            className="absolute top-5 right-5 w-9 h-9 rounded-full bg-white/10 text-white flex items-center justify-center hover:bg-white/20"
          >
            <X size={18} />
          </button>
          <img src={imagemAmpliada} alt="Imagem ampliada" className="max-w-full max-h-full rounded-lg object-contain" onClick={e => e.stopPropagation()} />
        </div>
      )}
    </div>
  )
}
