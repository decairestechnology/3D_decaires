import { useMemo, useState } from 'react'
import { FileText, Download, Scale, Waves, Receipt, Landmark, AlertTriangle, Info } from 'lucide-react'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Select, Input, Label } from '@/components/ui/Input'
import { formatMoney } from '@/components/ui/Money'
import { useApi } from '@/lib/useApi'
import { formatarDataBR } from '@/lib/date'
import { carregarPreferencias, salvarPreferencias, numeroBR, nomeEmpresa } from '@/lib/settings'
import { LancamentoApiRow, MovimentoApiRow, CategoriaFinanceira, categoriasPadrao, hojeLocal, normalizarLancamento } from '@/lib/financeiro'
import {
  LancDemo, MovDemo, LinhaDemo, montarDre, montarDfc, montarBalanco, montarMei, grupoDe
} from '@/lib/demonstrativos'

interface PedidoApiRow { id: string; status: string; valor: string; valor_pago?: string | null; status_pagamento?: string | null }
interface EquipApiRow { nome: string; tipo: string; valor?: string | null; aquisicao?: string | null; vida_util_anos?: number | null }
interface MaterialApiRow { estoque_g: string; preco_kg: string }
interface ProdutoProntoApiRow { quantidade: number | string; custo_unitario: string | null }

type Aba = 'dre' | 'dfc' | 'balanco' | 'mei'
type Periodo = 'mes' | 'mes_anterior' | 'trimestre' | 'ano' | 'ano_anterior' | 'personalizado'

const mesesNomes = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']

function ultimoDia(ano: number, mes: number) {
  return new Date(ano, mes, 0).getDate()
}
function iso(ano: number, mes: number, dia: number) {
  return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
}

function intervalo(p: Periodo, de: string, ate: string): { de: string; ate: string; rotulo: string } {
  const h = hojeLocal()
  const [a, m] = h.split('-').map(Number)
  if (p === 'mes') return { de: iso(a, m, 1), ate: h, rotulo: `${mesesNomes[m - 1]} de ${a}` }
  if (p === 'mes_anterior') {
    const am = m === 1 ? a - 1 : a; const mm = m === 1 ? 12 : m - 1
    return { de: iso(am, mm, 1), ate: iso(am, mm, ultimoDia(am, mm)), rotulo: `${mesesNomes[mm - 1]} de ${am}` }
  }
  if (p === 'trimestre') {
    const ini = Math.floor((m - 1) / 3) * 3 + 1
    return { de: iso(a, ini, 1), ate: h, rotulo: `${Math.floor((m - 1) / 3) + 1}º trimestre de ${a}` }
  }
  if (p === 'ano') return { de: iso(a, 1, 1), ate: h, rotulo: `Ano de ${a} (até hoje)` }
  if (p === 'ano_anterior') return { de: iso(a - 1, 1, 1), ate: iso(a - 1, 12, 31), rotulo: `Ano de ${a - 1}` }
  return { de: de || iso(a, 1, 1), ate: ate || h, rotulo: `${formatarDataBR(de || iso(a, 1, 1))} a ${formatarDataBR(ate || h)}` }
}

const valorFmt = (v: number) => (Math.abs(v) < 0.005 ? '—' : v < 0 ? `(${formatMoney(-v)})` : formatMoney(v))

