import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Send, Plus, Trash2, Save, PackageCheck, Pencil, ChevronDown, Layers, X, Copy, ListOrdered, Sigma, StickyNote } from 'lucide-react'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { InlineConfirm } from '@/components/ui/InlineConfirm'
import { InlineAcao } from '@/components/ui/InlineAcao'
import { Label, Input, Select } from '@/components/ui/Input'
import { formatMoney } from '@/components/ui/Money'
import { useApi } from '@/lib/useApi'
import { api } from '@/lib/api'
import { formatarDataBR } from '@/lib/date'
import { materiais as materiaisMock } from '@/data/mockData'
import { carregarPreferencias, desgastePorHora, numeroBR } from '@/lib/settings'
import { calcularCusto, custoUnitarioExtra, margemReal } from '@/lib/custo'

interface MaterialApiRow { id: string; nome: string; preco_kg: string; codigo?: string | null }
interface CatalogoApiRow {
  id: string; codigo: string; nome: string; material_id: string | null
  peso_padrao_g: string | null; tempo_impressao_h: string | null; ativo: boolean
  materiais_padrao: { material_id: string; peso_g: number }[] | null
  preco_padrao?: string | null
  extras_padrao?: { extra_id: string; quantidade: number }[] | null
}
interface ClienteApiRow { id: string; nome: string }
interface ExtraApiRow { id: string; nome: string; unidade: string; quantidade: string; custo_total: string; codigo?: string | null }
interface EquipApiRow { id: string; nome: string; tipo: string; potencia_w: string | null; valor?: string | null; vida_util_anos?: number | null }

interface MaterialSalvo { materialId: string; peso: string }
interface ExtraSalvo { extraId: string; quantidade: string }
interface ItemSalvo {
  nome: string; materiais: MaterialSalvo[]; extras?: ExtraSalvo[]; horas: string
  horasMaoObra?: string; quantidade: number; custoUnitario: number; valor: number
  /** Margem usada nessa peça. Peças antigas não têm — aí cai na margem do orçamento. */
  margem?: string
  /** Como o preço foi definido. Sem isso = pela margem (como sempre foi). */
  precoModo?: PrecoModo
  /** Valor digitado quando o preço foi definido por unidade ou pelo total. */
  precoValor?: string
  /** Canal de venda usado (a taxa sai do preço) e a % na hora do orçamento. */
  canal?: string
  taxaVenda?: string
}
/** margem: você diz o markup (% sobre o custo); margemReal: diz quanto do preço quer de lucro; unitario: diz quanto cobra por unidade; total: diz quanto cobra pela linha toda. */
type PrecoModo = 'margem' | 'margemReal' | 'unitario' | 'total'

function lerNumero(t: string): number {
  const limpo = String(t ?? '').trim().replace(/\s|R\$/g, '')
  if (!limpo) return NaN
  return Number(limpo.includes(',') ? limpo.replace(/\./g, '').replace(',', '.') : limpo)
}
function numParaCampo(v: number): string {
  return Number.isFinite(v) ? (Math.round(v * 100) / 100).toFixed(2).replace('.', ',') : ''
}
interface OrcamentoSalvoApiRow {
  id: string; cliente_id: string | null; cliente_nome: string | null
  itens: ItemSalvo[]; margem: string; custo_energia_hora: string; valor_total: string; convertido: boolean; criado_em: string
  observacoes?: string | null
  /** 'soma' = as peças somam; 'opcoes' = são alternativas e o cliente escolhe uma. */
  modo?: 'soma' | 'opcoes' | null
}
type ModoOrcamento = 'soma' | 'opcoes'

/** Linha pronta pra PDF/WhatsApp, venha do montador ou de um orçamento salvo. */
interface LinhaSaida { nome: string; qtd: number; valor: number; unitario: number; materiais: string }

/** Valor que representa o orçamento: soma das peças, ou a opção mais barata no modo opções. */
function valorDoOrcamento(valores: number[], modo: ModoOrcamento): number {
  if (valores.length === 0) return 0
  return modo === 'opcoes' ? Math.min(...valores) : valores.reduce((s, v) => s + v, 0)
}

function pct(v: number) {
  return `${(Math.round(v * 10) / 10).toLocaleString('pt-BR')}%`
}

