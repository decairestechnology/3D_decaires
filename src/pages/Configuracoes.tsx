import { useState } from 'react'
import {
  Sun, Moon, Eye, EyeOff, Check, Plus, Trash2, Tag, Building2, Calculator, Store, BellRing, Tags, HardDriveDownload,
  Cloud, CloudOff, Info, Download, Palette
} from 'lucide-react'
import { useApi } from '@/lib/useApi'
import { api } from '@/lib/api'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Label, Input, Select } from '@/components/ui/Input'
import { useTheme } from '@/context/ThemeContext'
import { useValuesVisibility } from '@/context/ValuesVisibilityContext'
import { carregarPreferencias, salvarPreferenciasAgora, numeroBR, Preferencias, PrazosAvisos, DadosEmpresa } from '@/lib/settings'
import { motivoErro, hojeLocal } from '@/lib/financeiro'
import { formatMoney } from '@/components/ui/Money'
import { gerarXlsx, baixarArquivo, Aba as AbaPlanilha } from '@/lib/planilha'
import { CardCategorias } from '@/pages/financeiro/CardCategorias'

interface TipoCodigoRow { id: string; prefixo: string; descricao: string }
type Aba = 'empresa' | 'precos' | 'canais' | 'prazos' | 'codigos' | 'sistema'

const ABAS: [Aba, string, typeof Building2][] = [
  ['empresa', 'Empresa', Building2], ['precos', 'Preços e custos', Calculator], ['canais', 'Canais de venda', Store],
  ['prazos', 'Prazos e avisos', BellRing], ['codigos', 'Códigos e categorias', Tags], ['sistema', 'Aparência e backup', HardDriveDownload]
]

/** O que entra no backup: uma aba da planilha por assunto. */
const FONTES_BACKUP: [string, string][] = [
  ['Clientes', '/api/clientes'], ['Pedidos', '/api/pedidos'], ['Orçamentos', '/api/orcamentos'], ['Catálogo', '/api/catalogo'],
  ['Filamentos', '/api/materiais'], ['Materiais de produção', '/api/custos?tipo=extras'], ['Materiais de uso geral', '/api/materiais?recurso=gerais'], ['Produtos prontos', '/api/produtos-prontos'],
  ['Perdas', '/api/perdas'], ['Custos fixos', '/api/custos?tipo=operacionais'], ['Lançamentos', '/api/lancamentos?todos=1'],
  ['Categorias financeiras', '/api/lancamentos?recurso=categorias'], ['Investimentos', '/api/lancamentos?recurso=investimentos'],
  ['Equipamentos', '/api/equipamentos'], ['Agenda', '/api/agenda'], ['Rotinas', '/api/agenda?recurso=rotinas'], ['Códigos', '/api/custos?tipo=codigos']
]

const PRAZOS: { chave: keyof PrazosAvisos; rotulo: string; ajuda: string; onde: string }[] = [
  { chave: 'cobrarOrcamento', rotulo: 'Cobrar resposta de orçamento depois de', ajuda: 'Orçamento salvo sem resposta aparece na Agenda como "Cobrar orçamento".', onde: 'Agenda' },
  { chave: 'recobrarOrcamento', rotulo: 'Depois de cobrar, lembrar de novo em', ajuda: 'Quando você marca "Cobrei" na Agenda, o próximo lembrete vem nesse prazo.', onde: 'Agenda' },
  { chave: 'clienteSumido', rotulo: 'Cliente "sumido" sem comprar há mais de', ajuda: 'Marca o cliente como sumido pra você chamar de volta.', onde: 'Clientes' },
  { chave: 'produtoParado', rotulo: 'Produto "parado" sem vender há mais de', ajuda: 'Destaca produto do catálogo que não sai.', onde: 'Catálogo' },
  { chave: 'estoqueAcabando', rotulo: 'Filamento entra na lista de compras se acabar em menos de', ajuda: 'Pelo consumo dos últimos 60 dias.', onde: 'Estoque' },
  { chave: 'coberturaCompra', rotulo: 'A compra sugerida cobre', ajuda: 'Quantos dias de uso a lista de compras tenta garantir.', onde: 'Estoque' }
]