function TabelaDemo({ linhas, base }: { linhas: LinhaDemo[]; base?: number }) {
  return (
    <table className="w-full border-collapse text-[13.5px]">
      <tbody>
        {linhas.map((l, i) => {
          const pctBase = base && base > 0 && l.nivel !== 2 ? Math.round((l.valor / base) * 1000) / 10 : null
          return (
            <tr
              key={i}
              className={`${l.nivel === 0 ? 'border-t-2 border-[var(--border)]' : 'border-t border-[var(--border)]'}
                ${l.destaque ? 'bg-[var(--accent)]' : ''}`}
            >
              <td className={`py-2 ${l.nivel === 2 ? 'pl-9 text-[var(--muted-foreground)]' : l.nivel === 1 ? 'pl-4 font-semibold' : 'pl-4 font-extrabold'}`}>
                {l.sinal && l.nivel !== 2 && <span className="inline-block w-8 text-[var(--muted-foreground)] font-bold">{l.sinal === '-' ? '(−)' : l.sinal === '+' ? '(+)' : '(=)'}</span>}
                {l.rotulo}
                {l.nota && <span className="block text-[11px] font-normal text-[var(--muted-foreground)] italic">{l.nota}</span>}
              </td>
              {base !== undefined && (
                <td className="py-2 px-3 text-right text-xs text-[var(--muted-foreground)] w-[70px]">
                  {pctBase !== null && Math.abs(l.valor) >= 0.005 ? `${pctBase.toLocaleString('pt-BR')}%` : ''}
                </td>
              )}
              <td className={`py-2 pr-4 text-right whitespace-nowrap w-[150px] ${l.nivel === 0 ? 'font-extrabold' : l.nivel === 1 ? 'font-semibold' : ''}
                ${l.nivel === 0 && l.valor < 0 ? 'text-red-600' : l.nivel === 0 && l.destaque ? 'text-emerald-700 dark:text-emerald-400' : ''}`}>
                {valorFmt(l.valor)}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

/** HTML de impressão de uma tabela de demonstrativo. */
function tabelaHtml(linhas: LinhaDemo[], base?: number) {
  return `<table>${linhas.map(l => {
    const p = base && base > 0 && l.nivel !== 2 && Math.abs(l.valor) >= 0.005 ? `${(Math.round((l.valor / base) * 1000) / 10).toLocaleString('pt-BR')}%` : ''
    const sinal = l.sinal && l.nivel !== 2 ? (l.sinal === '-' ? '(−) ' : l.sinal === '+' ? '(+) ' : '(=) ') : ''
    return `<tr class="n${l.nivel}${l.destaque ? ' dest' : ''}"><td>${sinal}${l.rotulo}${l.nota ? `<div class="nota">${l.nota}</div>` : ''}</td>${base !== undefined ? `<td class="pct">${p}</td>` : ''}<td class="v">${valorFmt(l.valor)}</td></tr>`
  }).join('')}</table>`
}

export function Demonstrativos() {
  const { data: lancApi, error: lancErro } = useApi<LancamentoApiRow[]>('/api/lancamentos?todos=1', [])
  const { data: movApi } = useApi<MovimentoApiRow[]>('/api/lancamentos?recurso=movimentos', [])
  const { data: catApi, error: catErro } = useApi<CategoriaFinanceira[]>('/api/lancamentos?recurso=categorias', [])
  const { data: pedidosApi } = useApi<PedidoApiRow[]>('/api/pedidos', [])
  const { data: equipApi } = useApi<EquipApiRow[]>('/api/equipamentos', [])
  const { data: materiaisApi } = useApi<MaterialApiRow[]>('/api/materiais', [])
  const { data: prontosApi } = useApi<ProdutoProntoApiRow[]>('/api/produtos-prontos', [])

  const [aba, setAba] = useState<Aba>('dre')
  const [periodo, setPeriodo] = useState<Periodo>('mes')
  const [dataDe, setDataDe] = useState('')
  const [dataAte, setDataAte] = useState('')
  const hoje = hojeLocal()
  const [anoMei, mesMeiAtual] = hoje.split('-').map(Number)
  const [mesMei, setMesMei] = useState(mesMeiAtual)
  const [limiteMei, setLimiteMei] = useState(carregarPreferencias().limiteMei)

  const categorias = catErro || catApi.length === 0 ? categoriasPadrao : catApi
  const nomeCategoria = (k: string) => categorias.find(c => c.chave === k)?.nome ?? k

  const lancs: LancDemo[] = useMemo(() => (lancErro ? [] : lancApi).map(raw => {
    const l = normalizarLancamento(raw)
    return { data: l.data, tipo: l.tipo, valor: l.valor, categoria: l.categoria, status: l.status, vencimento: l.vencimento, descricao: l.descricao, pedidoId: raw.pedido_id ?? null }
  }), [lancApi, lancErro])
  const movs: MovDemo[] = useMemo(() => movApi.map(m => ({ tipo: m.tipo, valor: Number(m.valor), data: m.data.slice(0, 10), afeta_caixa: m.afeta_caixa })), [movApi])
  const equips = useMemo(() => equipApi.filter(e => numeroBR(e.valor) > 0).map(e => ({
    nome: e.nome, valor: numeroBR(e.valor), aquisicao: e.aquisicao ? e.aquisicao.slice(0, 10) : null, vida_util_anos: Number(e.vida_util_anos) || 0
  })), [equipApi])

  const per = intervalo(periodo, dataDe, dataAte)
  const dre = useMemo(() => montarDre({ lancamentos: lancs, movimentos: movs, equipamentos: equips, de: per.de, ate: per.ate, nomeCategoria }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lancs, movs, equips, per.de, per.ate, categorias])
  const dfc = useMemo(() => montarDfc({ lancamentos: lancs, movimentos: movs, de: per.de, ate: per.ate, nomeCategoria }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lancs, movs, per.de, per.ate, categorias])
  const balanco = useMemo(() => montarBalanco({
    lancamentos: lancs, movimentos: movs, equipamentos: equips, hoje,
    pedidos: pedidosApi.map(p => ({ id: p.id, status: p.status, valor: numeroBR(p.valor), valor_pago: numeroBR(p.valor_pago), status_pagamento: p.status_pagamento })),
    materiais: materiaisApi.map(m => ({ estoque_g: numeroBR(m.estoque_g), preco_kg: numeroBR(m.preco_kg) })),
    produtosProntos: prontosApi.map(x => ({ quantidade: numeroBR(x.quantidade), custo_unitario: numeroBR(x.custo_unitario) }))
  }), [lancs, movs, equips, pedidosApi, materiaisApi, prontosApi, hoje])
  const mei = useMemo(() => montarMei(lancs, anoMei, mesMei), [lancs, anoMei, mesMei])

  const equipSemData = equipApi.filter(e => e.tipo === 'impressora' && numeroBR(e.valor) > 0 && !e.aquisicao).length
  const categoriasSemGrupo = Array.from(new Set(lancs.filter(l => l.tipo === 'despesa' && grupoDe(l) === 'despesa_operacional'
    && !['frete', 'anuncios', 'assinaturas', 'outros'].includes(l.categoria)).map(l => nomeCategoria(l.categoria))))

  const limite = numeroBR(limiteMei) || 81000
  const pctLimite = (mei.acumuladoAno / limite) * 100
  // Ritmo = média dos meses desde a primeira venda do ano (empresa aberta no meio do ano não é penalizada).
  const primeiroMes = mei.porMes.find(x => x.valor > 0 && x.mes <= mesMei)?.mes ?? mesMei
  const mesesAtivos = mesMei - primeiroMes + 1
  const projecaoAno = mesesAtivos > 0 ? mei.acumuladoAno + (mei.acumuladoAno / mesesAtivos) * (12 - mesMei) : 0

  function salvarLimite(v: string) {
    setLimiteMei(v)
    try { salvarPreferencias({ ...carregarPreferencias(), limiteMei: v }) } catch { /* sem localStorage */ }
  }

  function imprimir() {
    const janela = window.open('', '_blank', 'width=800,height=900')
    if (!janela) return
    let titulo = ''; let sub = ''; let corpo = ''
    if (aba === 'dre') {
      titulo = 'Demonstração do Resultado (DRE)'; sub = per.rotulo
      corpo = tabelaHtml(dre.linhas, dre.receitaBruta)
    } else if (aba === 'dfc') {
      titulo = 'Demonstração do Fluxo de Caixa'; sub = `${per.rotulo} · método direto`
      corpo = tabelaHtml(dfc.linhas)
    } else if (aba === 'balanco') {
      titulo = 'Balanço Patrimonial'; sub = `Posição em ${formatarDataBR(hoje)}`
      corpo = `<h3>ATIVO</h3>${tabelaHtml(balanco.ativo)}<h3>PASSIVO E PATRIMÔNIO LÍQUIDO</h3>${tabelaHtml(balanco.passivo)}`
    } else {
      titulo = 'Relatório Mensal das Receitas Brutas — MEI'; sub = `${mesesNomes[mesMei - 1]} de ${anoMei}`
      corpo = tabelaHtml([
        { rotulo: 'Revenda de mercadorias (comércio)', valor: mei.comercio, nivel: 1 },
        { rotulo: 'Venda de produtos industrializados (indústria)', valor: mei.industria, nivel: 1 },
        { rotulo: 'Prestação de serviços', valor: mei.servicos, nivel: 1 },
        { rotulo: 'Total das receitas brutas no mês', valor: mei.total, nivel: 0, destaque: true }
      ]) + `<p class="obs">Separe em cada linha o valor com e sem nota fiscal emitida, conforme suas notas. Guarde este relatório com as notas de compra e venda por 5 anos.</p>`
    }
    janela.document.write(`
      <html><head><title>${titulo}</title><meta charset="utf-8" />
      <style>
        body { font-family: Arial, sans-serif; padding: 36px; color: #0F172A; }
        .logo { width: 48px; height: 48px; }
        h1 { font-size: 19px; margin: 6px 0 2px; } .sub { color: #64748B; font-size: 13px; margin-bottom: 20px; }
        h3 { font-size: 12px; color: #64748B; margin: 22px 0 6px; letter-spacing: .04em; }
        table { width: 100%; border-collapse: collapse; font-size: 13px; }
        td { padding: 6px 4px; border-top: 1px solid #E2E8F0; vertical-align: top; }
        tr.n0 td { border-top: 2px solid #CBD5E1; font-weight: 800; } tr.n1 td { font-weight: 600; }
        tr.n2 td:first-child { padding-left: 22px; color: #475569; }
        tr.dest td { background: #E0F9FF; }
        td.v { text-align: right; white-space: nowrap; width: 140px; } td.pct { text-align: right; color: #64748B; width: 60px; font-size: 11px; }
        .nota { font-size: 10px; color: #64748B; font-style: italic; font-weight: 400; }
        .obs { font-size: 12px; color: #475569; margin-top: 14px; }
        .rodape { margin-top: 28px; font-size: 10.5px; color: #94A3B8; }
      </style></head><body>
        <img class="logo" src="${window.location.origin}/logo.png" />
        <h1>${nomeEmpresa()} — ${titulo}</h1><div class="sub">${sub}</div>
        ${corpo}
        <div class="rodape">Demonstrativo gerencial gerado pelo sistema de gestão da ${nomeEmpresa()} em ${formatarDataBR(hoje)}, a partir dos lançamentos registrados. Não substitui as demonstrações elaboradas por contador.</div>
      </body></html>`)
    janela.document.close(); janela.focus()
    setTimeout(() => janela.print(), 300)
  }

  const abas: { id: Aba; label: string; icone: typeof FileText }[] = [
    { id: 'dre', label: 'DRE', icone: FileText },
    { id: 'dfc', label: 'Fluxo de caixa', icone: Waves },
    { id: 'balanco', label: 'Balanço patrimonial', icone: Scale },
    { id: 'mei', label: 'Relatório do MEI', icone: Receipt }
  ]

  return (
    <div>
      <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
        <div className="flex gap-2 flex-wrap">
          {abas.map(t => {
            const I = t.icone
            return (
              <button
                key={t.id}
                onClick={() => setAba(t.id)}
                className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-[13px] font-semibold border
                ${aba === t.id ? 'bg-[var(--accent)] text-[var(--primary)] border-[var(--primary)]' : 'bg-[var(--muted)] text-[var(--muted-foreground)] border-transparent'}`}
              >
                <I size={14} />{t.label}
              </button>
            )
          })}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {(aba === 'dre' || aba === 'dfc') && (
            <>
              <Select value={periodo} onChange={e => setPeriodo(e.target.value as Periodo)} className="!mb-0 !w-auto min-w-[170px]">
                <option value="mes">Mês atual</option>
                <option value="mes_anterior">Mês anterior</option>
                <option value="trimestre">Trimestre atual</option>
                <option value="ano">Ano atual</option>
                <option value="ano_anterior">Ano anterior</option>
                <option value="personalizado">Personalizado</option>
              </Select>
              {periodo === 'personalizado' && (
                <>
                  <input type="date" value={dataDe} onChange={e => setDataDe(e.target.value)} className="px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--muted)] text-sm" />
                  <span className="text-xs text-[var(--muted-foreground)]">até</span>
                  <input type="date" value={dataAte} onChange={e => setDataAte(e.target.value)} className="px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--muted)] text-sm" />
                </>
              )}
            </>
          )}
          {aba === 'mei' && (
            <Select value={String(mesMei)} onChange={e => setMesMei(Number(e.target.value))} className="!mb-0 !w-auto min-w-[160px]">
              {mesesNomes.slice(0, mesMeiAtual).map((n, i) => <option key={i} value={i + 1}>{n} de {anoMei}</option>)}
            </Select>
          )}
          <Button variant="gradient" onClick={imprimir}><Download size={15} />Baixar PDF</Button>
        </div>
      </div>

      {aba === 'dre' && (
        <div className="flex gap-4 flex-wrap items-start">
          <Card className="p-0 flex-[2] min-w-[420px] overflow-hidden">
            <div className="px-4 pt-4 pb-2">
              <div className="font-bold">Demonstração do Resultado do Exercício</div>
              <div className="text-xs text-[var(--muted-foreground)]">{per.rotulo} · % sobre a receita bruta</div>
            </div>
            <TabelaDemo linhas={dre.linhas} base={dre.receitaBruta} />
          </Card>
          <div className="flex-1 min-w-[260px] flex flex-col gap-4">
            <Card>
              <div className="text-xs font-semibold text-[var(--muted-foreground)] mb-2">Resultado líquido</div>
              <div className={`text-2xl font-extrabold ${dre.resultadoLiquido >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}`}>{formatMoney(dre.resultadoLiquido)}</div>
              <div className="text-xs text-[var(--muted-foreground)] mt-1">
                margem líquida de {dre.receitaBruta > 0 ? `${(Math.round((dre.resultadoLiquido / dre.receitaBruta) * 1000) / 10).toLocaleString('pt-BR')}%` : '—'}
              </div>
            </Card>
            <Card>
              <div className="text-xs font-semibold text-[var(--muted-foreground)] mb-2 flex items-center gap-1.5"><Info size={13} />Como ler</div>
              <ul className="text-[12.5px] text-[var(--muted-foreground)] space-y-1.5 list-disc pl-4">
                <li><b>Receita líquida</b>: o que vendeu, já sem imposto e taxa de marketplace.</li>
                <li><b>Lucro bruto</b>: depois de pagar o que foi usado pra produzir (filamento, embalagem, energia, manutenção).</li>
                <li><b>Resultado líquido</b>: o lucro da empresa no período, depois das despesas do dia a dia e do desgaste das máquinas.</li>
                <li>Compra de máquina não entra aqui como gasto: entra aos poucos como <b>depreciação</b>.</li>
              </ul>
            </Card>
          </div>
        </div>
      )}

      {aba === 'dfc' && (
        <div className="flex gap-4 flex-wrap items-start">
          <Card className="p-0 flex-[2] min-w-[420px] overflow-hidden">
            <div className="px-4 pt-4 pb-2">
              <div className="font-bold">Demonstração do Fluxo de Caixa</div>
              <div className="text-xs text-[var(--muted-foreground)]">{per.rotulo} · método direto (o dinheiro que entrou e saiu de fato)</div>
            </div>
            <TabelaDemo linhas={dfc.linhas} />
          </Card>
          <div className="flex-1 min-w-[260px] flex flex-col gap-4">
            <Card>
              <div className="text-xs font-semibold text-[var(--muted-foreground)] mb-2">Variação do caixa</div>
              <div className={`text-2xl font-extrabold ${dfc.variacao >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}`}>{dfc.variacao >= 0 ? '+' : ''}{formatMoney(dfc.variacao)}</div>
              <div className="text-xs text-[var(--muted-foreground)] mt-1">de {formatMoney(dfc.saldoInicial)} para {formatMoney(dfc.saldoFinal)}</div>
            </Card>
            <Card>
              <div className="text-xs font-semibold text-[var(--muted-foreground)] mb-2 flex items-center gap-1.5"><Info size={13} />Como ler</div>
              <ul className="text-[12.5px] text-[var(--muted-foreground)] space-y-1.5 list-disc pl-4">
                <li><b>Operacionais</b>: vendas recebidas menos as contas pagas do dia a dia.</li>
                <li><b>Investimento</b>: máquinas compradas e dinheiro guardado ou resgatado.</li>
                <li><b>Financiamento</b>: o que você retirou pra você (pró-labore).</li>
                <li>Lucro na DRE e caixa positivo são coisas diferentes: dá pra ter lucro e caixa apertado se comprou máquina ou guardou dinheiro.</li>
              </ul>
            </Card>
          </div>
        </div>
      )}

      {aba === 'balanco' && (
        <>
          <div className="flex gap-4 flex-wrap items-start">
            <Card className="p-0 flex-1 min-w-[360px] overflow-hidden">
              <div className="px-4 pt-4 pb-2">
                <div className="font-bold">Ativo</div>
                <div className="text-xs text-[var(--muted-foreground)]">O que a empresa tem · posição em {formatarDataBR(hoje)}</div>
              </div>
              <TabelaDemo linhas={balanco.ativo} />
            </Card>
            <Card className="p-0 flex-1 min-w-[360px] overflow-hidden">
              <div className="px-4 pt-4 pb-2">
                <div className="font-bold">Passivo e patrimônio líquido</div>
                <div className="text-xs text-[var(--muted-foreground)]">O que a empresa deve e o que é dela</div>
              </div>
              <TabelaDemo linhas={balanco.passivo} />
            </Card>
          </div>
          {(Math.abs(balanco.ajusteCaixa) > 0.005 || equipSemData > 0) && (
            <Card className="mt-4">
              <div className="text-xs font-semibold text-amber-700 mb-2 flex items-center gap-1.5"><AlertTriangle size={13} />Ajustes feitos pra o balanço fechar certo</div>
              <ul className="text-[12.5px] text-[var(--muted-foreground)] space-y-1 list-disc pl-4">
                {Math.abs(balanco.ajusteCaixa) > 0.005 && (
                  <li>
                    O caixa aqui está {balanco.ajusteCaixa < 0 ? 'menor' : 'maior'} em {formatMoney(Math.abs(balanco.ajusteCaixa))} do que no Financeiro:
                    há pedidos em que o que entrou no Financeiro não bate com o pagamento marcado no pedido (em geral, pedidos antigos que entraram cheios na entrega).
                    Confira o pagamento desses pedidos — o SQL de conferência da migração 028 lista quais são.
                  </li>
                )}
                {equipSemData > 0 && <li>{equipSemData} impressora(s) sem data de aquisição no Maquinário: a depreciação delas fica zerada até você preencher.</li>}
              </ul>
            </Card>
          )}
        </>
      )}

      {aba === 'mei' && (
        <div className="flex gap-4 flex-wrap items-start">
          <Card className="p-0 flex-[2] min-w-[420px] overflow-hidden">
            <div className="px-4 pt-4 pb-2">
              <div className="font-bold">Relatório Mensal das Receitas Brutas</div>
              <div className="text-xs text-[var(--muted-foreground)]">{mesesNomes[mesMei - 1]} de {anoMei} · preencher até o dia 20 do mês seguinte e guardar por 5 anos</div>
            </div>
            <TabelaDemo linhas={[
              { rotulo: 'Revenda de mercadorias (comércio)', valor: mei.comercio, nivel: 1 },
              { rotulo: 'Venda de produtos industrializados (indústria)', valor: mei.industria, nivel: 1, nota: 'peças impressas por você — produto fabricado' },
              { rotulo: 'Prestação de serviços', valor: mei.servicos, nivel: 1, nota: 'lançamentos na categoria “Serviços de impressão”' },
              { rotulo: 'Total das receitas brutas no mês', valor: mei.total, nivel: 0, destaque: true }
            ]} />
            <div className="px-4 py-3 text-[12px] text-[var(--muted-foreground)] border-t border-[var(--border)]">
              O modelo oficial pede cada linha separada em <b>com</b> e <b>sem nota fiscal</b>. O sistema ainda não sabe quais vendas tiveram nota, então confere com as suas notas ao preencher.
            </div>
          </Card>
          <div className="flex-1 min-w-[280px] flex flex-col gap-4">
            <Card>
              <div className="text-xs font-semibold text-[var(--muted-foreground)] mb-2 flex items-center gap-1.5"><Landmark size={13} />Limite anual do MEI</div>
              <div className="text-2xl font-extrabold">{formatMoney(mei.acumuladoAno)}</div>
              <div className="text-xs text-[var(--muted-foreground)] mt-0.5">faturado em {anoMei} até {mesesNomes[mesMei - 1].toLowerCase()}</div>
              <div className="h-2.5 rounded-full bg-[var(--border)] overflow-hidden mt-3">
                <div className={`h-full rounded-full ${pctLimite >= 90 ? 'bg-red-500' : pctLimite >= 70 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${Math.min(pctLimite, 100)}%` }} />
              </div>
              <div className="flex justify-between text-xs text-[var(--muted-foreground)] mt-1">
                <span>{(Math.round(pctLimite * 10) / 10).toLocaleString('pt-BR')}% usado</span>
                <span>sobra {formatMoney(Math.max(limite - mei.acumuladoAno, 0))}</span>
              </div>
              <div className={`text-[12.5px] mt-3 ${projecaoAno > limite ? 'text-red-600 font-semibold' : 'text-[var(--muted-foreground)]'}`}>
                No ritmo atual, o ano fecha em <b>{formatMoney(projecaoAno)}</b>{projecaoAno > limite ? ' — acima do limite.' : '.'}
              </div>
              <div className="mt-3"><Label>Limite anual (R$)</Label></div>
              <Input value={limiteMei} onChange={e => salvarLimite(e.target.value)} />
              <div className="text-[11px] text-[var(--muted-foreground)] -mt-2">
                R$ 81.000 em 2026. Já há lei aumentando o teto a partir de 2027 — confere o valor vigente e atualiza aqui.
                {primeiroMes > 1 && <> Se o CNPJ foi aberto no meio do ano, o limite é proporcional aos meses de atividade.</>}
              </div>
            </Card>
          </div>
        </div>
      )}

      {categoriasSemGrupo.length > 0 && aba !== 'mei' && aba !== 'balanco' && (
        <div className="text-[11.5px] text-[var(--muted-foreground)] mt-3">
          Categorias que você criou entram como despesa operacional: {categoriasSemGrupo.join(', ')}.
        </div>
      )}
      <div className="text-[11.5px] text-[var(--muted-foreground)] mt-3 flex items-start gap-1.5">
        <Info size={12} className="mt-0.5 flex-shrink-0" />
        Demonstrativos gerenciais, montados com os lançamentos do sistema. Servem pra administrar e conversar com o contador, mas não substituem as demonstrações feitas por ele.
      </div>
    </div>
  )
}
