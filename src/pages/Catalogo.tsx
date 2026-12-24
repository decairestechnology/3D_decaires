import { useMemo, useState, FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Plus, Pencil, Trash2, Tag, RefreshCw, Link as LinkIcon, X, Search, Copy, TrendingUp, LayoutGrid, List,
  FileText, ShoppingBag, PackagePlus, AlertTriangle, Moon, Sparkles, Store, Percent, ArrowUpRight
} from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { InlineConfirm } from '@/components/ui/InlineConfirm'
import { Label, Input, Select } from '@/components/ui/Input'
import { formatMoney } from '@/components/ui/Money'
import { EstadoVazio } from '@/components/ui/EstadoVazio'
import { useApi } from '@/lib/useApi'
import { api } from '@/lib/api'
import { carregarPreferencias, desgastePorHora, numeroBR, prazo } from '@/lib/settings'
import { calcularCusto, margemReal } from '@/lib/custo'
import { hojeLocal, motivoErro } from '@/lib/financeiro'
import { formatarDataBR } from '@/lib/date'
import { textoHaDias, diasDesde } from '@/lib/pedidos'
import {
  custoAtual, markupEfetivo, precoParaMarkup, lucroNoCanal, vendasPorProduto, situacaoPreco, SituacaoPreco
} from '@/lib/catalogo'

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
interface ItemPedido { catalogo_produto_id?: string | null; quantidade: number; valor_unitario?: number }
interface PedidoApiRow {
  id: string; status: string; criado_em?: string; valor: string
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

type Visao = 'vitrine' | 'tabela'
type Ordem = 'vendido' | 'lucro' | 'margem' | 'recente' | 'preco_asc' | 'preco_desc' | 'nome'
type FiltroSit = 'todos' | 'atencao' | 'parados' | 'campeoes'

const corCategoria = ['#06b6d4', '#8b5cf6', '#f59e0b', '#10b981', '#ec4899', '#3b82f6', '#ef4444', '#14b8a6']
function corDaCategoria(c: string | null) {
  if (!c) return '#94a3b8'
  let h = 0; for (const ch of c) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return corCategoria[h % corCategoria.length]
}
const pct = (v: number | null) => (v === null ? '—' : `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`)

function Foto({ p, classe, onAmpliar }: { p: { nome: string; imagem_url: string | null; categoria: string | null }; classe: string; onAmpliar?: (url: string) => void }) {
  const [erro, setErro] = useState(false)
  if (p.imagem_url && !erro) {
    return <img src={p.imagem_url} alt={p.nome} className={`${classe} object-cover`} onError={() => setErro(true)} onClick={() => p.imagem_url && onAmpliar?.(p.imagem_url)} />
  }
  const cor = corDaCategoria(p.categoria)
  const sigla = p.nome.split(/\s+/).filter(w => w.length > 2 && /^[\p{L}\d]/u.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase() || p.nome.slice(0, 2).toUpperCase()
  return (
    <div className={`${classe} flex items-center justify-center`} style={{ background: `linear-gradient(135deg, ${cor}22, ${cor}55)` }}>
      <span className="text-3xl font-black tracking-tight" style={{ color: cor }}>{sigla}</span>
    </div>
  )
}


export function Catalogo() {
  const navigate = useNavigate()
  const hoje = hojeLocal()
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
  const [ordenacao, setOrdenacao] = useState<Ordem>('vendido')
  const [visao, setVisao] = useState<Visao>(() => { try { return (localStorage.getItem('catalogo_visao') as Visao) || 'vitrine' } catch { return 'vitrine' } })
  const [filtroSit, setFiltroSit] = useState<FiltroSit>('todos')
  const [atualizandoId, setAtualizandoId] = useState<string | null>(null)
  function trocarVisao(v: Visao) { setVisao(v); try { localStorage.setItem('catalogo_visao', v) } catch { /* sem storage */ } }
  const prefs = carregarPreferencias()
  const diasParado = prazo('produtoParado')
  const markupAlvo = numeroBR(prefs.margemPadrao)
  const canais = prefs.canaisVenda.map(c => ({ ...c, taxa: numeroBR(c.percentual) }))

  const usandoMock = !loading && !!error
  const vazio = !loading && !error && data.length === 0
  const produtos = usandoMock ? [] : data

  /**
   * Quantas unidades desse produto já foram pedidas. Varre os itens de cada pedido
   * (formato novo) e cai no campo antigo pra pedidos de antes do multi-item.
   */
  const vendas = useMemo(() => vendasPorProduto(pedidosApi, hoje), [pedidosApi, hoje])
  const contagemUso = (produtoId: string) => vendas[produtoId]?.unidades ?? 0
  const materiaisCalc = useMemo(() => materiaisApi.map(m => ({ id: m.id, precoKg: Number(m.preco_kg) })), [materiaisApi])

  /** Tudo que a tela mostra de cada produto, já calculado com os preços de hoje. */
  const info = useMemo(() => {
    const r: Record<string, { custo: number | null; preco: number; lucro: number | null; margem: number | null; markup: number | null; sit: SituacaoPreco; parado: boolean; diasSemVender: number | null; precoIdeal: number | null }> = {}
    produtos.forEach(p => {
      const custo = custoAtual(p, materiaisCalc, extrasCalc, desgasteMedio, prefs.tarifaKwh) ?? (p.custo_producao ? Number(p.custo_producao) : null)
      const preco = Number(p.preco_padrao ?? 0)
      const v = vendas[p.id]
      const dias = v?.ultimaVenda ? diasDesde(v.ultimaVenda, hoje) : null
      r[p.id] = {
        custo, preco,
        lucro: custo !== null && preco > 0 ? preco - custo : null,
        margem: custo !== null && preco > 0 ? Math.round(margemReal(preco, custo) * 10) / 10 : null,
        markup: custo !== null ? markupEfetivo(preco, custo) : null,
        sit: situacaoPreco(preco, custo, markupAlvo),
        parado: p.ativo && (dias === null || dias > diasParado),
        diasSemVender: dias,
        precoIdeal: custo !== null ? precoParaMarkup(custo, markupAlvo) : null
      }
    })
    return r
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [produtos, materiaisCalc, extrasApi, desgasteMedio, vendas, markupAlvo])
  const precisaAtencao = (id: string) => info[id]?.sit === 'abaixo' || info[id]?.sit === 'prejuizo'
  const campeoes = Object.entries(vendas).filter(([, v]) => v.unidades90 > 0).sort((a, b) => b[1].receita90 - a[1].receita90).slice(0, 3).map(([id]) => id)

  function nomesMateriais(p: ProdutoApiRow) {
    return materiaisDoProduto(p).map(l => materiaisApi.find(m => m.id === l.material_id)?.nome).filter(Boolean).join(' + ') || p.material_nome || '—'
  }

  const categorias = Array.from(new Set(produtos.map(p => p.categoria).filter((c): c is string => !!c))).sort()

  const produtosFiltrados = produtos
    .filter(p => !busca || p.nome.toLowerCase().includes(busca.toLowerCase()) || p.codigo.toLowerCase().includes(busca.toLowerCase()))
    .filter(p => !filtroCategoria || p.categoria === filtroCategoria)
    .filter(p => filtroSit === 'todos' || (filtroSit === 'atencao' && precisaAtencao(p.id)) || (filtroSit === 'parados' && info[p.id]?.parado) || (filtroSit === 'campeoes' && campeoes.includes(p.id)))
    .sort((a, b) => {
      if (ordenacao === 'vendido') return (vendas[b.id]?.receita90 ?? 0) - (vendas[a.id]?.receita90 ?? 0) || contagemUso(b.id) - contagemUso(a.id)
      if (ordenacao === 'lucro') return (info[b.id]?.lucro ?? -1e9) - (info[a.id]?.lucro ?? -1e9)
      if (ordenacao === 'margem') return (info[b.id]?.margem ?? -1e9) - (info[a.id]?.margem ?? -1e9)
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

  /** Atualiza o preço pra voltar ao markup padrão e grava o custo de hoje. */
  async function atualizarPreco(p: ProdutoApiRow) {
    const i = info[p.id]
    if (!i?.precoIdeal || i.custo === null) return
    setAtualizandoId(p.id)
    try {
      await api.patch(`/api/catalogo?id=${p.id}`, { preco_padrao: i.precoIdeal, custo_producao: i.custo })
      reload()
      setFichaAberta(f => (f && f.id === p.id ? { ...f, preco_padrao: String(i.precoIdeal), custo_producao: String(i.custo) } : f))
    } catch (err) { alert('Não deu pra atualizar o preço.\n\nMotivo: ' + motivoErro(err)) } finally { setAtualizandoId(null) }
  }
  const orcar = (p: ProdutoApiRow) => navigate('/orcamento', { state: { catalogoId: p.id } })
  const pedir = (p: ProdutoApiRow) => navigate('/pedidos', { state: { abrirModal: true, catalogoId: p.id } })
  const produzir = (p: ProdutoApiRow) => navigate('/estoque', { state: { novoPronto: p.id, custo: info[p.id]?.custo ?? null } })

  async function excluir(id: string) {
    try { await api.del(`/api/catalogo?id=${id}`); setConfirmandoId(null); reload() }
    catch (err) { console.error('[Excluir] erro:', err); alert('Não deu pra excluir. Confere a conexão com o banco.') }
  }

  const ativos = produtos.filter(p => p.ativo)
  const nAtencao = ativos.filter(p => precisaAtencao(p.id)).length
  const nParados = ativos.filter(p => info[p.id]?.parado).length
  const margens = ativos.map(p => info[p.id]?.margem).filter((m): m is number => m !== null && m !== undefined)
  const margemMedia = margens.length ? margens.reduce((a, b) => a + b, 0) / margens.length : null
  const receita90 = Object.values(vendas).reduce((s, v) => s + v.receita90, 0)
  const ficha = fichaAberta ? produtos.find(p => p.id === fichaAberta.id) ?? fichaAberta : null
  const fi = ficha ? info[ficha.id] : null
  const fv = ficha ? vendas[ficha.id] : undefined

  function SeloSituacao({ id }: { id: string }) {
    const i = info[id]
    if (!i) return null
    if (i.sit === 'prejuizo') return <Badge color="red">dá prejuízo</Badge>
    if (i.sit === 'abaixo') return <Badge color="amber">abaixo do markup</Badge>
    if (i.sit === 'sem_custo') return <Badge color="gray">sem material</Badge>
    if (i.sit === 'sem_preco') return <Badge color="gray">sem preço</Badge>
    return null
  }

  const th = 'text-left text-[var(--muted-foreground)] font-semibold text-xs px-3 py-2.5 border-b border-[var(--border)] whitespace-nowrap'
  const td = 'px-3 py-2.5 border-b border-[var(--border)]'
  const btnIcone = 'w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-[var(--muted)]'

  return (
    <div>
      <div className="flex justify-between items-center mb-4 flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-semibold m-0">Catálogo</h1>
          <p className="text-[var(--muted-foreground)] text-sm mt-0.5">Seus produtos com o custo de hoje, quanto vendem e quanto dão de lucro {usandoMock && '(sem conexão com o banco)'}</p>
        </div>
        <Button variant="gradient" onClick={abrirNovo}><Plus size={15} />Novo produto</Button>
      </div>

      {/* ---- resumo ---- */}
      <div className="flex gap-4 flex-wrap mb-5">
        {[
          { f: 'todos' as FiltroSit, rot: 'Produtos', v: String(ativos.length), sub: `${categorias.length} categoria(s)`, icone: Store, cor: '' },
          { f: 'atencao' as FiltroSit, rot: 'Preço desatualizado', v: String(nAtencao), sub: `abaixo do markup de ${pct(markupAlvo)} com o custo de hoje`, icone: AlertTriangle, cor: nAtencao ? 'text-amber-600 dark:text-amber-400' : '' },
          { f: 'campeoes' as FiltroSit, rot: 'Vendas do catálogo (90 dias)', v: formatMoney(receita90), sub: margemMedia !== null ? `margem real média ${pct(Math.round(margemMedia * 10) / 10)}` : '—', icone: TrendingUp, cor: '' },
          { f: 'parados' as FiltroSit, rot: 'Parados', v: String(nParados), sub: `sem venda há +${diasParado} dias`, icone: Moon, cor: '' }
        ].map(k => {
          const I = k.icone
          return (
            <Card key={k.rot} onClick={() => setFiltroSit(filtroSit === k.f ? 'todos' : k.f)} className={`flex-1 min-w-[200px] !py-3 cursor-pointer hover:border-[var(--primary)] ${filtroSit === k.f && k.f !== 'todos' ? '!border-[var(--primary)] ring-1 ring-[var(--primary)]' : ''}`}>
              <div className="text-xs font-semibold text-[var(--muted-foreground)] flex items-center gap-1.5 mb-1"><I size={13} />{k.rot}</div>
              <div className={`text-2xl font-extrabold ${k.cor}`}>{k.v}</div>
              <div className="text-[11.5px] text-[var(--muted-foreground)] mt-0.5">{k.sub}</div>
            </Card>
          )
        })}
      </div>

      {/* ---- controles ---- */}
      <div className="flex items-center gap-2 mb-3 flex-wrap">
        <div className="relative w-[280px] max-w-full">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]" />
          <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar por nome ou código..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--muted)] text-sm" />
        </div>
        <div className="flex items-center gap-1 bg-[var(--muted)] rounded-lg p-1">
          {([['todos', 'Todos'], ['campeoes', 'Mais vendidos'], ['atencao', 'Preço desatualizado'], ['parados', 'Parados']] as [FiltroSit, string][]).map(([f, rot]) => (
            <button key={f} onClick={() => setFiltroSit(f)} className={`px-3 py-1.5 rounded-md text-xs font-semibold ${filtroSit === f ? 'bg-[var(--primary)] text-[var(--primary-foreground)]' : 'text-[var(--muted-foreground)]'}`}>{rot}</button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Select value={ordenacao} onChange={e => setOrdenacao(e.target.value as Ordem)} className="!mb-0 !w-auto min-w-[170px]">
            <option value="vendido">Mais vendido (90 dias)</option>
            <option value="lucro">Maior lucro por peça</option>
            <option value="margem">Maior margem</option>
            <option value="recente">Mais recente</option>
            <option value="preco_desc">Preço: maior primeiro</option>
            <option value="preco_asc">Preço: menor primeiro</option>
            <option value="nome">Nome (A-Z)</option>
          </Select>
          <div className="flex items-center bg-[var(--muted)] rounded-lg p-1">
            <button onClick={() => trocarVisao('vitrine')} title="Vitrine" className={`w-8 h-7 rounded-md flex items-center justify-center ${visao === 'vitrine' ? 'bg-[var(--card)] text-[var(--primary)] shadow-sm' : 'text-[var(--muted-foreground)]'}`}><LayoutGrid size={15} /></button>
            <button onClick={() => trocarVisao('tabela')} title="Tabela" className={`w-8 h-7 rounded-md flex items-center justify-center ${visao === 'tabela' ? 'bg-[var(--card)] text-[var(--primary)] shadow-sm' : 'text-[var(--muted-foreground)]'}`}><List size={15} /></button>
          </div>
        </div>
      </div>
      {categorias.length > 0 && (
        <div className="flex gap-1.5 flex-wrap mb-4">
          <button onClick={() => setFiltroCategoria('')} className={`px-2.5 py-1 rounded-full text-[12px] font-semibold border ${!filtroCategoria ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-transparent' : 'border-[var(--border)] text-[var(--muted-foreground)]'}`}>Todas</button>
          {categorias.map(c => (
            <button key={c} onClick={() => setFiltroCategoria(filtroCategoria === c ? '' : c)} className={`px-2.5 py-1 rounded-full text-[12px] font-semibold border flex items-center gap-1.5 ${filtroCategoria === c ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-transparent' : 'border-[var(--border)] text-[var(--muted-foreground)]'}`}>
              <span className="w-2 h-2 rounded-full" style={{ background: corDaCategoria(c) }} />{c}
              <span className="opacity-70">{produtos.filter(p => p.categoria === c).length}</span>
            </button>
          ))}
        </div>
      )}

      {vazio ? (
        <Card><EstadoVazio icone={Tag} titulo="Catálogo vazio" descricao="Cadastre produtos com código de referência pra reaproveitar em pedidos e orçamentos." acaoTexto="Cadastrar primeiro produto" onAcao={abrirNovo} /></Card>
      ) : produtosFiltrados.length === 0 ? (
        <Card><div className="text-center py-10 text-sm text-[var(--muted-foreground)]">Nenhum produto nesse filtro{busca ? ` com "${busca}"` : ''}.</div></Card>
      ) : visao === 'vitrine' ? (
        <div className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(250px,1fr))]">
          {produtosFiltrados.map(p => {
            const i = info[p.id]
            const v = vendas[p.id]
            const campeao = campeoes.indexOf(p.id)
            return (
              <Card key={p.id} className={`!p-0 overflow-hidden flex flex-col ${!p.ativo ? 'opacity-60' : ''}`}>
                <div className="relative cursor-pointer" onClick={() => setFichaAberta(p)}>
                  <Foto p={p} classe="w-full h-[150px]" />
                  <div className="absolute top-2 left-2 flex gap-1 flex-wrap">
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold bg-white/90 text-slate-800 px-1.5 py-0.5 rounded shadow-sm"><Tag size={9} />{p.codigo}</span>
                    {campeao >= 0 && <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-amber-400 text-amber-950 px-1.5 py-0.5 rounded shadow-sm"><Sparkles size={9} />#{campeao + 1} em vendas</span>}
                  </div>
                  {p.categoria && <span className="absolute bottom-2 left-2 text-[10.5px] font-bold text-white px-2 py-0.5 rounded-full shadow-sm" style={{ background: corDaCategoria(p.categoria) }}>{p.categoria}</span>}
                  {p.link_arquivo && <span title="Tem arquivo de impressão" className="absolute top-2 right-2 w-6 h-6 rounded-full bg-white/90 text-slate-700 flex items-center justify-center shadow-sm"><LinkIcon size={11} /></span>}
                </div>
                <div className="p-3.5 flex flex-col flex-1">
                  <button onClick={() => setFichaAberta(p)} className="text-left text-[14.5px] font-bold leading-tight hover:text-[var(--primary)]">{p.nome}</button>
                  <div className="text-[11.5px] text-[var(--muted-foreground)] mt-0.5 truncate">{nomesMateriais(p)}{p.tempo_impressao_h ? ` · ${String(p.tempo_impressao_h).replace('.', ',')}h` : ''}</div>
                  <div className="flex items-end justify-between mt-2.5">
                    <div>
                      <div className="text-[22px] font-extrabold leading-none">{i?.preco ? formatMoney(i.preco) : '—'}</div>
                      <div className="text-[11.5px] text-[var(--muted-foreground)] mt-1">custo hoje {i?.custo !== null && i?.custo !== undefined ? formatMoney(i.custo) : '—'}</div>
                    </div>
                    {i?.lucro !== null && i?.lucro !== undefined && (
                      <div className="text-right">
                        <div className={`text-[14px] font-extrabold ${i.lucro < 0 ? 'text-red-600' : 'text-emerald-600 dark:text-emerald-400'}`}>{i.lucro < 0 ? '' : '+'}{formatMoney(i.lucro)}</div>
                        <div className="text-[11px] text-[var(--muted-foreground)]">margem {pct(i.margem)}</div>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap mt-2.5 min-h-[22px]">
                    <SeloSituacao id={p.id} />
                    {v && v.unidades > 0
                      ? <span className="text-[11.5px] text-[var(--muted-foreground)] inline-flex items-center gap-1"><TrendingUp size={11} className="text-emerald-600" />{v.unidades90 > 0 ? `${v.unidades90} vendido${v.unidades90 === 1 ? '' : 's'} em 90d` : `${v.unidades} vendido${v.unidades === 1 ? '' : 's'}`}</span>
                      : <span className="text-[11.5px] text-[var(--muted-foreground)]">nunca vendido</span>}
                    {i?.parado && v && v.unidades > 0 && <Badge color="gray">parado {textoHaDias(i.diasSemVender ?? 0)}</Badge>}
                  </div>
                  {(i?.sit === 'abaixo' || i?.sit === 'prejuizo') && i.precoIdeal && (
                    <button onClick={() => atualizarPreco(p)} disabled={atualizandoId === p.id} className="mt-2 text-[12px] font-semibold text-left text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-lg px-2.5 py-1.5 hover:opacity-90">
                      {atualizandoId === p.id ? 'Atualizando...' : <>Atualizar pra <b>{formatMoney(i.precoIdeal)}</b> (markup {pct(markupAlvo)}) <ArrowUpRight size={12} className="inline" /></>}
                    </button>
                  )}
                  <div className="flex items-center gap-1 mt-auto pt-3">
                    <button onClick={() => orcar(p)} className="text-xs font-semibold px-2.5 h-7 rounded-lg bg-[var(--accent)] text-[var(--primary)] flex items-center gap-1"><FileText size={12} />Orçar</button>
                    <button onClick={() => pedir(p)} className="text-xs font-semibold px-2.5 h-7 rounded-lg border border-[var(--border)] text-[var(--muted-foreground)] hover:text-[var(--primary)] flex items-center gap-1"><ShoppingBag size={12} />Pedido</button>
                    {confirmandoId === p.id ? (
                      <div className="ml-auto"><InlineConfirm onCancel={() => setConfirmandoId(null)} onConfirm={() => excluir(p.id)} /></div>
                    ) : (
                      <div className="ml-auto flex">
                        <button onClick={() => abrirEdicao(p)} title="Editar" className={btnIcone}><Pencil size={13} /></button>
                        <button onClick={() => abrirDuplicado(p)} title="Duplicar" className={btnIcone}><Copy size={13} /></button>
                        <button onClick={() => setConfirmandoId(p.id)} title="Excluir" className={`${btnIcone} hover:!bg-red-50 hover:text-red-600`}><Trash2 size={13} /></button>
                      </div>
                    )}
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      ) : (
        <Card className="p-0 overflow-x-auto">
          <table className="w-full border-collapse text-[13.5px]">
            <thead><tr>
              <th className={th}></th><th className={th}>Produto</th><th className={`${th} text-right`}>Custo hoje</th><th className={`${th} text-right`}>Preço</th>
              <th className={`${th} text-right`}>Lucro</th><th className={`${th} text-right`}>Margem</th><th className={`${th} text-right`}>Vendidos (90d)</th><th className={th}>Situação</th><th className={th}></th>
            </tr></thead>
            <tbody>
              {produtosFiltrados.map(p => {
                const i = info[p.id]
                const v = vendas[p.id]
                return (
                  <tr key={p.id} className={`hover:bg-[var(--muted)] [&:last-child>td]:border-b-0 ${!p.ativo ? 'opacity-60' : ''}`}>
                    <td className={`${td} w-[52px]`}><div className="w-10 h-10 rounded-lg overflow-hidden cursor-pointer"><Foto p={p} classe="w-10 h-10 [&_span]:!text-sm" /></div></td>
                    <td className={td}>
                      <button onClick={() => setFichaAberta(p)} className="text-left hover:text-[var(--primary)]">
                        <div className="font-semibold flex items-center gap-1.5">{p.nome}{p.link_arquivo && <LinkIcon size={11} className="text-[var(--muted-foreground)]" />}</div>
                        <div className="text-[11.5px] text-[var(--muted-foreground)]"><span className="font-mono font-bold">{p.codigo}</span>{p.categoria ? ` · ${p.categoria}` : ''} · {nomesMateriais(p)}</div>
                      </button>
                    </td>
                    <td className={`${td} text-right whitespace-nowrap text-[var(--muted-foreground)]`}>{i?.custo !== null && i?.custo !== undefined ? formatMoney(i.custo) : '—'}</td>
                    <td className={`${td} text-right whitespace-nowrap font-semibold`}>{i?.preco ? formatMoney(i.preco) : '—'}</td>
                    <td className={`${td} text-right whitespace-nowrap font-semibold ${i?.lucro !== null && i?.lucro !== undefined && i.lucro < 0 ? 'text-red-600' : 'text-emerald-600 dark:text-emerald-400'}`}>{i?.lucro !== null && i?.lucro !== undefined ? formatMoney(i.lucro) : '—'}</td>
                    <td className={`${td} text-right whitespace-nowrap`}>{pct(i?.margem ?? null)}</td>
                    <td className={`${td} text-right whitespace-nowrap`}>{v?.unidades90 ? <span className="font-semibold">{v.unidades90} <span className="text-[var(--muted-foreground)] font-normal">({formatMoney(v.receita90)})</span></span> : <span className="text-[var(--muted-foreground)]">—</span>}</td>
                    <td className={td}><div className="flex gap-1 flex-wrap"><SeloSituacao id={p.id} />{i?.parado && <Badge color="gray">{v?.unidades ? 'parado' : 'nunca vendido'}</Badge>}</div></td>
                    <td className={td}>
                      {confirmandoId === p.id ? <InlineConfirm onCancel={() => setConfirmandoId(null)} onConfirm={() => excluir(p.id)} /> : (
                        <div className="flex gap-1 justify-end">
                          <button onClick={() => orcar(p)} title="Fazer orçamento" className={btnIcone}><FileText size={13} /></button>
                          <button onClick={() => abrirEdicao(p)} title="Editar" className={btnIcone}><Pencil size={13} /></button>
                          <button onClick={() => abrirDuplicado(p)} title="Duplicar" className={btnIcone}><Copy size={13} /></button>
                          <button onClick={() => setConfirmandoId(p.id)} title="Excluir" className={`${btnIcone} hover:!bg-red-50 hover:text-red-600`}><Trash2 size={13} /></button>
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

      {/* ---- FICHA DO PRODUTO ---- */}
      <Modal open={!!ficha} onClose={() => setFichaAberta(null)} title={ficha?.nome ?? ''} largura="lg"
        footer={ficha && (
          <div className="flex items-center gap-2 w-full flex-wrap">
            <Button variant="ghost" onClick={() => abrirEdicao(ficha)}><Pencil size={14} />Editar</Button>
            <div className="ml-auto flex gap-2 flex-wrap">
              <Button variant="ghost" onClick={() => produzir(ficha)}><PackagePlus size={14} />Produzir pro estoque</Button>
              <Button variant="ghost" onClick={() => pedir(ficha)}><ShoppingBag size={14} />Novo pedido</Button>
              <Button variant="gradient" onClick={() => orcar(ficha)}><FileText size={14} />Fazer orçamento</Button>
            </div>
          </div>
        )}>
        {ficha && fi && (
          <div className="flex flex-col gap-4">
            <div className="flex gap-4">
              <div className="w-[150px] h-[150px] rounded-xl overflow-hidden flex-shrink-0 cursor-pointer"><Foto p={ficha} classe="w-[150px] h-[150px]" onAmpliar={setImagemAmpliada} /></div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1 font-mono text-xs font-bold bg-[var(--muted)] px-2 py-1 rounded"><Tag size={11} />{ficha.codigo}</span>
                  {ficha.categoria && <span className="text-xs font-bold text-white px-2 py-0.5 rounded-full" style={{ background: corDaCategoria(ficha.categoria) }}>{ficha.categoria}</span>}
                  <SeloSituacao id={ficha.id} />
                </div>
                <div className="text-[13px] text-[var(--muted-foreground)] mt-2">
                  {materiaisDoProduto(ficha).map(l => `${materiaisApi.find(m => m.id === l.material_id)?.nome ?? '—'} ${l.peso_g}g`).join(' + ') || 'Sem material cadastrado'}
                  {ficha.tempo_impressao_h ? ` · ${String(ficha.tempo_impressao_h).replace('.', ',')}h de impressão` : ''}
                </div>
                {ficha.descricao && <div className="text-[13px] mt-1.5">{ficha.descricao}</div>}
                {ficha.link_arquivo && <a href={ficha.link_arquivo} target="_blank" rel="noreferrer" className="text-[var(--primary)] text-[13px] font-semibold flex items-center gap-1.5 mt-2 hover:underline"><LinkIcon size={13} />Abrir arquivo de impressão</a>}
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
              {[
                { rot: 'Custo hoje', v: fi.custo !== null ? formatMoney(fi.custo) : '—', sub: ficha.custo_producao && fi.custo !== null && Math.abs(Number(ficha.custo_producao) - fi.custo) > 0.05 ? `cadastrado: ${formatMoney(Number(ficha.custo_producao))}` : 'com os preços atuais', cor: '' },
                { rot: 'Preço', v: fi.preco ? formatMoney(fi.preco) : '—', sub: `markup ${pct(fi.markup)}`, cor: '' },
                { rot: 'Lucro por peça', v: fi.lucro !== null ? formatMoney(fi.lucro) : '—', sub: 'vendendo direto', cor: fi.lucro !== null && fi.lucro < 0 ? 'text-red-600' : 'text-emerald-600 dark:text-emerald-400' },
                { rot: 'Margem real', v: pct(fi.margem), sub: 'lucro ÷ preço', cor: '' }
              ].map(k => (
                <div key={k.rot} className="bg-[var(--muted)] rounded-lg p-3">
                  <div className="text-[11px] font-semibold text-[var(--muted-foreground)]">{k.rot}</div>
                  <div className={`text-[17px] font-extrabold mt-0.5 ${k.cor}`}>{k.v}</div>
                  <div className="text-[10.5px] text-[var(--muted-foreground)]">{k.sub}</div>
                </div>
              ))}
            </div>

            {(fi.sit === 'abaixo' || fi.sit === 'prejuizo') && fi.precoIdeal && (
              <div className="flex items-center gap-3 rounded-lg px-3.5 py-3 bg-amber-50 border border-amber-200 dark:bg-amber-950/30 dark:border-amber-900 text-[13px]">
                <AlertTriangle size={16} className="text-amber-600 flex-shrink-0" />
                <div className="flex-1">Com o custo de hoje, o preço está dando markup de <b>{pct(fi.markup)}</b> — abaixo dos seus <b>{pct(markupAlvo)}</b>.</div>
                <Button variant="primary" disabled={atualizandoId === ficha.id} onClick={() => atualizarPreco(ficha)}>{atualizandoId === ficha.id ? 'Atualizando...' : `Usar ${formatMoney(fi.precoIdeal)}`}</Button>
              </div>
            )}

            {fi.custo !== null && (
              <div>
                <div className="text-xs font-bold text-[var(--muted-foreground)] mb-2 flex items-center gap-1.5"><Percent size={13} />PREÇO POR CANAL DE VENDA</div>
                <div className="border border-[var(--border)] rounded-lg overflow-hidden">
                  <table className="w-full text-[13px] border-collapse">
                    <thead><tr className="bg-[var(--muted)]">
                      <th className="text-left font-semibold text-[11.5px] text-[var(--muted-foreground)] px-3 py-2">Canal</th>
                      <th className="text-right font-semibold text-[11.5px] text-[var(--muted-foreground)] px-3 py-2">Taxa</th>
                      <th className="text-right font-semibold text-[11.5px] text-[var(--muted-foreground)] px-3 py-2">Lucro a {fi.preco ? formatMoney(fi.preco) : '—'}</th>
                      <th className="text-right font-semibold text-[11.5px] text-[var(--muted-foreground)] px-3 py-2">Preço pra manter {pct(markupAlvo)}</th>
                    </tr></thead>
                    <tbody>
                      {canais.map(c => {
                        const lucro = fi.preco ? lucroNoCanal(fi.preco, fi.custo as number, c.taxa) : null
                        return (
                          <tr key={c.id} className="border-t border-[var(--border)]">
                            <td className="px-3 py-2 font-semibold">{c.nome}</td>
                            <td className="px-3 py-2 text-right text-[var(--muted-foreground)]">{pct(c.taxa)}</td>
                            <td className={`px-3 py-2 text-right font-semibold ${lucro !== null && lucro < 0 ? 'text-red-600' : ''}`}>{lucro !== null ? formatMoney(lucro) : '—'}</td>
                            <td className="px-3 py-2 text-right font-bold text-[var(--primary)]">{formatMoney(precoParaMarkup(fi.custo as number, markupAlvo, c.taxa))}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="text-[11px] text-[var(--muted-foreground)] mt-1">Taxas e markup vêm de Configurações.</div>
              </div>
            )}

            <div>
              <div className="text-xs font-bold text-[var(--muted-foreground)] mb-2 flex items-center gap-1.5"><TrendingUp size={13} />VENDAS</div>
              {!fv || fv.unidades === 0 ? (
                <div className="text-[13px] text-[var(--muted-foreground)] bg-[var(--muted)] rounded-lg px-3 py-3">Ainda não foi vendido por pedido. Use "Fazer orçamento" ou "Novo pedido" pra começar.</div>
              ) : (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                  {[
                    { rot: 'Unidades vendidas', v: String(fv.unidades), sub: `${fv.unidades90} nos últimos 90 dias` },
                    { rot: 'Faturou', v: formatMoney(fv.receita), sub: `${formatMoney(fv.receita90)} em 90 dias` },
                    { rot: 'Lucro estimado', v: fi.custo !== null ? formatMoney(fv.receita - fv.unidades * fi.custo) : '—', sub: 'com o custo de hoje' },
                    { rot: 'Última venda', v: fv.ultimaVenda ? textoHaDias(diasDesde(fv.ultimaVenda, hoje)) : '—', sub: fv.ultimaVenda ? `${formatarDataBR(fv.ultimaVenda)} · ${fv.pedidos} pedido(s)` : '' }
                  ].map(k => (
                    <div key={k.rot} className="bg-[var(--muted)] rounded-lg p-3">
                      <div className="text-[11px] font-semibold text-[var(--muted-foreground)]">{k.rot}</div>
                      <div className="text-[16px] font-extrabold mt-0.5">{k.v}</div>
                      <div className="text-[10.5px] text-[var(--muted-foreground)]">{k.sub}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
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
            <Label>Materiais de produção (argola, ímã, embalagem...)</Label>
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
              <Plus size={13} />Adicionar material de produção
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
          <div className="text-[11px] text-[var(--muted-foreground)] -mt-2 mb-3">Calculado com seu markup e custo de energia padrão (Configurações) — pode ajustar na mão.</div>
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