export function Configuracoes() {
  const { theme, toggleTheme } = useTheme()
  const { hideValues, toggleHideValues } = useValuesVisibility()
  const [aba, setAba] = useState<Aba>('empresa')
  const [prefs, setPrefs] = useState<Preferencias>(carregarPreferencias)
  const [original, setOriginal] = useState(() => JSON.stringify(carregarPreferencias()))
  const [estadoSalvar, setEstadoSalvar] = useState<'parado' | 'salvando' | 'ok' | 'local'>('parado')
  const [backup, setBackup] = useState<{ fazendo: boolean; msg: string | null }>({ fazendo: false, msg: null })

  const { data: tiposCodigo, error: tiposErro, reload: reloadTipos } = useApi<TipoCodigoRow[]>('/api/custos?tipo=codigos', [])
  const [novoPrefixo, setNovoPrefixo] = useState('')
  const [novaDescricao, setNovaDescricao] = useState('')
  const [salvandoTipo, setSalvandoTipo] = useState(false)

  const alterado = JSON.stringify(prefs) !== original
  const setEmpresa = (k: keyof DadosEmpresa, v: string) => setPrefs(p => ({ ...p, empresa: { ...p.empresa, [k]: v } }))
  const setPrazo = (k: keyof PrazosAvisos, v: string) => setPrefs(p => ({ ...p, prazos: { ...p.prazos, [k]: v.replace(/[^\d]/g, '') } }))

  async function salvar() {
    setEstadoSalvar('salvando')
    const ok = await salvarPreferenciasAgora(prefs)
    const atual = carregarPreferencias()
    setPrefs(atual); setOriginal(JSON.stringify(atual))
    setEstadoSalvar(ok ? 'ok' : 'local')
    setTimeout(() => setEstadoSalvar('parado'), 3500)
  }

  async function adicionarTipo() {
    if (!novoPrefixo.trim() || !novaDescricao.trim()) return
    setSalvandoTipo(true)
    try {
      await api.post('/api/custos?tipo=codigos', { prefixo: novoPrefixo, descricao: novaDescricao })
      setNovoPrefixo(''); setNovaDescricao(''); reloadTipos()
    } catch (err) { alert('Não deu pra cadastrar o código.\n\nMotivo: ' + motivoErro(err)) } finally { setSalvandoTipo(false) }
  }
  async function excluirTipo(t: TipoCodigoRow) {
    try { await api.del(`/api/custos?tipo=codigos&id=${t.id}`); reloadTipos() }
    catch (err) { alert('Não deu pra excluir.\n\nMotivo: ' + motivoErro(err)) }
  }

  async function fazerBackup() {
    setBackup({ fazendo: true, msg: null })
    const abas: AbaPlanilha[] = []
    const falhas: string[] = []
    for (const [nome, rota] of FONTES_BACKUP) {
      try {
        const dados = await api.get<unknown>(rota)
        abas.push({ nome, linhas: Array.isArray(dados) ? (dados as Record<string, unknown>[]) : [] })
      } catch { falhas.push(nome) }
    }
    const conf = carregarPreferencias()
    abas.push({
      nome: 'Configurações', linhas: [
        ...Object.entries(conf).filter(([k]) => !['empresa', 'prazos', 'canaisVenda'].includes(k)).map(([k, v]) => ({ item: k, valor: v as unknown })),
        ...Object.entries(conf.empresa).map(([k, v]) => ({ item: `empresa.${k}`, valor: v })),
        ...Object.entries(conf.prazos).map(([k, v]) => ({ item: `prazo.${k} (dias)`, valor: v })),
        ...conf.canaisVenda.map(c => ({ item: `canal: ${c.nome}`, valor: `${c.percentual}%` }))
      ]
    })
    if (falhas.length) abas.push({ nome: 'Avisos', linhas: falhas.map(f => ({ aviso: `Não deu pra baixar: ${f}` })) })
    const total = abas.reduce((s, a) => s + a.linhas.length, 0)
    baixarArquivo(gerarXlsx(abas), `backup-${(conf.empresa.nome || 'decaires').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${hojeLocal()}.xlsx`)
    setBackup({ fazendo: false, msg: `Backup baixado: ${abas.length} abas, ${total.toLocaleString('pt-BR')} linhas${falhas.length ? ` (${falhas.length} parte(s) não vieram — veja a aba Avisos)` : ''}.` })
  }

  const ajuda = 'text-[11.5px] text-[var(--muted-foreground)] -mt-2 mb-3'
  const markup = numeroBR(prefs.margemPadrao)

  return (
    <div>
      <div className="flex justify-between items-start mb-4 flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-semibold m-0">Configurações</h1>
          <p className="text-[var(--muted-foreground)] text-sm mt-0.5">Dados da empresa, padrões de preço, avisos e backup. Ficam salvos no banco: valem igual no PC e no celular.</p>
        </div>
        <div className="flex items-center gap-3">
          {estadoSalvar === 'ok' && <span className="text-[12.5px] font-semibold text-emerald-600 flex items-center gap-1.5"><Cloud size={15} />Salvo e sincronizado</span>}
          {estadoSalvar === 'local' && <span className="text-[12.5px] font-semibold text-amber-600 flex items-center gap-1.5" title="Rode a migração 031 no Neon pra sincronizar entre aparelhos"><CloudOff size={15} />Salvo só neste aparelho</span>}
          {alterado && estadoSalvar === 'parado' && <span className="text-[12.5px] text-[var(--muted-foreground)]">Alterações não salvas</span>}
          <Button variant="gradient" disabled={!alterado || estadoSalvar === 'salvando'} onClick={salvar}>
            <Check size={15} />{estadoSalvar === 'salvando' ? 'Salvando...' : 'Salvar alterações'}
          </Button>
        </div>
      </div>

      <div className="flex gap-5 items-start flex-col md:flex-row">
        <nav className="flex md:flex-col gap-1 md:w-[210px] flex-shrink-0 overflow-x-auto w-full md:w-auto">
          {ABAS.map(([a, rot, I]) => (
            <button key={a} onClick={() => setAba(a)} className={`flex items-center gap-2 px-3 py-2 rounded-lg text-[13.5px] font-semibold text-left whitespace-nowrap ${aba === a ? 'bg-[var(--accent)] text-[var(--primary)]' : 'text-[var(--muted-foreground)] hover:bg-[var(--muted)]'}`}>
              <I size={16} />{rot}
            </button>
          ))}
        </nav>

        <div className="flex-1 min-w-0 w-full">
          {/* ================= EMPRESA ================= */}
          {aba === 'empresa' && (
            <div className="grid grid-cols-1 xl:grid-cols-[1fr_340px] gap-4 items-start">
              <Card className="!p-5">
                <div className="text-[15px] font-bold mb-1">Dados da empresa</div>
                <div className="text-[12.5px] text-[var(--muted-foreground)] mb-4">Aparecem no PDF do orçamento, nas mensagens de WhatsApp, na cobrança e nos relatórios.</div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4">
                  <div><Label>Nome da empresa</Label><Input value={prefs.empresa.nome} onChange={e => setEmpresa('nome', e.target.value)} placeholder="DeCaires 3D" /></div>
                  <div><Label>CNPJ (MEI)</Label><Input value={prefs.empresa.documento} onChange={e => setEmpresa('documento', e.target.value)} placeholder="00.000.000/0001-00" /></div>
                  <div><Label>Telefone / WhatsApp</Label><Input value={prefs.empresa.telefone} onChange={e => setEmpresa('telefone', e.target.value)} placeholder="(16) 99999-9999" /></div>
                  <div><Label>E-mail</Label><Input value={prefs.empresa.email} onChange={e => setEmpresa('email', e.target.value)} placeholder="contato@decaires.com.br" /></div>
                  <div><Label>Instagram / site</Label><Input value={prefs.empresa.instagram} onChange={e => setEmpresa('instagram', e.target.value)} placeholder="@decaires3d" /></div>
                  <div><Label>Cidade / endereço</Label><Input value={prefs.empresa.endereco} onChange={e => setEmpresa('endereco', e.target.value)} placeholder="Ribeirão Preto/SP" /></div>
                </div>
                <div className="border-t border-[var(--border)] pt-4 mt-1 grid grid-cols-1 md:grid-cols-[1fr_180px] gap-x-4">
                  <div>
                    <Label>Chave Pix</Label>
                    <Input value={prefs.empresa.pix} onChange={e => setEmpresa('pix', e.target.value)} placeholder="CNPJ, e-mail, telefone ou chave aleatória" />
                    <div className={ajuda}>Sai no fim da mensagem de cobrança e no PDF do orçamento.</div>
                  </div>
                  <div>
                    <Label>Validade do orçamento</Label>
                    <div className="relative"><Input value={prefs.empresa.validadeOrcamentoDias} onChange={e => setEmpresa('validadeOrcamentoDias', e.target.value.replace(/[^\d]/g, ''))} /><span className="absolute right-3 top-[9px] text-[12px] text-[var(--muted-foreground)]">dias</span></div>
                  </div>
                </div>
              </Card>
              <Card className="!p-5">
                <div className="text-[11px] font-bold text-[var(--muted-foreground)] mb-2">COMO FICA NA COBRANÇA (WHATSAPP)</div>
                <div className="rounded-xl bg-[#e7ffdb] dark:bg-emerald-950/40 text-[13px] leading-relaxed px-3.5 py-3 whitespace-pre-line text-slate-800 dark:text-slate-100">
                  {`Oi, Ana! Tudo bem? 😊\n\nPassando pra lembrar do valor em aberto do seu pedido:\n• Pedido #51 — Vaso geométrico: R$ 130,00\n\n${prefs.empresa.pix.trim() ? `Pix: ${prefs.empresa.pix.trim()}\n` : ''}Qualquer dúvida é só me chamar. Obrigado!\n— ${prefs.empresa.nome.trim() || 'DeCaires 3D'}`}
                </div>
                <div className="text-[11px] font-bold text-[var(--muted-foreground)] mt-4 mb-2">TOPO DO PDF DO ORÇAMENTO</div>
                <div className="rounded-xl border border-[var(--border)] px-3.5 py-3">
                  <div className="text-[15px] font-extrabold">{prefs.empresa.nome || 'DeCaires 3D'} — Orçamento</div>
                  <div className="text-[11.5px] text-[var(--muted-foreground)]">{[prefs.empresa.telefone, prefs.empresa.email, prefs.empresa.instagram, prefs.empresa.endereco].filter(x => x.trim()).join(' · ') || 'telefone · e-mail · instagram'}{prefs.empresa.documento ? ` · CNPJ ${prefs.empresa.documento}` : ''}</div>
                  <div className="text-[11px] text-[var(--muted-foreground)] mt-2">Válido por {prefs.empresa.validadeOrcamentoDias || 7} dias.</div>
                </div>
              </Card>
            </div>
          )}

          {/* ================= PREÇOS ================= */}
          {aba === 'precos' && (
            <Card className="!p-5 max-w-[760px]">
              <div className="text-[15px] font-bold mb-1">Padrões de preço e custo</div>
              <div className="text-[12.5px] text-[var(--muted-foreground)] mb-4">Usados no Orçamento, no Catálogo e no custo dos produtos.</div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6">
                <div>
                  <Label>Markup padrão (%)</Label>
                  <Input value={prefs.margemPadrao} onChange={e => setPrefs(p => ({ ...p, margemPadrao: e.target.value }))} />
                  <div className={ajuda}>Quanto você ganha em cima do custo. 100% = vende pelo dobro.{markup > -100 && <> Com {prefs.margemPadrao}%, sobram <b>{(Math.round((markup / (100 + markup)) * 1000) / 10).toLocaleString('pt-BR')}%</b> do preço de lucro (margem real).</>}</div>
                </div>
                <div>
                  <Label>Perdas com falhas de impressão (%)</Label>
                  <Input placeholder="5" value={prefs.percentualFalhas} onChange={e => setPrefs(p => ({ ...p, percentualFalhas: e.target.value }))} />
                  <div className={ajuda}>A cada 100 impressões, quantas vão pro lixo. Em Estoque → Perdas tem a sua taxa real pra comparar.</div>
                </div>
                <div>
                  <Label>Tarifa de energia (R$/kWh)</Label>
                  <Input placeholder="0,90" value={prefs.tarifaKwh} onChange={e => setPrefs(p => ({ ...p, tarifaKwh: e.target.value }))} />
                  <div className={ajuda}>O valor do kWh na conta de luz, com impostos e bandeira.</div>
                </div>
                <div>
                  <Label>Potência média da impressora (W)</Label>
                  <Input placeholder="120" value={prefs.potenciaPadraoW} onChange={e => setPrefs(p => ({ ...p, potenciaPadraoW: e.target.value }))} />
                  <div className={ajuda}>Usada quando a peça não tem impressora escolhida. Meça numa impressão real.</div>
                </div>
                <div>
                  <Label>Horas de impressão por ano, por impressora</Label>
                  <Input placeholder="1500" value={prefs.horasImpressaoAno} onChange={e => setPrefs(p => ({ ...p, horasImpressaoAno: e.target.value }))} />
                  <div className={ajuda}>Base do desgaste e do custo fixo por hora. 1.500 h ≈ 4 h por dia ({Math.round(numeroBR(prefs.horasImpressaoAno) / 12)} h/mês).</div>
                </div>
                <div>
                  <Label>Reserva pra manutenção (%)</Label>
                  <Input placeholder="0" value={prefs.percentualManutencao} onChange={e => setPrefs(p => ({ ...p, percentualManutencao: e.target.value }))} />
                  <div className={ajuda}>Percentual do custo guardado pra bico, correia, peças.</div>
                </div>
                <div>
                  <Label>Custo da sua hora de trabalho (R$/h)</Label>
                  <Input placeholder="0,00" value={prefs.custoMaoObraHora} onChange={e => setPrefs(p => ({ ...p, custoMaoObraHora: e.target.value }))} />
                  <div className={ajuda}>Acabamento, montagem e embalagem. 0 = não conta.</div>
                </div>
                <div>
                  <Label>Limite anual do MEI (R$)</Label>
                  <Input placeholder="81000" value={prefs.limiteMei} onChange={e => setPrefs(p => ({ ...p, limiteMei: e.target.value }))} />
                  <div className={ajuda}>Usado no Dashboard e no relatório do MEI. Muda por lei — confira o valor atual.</div>
                </div>
              </div>
              <div className="rounded-lg bg-[var(--muted)] px-3.5 py-2.5 text-[12.5px] flex items-start gap-2 mt-1">
                <Info size={14} className="mt-0.5 flex-shrink-0 text-[var(--primary)]" />
                <span>Custo fixo no preço (aluguel, internet… por hora de impressão): <b>{prefs.incluirCustoFixo ? `ligado — ${formatMoney(numeroBR(prefs.custoFixoHora ?? '0'))}/h` : 'desligado'}</b>. Liga e desliga em Custos → Visão geral.</span>
              </div>
            </Card>
          )}

          {/* ================= CANAIS ================= */}
          {aba === 'canais' && (
            <Card className="!p-5 max-w-[640px]">
              <div className="text-[15px] font-bold mb-1">Taxas por canal de venda</div>
              <div className="text-[12.5px] text-[var(--muted-foreground)] mb-4">Quanto cada canal desconta do preço (maquininha, comissão de marketplace). Confira as taxas atuais no painel de cada um — mudam com frequência.</div>
              <div className="grid grid-cols-[1fr_90px_32px] gap-2 text-[11px] font-semibold text-[var(--muted-foreground)] mb-1.5 px-0.5"><span>Canal</span><span className="text-right">Taxa</span><span /></div>
              {prefs.canaisVenda.map((c, i) => (
                <div key={c.id} className="grid grid-cols-[1fr_90px_32px] gap-2 items-center mb-2">
                  <input value={c.nome} onChange={e => setPrefs(p => ({ ...p, canaisVenda: p.canaisVenda.map((x, j) => j === i ? { ...x, nome: e.target.value } : x) }))}
                    className="px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--muted)] text-[13.5px]" />
                  <div className="relative">
                    <input value={c.percentual} onChange={e => setPrefs(p => ({ ...p, canaisVenda: p.canaisVenda.map((x, j) => j === i ? { ...x, percentual: e.target.value } : x) }))}
                      className="w-full pl-3 pr-7 py-2 rounded-lg border border-[var(--border)] bg-[var(--muted)] text-[13.5px] text-right" />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-[var(--muted-foreground)]">%</span>
                  </div>
                  {prefs.canaisVenda.length > 1 ? (
                    <button onClick={() => setPrefs(p => ({ ...p, canaisVenda: p.canaisVenda.filter((_, j) => j !== i), canalPadrao: p.canalPadrao === c.id ? (p.canaisVenda.find((_, j) => j !== i)?.id ?? '') : p.canalPadrao }))}
                      title="Remover canal" className="w-8 h-8 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-red-50 hover:text-red-600"><Trash2 size={14} /></button>
                  ) : <span />}
                </div>
              ))}
              <button onClick={() => setPrefs(p => ({ ...p, canaisVenda: [...p.canaisVenda, { id: `canal_${Date.now().toString(36)}`, nome: 'Novo canal', percentual: '0' }] }))}
                className="text-xs font-semibold text-[var(--primary)] flex items-center gap-1 mt-1 mb-4"><Plus size={12} />Adicionar canal</button>
              <div className="border-t border-[var(--border)] pt-4">
                <Label>Canal que já vem selecionado no orçamento</Label>
                <Select value={prefs.canalPadrao} onChange={e => setPrefs(p => ({ ...p, canalPadrao: e.target.value }))}>
                  {prefs.canaisVenda.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
                </Select>
                <label className="flex items-start gap-2 text-[13px] cursor-pointer">
                  <input type="checkbox" className="w-4 h-4 mt-0.5 accent-[var(--primary)]" checked={prefs.repassarTaxa} onChange={e => setPrefs(p => ({ ...p, repassarTaxa: e.target.checked }))} />
                  <span>Repassar a taxa no preço<span className="block text-[11.5px] text-[var(--muted-foreground)]">No modo markup, o preço sobe o suficiente pra taxa não comer seu lucro.</span></span>
                </label>
              </div>
            </Card>
          )}

          {/* ================= PRAZOS ================= */}
          {aba === 'prazos' && (
            <Card className="!p-5 max-w-[760px]">
              <div className="text-[15px] font-bold mb-1">Prazos dos avisos automáticos</div>
              <div className="text-[12.5px] text-[var(--muted-foreground)] mb-4">Quando o sistema deve te avisar de cada coisa.</div>
              {PRAZOS.map(p => (
                <div key={p.chave} className="grid grid-cols-[1fr_120px] gap-4 items-center py-3 border-t border-[var(--border)] first:border-t-0">
                  <div>
                    <div className="text-[13.5px] font-semibold">{p.rotulo}</div>
                    <div className="text-[11.5px] text-[var(--muted-foreground)]">{p.ajuda} <span className="font-semibold">({p.onde})</span></div>
                  </div>
                  <div className="relative">
                    <input value={prefs.prazos[p.chave]} onChange={e => setPrazo(p.chave, e.target.value)}
                      className="w-full pl-3 pr-12 py-2 rounded-lg border border-[var(--border)] bg-[var(--muted)] text-[14px] font-semibold text-right" />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-[var(--muted-foreground)]">dias</span>
                  </div>
                </div>
              ))}
            </Card>
          )}

          {/* ================= CÓDIGOS E CATEGORIAS ================= */}
          {aba === 'codigos' && (
            <div className="flex gap-4 flex-wrap items-start">
              <Card className="flex-1 min-w-[300px] max-w-[460px] !p-5">
                <div className="text-[15px] font-bold mb-1">Códigos de material</div>
                <div className="text-[12.5px] text-[var(--muted-foreground)] mb-3">Cada tipo de material de produção ganha um prefixo. Em Estoque → Materiais de produção o número sai sozinho (CHV-001, CHV-002…).</div>
                {[['FIL', 'Filamento'], ['PRD', 'Produto do catálogo']].map(([p, d]) => (
                  <div key={p} className="flex items-center gap-2 py-1.5 text-[13px] border-b border-[var(--border)]">
                    <span className="inline-flex items-center gap-1 font-mono text-xs font-bold bg-[var(--muted)] px-2 py-1 rounded"><Tag size={11} />{p}</span>
                    <span className="flex-1">{d}</span><span className="text-[11px] text-[var(--muted-foreground)]">fixo</span>
                  </div>
                ))}
                {tiposCodigo.map(t => (
                  <div key={t.id} className="flex items-center gap-2 py-1.5 text-[13px] border-b border-[var(--border)]">
                    <span className="inline-flex items-center gap-1 font-mono text-xs font-bold bg-[var(--muted)] px-2 py-1 rounded"><Tag size={11} />{t.prefixo}</span>
                    <span className="flex-1">{t.descricao}</span>
                    <button onClick={() => excluirTipo(t)} title="Excluir tipo" className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-red-50 hover:text-red-600"><Trash2 size={13} /></button>
                  </div>
                ))}
                {tiposErro && <div className="text-xs text-red-600 mt-2">Não deu pra carregar os códigos — confere se a migração 025 foi rodada no Neon.</div>}
                <div className="grid grid-cols-[90px_1fr] gap-x-2 mt-3">
                  <div><Label>Prefixo</Label><Input placeholder="CHV" maxLength={6} value={novoPrefixo} onChange={e => setNovoPrefixo(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} /></div>
                  <div><Label>Descrição</Label><Input placeholder="Chaveiros" value={novaDescricao} onChange={e => setNovaDescricao(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') adicionarTipo() }} /></div>
                </div>
                <Button variant="primary" disabled={salvandoTipo || !novoPrefixo.trim() || !novaDescricao.trim()} onClick={adicionarTipo}><Plus size={15} />{salvandoTipo ? 'Salvando...' : 'Adicionar código'}</Button>
                <div className="text-xs text-[var(--muted-foreground)] mt-2">Excluir um tipo não mexe nos materiais que já usam esse código.</div>
              </Card>
              <CardCategorias className="!mt-0" />
            </div>
          )}

          {/* ================= APARÊNCIA E BACKUP ================= */}
          {aba === 'sistema' && (
            <div className="flex flex-col gap-4 max-w-[760px]">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Card className="!p-5 flex justify-between items-center">
                  <div>
                    <div className="text-[11px] font-bold text-[var(--muted-foreground)] flex items-center gap-1"><Palette size={12} />APARÊNCIA</div>
                    <div className="text-sm font-bold mt-1">{theme === 'dark' ? 'Tema escuro' : 'Tema claro'}</div>
                    <div className="text-xs text-[var(--muted-foreground)] mt-0.5">Vale só neste aparelho.</div>
                  </div>
                  <button onClick={toggleTheme} className="w-[38px] h-[38px] rounded-full bg-[var(--muted)] text-[var(--muted-foreground)] flex items-center justify-center">{theme === 'dark' ? <Moon size={17} /> : <Sun size={17} />}</button>
                </Card>
                <Card className="!p-5 flex justify-between items-center">
                  <div>
                    <div className="text-[11px] font-bold text-[var(--muted-foreground)]">PRIVACIDADE</div>
                    <div className="text-sm font-bold mt-1">{hideValues ? 'Valores escondidos' : 'Valores visíveis'}</div>
                    <div className="text-xs text-[var(--muted-foreground)] mt-0.5">Esconde os R$ na tela (bom pra mostrar o sistema).</div>
                  </div>
                  <button onClick={toggleHideValues} className="w-[38px] h-[38px] rounded-full bg-[var(--muted)] text-[var(--muted-foreground)] flex items-center justify-center">{hideValues ? <EyeOff size={17} /> : <Eye size={17} />}</button>
                </Card>
              </div>
              <Card className="!p-5">
                <div className="flex items-start gap-4">
                  <div className="w-11 h-11 rounded-xl bg-[var(--accent)] text-[var(--primary)] flex items-center justify-center flex-shrink-0"><HardDriveDownload size={22} /></div>
                  <div className="flex-1">
                    <div className="text-[15px] font-bold">Backup em planilha</div>
                    <div className="text-[12.5px] text-[var(--muted-foreground)] mt-0.5">Baixa tudo do sistema num arquivo Excel (abre também no Google Planilhas), uma aba por assunto: clientes, pedidos, orçamentos, catálogo, estoque, financeiro, investimentos, maquinário, agenda e estas configurações.</div>
                    <div className="flex flex-wrap gap-1.5 mt-3">
                      {[...FONTES_BACKUP.map(f => f[0]), 'Configurações'].map(n => <span key={n} className="text-[11px] font-semibold bg-[var(--muted)] text-[var(--muted-foreground)] px-2 py-0.5 rounded-full">{n}</span>)}
                    </div>
                    <div className="flex items-center gap-3 mt-4 flex-wrap">
                      <Button variant="primary" disabled={backup.fazendo} onClick={fazerBackup}><Download size={15} />{backup.fazendo ? 'Juntando os dados...' : 'Baixar backup (.xlsx)'}</Button>
                      {backup.msg && <span className="text-[12.5px] font-semibold text-emerald-600">{backup.msg}</span>}
                    </div>
                    <div className="text-[11.5px] text-[var(--muted-foreground)] mt-3">Dica: baixe uma vez por mês e guarde no Google Drive. O banco (Neon) já tem cópia própria, mas uma planilha sua nunca é demais.</div>
                  </div>
                </div>
              </Card>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
