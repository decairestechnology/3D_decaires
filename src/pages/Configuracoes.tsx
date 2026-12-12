import { useState } from 'react'
import { Sun, Moon, Eye, EyeOff, Check, Plus, Trash2, Tag } from 'lucide-react'
import { useApi } from '@/lib/useApi'
import { api } from '@/lib/api'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Label, Input, Select } from '@/components/ui/Input'
import { useTheme } from '@/context/ThemeContext'
import { useValuesVisibility } from '@/context/ValuesVisibilityContext'
import { carregarPreferencias, salvarPreferencias, numeroBR } from '@/lib/settings'
import { CardCategorias } from '@/pages/financeiro/CardCategorias'

interface TipoCodigoRow { id: string; prefixo: string; descricao: string }

export function Configuracoes() {
  const { theme, toggleTheme } = useTheme()
  const { hideValues, toggleHideValues } = useValuesVisibility()

  const [prefs, setPrefs] = useState(carregarPreferencias())
  const [salvo, setSalvo] = useState(false)

  const { data: tiposCodigo, error: tiposErro, reload: reloadTipos } = useApi<TipoCodigoRow[]>('/api/custos?tipo=codigos', [])
  const [novoPrefixo, setNovoPrefixo] = useState('')
  const [novaDescricao, setNovaDescricao] = useState('')
  const [salvandoTipo, setSalvandoTipo] = useState(false)

  function motivoErro(err: unknown): string {
    const bruto = err instanceof Error ? err.message : String(err)
    const m = bruto.match(/"error"\s*:\s*"([^"]+)"/)
    return (m ? m[1] : bruto).slice(0, 300)
  }
  async function adicionarTipo() {
    if (!novoPrefixo.trim() || !novaDescricao.trim()) return
    setSalvandoTipo(true)
    try {
      await api.post('/api/custos?tipo=codigos', { prefixo: novoPrefixo, descricao: novaDescricao })
      setNovoPrefixo(''); setNovaDescricao(''); reloadTipos()
    } catch (err) {
      alert('Não deu pra cadastrar o código.\n\nMotivo: ' + motivoErro(err))
    } finally { setSalvandoTipo(false) }
  }
  async function excluirTipo(t: TipoCodigoRow) {
    try { await api.del(`/api/custos?tipo=codigos&id=${t.id}`); reloadTipos() }
    catch (err) { alert('Não deu pra excluir.\n\nMotivo: ' + motivoErro(err)) }
  }

  function handleSalvar() {
    salvarPreferencias(prefs)
    setSalvo(true)
    setTimeout(() => setSalvo(false), 2000)
  }

  return (
    <div>
      <h1 className="text-2xl font-semibold m-0">Configurações</h1>
      <p className="text-[var(--muted-foreground)] text-sm mt-0.5">Preferências e categorias do seu jeito</p>

      <div className="flex gap-4 flex-wrap">
        <Card className="flex-1 min-w-[260px] flex justify-between items-center">
          <div>
            <div className="text-xs font-bold text-[var(--muted-foreground)]">APARÊNCIA</div>
            <div className="text-sm font-bold mt-1">{theme === 'dark' ? 'Tema escuro' : 'Tema claro'}</div>
            <div className="text-xs text-[var(--muted-foreground)] mt-0.5">Fica salvo no seu navegador.</div>
          </div>
          <button
            onClick={toggleTheme}
            className="w-[34px] h-[34px] rounded-full bg-[var(--muted)] text-[var(--muted-foreground)] flex items-center justify-center flex-shrink-0"
          >
            {theme === 'dark' ? <Moon size={16} /> : <Sun size={16} />}
          </button>
        </Card>
        <Card className="flex-1 min-w-[260px] flex justify-between items-center">
          <div>
            <div className="text-xs font-bold text-[var(--muted-foreground)]">PRIVACIDADE</div>
            <div className="text-sm font-bold mt-1">Valores visíveis</div>
            <div className="text-xs text-[var(--muted-foreground)] mt-0.5">Esconde os números de dinheiro na tela.</div>
          </div>
          <button
            onClick={toggleHideValues}
            className="w-[34px] h-[34px] rounded-full bg-[var(--muted)] text-[var(--muted-foreground)] flex items-center justify-center flex-shrink-0"
          >
            {hideValues ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </Card>
      </div>

      <div className="flex gap-4 flex-wrap items-start">
      <Card className="mt-4 flex-1 min-w-[300px] max-w-[420px] order-2">
        <div className="text-xs font-bold text-[var(--muted-foreground)] mb-1">CÓDIGOS DE MATERIAL</div>
        <div className="text-xs text-[var(--muted-foreground)] mb-3">
          Cada tipo de material extra ganha um prefixo. Ao cadastrar em Custos → Materiais extras você escolhe o tipo e o número sai sozinho (CHV-001, CHV-002...).
        </div>
        <div className="flex items-center gap-2 py-1.5 text-[13px] border-b border-[var(--border)]">
          <span className="inline-flex items-center gap-1 font-mono text-xs font-bold bg-[var(--muted)] px-2 py-1 rounded"><Tag size={11} />FIL</span>
          <span className="flex-1">Filamento</span><span className="text-[11px] text-[var(--muted-foreground)]">fixo</span>
        </div>
        <div className="flex items-center gap-2 py-1.5 text-[13px] border-b border-[var(--border)]">
          <span className="inline-flex items-center gap-1 font-mono text-xs font-bold bg-[var(--muted)] px-2 py-1 rounded"><Tag size={11} />PRD</span>
          <span className="flex-1">Produto do catálogo</span><span className="text-[11px] text-[var(--muted-foreground)]">fixo</span>
        </div>
        {tiposCodigo.map(t => (
          <div key={t.id} className="flex items-center gap-2 py-1.5 text-[13px] border-b border-[var(--border)]">
            <span className="inline-flex items-center gap-1 font-mono text-xs font-bold bg-[var(--muted)] px-2 py-1 rounded"><Tag size={11} />{t.prefixo}</span>
            <span className="flex-1">{t.descricao}</span>
            <button onClick={() => excluirTipo(t)} title="Excluir tipo" className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-red-50 hover:text-red-600"><Trash2 size={13} /></button>
          </div>
        ))}
        {tiposErro && (
          <div className="text-xs text-red-600 mt-2">Não deu pra carregar os códigos — confere se a migração 025 foi rodada no Neon.</div>
        )}
        <div className="grid grid-cols-[90px_1fr] gap-x-2 mt-3">
          <div><Label>Prefixo</Label><Input placeholder="CHV" maxLength={6} value={novoPrefixo} onChange={e => setNovoPrefixo(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} /></div>
          <div><Label>Descrição</Label><Input placeholder="Chaveiros" value={novaDescricao} onChange={e => setNovaDescricao(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') adicionarTipo() }} /></div>
        </div>
        <Button variant="primary" disabled={salvandoTipo || !novoPrefixo.trim() || !novaDescricao.trim()} onClick={adicionarTipo}>
          <Plus size={15} />{salvandoTipo ? 'Salvando...' : 'Adicionar código'}
        </Button>
        <div className="text-xs text-[var(--muted-foreground)] mt-2">
          Excluir um tipo não mexe nos materiais que já usam esse código.
        </div>
      </Card>

      <CardCategorias className="order-3" />

      <Card className="mt-4 flex-1 min-w-[300px] max-w-[420px] order-1">
        <div className="text-xs font-bold text-[var(--muted-foreground)] mb-3">PADRÕES DO ORÇAMENTO</div>
        <Label>Lucro sobre o custo — padrão (%)</Label>
        <Input value={prefs.margemPadrao} onChange={e => setPrefs(p => ({ ...p, margemPadrao: e.target.value }))} />
        <div className="text-[11px] text-[var(--muted-foreground)] -mt-2 mb-3">
          Quanto você ganha em cima do que gastou. 100% = vende pelo dobro do custo (custou R$ 10, vende por R$ 20). É o mesmo cálculo que o sistema sempre usou.
          {(() => {
            const m = numeroBR(prefs.margemPadrao)
            return m > -100 ? <> Com {prefs.margemPadrao}% sobre o custo, do preço de venda sobra <b>{(Math.round((m / (100 + m)) * 1000) / 10).toLocaleString('pt-BR')}%</b> de lucro (margem real).</> : null
          })()}
        </div>
        <Label>Tarifa de energia (R$/kWh)</Label>
        <Input placeholder="0,90" value={prefs.tarifaKwh} onChange={e => setPrefs(p => ({ ...p, tarifaKwh: e.target.value }))} />
        <div className="text-[11px] text-[var(--muted-foreground)] -mt-2 mb-3">
          O valor do kWh na sua conta de luz, já com impostos e bandeira. Não é por hora — o sistema converte sozinho.
        </div>
        <Label>Potência média da impressora (W)</Label>
        <Input placeholder="120" value={prefs.potenciaPadraoW} onChange={e => setPrefs(p => ({ ...p, potenciaPadraoW: e.target.value }))} />
        <div className="text-[11px] text-[var(--muted-foreground)] -mt-2 mb-3">
          Usada quando a peça não tem impressora escolhida. Mede com um medidor de tomada durante uma impressão real — parada, a impressora consome bem menos e o número fica irreal.
        </div>
        <Label>Custo da sua hora de trabalho (R$/h)</Label>
        <Input placeholder="0,00" value={prefs.custoMaoObraHora} onChange={e => setPrefs(p => ({ ...p, custoMaoObraHora: e.target.value }))} />
        <div className="text-[11px] text-[var(--muted-foreground)] -mt-2 mb-3">
          Quanto vale seu tempo de acabamento, montagem e embalagem. Deixa 0 se não quiser contar.
        </div>
        <Label>Perdas com falhas de impressão (%)</Label>
        <Input placeholder="5" value={prefs.percentualFalhas} onChange={e => setPrefs(p => ({ ...p, percentualFalhas: e.target.value }))} />
        <div className="text-[11px] text-[var(--muted-foreground)] -mt-2 mb-3">
          A cada 100 impressões, quantas dão errado e vão pro lixo. Soma essa % no filamento e na energia de cada peça. Entre 5% e 10% é o comum.
        </div>
        <Label>Horas de impressão por ano, por impressora</Label>
        <Input placeholder="1500" value={prefs.horasImpressaoAno} onChange={e => setPrefs(p => ({ ...p, horasImpressaoAno: e.target.value }))} />
        <div className="text-[11px] text-[var(--muted-foreground)] -mt-2 mb-3">
          Base do desgaste: valor da impressora ÷ (vida útil × essas horas). Os valores e a vida útil vêm do Maquinário.
          {' '}1.500 h ≈ 4 horas por dia.
        </div>
        <Label>Reserva pra manutenção (%)</Label>
        <Input placeholder="0" value={prefs.percentualManutencao} onChange={e => setPrefs(p => ({ ...p, percentualManutencao: e.target.value }))} />
        <div className="text-[11px] text-[var(--muted-foreground)] -mt-2 mb-3">
          Percentual do custo de produção guardado pra bico, correia, peça de reposição. Ex: 5%.
        </div>
        <div className="border-t border-[var(--border)] pt-3 mt-1">
          <div className="text-xs font-bold text-[var(--muted-foreground)] mb-1">TAXAS POR CANAL DE VENDA</div>
          <div className="text-[11px] text-[var(--muted-foreground)] mb-2.5">
            Quanto cada canal desconta do preço (maquininha, comissão de marketplace). Confere as taxas atuais no seu contrato ou no painel de cada um — mudam com frequência.
          </div>
          {prefs.canaisVenda.map((c, i) => (
            <div key={c.id} className="grid grid-cols-[1fr_70px_28px] gap-1.5 items-center mb-1.5">
              <input
                value={c.nome}
                onChange={e => setPrefs(p => ({ ...p, canaisVenda: p.canaisVenda.map((x, j) => j === i ? { ...x, nome: e.target.value } : x) }))}
                className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--muted)] text-[13px]"
              />
              <div className="relative">
                <input
                  value={c.percentual}
                  onChange={e => setPrefs(p => ({ ...p, canaisVenda: p.canaisVenda.map((x, j) => j === i ? { ...x, percentual: e.target.value } : x) }))}
                  className="w-full pl-2.5 pr-6 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--muted)] text-[13px] text-right"
                />
                <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-[var(--muted-foreground)]">%</span>
              </div>
              {prefs.canaisVenda.length > 1 ? (
                <button
                  onClick={() => setPrefs(p => ({
                    ...p,
                    canaisVenda: p.canaisVenda.filter((_, j) => j !== i),
                    canalPadrao: p.canalPadrao === c.id ? (p.canaisVenda.find((_, j) => j !== i)?.id ?? '') : p.canalPadrao
                  }))}
                  title="Remover canal"
                  className="w-7 h-7 rounded flex items-center justify-center text-[var(--muted-foreground)] hover:bg-red-50 hover:text-red-600"
                >
                  <Trash2 size={13} />
                </button>
              ) : <span />}
            </div>
          ))}
          <button
            onClick={() => setPrefs(p => ({ ...p, canaisVenda: [...p.canaisVenda, { id: `canal_${Date.now().toString(36)}`, nome: 'Novo canal', percentual: '0' }] }))}
            className="text-xs font-semibold text-[var(--primary)] flex items-center gap-1 mt-1 mb-3"
          >
            <Plus size={12} />Adicionar canal
          </button>
          <Label>Canal que já vem selecionado no orçamento</Label>
          <Select value={prefs.canalPadrao} onChange={e => setPrefs(p => ({ ...p, canalPadrao: e.target.value }))}>
            {prefs.canaisVenda.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </Select>
          <label className="flex items-start gap-2 text-[13px] cursor-pointer mb-3">
            <input type="checkbox" className="w-4 h-4 mt-0.5 accent-[var(--primary)]" checked={prefs.repassarTaxa} onChange={e => setPrefs(p => ({ ...p, repassarTaxa: e.target.checked }))} />
            <span>
              Repassar a taxa no preço
              <span className="block text-[11px] text-[var(--muted-foreground)]">O preço sobe o suficiente pra taxa não comer seu lucro (quando você define o preço pelo %).</span>
            </span>
          </label>
        </div>
        <Button variant="primary" onClick={handleSalvar}>
          {salvo ? <><Check size={15} />Salvo!</> : 'Salvar'}
        </Button>
        <div className="text-xs text-[var(--muted-foreground)] mt-2">
          Esses valores viram o ponto de partida toda vez que você abrir a tela de Orçamento.
        </div>
      </Card>
      </div>
    </div>
  )
}