function escaparHtml(t: string) {
  return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

interface MaterialLinha { id: string; materialId: string; peso: string }
interface ExtraLinha { id: string; extraId: string; quantidade: string }
interface ItemOrcamento {
  id: string
  nome: string
  materiais: MaterialLinha[]
  extras: ExtraLinha[]
  horas: string
  horasMaoObra: string
  quantidade: string
  impressoraId: string
  margem: string
  precoModo: PrecoModo
  precoValor: string
}

function novaLinhaMaterial(): MaterialLinha {
  return { id: crypto.randomUUID(), materialId: '', peso: '80' }
}
function novaLinhaExtra(): ExtraLinha {
  return { id: crypto.randomUUID(), extraId: '', quantidade: '1' }
}
function novoItem(margemPadrao = '60'): ItemOrcamento {
  return { id: crypto.randomUUID(), nome: '', materiais: [novaLinhaMaterial()], extras: [], horas: '6', horasMaoObra: '0', quantidade: '1', impressoraId: '', margem: margemPadrao, precoModo: 'margem', precoValor: '' }
}

export function Orcamento() {
  const { data, loading, error } = useApi<MaterialApiRow[]>('/api/materiais', [])
  const { data: catalogoData } = useApi<CatalogoApiRow[]>('/api/catalogo', [])
  const catalogoApi = catalogoData.filter(p => p.ativo)
  const usandoMock = !loading && !!error
  const vazio = !loading && !error && data.length === 0
  const materiais = usandoMock
    ? materiaisMock.map(m => ({ id: m.id, codigo: '', nome: m.nome, precoKg: m.precoKg }))
    : data.map(m => ({ id: m.id, codigo: m.codigo ?? '', nome: m.nome, precoKg: Number(m.preco_kg) }))

  const { data: clientesApi } = useApi<ClienteApiRow[]>('/api/clientes', [])
  const { data: salvosApi, reload: reloadSalvos } = useApi<OrcamentoSalvoApiRow[]>('/api/orcamentos', [])
  const { data: extrasApi } = useApi<ExtraApiRow[]>('/api/custos?tipo=extras', [])
  const { data: equipApi } = useApi<EquipApiRow[]>('/api/equipamentos', [])
  const prefs = carregarPreferencias()
  const impressoras = equipApi.filter(e => e.tipo === 'impressora')
  const horasAno = numeroBR(prefs.horasImpressaoAno)
  const desgasteDe = (i: EquipApiRow) => desgastePorHora(numeroBR(i.valor), Number(i.vida_util_anos) || 0, horasAno)
  /** Sem impressora escolhida: usa a média das impressoras cadastradas. */
  const desgasteMedio = (() => {
    const v = impressoras.map(desgasteDe).filter(x => x > 0)
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0
  })()
  const extrasCalc = extrasApi.map(e => ({ id: e.id, custoUnitario: custoUnitarioExtra(Number(e.custo_total), Number(e.quantidade)) }))

  const [clienteId, setClienteId] = useState('')
  const [tarifaKwh, setTarifaKwh] = useState(prefs.tarifaKwh)
  const [margem, setMargem] = useState(prefs.margemPadrao)
  const [canalId, setCanalId] = useState(prefs.canalPadrao)
  const [repassarTaxa, setRepassarTaxa] = useState(prefs.repassarTaxa)
  const canal = prefs.canaisVenda.find(c => c.id === canalId) ?? prefs.canaisVenda[0]
  const taxaCanal = Math.min(Math.max(numeroBR(canal?.percentual), 0), 95)
  const [itens, setItens] = useState<ItemOrcamento[]>([novoItem(prefs.margemPadrao)])
  const [salvando, setSalvando] = useState(false)

  /** Preenche um item com um produto do catálogo (nome, horas e materiais). */
  function aplicarCatalogoNoItem(itemId: string, produtoId: string) {
    const prod = catalogoApi.find(p => p.id === produtoId)
    if (!prod) return
    setItens(lista => lista.map(x => x.id === itemId ? {
      ...x,
      nome: prod.nome,
      horas: prod.tempo_impressao_h ?? x.horas,
      materiais: prod.materiais_padrao && prod.materiais_padrao.length > 0
        ? prod.materiais_padrao.map(m => ({ id: crypto.randomUUID(), materialId: m.material_id, peso: String(m.peso_g) }))
        : prod.material_id
          ? [{ id: crypto.randomUUID(), materialId: prod.material_id, peso: prod.peso_padrao_g ?? '80' }]
          : x.materiais,
      extras: prod.extras_padrao && prod.extras_padrao.length > 0
        ? prod.extras_padrao.map(e => ({ id: crypto.randomUUID(), extraId: e.extra_id, quantidade: String(e.quantidade) }))
        : x.extras,
      // Usa o preço do catálogo, pra orçamento e catálogo não darem preços diferentes
      ...(prod.preco_padrao && Number(prod.preco_padrao) > 0
        ? { precoModo: 'unitario' as PrecoModo, precoValor: String(prod.preco_padrao).replace('.', ',') }
        : {})
    } : x))
  }
  // Veio do Catálogo ("Fazer orçamento"): usa o 1º item se estiver vazio, senão cria um novo.
  const location = useLocation()
  const catalogoAplicado = useRef<string | null>(null)
  useEffect(() => {
    const id = (location.state as { catalogoId?: string } | null)?.catalogoId
    if (!id || catalogoAplicado.current === id || catalogoApi.length === 0) return
    catalogoAplicado.current = id
    const vazio = itens.length === 1 && !itens[0].nome.trim()
    if (vazio) aplicarCatalogoNoItem(itens[0].id, id)
    else {
      const novo = novoItem(prefs.margemPadrao)
      setItens(l => [...l, novo])
      setTimeout(() => aplicarCatalogoNoItem(novo.id, id), 0)
    }
    window.history.replaceState({}, '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state, catalogoApi])
  // Veio da Scout ("Abrir no Orçamento"): monta as peças que ela calculou.
  const scoutAplicado = useRef<unknown>(null)
  useEffect(() => {
    type PecaScout = { nome: string; quantidade: number; horas: number; impressoraId: string; margem?: string; materiais: { materialId: string; peso: string }[]; extras: { extraId: string; quantidade: string }[] }
    const pecas = (location.state as { scoutPecas?: PecaScout[] } | null)?.scoutPecas
    if (!pecas || pecas.length === 0 || scoutAplicado.current === location.state) return
    scoutAplicado.current = location.state
    const novos: ItemOrcamento[] = pecas.map(p => ({
      ...novoItem(prefs.margemPadrao),
      nome: p.nome, horas: String(p.horas).replace('.', ','), quantidade: String(p.quantidade), impressoraId: p.impressoraId ?? '',
      ...(p.margem && p.margem !== 'undefined' ? { margem: p.margem } : {}),
      materiais: p.materiais.length ? p.materiais.map(m => ({ id: crypto.randomUUID(), materialId: m.materialId, peso: m.peso })) : [novaLinhaMaterial()],
      extras: p.extras.map(e => ({ id: crypto.randomUUID(), extraId: e.extraId, quantidade: e.quantidade }))
    }))
    const vazio = itens.length === 1 && !itens[0].nome.trim()
    setItens(l => (vazio ? novos : [...l, ...novos]))
    window.history.replaceState({}, '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state])
  const [convertendoId, setConvertendoId] = useState<string | null>(null)
  const [confirmandoId, setConfirmandoId] = useState<string | null>(null)
  const [editandoClienteDe, setEditandoClienteDe] = useState<string | null>(null)
  const [clienteSelecionadoEdicao, setClienteSelecionadoEdicao] = useState('')
  const [editandoOrcamentoId, setEditandoOrcamentoId] = useState<string | null>(null)
  const [secaoAberta, setSecaoAberta] = useState(true)
  const [filtroCliente, setFiltroCliente] = useState('')
  const [limpando, setLimpando] = useState(false)
  const [confirmandoLimpeza, setConfirmandoLimpeza] = useState(false)
  const [juntando, setJuntando] = useState(false)
  const [confirmandoJuncao, setConfirmandoJuncao] = useState(false)
  /** Modo "Unificar": aparecem caixinhas pra escolher quais orçamentos juntar. */
  const [modoUnificar, setModoUnificar] = useState(false)
  const [selecionados, setSelecionados] = useState<string[]>([])
  const [clienteUnificado, setClienteUnificado] = useState('')
  const [manterOriginais, setManterOriginais] = useState(false)
  const [duplicandoId, setDuplicandoId] = useState<string | null>(null)
  const [observacoes, setObservacoes] = useState('')
  const [modo, setModo] = useState<ModoOrcamento>('soma')
  /** Orçamento em modo opções esperando o usuário dizer qual opção o cliente escolheu. */
  const [escolhendoOpcao, setEscolhendoOpcao] = useState<{ id: string; idx: string } | null>(null)

  const salvosFiltrados = useMemo(() => {
    if (!filtroCliente) return salvosApi
    if (filtroCliente === '__sem_cliente__') return salvosApi.filter(o => !o.cliente_id)
    return salvosApi.filter(o => o.cliente_id === filtroCliente)
  }, [salvosApi, filtroCliente])

  const clienteNome = clientesApi.find(c => c.id === clienteId)?.nome ?? ''

  function atualizarItem(id: string, campo: 'nome' | 'horas' | 'horasMaoObra' | 'quantidade' | 'impressoraId' | 'margem' | 'precoValor', valor: string) {
    setItens(lista => lista.map(it => (it.id === id ? { ...it, [campo]: valor } : it)))
  }
  /** Troca o jeito de definir o preço, já preenchendo com o valor atual pra não dar salto. */
  function mudarPrecoModo(id: string, novo: PrecoModo) {
    const idx = itens.findIndex(i => i.id === id)
    const l = calculo.linhas[idx]
    setItens(lista => lista.map(it => {
      if (it.id !== id || it.precoModo === novo) return it
      if (novo === 'margem') {
        if (!l || l.custoUnitario <= 0) return { ...it, precoModo: novo }
        // Com a taxa repassada, o markup digitado é sobre o valor recebido (= margemEfetiva).
        const base = repassarTaxa ? l.margemEfetiva : (l.precoUnitario / l.custoUnitario - 1) * 100
        return { ...it, precoModo: novo, margem: String(Math.round(base * 10) / 10) }
      }
      if (novo === 'margemReal') return { ...it, precoModo: novo, precoValor: l ? String(Math.round(l.margemRealPct * 10) / 10).replace('.', ',') : '' }
      if (novo === 'unitario') return { ...it, precoModo: novo, precoValor: l ? numParaCampo(l.precoUnitario) : '' }
      return { ...it, precoModo: novo, precoValor: l ? numParaCampo(l.precoLinha) : '' }
    }))
  }

  function removerItem(id: string) {
    setItens(lista => (lista.length > 1 ? lista.filter(it => it.id !== id) : lista))
  }
  function atualizarMaterialLinha(itemId: string, linhaId: string, campo: 'materialId' | 'peso', valor: string) {
    setItens(lista => lista.map(it => it.id !== itemId ? it : {
      ...it,
      materiais: it.materiais.map(l => l.id === linhaId ? { ...l, [campo]: valor } : l)
    }))
  }
  function adicionarMaterialLinha(itemId: string) {
    setItens(lista => lista.map(it => it.id !== itemId ? it : { ...it, materiais: [...it.materiais, novaLinhaMaterial()] }))
  }
  function removerMaterialLinha(itemId: string, linhaId: string) {
    setItens(lista => lista.map(it => it.id !== itemId || it.materiais.length === 1 ? it : { ...it, materiais: it.materiais.filter(l => l.id !== linhaId) }))
  }

  const calculo = useMemo(() => {
    const linhas = itens.map(it => {
      const r = calcularCusto({
        materiaisLinhas: it.materiais.map(l => ({ materialId: l.materialId, peso: l.peso })),
        extrasLinhas: it.extras.map(l => ({ extraId: l.extraId, quantidade: l.quantidade })),
        horasImpressao: it.horas,
        horasMaoObra: it.horasMaoObra,
        materiais,
        extras: extrasCalc,
        margem: it.margem || margem,
        tarifaKwh,
        potenciaW: impressoras.find(i => i.id === it.impressoraId)?.potencia_w ?? undefined,
        desgasteHora: (() => { const imp = impressoras.find(i => i.id === it.impressoraId); return imp ? desgasteDe(imp) : desgasteMedio })()
      })
      const qtd = parseFloat(it.quantidade.replace(',', '.')) || 1
      // Preço definido por você: a margem é que passa a ser calculada.
      const valorDigitado = lerNumero(it.precoValor)
      // No modo markup, se "repassar taxa" estiver ligado, o preço sobe pra cobrir a taxa do canal.
      let precoUnitario = repassarTaxa && taxaCanal > 0 ? r.precoUnitario / (1 - taxaCanal / 100) : r.precoUnitario
      if (it.precoModo === 'unitario' && Number.isFinite(valorDigitado)) precoUnitario = valorDigitado
      if (it.precoModo === 'total' && Number.isFinite(valorDigitado)) precoUnitario = valorDigitado / qtd
      // Margem real desejada: preço = custo ÷ (1 − taxa do canal − margem). Acima de ~95% não tem preço possível.
      let margemImpossivel = false
      if (it.precoModo === 'margemReal' && Number.isFinite(valorDigitado)) {
        const divisor = 1 - taxaCanal / 100 - valorDigitado / 100
        if (divisor > 0.01) precoUnitario = r.custoTotal / divisor
        else margemImpossivel = true
      }
      /** Markup = quanto o que você RECEBE (preço menos a taxa do canal) está acima do custo. */
      const recebidoUnitario = precoUnitario * (1 - taxaCanal / 100)
      const margemEfetiva = r.custoTotal > 0 ? (recebidoUnitario / r.custoTotal - 1) * 100 : 0
      /** Margem real = quanto do preço vira lucro, já tirando a taxa do canal. */
      const margemRealPct = margemReal(precoUnitario, r.custoTotal, taxaCanal)
      const precoLinha = precoUnitario * qtd
      const taxaLinha = precoLinha * (taxaCanal / 100)
      return {
        item: it,
        custoMaterial: r.custoFilamento,
        custoExtras: r.custoExtras,
        custoEnergia: r.custoEnergia,
        custoMaoObra: r.custoMaoObra,
        custoManutencao: r.custoManutencao,
        custoFalhas: r.custoFalhas,
        custoDesgaste: r.custoDesgaste,
        custoFixo: r.custoFixo,
        custoUnitario: r.custoTotal,
        precoUnitario,
        precoLinha,
        qtd,
        margemEfetiva,
        margemRealPct,
        margemImpossivel,
        taxaLinha,
        lucroLinha: precoLinha - taxaLinha - r.custoTotal * qtd
      }
    })

    const total = valorDoOrcamento(linhas.map(l => l.precoLinha), modo)
    const precos = linhas.map(l => l.precoLinha)
    return {
      linhas,
      total,
      maior: precos.length ? Math.max(...precos) : 0,
      menor: precos.length ? Math.min(...precos) : 0
    }
  }, [itens, materiais, extrasCalc, margem, tarifaKwh, impressoras, modo, taxaCanal, repassarTaxa, desgasteMedio, horasAno])
  const modoOpcoes = modo === 'opcoes' && itens.length > 1

  function atualizarExtraLinha(itemId: string, linhaId: string, campo: 'extraId' | 'quantidade', valor: string) {
    setItens(lista => lista.map(it => it.id !== itemId ? it : {
      ...it,
      extras: it.extras.map(l => l.id === linhaId ? { ...l, [campo]: valor } : l)
    }))
  }
  function adicionarExtraLinha(itemId: string) {
    setItens(lista => lista.map(it => it.id !== itemId ? it : { ...it, extras: [...it.extras, novaLinhaExtra()] }))
  }
  function removerExtraLinha(itemId: string, linhaId: string) {
    setItens(lista => lista.map(it => it.id !== itemId ? it : { ...it, extras: it.extras.filter(l => l.id !== linhaId) }))
  }

  function nomesMateriais(it: ItemOrcamento) {
    const mats = it.materiais.map(l => rotuloMaterial(l.materialId))
    const exts = it.extras.map(l => rotuloExtra(l.extraId))
    return [...mats, ...exts].filter(Boolean).join(' + ')
  }
  /** "FIL-002 PLA BRANCO" — o código garante que a peça usa o mesmo material do orçamento. */
  function rotuloMaterial(id: string) {
    const m = materiais.find(mm => mm.id === id)
    return m ? `${m.codigo ? m.codigo + ' ' : ''}${m.nome}` : ''
  }
  function rotuloExtra(id: string) {
    const e = extrasApi.find(ee => ee.id === id)
    return e ? `${e.codigo ? e.codigo + ' ' : ''}${e.nome}` : ''
  }

  function linhasDoMontador(): LinhaSaida[] {
    return calculo.linhas.map((l, i) => ({
      nome: l.item.nome || `Peça ${i + 1}`,
      qtd: l.qtd,
      valor: l.precoLinha,
      unitario: l.precoUnitario,
      materiais: nomesMateriais(l.item)
    }))
  }
  function linhasDeSalvo(o: OrcamentoSalvoApiRow): LinhaSaida[] {
    return o.itens.map(it => ({
      nome: it.nome || 'Peça personalizada',
      qtd: it.quantidade,
      valor: it.valor,
      unitario: it.quantidade > 0 ? it.valor / it.quantidade : it.valor,
      materiais: ''
    }))
  }

  function textoWhatsApp(linhas: LinhaSaida[], modoTexto: ModoOrcamento, cliente: string, obs: string) {
    const opcoes = modoTexto === 'opcoes' && linhas.length > 1
    const corpo = opcoes
      ? linhas.map((l, i) => `*Opção ${i + 1}:* ${l.nome} (x${l.qtd}) — ${formatMoney(l.valor)}${l.qtd > 1 ? ` (${formatMoney(l.unitario)} cada)` : ''}`).join('\n')
      : linhas.map(l => `• ${l.nome} (x${l.qtd}) — ${formatMoney(l.valor)}`).join('\n')
    const fecho = opcoes
      ? '\n\nÉ só me dizer qual opção você prefere 😊'
      : `\n\nTotal: ${formatMoney(valorDoOrcamento(linhas.map(l => l.valor), 'soma'))}`
    const obsTxt = obs.trim() ? `\n\nObs.: ${obs.trim()}` : ''
    const emp = carregarPreferencias().empresa
    const assinatura = `\n\n— ${emp.nome.trim() || 'DeCaires 3D'}${emp.instagram.trim() ? ` · ${emp.instagram.trim()}` : ''}`
    return `Olá!${cliente ? ' ' + cliente + ',' : ''} segue o orçamento${opcoes ? ' com as opções' : ''}:\n${corpo}${fecho}${obsTxt}${assinatura}`
  }

  function enviarWhatsApp() {
    const texto = textoWhatsApp(linhasDoMontador(), modo, clienteNome, observacoes)
    window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank')
  }

  function abrirPdf(dados: { data: string; cliente: string; linhas: LinhaSaida[]; modo: ModoOrcamento; obs: string }) {
    const janela = window.open('', '_blank', 'width=650,height=800')
    if (!janela) return
    const emp = carregarPreferencias().empresa
    const nomeEmp = escaparHtml(emp.nome.trim() || 'DeCaires 3D')
    const contato = [emp.telefone, emp.email, emp.instagram, emp.endereco].map(x => x.trim()).filter(Boolean).map(escaparHtml).join(' · ')
    const doc = emp.documento.trim() ? `CNPJ ${escaparHtml(emp.documento.trim())}` : ''
    const validade = Math.max(1, Math.round(numeroBR(emp.validadeOrcamentoDias) || 7))
    const pixHtml = emp.pix.trim() ? `<div class="pix"><b>Pix:</b> ${escaparHtml(emp.pix.trim())}</div>` : ''
    const opcoes = dados.modo === 'opcoes' && dados.linhas.length > 1
    const linhasHtml = dados.linhas.map((l, i) => `
      <tr>
        <td>${opcoes ? `<span class="op">Opção ${i + 1}</span>` : ''}${escaparHtml(l.nome)}</td>
        <td>${l.qtd}</td>
        <td>${formatMoney(l.unitario)}</td>
        <td class="dir">${formatMoney(l.valor)}</td>
      </tr>`).join('')
    const valores = dados.linhas.map(l => l.valor)
    const caixa = opcoes
      ? `<div class="total"><div class="label">ESCOLHA UMA DAS OPÇÕES</div>
           <div class="valor">a partir de ${formatMoney(Math.min(...valores))}</div>
           <div class="nota">Os valores não se somam: cada opção é um orçamento completo.</div></div>`
      : `<div class="total"><div class="label">VALOR TOTAL</div><div class="valor">${formatMoney(valorDoOrcamento(valores, 'soma'))}</div></div>`
    const obsHtml = dados.obs.trim()
      ? `<div class="obs"><div class="label">OBSERVAÇÕES</div><div>${escaparHtml(dados.obs.trim()).replace(/\n/g, '<br/>')}</div></div>`
      : ''
    janela.document.write(`
      <html>
        <head>
          <title>Orçamento</title>
          <meta charset="utf-8" />
          <style>
            body { font-family: Arial, sans-serif; padding: 40px; color: #0F172A; }
            .logo { width: 56px; height: 56px; margin-bottom: 8px; }
            h1 { font-size: 20px; margin: 0 0 2px 0; }
            .sub { color: #64748B; font-size: 13px; margin-bottom: 28px; }
            table { width: 100%; border-collapse: collapse; margin-bottom: 24px; }
            th { text-align: left; font-size: 11px; color: #64748B; padding: 6px 0; border-bottom: 1px solid #E2E8F0; }
            td { padding: 8px 6px 8px 0; border-bottom: 1px solid #E2E8F0; font-size: 14px; vertical-align: top; }
            .dir { text-align: right; padding-right: 0; }
            .op { display: block; font-size: 11px; font-weight: 700; color: #7C3AED; margin-bottom: 2px; }
            .total { background: #E0F9FF; border-radius: 10px; padding: 16px 20px; margin-top: 8px; }
            .label { font-size: 12px; color: #64748B; font-weight: 600; margin-bottom: 4px; }
            .total .valor { font-size: 26px; font-weight: 800; color: #7C3AED; }
            .nota { font-size: 12px; color: #64748B; margin-top: 4px; }
            .obs { border: 1px solid #E2E8F0; border-radius: 10px; padding: 14px 20px; margin-top: 16px; font-size: 13px; line-height: 1.5; }
            .footer { margin-top: 40px; font-size: 11px; color: #94A3B8; }
            .contato { color: #64748B; font-size: 12px; margin-bottom: 2px; }
            .pix { margin-top: 16px; font-size: 13px; padding: 10px 14px; background: #F1F5F9; border-radius: 8px; }
          </style>
        </head>
        <body>
          <img class="logo" src="${window.location.origin}/logo.png" />
          <h1>${nomeEmp} — Orçamento</h1>
          ${contato || doc ? `<div class="contato">${[contato, doc].filter(Boolean).join(' · ')}</div>` : ''}
          <div class="sub">${dados.data}${dados.cliente ? ' · ' + escaparHtml(dados.cliente) : ''}</div>
          <table>
            <tr><th>${opcoes ? 'Opção' : 'Peça'}</th><th>Qtd</th><th>Valor un.</th><th class="dir">Valor</th></tr>
            ${linhasHtml}
          </table>
          ${caixa}
          ${obsHtml}
          ${pixHtml}
          <div class="footer">Orçamento gerado por ${nomeEmp}. Válido por ${validade} dia${validade > 1 ? 's' : ''} — sujeito a alteração conforme detalhes finais da peça.</div>
        </body>
      </html>
    `)
    janela.document.close()
    janela.focus()
    setTimeout(() => janela.print(), 300)
  }

  function gerarPdf() {
    abrirPdf({ data: new Date().toLocaleDateString('pt-BR'), cliente: clienteNome, linhas: linhasDoMontador(), modo, obs: observacoes })
  }

  /** Gera o PDF direto de um orçamento salvo, sem precisar recarregar no montador. */
  function gerarPdfDeSalvo(o: OrcamentoSalvoApiRow) {
    abrirPdf({
      data: formatarDataBR(o.criado_em), cliente: o.cliente_nome ?? '', linhas: linhasDeSalvo(o),
      modo: o.modo === 'opcoes' ? 'opcoes' : 'soma', obs: o.observacoes ?? ''
    })
  }

  function limparMontador() {
    setCanalId(prefs.canalPadrao)
    setEditandoOrcamentoId(null)
    setClienteId('')
    setItens([novoItem(margem)])
    setObservacoes('')
    setModo('soma')
  }

  async function salvarOrcamento() {
    setSalvando(true)
    try {
      const itensSalvos: ItemSalvo[] = calculo.linhas.map(l => ({
        nome: l.item.nome || 'Peça personalizada',
        materiais: l.item.materiais.filter(m => m.materialId).map(m => ({ materialId: m.materialId, peso: m.peso })),
        extras: l.item.extras.filter(e => e.extraId).map(e => ({ extraId: e.extraId, quantidade: e.quantidade })),
        horas: l.item.horas,
        horasMaoObra: l.item.horasMaoObra,
        // Guarda a margem que realmente ficou, mesmo quando o preço foi digitado.
        margem: l.item.precoModo === 'margem' ? l.item.margem : String(Math.round(l.margemEfetiva * 100) / 100),
        precoModo: l.item.precoModo,
        precoValor: l.item.precoModo === 'margem' ? undefined : l.item.precoValor,
        canal: canal?.id,
        taxaVenda: String(taxaCanal),
        quantidade: l.qtd,
        custoUnitario: l.custoUnitario,
        valor: l.precoLinha
      }))
      const payload = {
        cliente_id: clienteId || null,
        itens: itensSalvos,
        margem: Number(margem.replace(',', '.')) || 0,
        custo_energia_hora: Number(tarifaKwh.replace(',', '.')) || 0,
        valor_total: calculo.total,
        observacoes,
        modo: modoOpcoes ? 'opcoes' : 'soma'
      }
      if (editandoOrcamentoId) await api.patch(`/api/orcamentos?id=${editandoOrcamentoId}`, payload)
      else await api.post('/api/orcamentos', payload)
      reloadSalvos()
      limparMontador()
      alert(editandoOrcamentoId ? 'Orçamento atualizado!' : 'Orçamento salvo! Ele aparece na lista abaixo — dá pra transformar em pedido quando o cliente aprovar.')
    } catch (err) {
      console.error('[Salvar orçamento] erro:', err)
      const motivo = (err instanceof Error ? err.message : String(err)).slice(0, 200)
      alert('Não deu pra salvar o orçamento.\n\nMotivo: ' + motivo
        + (/observacoes|modo/.test(motivo) ? '\n\nRoda a migração 027 no Neon.' : ''))
    } finally {
      setSalvando(false)
    }
  }

  function editarOrcamentoSalvo(o: OrcamentoSalvoApiRow) {
    setEditandoOrcamentoId(o.id)
    setClienteId(o.cliente_id ?? '')
    setMargem(o.margem)
    setTarifaKwh(o.custo_energia_hora)
    setObservacoes(o.observacoes ?? '')
    const canalSalvo = o.itens.find(i => i.canal)?.canal
    if (canalSalvo && prefs.canaisVenda.some(c => c.id === canalSalvo)) setCanalId(canalSalvo)
    setModo(o.modo === 'opcoes' ? 'opcoes' : 'soma')
    setItens(
      o.itens.length > 0
        ? o.itens.map(it => ({
            id: crypto.randomUUID(),
            nome: it.nome,
            materiais: (it.materiais && it.materiais.length > 0)
              ? it.materiais.map(m => ({ id: crypto.randomUUID(), materialId: m.materialId, peso: m.peso }))
              : [novaLinhaMaterial()],
            extras: (it.extras ?? []).map(e => ({ id: crypto.randomUUID(), extraId: e.extraId, quantidade: e.quantidade })),
            horasMaoObra: it.horasMaoObra ?? '0',
            impressoraId: '',
            margem: it.margem ?? o.margem,
            precoModo: it.precoModo ?? 'margem',
            precoValor: it.precoValor ?? '',
            horas: it.horas ?? '6',
            quantidade: String(it.quantidade)
          }))
        : [novoItem(margem)]
    )
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function virarPedido(orc: OrcamentoSalvoApiRow, opcaoIdx?: number) {
    if (!orc.cliente_id) {
      alert('Esse orçamento não tem cliente vinculado — edita ele com um cliente selecionado antes de virar pedido.')
      return
    }
    setConvertendoId(orc.id)
    try {
      // Antes cada peça virava um pedido separado. Agora vira um pedido só, com vários itens.
      // No modo opções só a opção que o cliente escolheu vira pedido.
      const itensEscolhidos = opcaoIdx !== undefined ? [orc.itens[opcaoIdx]] : orc.itens
      const itensPedido = itensEscolhidos.map(item => {
        const materiaisItem = item.materiais ?? []
        return {
          id: crypto.randomUUID(),
          origem: 'manual' as const,
          nome: item.nome,
          quantidade: item.quantidade,
          valor_unitario: item.quantidade > 0 ? item.valor / item.quantidade : item.valor,
          catalogo_produto_id: null,
          produto_pronto_id: null,
          materiais: materiaisItem.filter(m => m.materialId).map(m => ({ material_id: m.materialId, peso_g: Number(m.peso) })),
          // Extras vão junto pro pedido e saem do estoque quando ele entra em produção.
          extras: (item.extras ?? []).filter(e => e.extraId && Number(String(e.quantidade).replace(',', '.')) > 0)
            .map(e => ({ extra_id: e.extraId, quantidade: Number(String(e.quantidade).replace(',', '.')) })),
          link_arquivo: null
        }
      })

      const nomes = Array.from(new Set(
        itensEscolhidos.flatMap(i => (i.materiais ?? []).map(m => materiais.find(mm => mm.id === m.materialId)?.nome)).filter(Boolean)
      ))

      await api.post('/api/pedidos', {
        cliente_id: orc.cliente_id,
        itens: itensPedido,
        material: nomes.length > 0 ? nomes.join(' + ') : null,
        observacoes: [
          opcaoIdx !== undefined ? `Gerado a partir de orçamento salvo (opção ${opcaoIdx + 1} escolhida)` : 'Gerado a partir de orçamento salvo',
          orc.observacoes?.trim() ? `Obs. do orçamento: ${orc.observacoes.trim()}` : ''
        ].filter(Boolean).join(' — '),
        prazo: null,
        status: 'orcamento',
        status_pagamento: 'pendente'
      })
      await api.patch(`/api/orcamentos?id=${orc.id}`, { convertido: true })
      setEscolhendoOpcao(null)
      reloadSalvos()
      alert('Pronto! Os itens desse orçamento agora estão em Pedidos, na coluna "Orçamento".')
    } catch (err) {
      console.error('[Virar pedido] erro:', err)
      alert('Não deu pra transformar em pedido — confere a conexão com o banco.')
    } finally {
      setConvertendoId(null)
    }
  }

  async function excluirSalvo(id: string) {
    try {
      await api.del(`/api/orcamentos?id=${id}`)
      setConfirmandoId(null)
      reloadSalvos()
    } catch (err) {
      console.error('[Excluir orçamento] erro:', err)
      alert('Não deu pra excluir.')
    }
  }

  const selecionadosObjs = salvosApi.filter(o => selecionados.includes(o.id) && !o.convertido)
  const totalSelecionado = selecionadosObjs.reduce((s, o) => s + Number(o.valor_total), 0)
  const pecasSelecionadas = selecionadosObjs.reduce((s, o) => s + o.itens.length, 0)
  /** Clientes diferentes entre os selecionados (sem contar os "sem cliente"). */
  const clientesDaSelecao = Array.from(new Map(
    selecionadosObjs.filter(o => o.cliente_id).map(o => [o.cliente_id as string, o.cliente_nome ?? 'Cliente'])
  ).entries())
  const precisaEscolherCliente = clientesDaSelecao.length > 1
  const clienteFinal = precisaEscolherCliente ? clienteUnificado : (clientesDaSelecao[0]?.[0] ?? '')

  function entrarModoUnificar() {
    setModoUnificar(true)
    setSelecionados([])
    setClienteUnificado('')
    setConfirmandoJuncao(false)
    setConfirmandoId(null)
  }
  function sairModoUnificar() {
    setModoUnificar(false)
    setManterOriginais(false)
    setSelecionados([])
    setClienteUnificado('')
    setConfirmandoJuncao(false)
  }
  function alternarSelecao(id: string) {
    setConfirmandoJuncao(false)
    setSelecionados(sel => sel.includes(id) ? sel.filter(x => x !== id) : [...sel, id])
  }
  /** Clientes com 2+ orçamentos em aberto — atalho "juntar tudo de um cliente". */
  const clientesComVarios = useMemo(() => {
    const cont = new Map<string, { nome: string; qtd: number }>()
    salvosApi.filter(o => !o.convertido && o.cliente_id).forEach(o => {
      const atual = cont.get(o.cliente_id as string)
      cont.set(o.cliente_id as string, { nome: o.cliente_nome ?? 'Cliente', qtd: (atual?.qtd ?? 0) + 1 })
    })
    return Array.from(cont.entries()).filter(([, v]) => v.qtd > 1).sort((a, b) => b[1].qtd - a[1].qtd)
  }, [salvosApi])
  function selecionarTodosDoCliente(clienteId: string) {
    setConfirmandoJuncao(false)
    setClienteUnificado(clienteId)
    setSelecionados(salvosApi.filter(o => !o.convertido && o.cliente_id === clienteId).map(o => o.id))
  }

  function selecionarTodosVisiveis() {
    setConfirmandoJuncao(false)
    setSelecionados(salvosFiltrados.filter(o => !o.convertido).map(o => o.id))
  }

  /**
   * Junta os orçamentos selecionados num só: cria um novo com todas as peças
   * (cada uma mantém a própria margem) e só depois apaga os antigos.
   */
  async function unificarSelecionados() {
    if (selecionadosObjs.length < 2) return
    if (precisaEscolherCliente && !clienteUnificado) return
    setJuntando(true)
    // Do mais antigo pro mais novo, pra ordem das peças fazer sentido.
    const ordenados = [...selecionadosObjs].sort((a, b) => a.criado_em.localeCompare(b.criado_em))
    const todosItens = ordenados.flatMap(o => o.itens.map(it => ({ ...it, margem: it.margem ?? o.margem })))
    const base = ordenados[0]
    // Só continua "opções" se todos os juntados já eram de opções; senão as peças somam.
    const modoFinal: ModoOrcamento = ordenados.every(o => o.modo === 'opcoes') ? 'opcoes' : 'soma'
    const obsFinal = ordenados.map(o => o.observacoes?.trim()).filter(Boolean).join('\n')
    const valorFinal = valorDoOrcamento(todosItens.map(it => Number(it.valor) || 0), modoFinal)
    let criado = false
    try {
      await api.post('/api/orcamentos', {
        cliente_id: clienteFinal || null,
        itens: todosItens,
        margem: Number(base.margem) || 0,
        custo_energia_hora: Number(base.custo_energia_hora) || 0,
        valor_total: Math.round(valorFinal * 100) / 100,
        observacoes: obsFinal,
        modo: modoFinal
      })
      criado = true
      const manter = manterOriginais
      if (!manter) {
        for (const o of ordenados) {
          await api.del(`/api/orcamentos?id=${o.id}`)
        }
      }
      sairModoUnificar()
      reloadSalvos()
      alert(`${ordenados.length} orçamentos unificados num só: ${todosItens.length} peça(s), ${modoFinal === 'opcoes' ? 'a partir de' : 'total'} ${formatMoney(valorFinal)}.`
        + (manter ? '\n\nOs originais foram mantidos na lista.' : ''))
    } catch (err) {
      console.error('[Unificar orçamentos] erro:', err)
      const motivo = (err instanceof Error ? err.message : String(err)).slice(0, 200)
      alert(criado
        ? `O orçamento unificado foi criado, mas não deu pra apagar todos os antigos. Confere a lista e apaga os que sobraram.\n\nMotivo: ${motivo}`
        : `Não deu pra unificar. Nada foi alterado.\n\nMotivo: ${motivo}`)
      reloadSalvos()
    } finally {
      setJuntando(false)
    }
  }

  /** Cria uma cópia do orçamento (mesmo cliente, mesmas peças e margens), com a data de hoje. */
  async function duplicarOrcamento(o: OrcamentoSalvoApiRow) {
    setDuplicandoId(o.id)
    try {
      await api.post('/api/orcamentos', {
        cliente_id: o.cliente_id ?? null,
        itens: o.itens.map(it => ({ ...it, margem: it.margem ?? o.margem })),
        margem: Number(o.margem) || 0,
        custo_energia_hora: Number(o.custo_energia_hora) || 0,
        valor_total: Number(o.valor_total) || 0,
        observacoes: o.observacoes ?? '',
        modo: o.modo === 'opcoes' ? 'opcoes' : 'soma'
      })
      reloadSalvos()
    } catch (err) {
      console.error('[Duplicar orçamento] erro:', err)
      alert('Não deu pra duplicar.\n\nMotivo: ' + (err instanceof Error ? err.message : String(err)).slice(0, 200))
    } finally {
      setDuplicandoId(null)
    }
  }

  async function limparConvertidos() {
    const convertidos = salvosApi.filter(o => o.convertido)
    if (convertidos.length === 0) return
    setLimpando(true)
    try {
      for (const o of convertidos) {
        await api.del(`/api/orcamentos?id=${o.id}`)
      }
      setConfirmandoLimpeza(false)
      reloadSalvos()
    } catch (err) {
      console.error('[Limpar convertidos] erro:', err)
      alert('Não deu pra limpar tudo. Confere o console (F12).')
    } finally {
      setLimpando(false)
    }
  }

  function abrirVincularCliente(orc: OrcamentoSalvoApiRow) {
    setEditandoClienteDe(orc.id)
    setClienteSelecionadoEdicao(orc.cliente_id ?? '')
  }

  async function salvarClienteVinculado(orcId: string) {
    if (!clienteSelecionadoEdicao) return
    try {
      await api.patch(`/api/orcamentos?id=${orcId}`, { cliente_id: clienteSelecionadoEdicao })
      setEditandoClienteDe(null)
      reloadSalvos()
    } catch (err) {
      console.error('[Vincular cliente] erro:', err)
      alert('Não deu pra vincular o cliente.')
    }
  }

  return (
    <div>
      <h1 className="text-2xl font-semibold m-0">Orçamento</h1>
      <p className="text-[var(--muted-foreground)] text-sm mt-0.5">Monta orçamentos com uma ou várias peças (com uma ou várias cores cada) {usandoMock && '(materiais de exemplo)'}</p>

      {vazio ? (
        <Card>
          <div className="text-center py-8 text-sm text-[var(--muted-foreground)]">
            Você ainda não cadastrou nenhum material. Vai em <b>Estoque → Novo material</b> primeiro — o orçamento precisa saber o preço do filamento pra calcular.
          </div>
        </Card>
      ) : (
      <>
      <Card className="mb-4">
        <div className="grid grid-cols-4 gap-x-4">
          <div>
            <Label>Cliente (opcional)</Label>
            <Select value={clienteId} onChange={e => setClienteId(e.target.value)}>
              <option value="">Sem cliente vinculado</option>
              {clientesApi.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </Select>
            {clientesApi.length === 0 && (
              <div className="text-xs text-[var(--muted-foreground)] -mt-2">Nenhum cliente cadastrado ainda — pode salvar sem cliente e vincular depois, ou cadastra um em Clientes.</div>
            )}
          </div>
          <div>
            <Label>Canal de venda</Label>
            <Select value={canal?.id ?? ''} onChange={e => setCanalId(e.target.value)}>
              {prefs.canaisVenda.map(c => <option key={c.id} value={c.id}>{c.nome}{numeroBR(c.percentual) > 0 ? ` — taxa ${c.percentual}%` : ''}</option>)}
            </Select>
            {taxaCanal > 0 && (
              <label className="flex items-center gap-1.5 text-[11px] text-[var(--muted-foreground)] -mt-2 cursor-pointer select-none">
                <input type="checkbox" className="w-3.5 h-3.5 accent-[var(--primary)]" checked={repassarTaxa} onChange={e => setRepassarTaxa(e.target.checked)} />
                Repassar a taxa no preço
              </label>
            )}
          </div>
          <div><Label>Markup padrão pra novas peças (%)</Label><Input value={margem} onChange={e => setMargem(e.target.value)} /></div>
          <div><Label>Tarifa energia (R$/kWh)</Label><Input value={tarifaKwh} onChange={e => setTarifaKwh(e.target.value)} /></div>
        </div>
      </Card>

      <div className="flex gap-4 flex-wrap items-start">
        <div className="flex-1 min-w-[340px] flex flex-col gap-3">
          {itens.map((it, idx) => {
            const linha = calculo.linhas[idx]
            return (
              <Card key={it.id}>
                <div className="flex justify-between items-center mb-2">
                  <b className="text-sm">{modoOpcoes ? <span className="text-[var(--primary)]">Opção {idx + 1}</span> : `Peça ${idx + 1}`}</b>
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-bold text-[var(--secondary)]">{formatMoney(linha?.precoLinha ?? 0)}</span>
                    {itens.length > 1 && (
                      <button onClick={() => removerItem(it.id)} className="text-[var(--muted-foreground)] hover:text-red-600">
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>
                {catalogoApi.length > 0 && (
                  <>
                    <Label>Produto do catálogo (opcional)</Label>
                    <Select
                      value=""
                      onChange={e => aplicarCatalogoNoItem(it.id, e.target.value)}
                    >
                      <option value="">Preencher manualmente...</option>
                      {catalogoApi.map(p => <option key={p.id} value={p.id}>{p.codigo} — {p.nome}</option>)}
                    </Select>
                  </>
                )}
                <Label>Nome da peça</Label>
                <Input placeholder="Ex: Suporte de celular" value={it.nome} onChange={e => atualizarItem(it.id, 'nome', e.target.value)} />

                <Label>Materiais (uma linha por cor/filamento)</Label>
                <div className="flex flex-col gap-2 mb-3">
                  {it.materiais.map(l => (
                    <div key={l.id} className="grid grid-cols-[1fr_90px_28px] gap-2 items-start">
                      <Select value={l.materialId} onChange={e => atualizarMaterialLinha(it.id, l.id, 'materialId', e.target.value)} className="!mb-0">
                        <option value="">Selecione...</option>
                        {materiais.map(m => <option key={m.id} value={m.id}>{m.codigo ? `${m.codigo} — ` : ''}{m.nome} — {formatMoney(m.precoKg)}/kg</option>)}
                      </Select>
                      <Input placeholder="Peso (g)" value={l.peso} onChange={e => atualizarMaterialLinha(it.id, l.id, 'peso', e.target.value)} className="!mb-0" />
                      <button
                        type="button"
                        onClick={() => removerMaterialLinha(it.id, l.id)}
                        disabled={it.materiais.length === 1}
                        className="w-7 h-9 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:text-red-600 disabled:opacity-20"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => adicionarMaterialLinha(it.id)}
                  className="text-xs font-semibold text-[var(--primary)] flex items-center gap-1 mb-3 -mt-1"
                >
                  <Plus size={12} />Adicionar outro material/cor
                </button>

                {extrasApi.length > 0 && (
                  <>
                    <Label>Materiais de produção (argola, ímã, embalagem...)</Label>
                    {it.extras.length > 0 && (
                      <div className="flex flex-col gap-2 mb-2">
                        {it.extras.map(l => {
                          const ex = extrasApi.find(e => e.id === l.extraId)
                          return (
                            <div key={l.id} className="grid grid-cols-[1fr_90px_28px] gap-2 items-start">
                              <Select value={l.extraId} onChange={e => atualizarExtraLinha(it.id, l.id, 'extraId', e.target.value)} className="!mb-0">
                                <option value="">Selecione...</option>
                                {extrasApi.map(e => <option key={e.id} value={e.id}>{e.codigo ? `${e.codigo} — ` : ''}{e.nome} ({e.unidade})</option>)}
                              </Select>
                              <Input placeholder={ex?.unidade ?? 'qtd'} value={l.quantidade} onChange={e => atualizarExtraLinha(it.id, l.id, 'quantidade', e.target.value)} className="!mb-0" />
                              <button
                                type="button"
                                onClick={() => removerExtraLinha(it.id, l.id)}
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
                      onClick={() => adicionarExtraLinha(it.id)}
                      className="text-xs font-semibold text-[var(--primary)] flex items-center gap-1 mb-3"
                    >
                      <Plus size={12} />Adicionar material de produção
                    </button>
                  </>
                )}

                {impressoras.length > 0 && (
                  <>
                    <Label>Impressora (define a potência usada no cálculo)</Label>
                    <Select value={it.impressoraId} onChange={e => atualizarItem(it.id, 'impressoraId', e.target.value)}>
                      <option value="">Potência padrão ({prefs.potenciaPadraoW}W)</option>
                      {impressoras.map(i => (
                        <option key={i.id} value={i.id}>{i.nome}{i.potencia_w ? ` — ${i.potencia_w}W` : ' (sem potência cadastrada)'}</option>
                      ))}
                    </Select>
                  </>
                )}
                <div className="grid grid-cols-3 gap-x-4">
                  <div><Label>Tempo impressão (h)</Label><Input value={it.horas} onChange={e => atualizarItem(it.id, 'horas', e.target.value)} /></div>
                  <div><Label>Trabalho manual (h)</Label><Input placeholder="0" value={it.horasMaoObra} onChange={e => atualizarItem(it.id, 'horasMaoObra', e.target.value)} /></div>
                  <div><Label>Quantidade</Label><Input value={it.quantidade} onChange={e => atualizarItem(it.id, 'quantidade', e.target.value)} /></div>
                </div>
                <div className="flex items-center justify-between gap-2 flex-wrap mb-1.5">
                  <span className="text-xs font-semibold text-[var(--muted-foreground)]">Como definir o preço</span>
                  <div className="flex items-center gap-1 flex-wrap bg-[var(--muted)] rounded-lg p-1" role="group" aria-label="Como definir o preço">
                    {([
                      ['margem', 'Markup %'],
                      ['margemReal', 'Margem %'],
                      ['unitario', 'Preço por unidade'],
                      ['total', 'Valor total']
                    ] as [PrecoModo, string][]).map(([m, rot]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => mudarPrecoModo(it.id, m)}
                        className={`px-2.5 py-1 rounded-md text-xs font-semibold ${it.precoModo === m ? 'bg-[var(--primary)] text-[var(--primary-foreground)]' : 'text-[var(--muted-foreground)]'}`}
                      >
                        {rot}
                      </button>
                    ))}
                  </div>
                </div>
                {it.precoModo === 'margem' ? (
                  <>
                    <Label>Markup desta peça (% em cima do custo)</Label>
                    <Input value={it.margem} onChange={e => atualizarItem(it.id, 'margem', e.target.value)} />
                  </>
                ) : it.precoModo === 'margemReal' ? (
                  <>
                    <Label>Margem de lucro desta peça (% do preço de venda)</Label>
                    <Input placeholder="Ex: 40" value={it.precoValor} onChange={e => atualizarItem(it.id, 'precoValor', e.target.value)} />
                    {linha?.margemImpossivel && (
                      <div className="text-[12px] text-red-600 -mt-2 mb-3">
                        Margem + taxa do canal ({taxaCanal}%) passam de 100% — não existe preço que chegue nisso. Diminui a margem.
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <Label>{it.precoModo === 'unitario' ? 'Quanto quer cobrar por unidade (R$)' : `Quanto quer cobrar pelas ${linha?.qtd ?? 1} unidade(s) (R$)`}</Label>
                    <Input placeholder="0,00" value={it.precoValor} onChange={e => atualizarItem(it.id, 'precoValor', e.target.value)} />
                  </>
                )}
                {linha && (
                  <div className={`-mt-1 mb-3 rounded-lg px-3 py-2 text-[12.5px] border ${linha.lucroLinha < 0 ? 'border-red-300 bg-red-50 dark:bg-red-950/30' : 'border-[var(--border)] bg-[var(--card)]'}`}>
                    <div className="flex flex-wrap gap-x-4 gap-y-1">
                      <span>Preço/un.: <b>{formatMoney(linha.precoUnitario)}</b></span>
                      <span>Total da peça: <b>{formatMoney(linha.precoLinha)}</b></span>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1">
                      <span title="Quanto o que você recebe (já sem a taxa do canal) está acima do custo">Markup: <b>{pct(linha.margemEfetiva)}</b></span>
                      <span title="Quanto do preço de venda vira lucro no seu bolso">Margem real: <b className={linha.margemRealPct < 0 ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400'}>{pct(linha.margemRealPct)}</b></span>
                      {linha.taxaLinha > 0 && <span>Taxa {canal?.nome.split(' (')[0]}: <b className="text-amber-700 dark:text-amber-400">−{formatMoney(linha.taxaLinha)}</b></span>}
                      <span>Lucro líquido: <b className={linha.lucroLinha < 0 ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400'}>{formatMoney(linha.lucroLinha)}</b></span>
                    </div>
                    {linha.lucroLinha < 0 && (
                      <div className="text-red-600 font-semibold mt-1">
                        {linha.margemEfetiva < 0 ? 'Abaixo do custo' : `A taxa de ${taxaCanal}% come o lucro`} — prejuízo de {formatMoney(-linha.lucroLinha)} nessa peça.
                      </div>
                    )}
                  </div>
                )}
                <div className="flex justify-between flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--muted-foreground)] bg-[var(--muted)] rounded-lg px-3 py-2 mt-1">
                  <span>Filamento: {formatMoney(linha?.custoMaterial ?? 0)}</span>
                  {(linha?.custoExtras ?? 0) > 0 && <span>Extras: {formatMoney(linha?.custoExtras ?? 0)}</span>}
                  <span title="potência × tempo ÷ 1000 × tarifa">
                    Energia: {formatMoney(linha?.custoEnergia ?? 0)}
                    {' '}<span className="opacity-70">
                      ({(((Number(impressoras.find(i => i.id === it.impressoraId)?.potencia_w ?? prefs.potenciaPadraoW.replace(',', '.')) || 0) / 1000) * (parseFloat(it.horas.replace(',', '.')) || 0)).toFixed(2)} kWh)
                    </span>
                  </span>
                  {(linha?.custoMaoObra ?? 0) > 0 && <span>Mão de obra: {formatMoney(linha?.custoMaoObra ?? 0)}</span>}
                  {(linha?.custoFalhas ?? 0) > 0 && <span title="Reserva pra impressão que dá errado">Falhas ({prefs.percentualFalhas}%): {formatMoney(linha?.custoFalhas ?? 0)}</span>}
                  {(linha?.custoDesgaste ?? 0) > 0 && <span title="Valor da impressora ÷ horas de vida útil">Desgaste: {formatMoney(linha?.custoDesgaste ?? 0)}</span>}
                  {(linha?.custoManutencao ?? 0) > 0 && <span>Manutenção: {formatMoney(linha?.custoManutencao ?? 0)}</span>}
                  {(linha?.custoFixo ?? 0) > 0 && <span title="Custo fixo do mês (aluguel, internet...) dividido pelas horas de impressão — ligado em Custos">Custo fixo: {formatMoney(linha?.custoFixo ?? 0)}</span>}
                  <span className="font-semibold">Custo/un.: {formatMoney(linha?.custoUnitario ?? 0)}</span>
                </div>
              </Card>
            )
          })}
          <Button variant="ghost" onClick={() => setItens(l => [...l, novoItem(margem)])}><Plus size={15} />Adicionar outra peça</Button>
        </div>

        <Card className="flex-1 min-w-[280px] sticky top-4">
          <div className="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
            <div className="font-bold">Resumo do orçamento</div>
            {itens.length > 1 && (
              <div className="flex items-center gap-1 bg-[var(--muted)] rounded-lg p-1" role="group" aria-label="Como as peças entram no valor">
                <button
                  type="button"
                  onClick={() => setModo('soma')}
                  title="Todas as peças fazem parte do pedido e o valor soma"
                  className={`px-2.5 py-1 rounded-md flex items-center gap-1.5 text-xs font-semibold ${modo === 'soma' ? 'bg-[var(--primary)] text-[var(--primary-foreground)]' : 'text-[var(--muted-foreground)]'}`}
                >
                  <Sigma size={13} />Somar peças
                </button>
                <button
                  type="button"
                  onClick={() => setModo('opcoes')}
                  title="Cada peça é uma alternativa (outra quantidade, outra cor) — o cliente escolhe uma"
                  className={`px-2.5 py-1 rounded-md flex items-center gap-1.5 text-xs font-semibold ${modo === 'opcoes' ? 'bg-[var(--primary)] text-[var(--primary-foreground)]' : 'text-[var(--muted-foreground)]'}`}
                >
                  <ListOrdered size={13} />Opções
                </button>
              </div>
            )}
          </div>
          {calculo.linhas.map((l, i) => (
            <div key={l.item.id} className="flex justify-between gap-3 text-[13px] py-1.5 border-b border-[var(--border)]">
              <span>
                {modoOpcoes && <b className="text-[var(--primary)]">Opção {i + 1}: </b>}
                {l.item.nome || `Peça ${i + 1}`} {l.qtd > 1 ? `(x${l.qtd})` : ''} {nomesMateriais(l.item) && <span className="text-[var(--muted-foreground)]">· {nomesMateriais(l.item)}</span>}
              </span>
              <span className="whitespace-nowrap text-right">
                {formatMoney(l.precoLinha)}
                {modoOpcoes && l.qtd > 1 && <span className="block text-[11px] text-[var(--muted-foreground)]">{formatMoney(l.precoUnitario)} cada</span>}
              </span>
            </div>
          ))}
          {modoOpcoes ? (
            <div className="bg-[var(--accent)] rounded-xl p-4 mt-3">
              <div className="text-xs font-semibold text-[var(--muted-foreground)]">{itens.length} opções · o cliente escolhe uma</div>
              <div className="text-2xl font-extrabold text-[var(--secondary)]">
                {calculo.menor === calculo.maior ? formatMoney(calculo.menor) : <>{formatMoney(calculo.menor)} <span className="text-base font-bold text-[var(--muted-foreground)]">a</span> {formatMoney(calculo.maior)}</>}
              </div>
              <div className="text-xs text-[var(--muted-foreground)] mt-1">Os valores não se somam: cada opção é um orçamento completo.</div>
            </div>
          ) : (
            <div className="bg-[var(--accent)] rounded-xl p-4 mt-3">
              <div className="text-xs font-semibold text-[var(--muted-foreground)]">Valor total do orçamento</div>
              <div className="text-2xl font-extrabold text-[var(--secondary)]">{formatMoney(calculo.total)}</div>
              <div className="text-xs text-[var(--muted-foreground)] mt-1">
                {(() => {
                  const custo = calculo.linhas.reduce((s, l) => s + l.custoUnitario * l.qtd, 0)
                  const taxa = calculo.linhas.reduce((s, l) => s + l.taxaLinha, 0)
                  const lucro = calculo.linhas.reduce((s, l) => s + l.lucroLinha, 0)
                  const mReal = calculo.total > 0 ? (lucro / calculo.total) * 100 : 0
                  return (
                    <>
                      Custo total: {formatMoney(custo)}
                      {taxa > 0 && <>{' · '}Taxa do canal: {formatMoney(taxa)}</>}
                      {' · '}Lucro líquido: <b className={lucro < 0 ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400'}>{formatMoney(lucro)}</b>
                      {' · '}Margem real: <b>{pct(mReal)}</b>
                    </>
                  )
                })()}
              </div>
            </div>
          )}
          <div className="mt-3">
            <Label>Observações (sai no PDF e no WhatsApp)</Label>
            <textarea
              value={observacoes}
              onChange={e => setObservacoes(e.target.value)}
              rows={3}
              placeholder="Ex: Prazo de 5 dias úteis. Frete por conta do cliente. Cores podem variar levemente."
              className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--muted)] text-sm text-[var(--foreground)] outline-none focus:border-[var(--primary)] resize-y"
            />
          </div>
          <Button variant="primary" className="w-full mt-2" onClick={salvarOrcamento} disabled={salvando}>
            <Save size={15} />{salvando ? 'Salvando...' : editandoOrcamentoId ? 'Atualizar orçamento' : 'Salvar orçamento'}
          </Button>
          {editandoOrcamentoId && (
            <Button variant="ghost" className="w-full mt-2" onClick={limparMontador}>
              Cancelar edição
            </Button>
          )}
          <Button variant="gradient" className="w-full mt-2" onClick={gerarPdf}><Send size={15} />Gerar orçamento PDF</Button>
          <Button variant="whatsapp" className="w-full mt-2" onClick={enviarWhatsApp}>Enviar por WhatsApp</Button>
        </Card>
      </div>

      {salvosApi.length > 0 && (
        <>
          <div className="flex items-center justify-between mt-7 mb-3 flex-wrap gap-2">
            <button onClick={() => setSecaoAberta(v => !v)} className="flex items-center gap-2 text-[1.05rem] font-semibold">
              <ChevronDown size={18} className={`transition-transform ${secaoAberta ? '' : '-rotate-90'}`} />
              Orçamentos salvos <span className="text-sm font-normal text-[var(--muted-foreground)]">({salvosFiltrados.length})</span>
            </button>
            {secaoAberta && (
              <div className="flex items-center gap-2">
                <Select value={filtroCliente} onChange={e => setFiltroCliente(e.target.value)} className="!mb-0 !w-auto min-w-[180px]">
                  <option value="">Todos os clientes</option>
                  {clientesApi.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
                  <option value="__sem_cliente__">Sem cliente</option>
                </Select>
                {!modoUnificar && salvosApi.filter(o => !o.convertido).length > 1 && (
                  <Button variant="ghost" onClick={entrarModoUnificar}>
                    <Layers size={14} />Unificar
                  </Button>
                )}
                {!modoUnificar && salvosApi.some(o => o.convertido) && (
                  confirmandoLimpeza ? (
                    <InlineConfirm onCancel={() => setConfirmandoLimpeza(false)} onConfirm={limparConvertidos} />
                  ) : (
                    <Button variant="ghost" onClick={() => setConfirmandoLimpeza(true)} disabled={limpando}>
                      <Trash2 size={14} />{limpando ? 'Limpando...' : 'Limpar convertidos'}
                    </Button>
                  )
                )}
              </div>
            )}
          </div>
          {secaoAberta && modoUnificar && (
            <div className="sticky top-2 z-10 mb-3 rounded-xl border border-[var(--primary)] bg-[var(--accent)] px-4 py-3 flex items-center gap-3 flex-wrap shadow-sm">
              <Layers size={16} className="text-[var(--primary)] flex-shrink-0" />
              <div className="flex-1 min-w-[200px]">
                <div className="text-[13px] font-bold text-[var(--primary)]">
                  {selecionadosObjs.length === 0 ? 'Marque os orçamentos que quer unificar'
                    : selecionadosObjs.length === 1 ? '1 selecionado · marque pelo menos mais um'
                      : `${selecionadosObjs.length} selecionados · ${pecasSelecionadas} peça(s) · ${formatMoney(totalSelecionado)}`}
                </div>
                <div className="text-[11px] text-[var(--muted-foreground)]">
                  Vira um orçamento só, cada peça com a margem que já tinha.
                  {manterOriginais ? ' Os originais continuam na lista.' : ' Os separados são apagados.'}
                  {' '}
                  <button onClick={selecionarTodosVisiveis} className="font-semibold text-[var(--primary)] underline underline-offset-2">
                    marcar todos {filtroCliente ? 'deste filtro' : 'em aberto'}
                  </button>
                </div>
                <label className="inline-flex items-center gap-1.5 mt-2 text-[12px] font-semibold cursor-pointer select-none">
                  <input
                    type="checkbox"
                    className="w-3.5 h-3.5 accent-[var(--primary)]"
                    checked={manterOriginais}
                    onChange={e => { setManterOriginais(e.target.checked); setConfirmandoJuncao(false) }}
                  />
                  Manter os orçamentos originais
                </label>
                {clientesComVarios.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap mt-2">
                    <span className="text-[11px] font-semibold text-[var(--muted-foreground)]">Juntar tudo de:</span>
                    {clientesComVarios.map(([id, c]) => (
                      <button
                        key={id}
                        onClick={() => selecionarTodosDoCliente(id)}
                        className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[var(--card)] border border-[var(--border)] hover:border-[var(--primary)] hover:text-[var(--primary)]"
                      >
                        {c.nome} ({c.qtd})
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {precisaEscolherCliente && (
                <Select value={clienteUnificado} onChange={e => { setClienteUnificado(e.target.value); setConfirmandoJuncao(false) }} className="!mb-0 !w-auto min-w-[200px]">
                  <option value="">Fica em nome de qual cliente?</option>
                  {clientesDaSelecao.map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}
                </Select>
              )}
              {confirmandoJuncao ? (
                <InlineAcao
                  pergunta={manterOriginais ? `Criar 1 com os ${selecionadosObjs.length} (mantendo os originais)?` : `Unificar ${selecionadosObjs.length} em 1?`}
                  textoConfirmar={juntando ? 'Unificando...' : 'Confirmar'}
                  icone={<Layers size={12} />}
                  onCancel={() => setConfirmandoJuncao(false)}
                  onConfirm={unificarSelecionados}
                />
              ) : (
                <div className="flex items-center gap-2">
                  <Button variant="ghost" onClick={sairModoUnificar}><X size={14} />Cancelar</Button>
                  <Button
                    variant="primary"
                    onClick={() => setConfirmandoJuncao(true)}
                    disabled={juntando || selecionadosObjs.length < 2 || (precisaEscolherCliente && !clienteUnificado)}
                  >
                    <Layers size={14} />Unificar{selecionadosObjs.length >= 2 ? ` (${selecionadosObjs.length})` : ''}
                  </Button>
                </div>
              )}
            </div>
          )}
          {secaoAberta && (
          <Card className="p-0">
            {salvosFiltrados.length === 0 ? (
              <div className="text-center py-8 text-sm text-[var(--muted-foreground)]">Nenhum orçamento pra esse filtro.</div>
            ) : (
            salvosFiltrados.map((o, i) => {
              const last = i === salvosFiltrados.length - 1
              const editando = editandoClienteDe === o.id
              const marcado = modoUnificar && selecionados.includes(o.id)
              const selecionavel = modoUnificar && !o.convertido
              return (
                <div
                  key={o.id}
                  onClick={selecionavel ? () => alternarSelecao(o.id) : undefined}
                  className={`flex items-center gap-3 px-4 py-3 ${!last ? 'border-b border-[var(--border)]' : ''}
                    ${selecionavel ? 'cursor-pointer hover:bg-[var(--muted)]' : ''}
                    ${marcado ? '!bg-[var(--accent)]' : ''}
                    ${modoUnificar && o.convertido ? 'opacity-40' : ''}`}
                >
                  {modoUnificar && (
                    <input
                      type="checkbox"
                      className="w-4 h-4 flex-shrink-0 accent-[var(--primary)]"
                      checked={marcado}
                      disabled={o.convertido}
                      onClick={e => e.stopPropagation()}
                      onChange={() => alternarSelecao(o.id)}
                      aria-label="Selecionar orçamento"
                    />
                  )}
                  <div className="flex-1">
                    {editando ? (
                      <div className="flex items-center gap-2">
                        <Select value={clienteSelecionadoEdicao} onChange={e => setClienteSelecionadoEdicao(e.target.value)}>
                          <option value="">Selecione um cliente...</option>
                          {clientesApi.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
                        </Select>
                      </div>
                    ) : (
                      <>
                        <div className="text-[13.5px] font-bold flex items-center gap-2">
                          {o.cliente_nome ?? 'Sem cliente'}
                          {o.modo === 'opcoes' && o.itens.length > 1 && <Badge color="purple">{o.itens.length} opções</Badge>}
                          {!o.cliente_nome && !o.convertido && !modoUnificar && (
                            <button onClick={() => abrirVincularCliente(o)} className="text-[11px] font-semibold text-[var(--primary)] underline underline-offset-2">
                              vincular cliente
                            </button>
                          )}
                        </div>
                        <div className="text-xs text-[var(--muted-foreground)]">
                          {o.itens.map(it => {
                            const usados = [
                              ...(it.materiais ?? []).map(m => rotuloMaterial(m.materialId)),
                              ...(it.extras ?? []).map(x => rotuloExtra(x.extraId))
                            ].filter(Boolean).join(' + ')
                            return `${it.nome} (un.: ${formatMoney(it.custoUnitario ?? 0)}${usados ? ` · ${usados}` : ''})`
                          }).join(o.modo === 'opcoes' ? ' | ou | ' : ', ')} · {formatarDataBR(o.criado_em)}
                        </div>
                        {o.observacoes && (
                          <div className="text-xs text-[var(--muted-foreground)] mt-0.5 flex items-start gap-1 italic">
                            <StickyNote size={11} className="mt-0.5 flex-shrink-0" />{o.observacoes}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                  {editando ? (
                    <div className="flex items-center gap-2">
                      <Button variant="ghost" onClick={() => setEditandoClienteDe(null)}>Cancelar</Button>
                      <Button variant="primary" onClick={() => salvarClienteVinculado(o.id)} disabled={!clienteSelecionadoEdicao}>Salvar</Button>
                    </div>
                  ) : (
                    <>
                      <div className="text-sm font-bold text-right whitespace-nowrap">
                        {o.modo === 'opcoes' && o.itens.length > 1 && <span className="block text-[10px] font-semibold text-[var(--muted-foreground)]">a partir de</span>}
                        {formatMoney(Number(o.valor_total))}
                      </div>
                      {modoUnificar ? (
                        o.convertido ? <Badge color="green">Virou pedido</Badge> : null
                      ) : escolhendoOpcao?.id === o.id ? (
                        <div className="flex items-center gap-2 bg-[var(--accent)] border border-[var(--primary)] rounded-lg px-2.5 py-1.5" onClick={e => e.stopPropagation()}>
                          <span className="text-xs font-semibold text-[var(--primary)] whitespace-nowrap">Qual o cliente escolheu?</span>
                          <select
                            value={escolhendoOpcao.idx}
                            onChange={e => setEscolhendoOpcao({ id: o.id, idx: e.target.value })}
                            className="text-xs px-2 py-1 rounded border border-[var(--border)] bg-[var(--card)] max-w-[220px]"
                          >
                            <option value="">Selecione...</option>
                            {o.itens.map((it, i) => <option key={i} value={i}>Opção {i + 1} — {it.nome} ({formatMoney(it.valor)})</option>)}
                          </select>
                          <button onClick={() => setEscolhendoOpcao(null)} className="text-xs font-semibold px-2 py-1 rounded bg-[var(--card)] border border-[var(--border)]">Cancelar</button>
                          <button
                            disabled={escolhendoOpcao.idx === '' || convertendoId === o.id}
                            onClick={() => virarPedido(o, Number(escolhendoOpcao.idx))}
                            className="text-xs font-semibold px-2 py-1 rounded bg-[var(--primary)] text-[var(--primary-foreground)] disabled:opacity-40 whitespace-nowrap"
                          >
                            {convertendoId === o.id ? 'Convertendo...' : 'Virar pedido'}
                          </button>
                        </div>
                      ) : confirmandoId === o.id ? (
                        <InlineConfirm onCancel={() => setConfirmandoId(null)} onConfirm={() => excluirSalvo(o.id)} />
                      ) : o.convertido ? (
                        <div className="flex items-center gap-2">
                          <Badge color="green">Virou pedido</Badge>
                          <button onClick={() => duplicarOrcamento(o)} disabled={duplicandoId === o.id} title="Duplicar orçamento" className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-[var(--muted)] disabled:opacity-40">
                            <Copy size={13} />
                          </button>
                          <button onClick={() => gerarPdfDeSalvo(o)} title="Gerar PDF" className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-[var(--muted)]">
                            <Send size={13} />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <Button
                            variant="ghost"
                            onClick={() => (o.modo === 'opcoes' && o.itens.length > 1 ? setEscolhendoOpcao({ id: o.id, idx: '' }) : virarPedido(o))}
                            disabled={convertendoId === o.id}
                          >
                            <PackageCheck size={14} />{convertendoId === o.id ? 'Convertendo...' : 'Virar pedido'}
                          </Button>
                          <button onClick={() => gerarPdfDeSalvo(o)} title="Gerar PDF" className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-[var(--muted)]">
                            <Send size={13} />
                          </button>
                          <button onClick={() => duplicarOrcamento(o)} disabled={duplicandoId === o.id} title="Duplicar orçamento" className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-[var(--muted)] disabled:opacity-40">
                            <Copy size={13} />
                          </button>
                          <button onClick={() => editarOrcamentoSalvo(o)} title="Editar" className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-[var(--muted)]">
                            <Pencil size={13} />
                          </button>
                          <button onClick={() => setConfirmandoId(o.id)} className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-red-50 hover:text-red-600">
                            <Trash2 size={13} />
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )
            })
            )}
          </Card>
          )}
        </>
      )}
      </>
      )}
    </div>
  )
}
