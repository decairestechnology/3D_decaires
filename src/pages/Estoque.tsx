import { useEffect, useMemo, useState, FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  Plus, AlertTriangle, Trash2, Boxes, Banknote, TrendingUp, Pencil, RefreshCw, Tag, Search, ShoppingCart,
  PackagePlus, Clock, MessageCircle, CalendarPlus, CheckCircle2, Flame, Layers, ArrowRight, Package, Wrench
} from 'lucide-react'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Money, formatMoney } from '@/components/ui/Money'
import { Modal } from '@/components/ui/Modal'
import { InlineConfirm } from '@/components/ui/InlineConfirm'
import { Label, Input, Select } from '@/components/ui/Input'
import { useApi } from '@/lib/useApi'
import { api } from '@/lib/api'
import { formatarDataBR } from '@/lib/date'
import { hojeLocal, motivoErro } from '@/lib/financeiro'
import { carregarPreferencias, salvarPreferencias, nomeEmpresa, prazo } from '@/lib/settings'
import { linkWhatsApp } from '@/lib/pedidos'
import { MateriaisProducao } from '@/components/estoque/MateriaisProducao'
import { MateriaisGerais, baixoGeral, qtdGeral, CATEGORIAS_GERAIS, type GeralApiRow } from '@/components/estoque/MateriaisGerais'
import {
  MaterialEstoque, PedidoConsumo, calcularConsumo, listaDeCompras, nivelMaterial, precoMedioAposCompra,
  resumoPerdas, corDoMaterial, tipoDoMaterial, NivelEstoque, DIAS_JANELA_CONSUMO
} from '@/lib/estoque'

interface MaterialApiRow { id: string; nome: string; preco_kg: string; estoque_g: string; capacidade_g: string; alerta_estoque_g: string | null; marca: string | null; codigo?: string | null }
interface ProdutoApiRow { id: string; nome: string; material: string | null; quantidade: number; custo_unitario: string; preco_venda: string; catalogo_produto_id: string | null }
interface CatalogoApiRow {
  id: string; codigo: string; nome: string; preco_padrao: string | null
  materiais_padrao: { material_id: string; peso_g: number }[] | null
  material_id: string | null; peso_padrao_g: string | null; ativo: boolean
}
interface PerdaApiRow { id: string; peso_perdido_g: string; motivo: string | null; custo: string | null; data: string; material_id: string | null; material_nome: string | null }
interface ExtraApiRow { id: string; nome: string; codigo: string | null; unidade: string; quantidade: string; quantidade_usada: string; custo_total: string; alerta_estoque_baixo: string }

type Aba = 'filamentos' | 'producao' | 'gerais' | 'compras' | 'perdas' | 'produtos'
type FiltroNivel = 'todos' | NivelEstoque

const corNivel: Record<NivelEstoque, { badge: 'red' | 'amber' | 'green'; label: string; bar: string }> = {
  baixo: { badge: 'red', label: 'Baixo', bar: 'var(--destructive)' },
  medio: { badge: 'amber', label: 'Médio', bar: '#F59E0B' },
  ok: { badge: 'green', label: 'OK', bar: '#10B981' }
}
const mesesCurtos = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const g2txt = (g: number) => (Math.abs(g) >= 1000 ? `${(g / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}\u00A0kg` : `${Math.round(g)}\u00A0g`)
const lerNum = (v: string) => Number(String(v).replace(/\./g, '').replace(',', '.')) || 0

const formMaterialVazio = { id: '', codigo: '', nome: '', marca: '', preco_kg: '', estoque_g: '1000', capacidade_g: '1000', alerta_estoque_g: '', lancar_despesa: false, valor_compra: '' }
const formProdutoVazio = { id: '', nome: '', material: '', quantidade: '1', custo_unitario: '', preco_venda: '', catalogo_produto_id: '' }
const formPerdaVazio = { id: '', material_id: '', peso_perdido_g: '', motivo: '', custo: '', data: '' }
const formCompraVazio = { material_id: '', rolos: '1', gramas: '1000', valor: '', data: '', lancar: true, forma: 'pix' }

function Bolinha({ nome, tamanho = 30 }: { nome: string; tamanho?: number }) {
  const cor = corDoMaterial(nome)
  return (
    <span
      className="rounded-full flex-shrink-0 border border-black/10 shadow-inner"
      style={{ width: tamanho, height: tamanho, background: cor ?? 'repeating-linear-gradient(45deg,#e5e7eb,#e5e7eb 4px,#f3f4f6 4px,#f3f4f6 8px)' }}
    />
  )
}

export function Estoque() {
  const navigate = useNavigate()
  const hoje = hojeLocal()
  const [aba, setAba] = useState<Aba>(() => ((window.history.state?.usr as { aba?: Aba } | null)?.aba) ?? 'filamentos')
  const [modalOpen, setModalOpen] = useState(false)
  const [modalPerdaOpen, setModalPerdaOpen] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [confirmandoId, setConfirmandoId] = useState<string | null>(null)
  const [formMaterial, setFormMaterial] = useState(formMaterialVazio)
  const [formProduto, setFormProduto] = useState(formProdutoVazio)
  const [formPerda, setFormPerda] = useState(formPerdaVazio)
  const [formCompra, setFormCompra] = useState(formCompraVazio)
  const [modalCompra, setModalCompra] = useState(false)
  const [buscaMat, setBuscaMat] = useState('')
  const [filtroNivel, setFiltroNivel] = useState<FiltroNivel>('todos')
  const [prefs, setPrefs] = useState(carregarPreferencias)
  const [aviso, setAviso] = useState<string | null>(null)

  const { data: matApi, loading: matLoading, error: matError, reload: reloadMat } = useApi<MaterialApiRow[]>('/api/materiais', [])
  const { data: prodApi, reload: reloadProd } = useApi<ProdutoApiRow[]>('/api/produtos-prontos', [])
  const { data: perdasApi, reload: reloadPerdas } = useApi<PerdaApiRow[]>('/api/perdas', [])
  const { data: catalogoData } = useApi<CatalogoApiRow[]>('/api/catalogo', [])
  const { data: pedidosApi } = useApi<PedidoConsumo[]>('/api/pedidos', [])
  const { data: extrasApi, reload: reloadExtras } = useApi<ExtraApiRow[]>('/api/custos?tipo=extras', [])
  const { data: geraisApi, reload: reloadGerais } = useApi<GeralApiRow[]>('/api/materiais?recurso=gerais', [])
  // Botão "Novo" do topo abre o cadastro dentro da aba de materiais (contador muda = abrir)
  const [novoProducao, setNovoProducao] = useState(0)
  const [novoGeral, setNovoGeral] = useState(0)
  const catalogoApi = catalogoData.filter(p => p.ativo)
  // Veio do Catálogo ("Produzir pro estoque"): abre o cadastro de produto pronto já preenchido.
  const location = useLocation()
  const estadoNav = location.state as { novoPronto?: string; custo?: number | null } | null
  const [prontoPendente, setProntoPendente] = useState<string | null>(() => estadoNav?.novoPronto ?? null)
  useEffect(() => {
    if (!prontoPendente || catalogoData.length === 0 || matApi.length === 0) return
    setAba('produtos'); setFormProduto(formProdutoVazio); setModalOpen(true)
    aplicarCatalogo(prontoPendente)
    // custo completo (filamento + energia + falhas + desgaste...) que o Catálogo calculou
    const custoCompleto = estadoNav?.custo
    if (custoCompleto && custoCompleto > 0) setFormProduto(f => ({ ...f, custo_unitario: custoCompleto.toFixed(2).replace('.', ',') }))
    setProntoPendente(null); window.history.replaceState({}, '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prontoPendente, catalogoData, matApi])

  const matVazio = !matLoading && !matError && matApi.length === 0
  const materiais = useMemo(() => matApi.map(m => ({
    id: m.id, codigo: m.codigo ?? '', nome: m.nome, marca: m.marca ?? '',
    estoqueG: Number(m.estoque_g), capacidadeG: Number(m.capacidade_g) || 1000, precoKg: Number(m.preco_kg),
    alertaG: m.alerta_estoque_g ? Number(m.alerta_estoque_g) : null
  })), [matApi])
  const produtos = prodApi.map(p => ({ id: p.id, nome: p.nome, material: p.material ?? '', quantidade: p.quantidade, custoUnitario: Number(p.custo_unitario), precoVenda: Number(p.preco_venda), catalogoProdutoId: p.catalogo_produto_id }))
  const perdas = perdasApi.map(p => ({ id: p.id, data: p.data, materialId: p.material_id ?? '', material: p.material_nome ?? '—', peso: Number(p.peso_perdido_g), motivo: p.motivo ?? '—', custo: Number(p.custo ?? 0) }))

  // ---- contas
  const consumo = useMemo(() => calcularConsumo(materiais as MaterialEstoque[], pedidosApi, perdasApi, hoje), [materiais, pedidosApi, perdasApi, hoje])
  const compras = useMemo(() => listaDeCompras(materiais as MaterialEstoque[], consumo, prazo('estoqueAcabando'), prazo('coberturaCompra')), [materiais, consumo])
  const extrasBaixos = extrasApi
    .map(e => ({ ...e, saldo: Number(e.quantidade) - Number(e.quantidade_usada), alerta: Number(e.alerta_estoque_baixo) }))
    .filter(e => e.alerta > 0 && e.saldo <= e.alerta)
  const geraisBaixos = geraisApi.filter(baixoGeral)
  const paraComprar = compras.length + extrasBaixos.length + geraisBaixos.length
  const rPerdas = useMemo(() => resumoPerdas(perdasApi, pedidosApi, hoje), [perdasApi, pedidosApi, hoje])
  const valorFilamento = materiais.reduce((s, m) => s + Math.max(m.estoqueG, 0) / 1000 * m.precoKg, 0)
  const totalG = materiais.reduce((s, m) => s + Math.max(m.estoqueG, 0), 0)
  const totalCompra = compras.reduce((s, c) => s + c.custoEstimado, 0)
  const falhasOrcamento = Number(String(prefs.percentualFalhas).replace(',', '.')) || 0

  const termoMat = buscaMat.trim().toLowerCase()
  const materiaisFiltrados = materiais
    .filter(m => !termoMat || m.nome.toLowerCase().includes(termoMat) || m.codigo.toLowerCase().includes(termoMat) || m.marca.toLowerCase().includes(termoMat))
    .filter(m => filtroNivel === 'todos' || nivelMaterial(m, consumo[m.id]?.livreG ?? m.estoqueG) === filtroNivel)
  const porTipo = useMemo(() => {
    const g = new Map<string, typeof materiaisFiltrados>()
    materiaisFiltrados.forEach(m => { const t = tipoDoMaterial(m.nome); g.set(t, [...(g.get(t) ?? []), m]) })
    return [...g.entries()].sort((a, b) => b[1].length - a[1].length)
  }, [materiaisFiltrados])
  const contaNivel = (n: FiltroNivel) => materiais.filter(m => n === 'todos' || nivelMaterial(m, consumo[m.id]?.livreG ?? m.estoqueG) === n).length

  function gerarProximoCodigoMaterial() {
    const numeros = materiais.map(m => m.codigo.match(/^FIL-(\d+)$/)).filter((m): m is RegExpMatchArray => !!m).map(m => Number(m[1]))
    return `FIL-${String(numeros.length > 0 ? Math.max(...numeros) + 1 : 1).padStart(3, '0')}`
  }

  // ---- material
  function abrirNovo() {
    if (aba === 'produtos') setFormProduto(formProdutoVazio)
    else setFormMaterial({ ...formMaterialVazio, codigo: gerarProximoCodigoMaterial() })
    setModalOpen(true)
  }
  const editandoProduto = aba === 'produtos'
  function abrirEdicaoMaterial(m: typeof materiais[number]) {
    setFormMaterial({ id: m.id, codigo: m.codigo, nome: m.nome, marca: m.marca ?? '', preco_kg: String(m.precoKg).replace('.', ','), estoque_g: String(m.estoqueG), capacidade_g: String(m.capacidadeG), alerta_estoque_g: m.alertaG ? String(m.alertaG) : '', lancar_despesa: false, valor_compra: '' })
    setModalOpen(true)
  }
  function abrirEdicaoProduto(p: typeof produtos[number]) {
    setFormProduto({ id: p.id, nome: p.nome, material: p.material, quantidade: String(p.quantidade), custo_unitario: String(p.custoUnitario).replace('.', ','), preco_venda: String(p.precoVenda).replace('.', ','), catalogo_produto_id: p.catalogoProdutoId ?? '' })
    setModalOpen(true)
  }
  function aplicarCatalogo(catalogoId: string) {
    if (!catalogoId) { setFormProduto(f => ({ ...f, catalogo_produto_id: '' })); return }
    const prod = catalogoApi.find(p => p.id === catalogoId)
    if (!prod) return
    const linhas = prod.materiais_padrao && prod.materiais_padrao.length > 0
      ? prod.materiais_padrao
      : (prod.material_id && prod.peso_padrao_g ? [{ material_id: prod.material_id, peso_g: Number(prod.peso_padrao_g) }] : [])
    const nomesMat = linhas.map(l => materiais.find(m => m.id === l.material_id)?.nome).filter(Boolean).join(' + ')
    const custo = linhas.reduce((s, l) => s + (Number(l.peso_g) / 1000) * (materiais.find(m => m.id === l.material_id)?.precoKg ?? 0), 0)
    setFormProduto(f => ({
      ...f, catalogo_produto_id: prod.id, nome: prod.nome, material: nomesMat || f.material,
      custo_unitario: custo > 0 ? custo.toFixed(2).replace('.', ',') : f.custo_unitario,
      preco_venda: prod.preco_padrao ? String(prod.preco_padrao).replace('.', ',') : f.preco_venda
    }))
  }

  async function handleSalvarMaterial(e?: FormEvent) {
    e?.preventDefault()
    if (!formMaterial.nome.trim()) return
    setSalvando(true)
    try {
      const payload = {
        nome: formMaterial.nome, codigo: formMaterial.codigo.trim().toUpperCase() || null, marca: formMaterial.marca || null,
        preco_kg: lerNum(formMaterial.preco_kg), estoque_g: Number(formMaterial.estoque_g) || 0,
        capacidade_g: Number(formMaterial.capacidade_g) || 1000,
        alerta_estoque_g: formMaterial.alerta_estoque_g ? Number(formMaterial.alerta_estoque_g) : null
      }
      if (formMaterial.id) await api.patch(`/api/materiais?id=${formMaterial.id}`, payload)
      else {
        await api.post('/api/materiais', payload)
        if (formMaterial.lancar_despesa) {
          const valor = lerNum(formMaterial.valor_compra) || lerNum(formMaterial.preco_kg) * (Number(formMaterial.estoque_g) || 0) / 1000
          if (valor > 0) {
            await api.post('/api/lancamentos', { data: hoje, descricao: `Compra de filamento — ${formMaterial.nome}`, tipo: 'despesa', valor, categoria: 'materiais' })
          }
        }
      }
      setModalOpen(false); setFormMaterial(formMaterialVazio); reloadMat()
    } catch (err) { alert('Não deu pra salvar.\n\nMotivo: ' + motivoErro(err)) } finally { setSalvando(false) }
  }

  async function handleSalvarProduto(e?: FormEvent) {
    e?.preventDefault()
    if (!formProduto.nome.trim()) return
    setSalvando(true)
    try {
      const payload = {
        nome: formProduto.nome, material: formProduto.material || null, quantidade: Number(formProduto.quantidade) || 0,
        custo_unitario: lerNum(formProduto.custo_unitario), preco_venda: lerNum(formProduto.preco_venda),
        catalogo_produto_id: formProduto.catalogo_produto_id || null
      }
      if (formProduto.id) await api.patch(`/api/produtos-prontos?id=${formProduto.id}`, payload)
      else {
        const r = await api.post<{ somado_em_existente?: boolean; quantidade: number; nome: string }>('/api/produtos-prontos', payload)
        if (r?.somado_em_existente) alert(`Somado no estoque! "${r.nome}" agora tem ${r.quantidade} unidade(s).`)
      }
      setModalOpen(false); setFormProduto(formProdutoVazio); reloadProd()
    } catch (err) { alert('Não deu pra salvar.\n\nMotivo: ' + motivoErro(err)) } finally { setSalvando(false) }
  }

  // ---- perdas
  function abrirNovaPerda() { setFormPerda({ ...formPerdaVazio, material_id: materiais[0]?.id ?? '', data: hoje }); setModalPerdaOpen(true) }
  function abrirEdicaoPerda(p: typeof perdas[number]) {
    setFormPerda({ id: p.id, material_id: p.materialId, peso_perdido_g: String(p.peso), motivo: p.motivo === '—' ? '' : p.motivo, custo: String(p.custo).replace('.', ','), data: p.data.slice(0, 10) })
    setModalPerdaOpen(true)
  }
  function recalcularCustoPerda(materialId: string, pesoStr: string, atual: string) {
    const precoKg = materiais.find(m => m.id === materialId)?.precoKg ?? 0
    const c = (lerNum(pesoStr) / 1000) * precoKg
    return c ? c.toFixed(2).replace('.', ',') : atual
  }
  async function handleSalvarPerda(e?: FormEvent) {
    e?.preventDefault()
    if (!formPerda.material_id || !formPerda.peso_perdido_g) return
    setSalvando(true)
    try {
      const payload = { material_id: formPerda.material_id, peso_perdido_g: lerNum(formPerda.peso_perdido_g), motivo: formPerda.motivo || null, custo: lerNum(formPerda.custo), data: formPerda.data || hoje }
      if (formPerda.id) await api.patch(`/api/perdas?id=${formPerda.id}`, payload)
      else await api.post('/api/perdas', payload)
      setModalPerdaOpen(false); setFormPerda(formPerdaVazio); reloadPerdas(); reloadMat()
    } catch (err) { alert('Não deu pra salvar.\n\nMotivo: ' + motivoErro(err)) } finally { setSalvando(false) }
  }
  function usarTaxaNoOrcamento() {
    if (rPerdas.taxa === null) return
    const novo = { ...prefs, percentualFalhas: String(rPerdas.taxa).replace('.', ',') }
    salvarPreferencias(novo); setPrefs(novo)
    setAviso(`Pronto: o Orçamento agora usa ${String(rPerdas.taxa).replace('.', ',')}% de falhas.`)
  }

  // ---- compra
  function abrirCompra(materialId?: string, rolos = 1) {
    const m = materiais.find(x => x.id === materialId) ?? materiais[0]
    if (!m) return
    const gramas = rolos * m.capacidadeG
    setFormCompra({ ...formCompraVazio, material_id: m.id, rolos: String(rolos), gramas: String(gramas), valor: (gramas / 1000 * m.precoKg).toFixed(2).replace('.', ','), data: hoje })
    setModalCompra(true)
  }
  const mCompra = materiais.find(m => m.id === formCompra.material_id)
  const precoPrevisto = mCompra ? precoMedioAposCompra(mCompra.estoqueG, mCompra.precoKg, Number(formCompra.gramas) || 0, lerNum(formCompra.valor)) : 0
  async function salvarCompra() {
    if (!mCompra || !(Number(formCompra.gramas) > 0)) return
    setSalvando(true)
    try {
      const r = await api.post<{ preco_anterior: number; preco_novo: number }>('/api/materiais?acao=compra', {
        material_id: mCompra.id, gramas: Number(formCompra.gramas), valor_pago: lerNum(formCompra.valor),
        data: formCompra.data || hoje, lancar_despesa: formCompra.lancar, forma_pagamento: formCompra.forma
      })
      setModalCompra(false); reloadMat()
      setAviso(`${mCompra.nome}: +${g2txt(Number(formCompra.gramas))} no estoque` +
        (r && Number(r.preco_novo) !== Number(r.preco_anterior) ? ` · preço médio ${formatMoney(Number(r.preco_anterior))} → ${formatMoney(Number(r.preco_novo))}/kg` : '') +
        (formCompra.lancar && lerNum(formCompra.valor) > 0 ? ' · despesa lançada no Financeiro' : ''))
    } catch (err) { alert('Não deu pra registrar a compra.\n\nMotivo: ' + motivoErro(err)) } finally { setSalvando(false) }
  }

  // ---- lista de compras
  function textoLista() {
    const linhas = compras.map(c => `• ${c.material.nome}${c.material.marca ? ` (${c.material.marca})` : ''}: ${c.rolos} rolo${c.rolos > 1 ? 's' : ''} de ${g2txt(c.material.capacidadeG)} — ~${formatMoney(c.custoEstimado)}`)
    const extras = extrasBaixos.map(e => `• ${e.nome}: repor (tem ${e.saldo} ${e.unidade})`)
    const gerais = geraisBaixos.map(g => `• ${g.nome}: repor (tem ${String(qtdGeral(g)).replace('.', ',')} ${g.unidade})`)
    return [`🛒 Lista de compras — ${nomeEmpresa()}`, '', ...(linhas.length ? ['Filamentos:', ...linhas] : []), ...(extras.length ? ['', 'Materiais de produção:', ...extras] : []), ...(gerais.length ? ['', 'Uso geral:', ...gerais] : []),
      '', `Total estimado (filamentos): ${formatMoney(totalCompra)}`].join('\n')
  }
  async function agendarCompra() {
    try {
      const amanha = new Date(Date.parse(hoje + 'T12:00:00')); amanha.setDate(amanha.getDate() + 1)
      await api.post('/api/agenda', {
        data: amanha.toISOString().slice(0, 10), titulo: `Comprar filamento (${compras.length} ${compras.length === 1 ? 'item' : 'itens'})`,
        descricao: compras.map(c => `${c.material.nome}: ${c.rolos} rolo(s)`).join(' · ').slice(0, 480), tipo: 'compra'
      })
      setAviso('Compra agendada pra amanhã na Agenda.')
    } catch (err) { alert('Não deu pra agendar.\n\nMotivo: ' + motivoErro(err)) }
  }

  async function excluirMaterial(id: string) {
    try { await api.del(`/api/materiais?id=${id}`); setConfirmandoId(null); reloadMat() }
    catch (err) { alert('Não deu pra excluir.\n\nMotivo: ' + motivoErro(err)) }
  }
  async function excluirProduto(id: string) {
    try { await api.del(`/api/produtos-prontos?id=${id}`); setConfirmandoId(null); reloadProd() }
    catch (err) { alert('Não deu pra excluir.\n\nMotivo: ' + motivoErro(err)) }
  }
  async function excluirPerda(id: string) {
    try { await api.del(`/api/perdas?id=${id}`); setConfirmandoId(null); reloadPerdas(); reloadMat() }
    catch (err) { alert('Não deu pra excluir.\n\nMotivo: ' + motivoErro(err)) }
  }

  const th = 'text-left text-[var(--muted-foreground)] font-semibold text-xs px-3 py-2.5 border-b border-[var(--border)] whitespace-nowrap'
  const td = 'px-3 py-2.5 border-b border-[var(--border)]'

  return (
    <div>
      <div className="flex justify-between items-center mb-4 flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-semibold m-0">Estoque</h1>
          <p className="text-[var(--muted-foreground)] text-sm mt-0.5">Filamentos, materiais, compras, perdas e produtos prontos</p>
        </div>
        <div className="flex gap-2">
          {(aba === 'filamentos' || aba === 'compras') && materiais.length > 0 && <Button variant="ghost" onClick={() => abrirCompra()}><PackagePlus size={15} />Registrar compra de filamento</Button>}
          <Button variant="gradient" onClick={aba === 'perdas' ? abrirNovaPerda : aba === 'producao' ? () => setNovoProducao(n => n + 1) : aba === 'gerais' ? () => setNovoGeral(n => n + 1) : abrirNovo}>
            <Plus size={15} />{aba === 'produtos' ? 'Novo produto pronto' : aba === 'perdas' ? 'Registrar perda' : aba === 'producao' ? 'Novo material de produção' : aba === 'gerais' ? 'Novo material de uso geral' : 'Novo filamento'}
          </Button>
        </div>
      </div>

      {aviso && (
        <div className="mb-4 flex items-center gap-2 rounded-lg px-3.5 py-2.5 text-[13px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900">
          <CheckCircle2 size={15} />{aviso}
          <button onClick={() => setAviso(null)} className="ml-auto text-xs opacity-70 hover:opacity-100">fechar</button>
        </div>
      )}

      {/* ---- resumo ---- */}
      <div className="flex gap-4 flex-wrap mb-5">
        {[
          { rot: 'Valor em filamento', v: formatMoney(valorFilamento), sub: `${g2txt(totalG)} em ${materiais.length} material(is)`, icone: Banknote, cor: '', aba: 'filamentos' as Aba },
          { rot: 'Para comprar', v: String(paraComprar), sub: compras.length ? `~${formatMoney(totalCompra)} em filamento${extrasBaixos.length + geraisBaixos.length ? ` + ${extrasBaixos.length + geraisBaixos.length} material(is)` : ''}` : paraComprar ? `${paraComprar} material(is) no mínimo` : 'nada urgente', icone: ShoppingCart, cor: compras.length ? 'text-amber-600 dark:text-amber-400' : '', aba: 'compras' as Aba },
          { rot: 'Perdas (90 dias)', v: g2txt(rPerdas.perdidoG), sub: `${formatMoney(rPerdas.custo)}${rPerdas.taxa !== null ? ` · ${String(rPerdas.taxa).replace('.', ',')}% de falha` : ''}`, icone: Flame, cor: '', aba: 'perdas' as Aba },
          { rot: 'Produtos prontos', v: String(produtos.reduce((s, p) => s + p.quantidade, 0)), sub: `${formatMoney(produtos.reduce((s, p) => s + p.precoVenda * p.quantidade, 0))} pra vender`, icone: Boxes, cor: '', aba: 'produtos' as Aba }
        ].map(k => {
          const I = k.icone
          return (
            <Card key={k.rot} onClick={() => setAba(k.aba)} className={`flex-1 min-w-[190px] !py-3 cursor-pointer hover:border-[var(--primary)] ${aba === k.aba ? '!border-[var(--primary)] ring-1 ring-[var(--primary)]' : ''}`}>
              <div className="text-xs font-semibold text-[var(--muted-foreground)] flex items-center gap-1.5 mb-1"><I size={13} />{k.rot}</div>
              <div className={`text-2xl font-extrabold ${k.cor}`}>{k.v}</div>
              <div className="text-[11.5px] text-[var(--muted-foreground)] mt-0.5">{k.sub}</div>
            </Card>
          )
        })}
      </div>

      <div className="flex items-center gap-1 bg-[var(--muted)] rounded-lg p-1 mb-4 w-fit">
        {([['filamentos', 'Filamentos', Layers], ['producao', 'Materiais de produção', Package], ['gerais', 'Uso geral', Wrench], ['compras', 'Lista de compras', ShoppingCart], ['perdas', 'Perdas', Flame], ['produtos', 'Produtos prontos', Boxes]] as [Aba, string, typeof Layers][]).map(([a, rot, I]) => (
          <button key={a} onClick={() => setAba(a)} className={`px-3.5 py-1.5 rounded-md text-[13px] font-semibold flex items-center gap-1.5 ${aba === a ? 'bg-[var(--primary)] text-[var(--primary-foreground)]' : 'text-[var(--muted-foreground)]'}`}>
            <I size={14} />{rot}
            {a === 'compras' && paraComprar > 0 && (
              <span className={`text-[10.5px] rounded-full px-1.5 ${aba === a ? 'bg-white/25' : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'}`}>{paraComprar}</span>
            )}
          </button>
        ))}
      </div>

      {/* ================= MATERIAIS ================= */}
      {aba === 'producao' && <MateriaisProducao novo={novoProducao} onMudou={reloadExtras} />}
      {aba === 'gerais' && <MateriaisGerais novo={novoGeral} onMudou={reloadGerais} />}

      {/* ================= FILAMENTOS ================= */}
      {aba === 'filamentos' && (
        matVazio ? (
          <Card><div className="text-center py-6 text-sm text-[var(--muted-foreground)]">Nenhum material cadastrado ainda. Clica em "Novo material" pra começar.</div></Card>
        ) : (
          <>
            <div className="flex items-center gap-3 mb-4 flex-wrap">
              <div className="relative w-[300px] max-w-full">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]" />
                <input value={buscaMat} onChange={e => setBuscaMat(e.target.value)} placeholder="Buscar por nome, código ou marca..."
                  className="w-full h-9 pl-8 pr-3 rounded-lg border border-[var(--border)] bg-[var(--card)] text-[13px] outline-none focus:border-[var(--primary)]" />
              </div>
              <div className="flex items-center gap-1 bg-[var(--muted)] rounded-lg p-1">
                {([['todos', 'Todos'], ['baixo', 'Baixo'], ['medio', 'Médio'], ['ok', 'OK']] as [FiltroNivel, string][]).map(([n, rot]) => (
                  <button key={n} onClick={() => setFiltroNivel(n)} className={`px-3 py-1 rounded-md text-xs font-semibold ${filtroNivel === n ? 'bg-[var(--primary)] text-[var(--primary-foreground)]' : 'text-[var(--muted-foreground)]'}`}>
                    {rot} <span className="opacity-70">{contaNivel(n)}</span>
                  </button>
                ))}
              </div>
              <span className="text-[11.5px] text-[var(--muted-foreground)] ml-auto">Previsão pelo consumo dos últimos {DIAS_JANELA_CONSUMO} dias (pedidos + perdas)</span>
            </div>
            {materiaisFiltrados.length === 0 && <Card><div className="text-center py-6 text-sm text-[var(--muted-foreground)]">Nenhum material nesse filtro.</div></Card>}
            {porTipo.map(([tipo, lista]) => (
              <div key={tipo} className="mb-5">
                <div className="text-xs font-bold text-[var(--muted-foreground)] mb-2 tracking-wide">{tipo} · {lista.length}</div>
                <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(270px,1fr))]">
                  {lista.map(m => {
                    const c = consumo[m.id]
                    const livre = c?.livreG ?? m.estoqueG
                    const nivel = nivelMaterial(m, livre)
                    const s = corNivel[nivel]
                    const pct = Math.max(0, Math.min(100, (m.estoqueG / m.capacidadeG) * 100))
                    const pctRes = c && c.reservadoG > 0 ? Math.min(pct, (c.reservadoG / m.capacidadeG) * 100) : 0
                    return (
                      <Card key={m.id} className="!p-4 flex flex-col">
                        <div className="flex items-start gap-3">
                          <Bolinha nome={m.nome} />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {m.codigo && <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold bg-[var(--muted)] px-1.5 py-0.5 rounded"><Tag size={9} />{m.codigo}</span>}
                              <Badge color={s.badge}>{s.label}</Badge>
                            </div>
                            <div className="text-[14px] font-bold mt-0.5 truncate">{m.nome}</div>
                            <div className="text-[11.5px] text-[var(--muted-foreground)]">{m.marca || '—'} · {formatMoney(m.precoKg)}/kg</div>
                          </div>
                        </div>
                        {confirmandoId === m.id ? (
                          <div className="mt-3"><InlineConfirm onCancel={() => setConfirmandoId(null)} onConfirm={() => excluirMaterial(m.id)} /></div>
                        ) : (
                          <>
                            <div className="flex items-baseline gap-1.5 mt-3">
                              <span className={`text-[22px] font-extrabold ${m.estoqueG <= 0 ? 'text-red-600' : ''}`}>{g2txt(m.estoqueG)}</span>
                              <span className="text-[12px] text-[var(--muted-foreground)]">de {g2txt(m.capacidadeG)} · vale {formatMoney(Math.max(m.estoqueG, 0) / 1000 * m.precoKg)}</span>
                            </div>
                            <div className="h-2 rounded-full bg-[var(--border)] overflow-hidden mt-1.5 relative">
                              <div className="h-full rounded-full absolute left-0 top-0" style={{ width: `${pct}%`, background: s.bar }} />
                              {pctRes > 0 && <div className="h-full absolute top-0 bg-[repeating-linear-gradient(45deg,rgba(0,0,0,.35),rgba(0,0,0,.35)_3px,transparent_3px,transparent_6px)]" style={{ left: `${Math.max(pct - pctRes, 0)}%`, width: `${pctRes}%` }} />}
                            </div>
                            <div className="mt-2.5 space-y-1 text-[12px]">
                              {c && c.reservadoG > 0 && (
                                <div className="flex items-start gap-1.5 text-[var(--muted-foreground)]"><Layers size={12} className="mt-0.5 flex-shrink-0" /><span>{g2txt(c.reservadoG)} separado pra pedidos · sobra <b className={livre <= 0 ? 'text-red-600' : 'text-[var(--foreground)]'}>{g2txt(livre)}</b></span></div>
                              )}
                              <div className={`flex items-start gap-1.5 ${c?.diasRestantes !== null && c?.diasRestantes !== undefined && c.diasRestantes < 14 ? 'text-red-600 font-semibold' : 'text-[var(--muted-foreground)]'}`}>
                                <Clock size={12} className="mt-0.5 flex-shrink-0" />
                                <span>{c?.diasRestantes === null || c === undefined
                                  ? 'sem consumo recente pra prever'
                                  : c.diasRestantes === 0 ? 'acaba já — repor'
                                  : c.diasRestantes > 180 ? `dura mais de 6 meses · usa ~${g2txt(c.porDiaG * 30)}/mês`
                                  : `acaba em ~${c.diasRestantes} dias (${formatarDataBR(c.acabaEm!).slice(0, 5)}) · usa ~${g2txt(c.porDiaG * 30)}/mês`}</span>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 mt-auto pt-3">
                              <button onClick={() => abrirCompra(m.id)} className="text-xs font-semibold px-2.5 h-7 rounded-lg bg-[var(--accent)] text-[var(--primary)] flex items-center gap-1"><PackagePlus size={12} />Chegou rolo</button>
                              <button onClick={() => abrirEdicaoMaterial(m)} title="Editar" className="ml-auto w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-[var(--muted)]"><Pencil size={13} /></button>
                              <button onClick={() => setConfirmandoId(m.id)} title="Excluir" className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-red-50 hover:text-red-600"><Trash2 size={13} /></button>
                            </div>
                          </>
                        )}
                      </Card>
                    )
                  })}
                </div>
              </div>
            ))}
          </>
        )
      )}

      {/* ================= LISTA DE COMPRAS ================= */}
      {aba === 'compras' && (
        <>
          <Card className="p-0 mb-4">
            <div className="px-4 pt-3.5 pb-2.5 flex items-center justify-between flex-wrap gap-2">
              <div>
                <div className="text-[13.5px] font-bold flex items-center gap-1.5"><ShoppingCart size={15} className="text-[var(--primary)]" />Filamentos pra comprar</div>
                <div className="text-[11.5px] text-[var(--muted-foreground)]">Abaixo do alerta (já descontando o que está separado pra pedidos) ou acabando em menos de {prazo('estoqueAcabando')} dias. A sugestão cobre {prazo('coberturaCompra')} dias de uso.</div>
              </div>
              {paraComprar > 0 && (
                <div className="flex gap-2">
                  <button onClick={() => window.open(linkWhatsApp(null, textoLista()), '_blank')} className="text-xs font-semibold px-3 h-8 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900 flex items-center gap-1.5"><MessageCircle size={13} />Mandar lista no WhatsApp</button>
                  <button onClick={agendarCompra} className="text-xs font-semibold px-3 h-8 rounded-lg border border-[var(--border)] text-[var(--muted-foreground)] hover:text-[var(--primary)] flex items-center gap-1.5"><CalendarPlus size={13} />Agendar compra</button>
                </div>
              )}
            </div>
            {compras.length === 0 ? (
              <div className="px-4 pb-5 text-[13px] text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5"><CheckCircle2 size={14} />Nenhum filamento precisando de reposição agora.</div>
            ) : (
              <table className="w-full border-collapse text-[13.5px]">
                <thead><tr>
                  <th className={th}>Material</th><th className={th}>Situação</th><th className={`${th} text-right`}>Tem livre</th>
                  <th className={`${th} text-right`}>Usa por mês</th><th className={th}>Comprar</th><th className={`${th} text-right`}>Estimativa</th><th className={th}></th>
                </tr></thead>
                <tbody>
                  {compras.map(c => (
                    <tr key={c.material.id}>
                      <td className={td}><div className="flex items-center gap-2.5"><Bolinha nome={c.material.nome} tamanho={22} /><div><div className="font-semibold">{c.material.nome}</div><div className="text-[11px] text-[var(--muted-foreground)]">{c.material.marca || '—'}{c.material.codigo ? ` · ${c.material.codigo}` : ''}</div></div></div></td>
                      <td className={td}><Badge color={c.consumo.livreG <= 0 || (c.consumo.diasRestantes ?? 99) < 7 ? 'red' : 'amber'}>{c.motivo}</Badge></td>
                      <td className={`${td} text-right whitespace-nowrap ${c.consumo.livreG <= 0 ? 'text-red-600 font-bold' : ''}`}>{g2txt(c.consumo.livreG)}{c.consumo.reservadoG > 0 && <div className="text-[11px] text-[var(--muted-foreground)] font-normal">{g2txt(c.consumo.reservadoG)} separado</div>}</td>
                      <td className={`${td} text-right whitespace-nowrap`}>{c.consumo.porDiaG > 0 ? g2txt(c.consumo.porDiaG * 30) : '—'}</td>
                      <td className={`${td} whitespace-nowrap font-semibold`}>{c.rolos} rolo{c.rolos > 1 ? 's' : ''} <span className="text-[var(--muted-foreground)] font-normal">({g2txt(c.gramas)})</span></td>
                      <td className={`${td} text-right font-semibold whitespace-nowrap`}>{formatMoney(c.custoEstimado)}</td>
                      <td className={td}><button onClick={() => abrirCompra(c.material.id, c.rolos)} className="text-xs font-semibold px-2.5 h-7 rounded-lg bg-[var(--accent)] text-[var(--primary)] flex items-center gap-1 whitespace-nowrap"><CheckCircle2 size={12} />Comprei</button></td>
                    </tr>
                  ))}
                  <tr>
                    <td className="px-3 py-3 font-bold" colSpan={5}>Total estimado</td>
                    <td className="px-3 py-3 text-right font-extrabold text-[15px]">{formatMoney(totalCompra)}</td><td />
                  </tr>
                </tbody>
              </table>
            )}
          </Card>
          <Card className="p-0">
            <div className="px-4 pt-3.5 pb-2.5 flex items-center justify-between">
              <div className="text-[13.5px] font-bold flex items-center gap-1.5"><Package size={15} className="text-[var(--primary)]" />Materiais de produção acabando</div>
              <button onClick={() => setAba('producao')} className="text-xs font-semibold text-[var(--primary)] flex items-center gap-1 hover:underline">Abrir <ArrowRight size={12} /></button>
            </div>
            {extrasBaixos.length === 0 ? (
              <div className="px-4 pb-4 text-[13px] text-[var(--muted-foreground)]">Argolas, embalagens, ímãs e outros materiais de produção estão em dia (só aparecem aqui os que têm alerta cadastrado).</div>
            ) : extrasBaixos.map(e => (
              <div key={e.id} className="flex items-center gap-3 px-4 py-2.5 border-t border-[var(--border)]">
                <div className="flex-1"><div className="text-[13.5px] font-semibold">{e.nome}</div><div className="text-[11.5px] text-[var(--muted-foreground)]">{e.codigo ?? ''}</div></div>
                <span className={`text-[13px] font-bold ${e.saldo <= 0 ? 'text-red-600' : 'text-amber-600'}`}>tem {e.saldo} {e.unidade}</span>
                <span className="text-[12px] text-[var(--muted-foreground)]">alerta: {e.alerta}</span>
              </div>
            ))}
          </Card>
          <Card className="p-0 mt-4">
            <div className="px-4 pt-3.5 pb-2.5 flex items-center justify-between">
              <div className="text-[13.5px] font-bold flex items-center gap-1.5"><Wrench size={15} className="text-[var(--primary)]" />Uso geral no mínimo</div>
              <button onClick={() => setAba('gerais')} className="text-xs font-semibold text-[var(--primary)] flex items-center gap-1 hover:underline">Abrir <ArrowRight size={12} /></button>
            </div>
            {geraisBaixos.length === 0 ? (
              <div className="px-4 pb-4 text-[13px] text-[var(--muted-foreground)]">Álcool, cola, bicos, lixas e outros itens de uso geral estão em dia.</div>
            ) : geraisBaixos.map(g => (
              <div key={g.id} className="flex items-center gap-3 px-4 py-2.5 border-t border-[var(--border)]">
                <div className="flex-1"><div className="text-[13.5px] font-semibold">{g.nome}</div><div className="text-[11.5px] text-[var(--muted-foreground)]">{CATEGORIAS_GERAIS.find(c => c.id === g.categoria)?.nome ?? 'Outros'}{g.equipamento_nome ? ` · ${g.equipamento_nome}` : ''}{Number(g.custo_unitario) > 0 ? ` · último preço ${formatMoney(Number(g.custo_unitario))}` : ''}</div></div>
                <span className={`text-[13px] font-bold ${qtdGeral(g) <= 0 ? 'text-red-600' : 'text-amber-600'}`}>tem {String(qtdGeral(g)).replace('.', ',')} {g.unidade}</span>
                <span className="text-[12px] text-[var(--muted-foreground)]">mínimo: {String(Number(g.minimo)).replace('.', ',')}</span>
              </div>
            ))}
          </Card>
        </>
      )}

      {/* ================= PERDAS ================= */}
      {aba === 'perdas' && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-4">
            <Card className="!p-4">
              <div className="text-xs font-semibold text-[var(--muted-foreground)] mb-1">Taxa real de falha (90 dias)</div>
              <div className="text-[28px] font-extrabold leading-tight">{rPerdas.taxa !== null ? `${String(rPerdas.taxa).replace('.', ',')}%` : '—'}</div>
              <div className="text-[12px] text-[var(--muted-foreground)] mb-3">{g2txt(rPerdas.perdidoG)} perdidos de {g2txt(rPerdas.produzidoG + rPerdas.perdidoG)} usados · {formatMoney(rPerdas.custo)}</div>
              <div className="rounded-lg bg-[var(--muted)] px-3 py-2.5 text-[12.5px]">
                No Orçamento você usa <b>{String(falhasOrcamento).replace('.', ',')}%</b>.
                {rPerdas.taxa !== null && Math.abs(rPerdas.taxa - falhasOrcamento) >= 0.5 ? (
                  <>
                    {' '}{rPerdas.taxa > falhasOrcamento ? 'Está cobrando menos do que perde.' : 'Dá pra cobrar um pouco menos.'}
                    <button onClick={usarTaxaNoOrcamento} className="mt-2 w-full text-xs font-semibold h-8 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)]">Usar {String(rPerdas.taxa).replace('.', ',')}% no Orçamento</button>
                  </>
                ) : rPerdas.taxa !== null ? ' Está batendo com o real. 👍' : ' Registre as perdas pra comparar.'}
              </div>
            </Card>
            <Card className="!p-4">
              <div className="text-xs font-semibold text-[var(--muted-foreground)] mb-2">Perdas por mês (g)</div>
              <div className="h-[150px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={rPerdas.porMes.map(m => ({ mes: mesesCurtos[Number(m.mes.slice(5)) - 1], g: Math.round(m.g), custo: m.custo }))} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                    <XAxis dataKey="mes" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip formatter={(v: number, n: string) => (n === 'g' ? [`${v} g`, 'Perdido'] : [formatMoney(v), 'Custo'])} cursor={{ fill: 'var(--muted)' }} />
                    <Bar dataKey="g" fill="#F97316" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
            <Card className="!p-4">
              <div className="text-xs font-semibold text-[var(--muted-foreground)] mb-2">Principais motivos (90 dias)</div>
              {rPerdas.porMotivo.length === 0 ? <div className="text-[13px] text-[var(--muted-foreground)] py-4">Nenhuma perda nesse período.</div> : (
                <div className="space-y-2">
                  {rPerdas.porMotivo.slice(0, 5).map(m => (
                    <div key={m.motivo}>
                      <div className="flex justify-between text-[12.5px]"><span className="font-semibold truncate">{m.motivo}</span><span className="text-[var(--muted-foreground)] whitespace-nowrap">{m.vezes}× · {g2txt(m.g)} · {formatMoney(m.custo)}</span></div>
                      <div className="h-1.5 rounded-full bg-[var(--border)] mt-1"><div className="h-full rounded-full bg-orange-500" style={{ width: `${(m.g / rPerdas.porMotivo[0].g) * 100}%` }} /></div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
          <Card className="p-0">
            {perdas.length === 0 ? (
              <div className="text-center py-8 text-sm text-[var(--muted-foreground)]">Nenhuma perda registrada ainda.</div>
            ) : (
              <table className="w-full border-collapse text-[13.5px]">
                <thead><tr>
                  <th className={th}>Data</th><th className={th}>Material</th><th className={th}>Peso perdido</th><th className={th}>Motivo</th><th className={th}>Custo</th><th className={th}></th>
                </tr></thead>
                <tbody>
                  {perdas.map(p => (
                    <tr key={p.id} className="[&:last-child>td]:border-b-0">
                      <td className={td}>{formatarDataBR(p.data)}</td>
                      <td className={td}><div className="flex items-center gap-2"><Bolinha nome={p.material} tamanho={16} />{p.material}</div></td>
                      <td className={td}>{g2txt(p.peso)}</td>
                      <td className={td}>{p.motivo}</td>
                      <td className={td}><Money value={p.custo} /></td>
                      <td className={td}>
                        {confirmandoId === p.id ? <InlineConfirm onCancel={() => setConfirmandoId(null)} onConfirm={() => excluirPerda(p.id)} /> : (
                          <div className="flex gap-1 justify-end">
                            <button onClick={() => abrirEdicaoPerda(p)} className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-[var(--muted)]"><Pencil size={13} /></button>
                            <button onClick={() => setConfirmandoId(p.id)} className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-red-50 hover:text-red-600"><Trash2 size={13} /></button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </>
      )}

      {/* ================= PRODUTOS PRONTOS ================= */}
      {aba === 'produtos' && (
        <>
          <div className="flex gap-4 flex-wrap">
            <Card className="flex-1 min-w-[190px]"><div className="text-xs font-semibold text-[var(--muted-foreground)] flex items-center gap-1.5 mb-2"><Boxes size={14} />Peças em estoque</div><div className="text-2xl font-extrabold">{produtos.reduce((s, p) => s + p.quantidade, 0)}</div></Card>
            <Card className="flex-1 min-w-[190px]"><div className="text-xs font-semibold text-[var(--muted-foreground)] flex items-center gap-1.5 mb-2"><Banknote size={14} />Valor parado (custo)</div><div className="text-2xl font-extrabold"><Money value={produtos.reduce((s, p) => s + p.custoUnitario * p.quantidade, 0)} /></div></Card>
            <Card className="flex-1 min-w-[190px]"><div className="text-xs font-semibold text-[var(--muted-foreground)] flex items-center gap-1.5 mb-2"><TrendingUp size={14} />Valor de venda potencial</div><div className="text-2xl font-extrabold"><Money value={produtos.reduce((s, p) => s + p.precoVenda * p.quantidade, 0)} /></div></Card>
          </div>
          <h2 className="text-[1.05rem] font-semibold mt-6 mb-3">Produtos prontos pra vender</h2>
          <Card className="p-0">
            {produtos.length === 0 ? (
              <div className="text-center py-8 text-sm text-[var(--muted-foreground)]">Nenhum produto pronto cadastrado ainda.</div>
            ) : (
              <table className="w-full border-collapse text-[13.5px]">
                <thead><tr>
                  <th className={th}>Produto</th><th className={th}>Material</th><th className={th}>Qtd</th><th className={th}>Custo/un.</th><th className={th}>Preço venda</th><th className={th}>Lucro/un.</th><th className={th}></th><th className={th}></th>
                </tr></thead>
                <tbody>
                  {produtos.map(p => (
                    <tr key={p.id} className="[&:last-child>td]:border-b-0">
                      <td className={td}>{p.nome}</td>
                      <td className={td}>{p.material}</td>
                      <td className={td}>{p.quantidade}</td>
                      <td className={td}><Money value={p.custoUnitario} /></td>
                      <td className={td}><Money value={p.precoVenda} /></td>
                      <td className={`${td} font-semibold ${p.precoVenda - p.custoUnitario < 0 ? 'text-red-600' : 'text-emerald-600 dark:text-emerald-400'}`}><Money value={p.precoVenda - p.custoUnitario} /></td>
                      <td className={td}><Badge color={p.quantidade <= 1 ? 'amber' : 'green'}>{p.quantidade <= 1 ? 'Última unidade' : 'Disponível'}</Badge></td>
                      <td className={td}>
                        {confirmandoId === p.id ? <InlineConfirm onCancel={() => setConfirmandoId(null)} onConfirm={() => excluirProduto(p.id)} /> : (
                          <div className="flex gap-1">
                            <button onClick={() => abrirEdicaoProduto(p)} className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-[var(--muted)]"><Pencil size={13} /></button>
                            <button onClick={() => setConfirmandoId(p.id)} className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-red-50 hover:text-red-600"><Trash2 size={13} /></button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
          <div className="text-center py-6 text-[var(--muted-foreground)] text-[13px]">Produto vendido some daqui automaticamente quando o pedido é marcado como Entregue.</div>
        </>
      )}

      {/* ---- MODAL: material / produto ---- */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)}
        title={editandoProduto ? (formProduto.id ? 'Editar produto' : 'Novo produto pronto') : (formMaterial.id ? 'Editar material' : 'Novo material')}
        footer={<>
          <Button variant="ghost" onClick={() => setModalOpen(false)}>Cancelar</Button>
          <Button variant="gradient" disabled={salvando} onClick={() => (editandoProduto ? handleSalvarProduto() : handleSalvarMaterial())}><Plus size={15} />{salvando ? 'Salvando...' : 'Salvar'}</Button>
        </>}>
        {!editandoProduto ? (
          <>
            <Label>Código de referência</Label>
            <div className="flex gap-2">
              <Input placeholder="Ex: FIL-001" value={formMaterial.codigo} onChange={e => setFormMaterial(f => ({ ...f, codigo: e.target.value.toUpperCase() }))} />
              <button type="button" onClick={() => setFormMaterial(f => ({ ...f, codigo: gerarProximoCodigoMaterial() }))} title="Gerar código automático" className="w-9 h-9 rounded-lg bg-[var(--muted)] text-[var(--muted-foreground)] flex items-center justify-center flex-shrink-0 mb-3"><RefreshCw size={14} /></button>
            </div>
            <div className="grid grid-cols-2 gap-x-4">
              <div><Label>Nome do material</Label><Input placeholder="Ex: PLA Azul" value={formMaterial.nome} onChange={e => setFormMaterial(f => ({ ...f, nome: e.target.value }))} /></div>
              <div><Label>Marca (opcional)</Label><Input placeholder="Ex: Voolt3D" value={formMaterial.marca} onChange={e => setFormMaterial(f => ({ ...f, marca: e.target.value }))} /></div>
            </div>
            <Label>Preço por kg (R$)</Label>
            <Input placeholder="79,90" value={formMaterial.preco_kg} onChange={e => setFormMaterial(f => ({ ...f, preco_kg: e.target.value }))} />
            <div className="grid grid-cols-2 gap-x-4">
              <div><Label>Estoque atual (g)</Label><Input value={formMaterial.estoque_g} onChange={e => setFormMaterial(f => ({ ...f, estoque_g: e.target.value }))} /></div>
              <div><Label>Capacidade do rolo (g)</Label><Input value={formMaterial.capacidade_g} onChange={e => setFormMaterial(f => ({ ...f, capacidade_g: e.target.value }))} /></div>
            </div>
            {formMaterial.id && <div className="text-[11px] text-[var(--muted-foreground)] -mt-2 mb-3">Chegou rolo novo? Use "Chegou rolo" no cartão: soma no estoque, acerta o preço médio e lança a despesa.</div>}
            {!formMaterial.id && (
              <div className="bg-[var(--muted)] rounded-lg p-3 mb-3">
                <label className="flex items-center gap-2 text-[13px] font-semibold cursor-pointer">
                  <input type="checkbox" checked={formMaterial.lancar_despesa} onChange={e => setFormMaterial(f => ({ ...f, lancar_despesa: e.target.checked }))} className="w-4 h-4" />
                  Lançar essa compra como despesa no Financeiro
                </label>
                {formMaterial.lancar_despesa && (
                  <div className="mt-2"><Label>Valor pago na compra (R$)</Label><Input placeholder="Deixa vazio pra calcular do preço/kg" value={formMaterial.valor_compra} onChange={e => setFormMaterial(f => ({ ...f, valor_compra: e.target.value }))} /></div>
                )}
              </div>
            )}
            <Label>Alerta de estoque baixo (g)</Label>
            <Input placeholder="Ex: 100" value={formMaterial.alerta_estoque_g} onChange={e => setFormMaterial(f => ({ ...f, alerta_estoque_g: e.target.value }))} />
            <div className="text-[11px] text-[var(--muted-foreground)] -mt-2 mb-3">Te avisa quando sobrar essa quantidade ou menos. Deixa vazio pra usar 25% do rolo.</div>
          </>
        ) : (
          <>
            <Label>Produto do catálogo</Label>
            <Select value={formProduto.catalogo_produto_id} onChange={e => aplicarCatalogo(e.target.value)}>
              <option value="">Digitar manualmente...</option>
              {catalogoApi.map(p => <option key={p.id} value={p.id}>{p.codigo} — {p.nome}</option>)}
            </Select>
            <div className="text-[11px] text-[var(--muted-foreground)] -mt-2 mb-3">Escolhendo do catálogo, a venda dessa peça conta no "Vendidos" do produto e o preço vem preenchido.</div>
            <Label>Nome do produto</Label>
            <Input placeholder="Ex: Suporte de celular" value={formProduto.nome} onChange={e => setFormProduto(f => ({ ...f, nome: e.target.value }))} />
            <Label>Material</Label>
            <Select value={formProduto.material} onChange={e => setFormProduto(f => ({ ...f, material: e.target.value }))}>
              <option value="">Selecione...</option>
              {materiais.map(m => <option key={m.id} value={m.nome}>{m.nome}</option>)}
            </Select>
            <div className="grid grid-cols-2 gap-x-4">
              <div><Label>{formProduto.id ? 'Quantidade' : 'Quantidade a adicionar'}</Label><Input value={formProduto.quantidade} onChange={e => setFormProduto(f => ({ ...f, quantidade: e.target.value }))} /></div>
              <div><Label>Custo unitário (R$)</Label><Input placeholder="0,00" value={formProduto.custo_unitario} onChange={e => setFormProduto(f => ({ ...f, custo_unitario: e.target.value }))} /></div>
            </div>
            <Label>Preço de venda (R$)</Label>
            <Input placeholder="0,00" value={formProduto.preco_venda} onChange={e => setFormProduto(f => ({ ...f, preco_venda: e.target.value }))} />
            {!formProduto.id && <div className="text-[11px] text-[var(--muted-foreground)] -mt-2 mb-3">Se essa peça já estiver no estoque, a quantidade é somada na que já existe — não cria linha repetida.</div>}
          </>
        )}
      </Modal>

      {/* ---- MODAL: compra ---- */}
      <Modal open={modalCompra} onClose={() => setModalCompra(false)} title="Chegou filamento"
        footer={<>
          <Button variant="ghost" onClick={() => setModalCompra(false)}>Cancelar</Button>
          <Button variant="gradient" disabled={salvando || !mCompra || !(Number(formCompra.gramas) > 0)} onClick={salvarCompra}><PackagePlus size={15} />{salvando ? 'Salvando...' : 'Somar no estoque'}</Button>
        </>}>
        <Label>Material</Label>
        <Select value={formCompra.material_id} onChange={e => {
          const m = materiais.find(x => x.id === e.target.value)
          const rolos = Number(formCompra.rolos) || 1
          setFormCompra(f => ({ ...f, material_id: e.target.value, gramas: m ? String(rolos * m.capacidadeG) : f.gramas, valor: m ? (rolos * m.capacidadeG / 1000 * m.precoKg).toFixed(2).replace('.', ',') : f.valor }))
        }}>
          {materiais.map(m => <option key={m.id} value={m.id}>{m.codigo ? `${m.codigo} — ` : ''}{m.nome}</option>)}
        </Select>
        <div className="grid grid-cols-3 gap-x-3">
          <div><Label>Rolos</Label><Input type="number" min={1} value={formCompra.rolos} onChange={e => {
            const r = e.target.value
            setFormCompra(f => ({ ...f, rolos: r, gramas: mCompra && Number(r) > 0 ? String(Number(r) * mCompra.capacidadeG) : f.gramas }))
          }} /></div>
          <div><Label>Total (g)</Label><Input value={formCompra.gramas} onChange={e => setFormCompra(f => ({ ...f, gramas: e.target.value }))} /></div>
          <div><Label>Valor pago (R$)</Label><Input placeholder="0,00" value={formCompra.valor} onChange={e => setFormCompra(f => ({ ...f, valor: e.target.value }))} /></div>
        </div>
        {mCompra && Number(formCompra.gramas) > 0 && (
          <div className="rounded-lg bg-[var(--accent)] px-3 py-2.5 text-[12.5px] mb-3 space-y-0.5">
            <div>Estoque: <b>{g2txt(mCompra.estoqueG)}</b> → <b>{g2txt(Math.max(mCompra.estoqueG, 0) + (Number(formCompra.gramas) || 0))}</b></div>
            {lerNum(formCompra.valor) > 0 && <>
              <div>Preço desta compra: <b>{formatMoney(lerNum(formCompra.valor) / ((Number(formCompra.gramas) || 1) / 1000))}/kg</b></div>
              <div>Preço médio do material: {formatMoney(mCompra.precoKg)} → <b className="text-[var(--primary)]">{formatMoney(precoPrevisto)}/kg</b> <span className="text-[var(--muted-foreground)]">(usado no custo dos produtos)</span></div>
            </>}
          </div>
        )}
        <div className="grid grid-cols-2 gap-x-3">
          <div><Label>Data</Label><Input type="date" value={formCompra.data} onChange={e => setFormCompra(f => ({ ...f, data: e.target.value }))} /></div>
          <div><Label>Pagou com</Label><Select value={formCompra.forma} onChange={e => setFormCompra(f => ({ ...f, forma: e.target.value }))}>
            <option value="pix">Pix</option><option value="cartao_credito">Cartão de crédito</option><option value="cartao_debito">Cartão de débito</option><option value="dinheiro">Dinheiro</option><option value="boleto">Boleto</option>
          </Select></div>
        </div>
        <label className="flex items-center gap-2 text-[13px] font-semibold cursor-pointer">
          <input type="checkbox" className="w-4 h-4" checked={formCompra.lancar} onChange={e => setFormCompra(f => ({ ...f, lancar: e.target.checked }))} />
          Lançar como despesa no Financeiro (Materiais)
        </label>
      </Modal>

      {/* ---- MODAL: perda ---- */}
      <Modal open={modalPerdaOpen} onClose={() => setModalPerdaOpen(false)} title={formPerda.id ? 'Editar perda' : 'Registrar perda'}
        footer={<>
          <Button variant="ghost" onClick={() => setModalPerdaOpen(false)}>Cancelar</Button>
          <Button variant="gradient" disabled={salvando} onClick={() => handleSalvarPerda()}><Plus size={15} />{salvando ? 'Salvando...' : 'Salvar'}</Button>
        </>}>
        <Label>Material</Label>
        <Select value={formPerda.material_id} onChange={e => { const id = e.target.value; setFormPerda(f => ({ ...f, material_id: id, custo: recalcularCustoPerda(id, f.peso_perdido_g, f.custo) })) }}>
          {materiais.map(m => <option key={m.id} value={m.id}>{m.codigo ? `${m.codigo} — ` : ''}{m.nome}</option>)}
        </Select>
        <div className="grid grid-cols-2 gap-x-4">
          <div><Label>Peso perdido (g)</Label><Input value={formPerda.peso_perdido_g} onChange={e => { const v = e.target.value; setFormPerda(f => ({ ...f, peso_perdido_g: v, custo: recalcularCustoPerda(f.material_id, v, f.custo) })) }} /></div>
          <div>
            <Label>Custo (R$)</Label>
            <Input placeholder="0,00" value={formPerda.custo} onChange={e => setFormPerda(f => ({ ...f, custo: e.target.value }))} />
            <div className="text-[11px] text-[var(--muted-foreground)] -mt-2">Calculado automático — pode ajustar.</div>
          </div>
        </div>
        <Label>Motivo</Label>
        <Input list="motivos-perda" placeholder="Ex: Descolou da mesa, warping..." value={formPerda.motivo} onChange={e => setFormPerda(f => ({ ...f, motivo: e.target.value }))} />
        <datalist id="motivos-perda">
          {[...new Set([...rPerdas.porMotivo.map(m => m.motivo), 'Descolou da mesa', 'Warping', 'Entupiu o bico', 'Falha de camada', 'Acabou o filamento', 'Queda de energia', 'Erro no fatiamento'])].map(m => <option key={m} value={m} />)}
        </datalist>
        <Label>Data</Label>
        <Input type="date" value={formPerda.data} onChange={e => setFormPerda(f => ({ ...f, data: e.target.value }))} />
      </Modal>
    </div>
  )
}
