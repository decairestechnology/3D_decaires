import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Sparkles, Eye, EyeOff, Sun, Moon, LogOut, X, ArrowRight, Calculator, RotateCcw, Send } from 'lucide-react'
import { useTheme } from '@/context/ThemeContext'
import { useValuesVisibility } from '@/context/ValuesVisibilityContext'
import { useAuth } from '@/context/AuthContext'
import { Money } from '@/components/ui/Money'
import { perguntarScout, type Atalho, type MensagemScout, type OrcamentoCalculado } from '@/lib/scout'
import { carregarPreferencias } from '@/lib/settings'

interface Troca { pergunta: string; texto: string; atalhos: Atalho[]; orcamento: OrcamentoCalculado | null; erro?: boolean }

const SUGESTOES = [
  'Quanto lucrei este mês?',
  'O que vence esta semana?',
  'Que filamento preciso comprar?',
  'Orçamento: 80g de PLA, 6h de impressão'
]

/** Markdown bem simples: **negrito**, listas com "- " e quebras de linha. */
function TextoScout({ texto }: { texto: string }) {
  const negrito = (linha: string) => linha.split(/(\*\*[^*]+\*\*)/g).map((p, i) =>
    p.startsWith('**') && p.endsWith('**') ? <strong key={i} className="font-bold">{p.slice(2, -2)}</strong> : <span key={i}>{p}</span>)
  const blocos: ReactNode[] = []
  let lista: ReactNode[] = []
  const fecharLista = () => { if (lista.length) { blocos.push(<ul key={`l${blocos.length}`} className="list-disc pl-5 my-1 space-y-0.5">{lista}</ul>); lista = [] } }
  texto.split('\n').forEach((linha, i) => {
    const item = linha.match(/^\s*[-•*]\s+(.*)$/)
    if (item) { lista.push(<li key={i}>{negrito(item[1])}</li>); return }
    fecharLista()
    if (linha.trim()) blocos.push(<p key={i} className="my-1 first:mt-0 last:mb-0">{negrito(linha)}</p>)
  })
  fecharLista()
  return <div className="leading-relaxed">{blocos}</div>
}

/** Tabela do orçamento calculado: custo e preço por canal, igual à página Orçamento. */
function CartaoOrcamento({ o, aoAbrir }: { o: OrcamentoCalculado; aoAbrir: () => void }) {
  const canalPadrao = carregarPreferencias().canalPadrao
  const custoTotal = o.pecas.reduce((s, p) => s + p.custo.total * p.quantidade, 0)
  const partes = (['filamento', 'energia', 'desgaste', 'falhas', 'extras', 'mao_de_obra', 'manutencao', 'fixo'] as const)
    .map(k => ({ k, v: o.pecas.reduce((s, p) => s + p.custo[k] * p.quantidade, 0) }))
    .filter(x => x.v > 0.004)
  const nomes: Record<string, string> = { filamento: 'filamento', energia: 'energia', desgaste: 'desgaste', falhas: 'falhas', extras: 'extras', mao_de_obra: 'mão de obra', manutencao: 'manutenção', fixo: 'custo fixo' }
  return (
    <div className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--card)] overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[var(--border)]">
        <div className="flex items-center gap-1.5 text-[12.5px] font-bold"><Calculator size={14} className="text-[var(--primary)]" />
          {o.pecas.map(p => `${p.quantidade > 1 ? p.quantidade + '× ' : ''}${p.nome}`).join(' + ')}
        </div>
        <div className="text-[11.5px] text-[var(--muted-foreground)]">Markup {o.pecas[0]?.markup_pct ?? 0}%</div>
      </div>
      <div className="px-3 py-2 text-[12px] text-[var(--muted-foreground)] border-b border-[var(--border)]">
        <span className="font-semibold text-[var(--foreground)]">Custo <Money value={custoTotal} /></span>
        {partes.length > 0 && <> · {partes.map((x, i) => <span key={x.k}>{i > 0 && ' + '}{nomes[x.k]} <Money value={x.v} /></span>)}</>}
        <div className="mt-0.5">{o.pecas.map(p => p.materiais.map(m => `${m.nome} ${m.peso_g}g`).join(', ')).filter(Boolean).join(' · ')}{o.pecas[0] ? ` · ${o.pecas.map(p => p.horas).join(' + ')}h de impressão` : ''}</div>
      </div>
      <table className="w-full text-[12.5px]">
        <thead>
          <tr className="text-[10.5px] uppercase tracking-wide text-[var(--muted-foreground)]">
            <th className="text-left font-semibold px-3 py-1.5">Canal</th>
            <th className="text-right font-semibold px-3 py-1.5">Preço</th>
            <th className="text-right font-semibold px-3 py-1.5">Você recebe</th>
            <th className="text-right font-semibold px-3 py-1.5">Lucro</th>
          </tr>
        </thead>
        <tbody>
          {o.totais.map(c => (
            <tr key={c.id} className={`border-t border-[var(--border)] ${c.id === canalPadrao ? 'bg-[var(--accent)]' : ''}`}>
              <td className="px-3 py-1.5">{c.nome}{c.taxa > 0 && <span className="text-[var(--muted-foreground)]"> · {c.taxa}%</span>}</td>
              <td className="px-3 py-1.5 text-right font-bold"><Money value={c.preco} /></td>
              <td className="px-3 py-1.5 text-right"><Money value={c.recebe} /></td>
              <td className={`px-3 py-1.5 text-right font-semibold ${c.lucro < 0 ? 'text-red-600' : 'text-emerald-600'}`}><Money value={c.lucro} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      {o.avisos.length > 0 && <div className="px-3 py-1.5 text-[11.5px] text-amber-700 dark:text-amber-300 border-t border-[var(--border)]">{o.avisos.join(' ')}</div>}
      <div className="px-3 py-2 border-t border-[var(--border)] flex justify-end">
        <button onClick={aoAbrir} className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-white rounded-md px-3 py-1.5 bg-gradient-to-r from-cyan-500 to-violet-600 hover:opacity-90">
          Abrir no Orçamento <ArrowRight size={13} />
        </button>
      </div>
    </div>
  )
}

export function Topbar() {
  const { theme, toggleTheme } = useTheme()
  const { hideValues, toggleHideValues } = useValuesVisibility()
  const { user, signOut } = useAuth()
  const navigate = useNavigate()
  const [question, setQuestion] = useState('')
  const [pensando, setPensando] = useState(false)
  const [aberto, setAberto] = useState(false)
  const [trocas, setTrocas] = useState<Troca[]>([])
  const [historico, setHistorico] = useState<MensagemScout[]>([])
  const [uso, setUso] = useState<{ hoje: number; limite: number } | null>(null)
  const fimRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => { fimRef.current?.scrollIntoView({ block: 'nearest' }) }, [trocas, pensando])

  async function handleLogout() {
    await signOut()
    navigate('/login', { replace: true })
  }

  const inicial = user?.email?.[0]?.toUpperCase() ?? 'D'

  async function perguntar(texto: string) {
    const pergunta = texto.trim()
    if (!pergunta || pensando) return
    setQuestion('')
    setAberto(true)
    setPensando(true)
    try {
      const r = await perguntarScout(pergunta, historico)
      setTrocas(t => [...t, { pergunta, texto: r.texto, atalhos: r.atalhos, orcamento: r.orcamento }].slice(-6))
      setHistorico(r.historico)
      if (r.uso) setUso(r.uso)
    } catch (err) {
      const detalhe = err instanceof Error ? err.message : ''
      setTrocas(t => [...t, { pergunta, texto: `Não consegui falar com a Scout agora. ${detalhe.slice(0, 120)}`, atalhos: [], orcamento: null, erro: true }])
    } finally {
      setPensando(false)
      setTimeout(() => inputRef.current?.focus(), 0)
    }
  }

  function novaConversa() {
    setTrocas([])
    setHistorico([])
    inputRef.current?.focus()
  }

  function abrirNoOrcamento(o: OrcamentoCalculado) {
    navigate('/orcamento', {
      state: {
        scoutPecas: o.pecas.map(p => ({
          nome: p.nome, quantidade: p.quantidade, horas: p.horas, impressoraId: p.impressora_id ?? '', margem: String(p.markup_pct),
          materiais: p.materiais.map(m => ({ materialId: m.material_id, peso: String(m.peso_g) })),
          extras: p.extras.map(e => ({ extraId: e.extra_id, quantidade: String(e.quantidade) }))
        }))
      }
    })
    setAberto(false)
  }

  return (
    <div className="relative mb-5">
      <div className="flex items-center gap-3 bg-[var(--card)] border border-[var(--border)] rounded-xl px-4 py-2.5">
        <Sparkles size={18} className={`text-[var(--primary)] flex-shrink-0 ${pensando ? 'animate-pulse' : ''}`} />
        <input
          ref={inputRef}
          value={question}
          onChange={e => setQuestion(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') perguntar(question); if (e.key === 'Escape') setAberto(false) }}
          onFocus={() => { if (trocas.length === 0) setAberto(true) }}
          disabled={pensando}
          placeholder={pensando ? 'Scout pensando...' : 'Pergunte à Scout: "quanto lucrei este mês?" ou "orçamento de 80g de PLA, 6h"'}
          className="flex-1 min-w-0 border-none bg-transparent outline-none text-sm disabled:opacity-60"
        />
        {question.trim() ? (
          <button onClick={() => perguntar(question)} title="Perguntar" className="w-[30px] h-[30px] rounded-full bg-gradient-to-br from-cyan-500 to-violet-600 text-white flex items-center justify-center flex-shrink-0"><Send size={14} /></button>
        ) : (
          <button onClick={() => setAberto(a => !a)} className="text-[12.5px] font-bold text-[var(--secondary)] whitespace-nowrap hidden sm:block">Scout</button>
        )}

        <button
          onClick={toggleHideValues}
          title="Mostrar/ocultar valores"
          className={`w-[34px] h-[34px] rounded-full flex items-center justify-center flex-shrink-0
          ${hideValues ? 'bg-[var(--accent)] text-[var(--primary)]' : 'bg-[var(--muted)] text-[var(--muted-foreground)]'}`}
        >
          {hideValues ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
        <button
          onClick={toggleTheme}
          title="Alternar tema"
          className="w-[34px] h-[34px] rounded-full bg-[var(--muted)] text-[var(--muted-foreground)] flex items-center justify-center flex-shrink-0"
        >
          {theme === 'dark' ? <Moon size={16} /> : <Sun size={16} />}
        </button>
        <button
          onClick={handleLogout}
          title="Sair"
          className="w-[34px] h-[34px] rounded-full bg-[var(--muted)] text-[var(--muted-foreground)] flex items-center justify-center flex-shrink-0"
        >
          <LogOut size={16} />
        </button>
        <div
          title={user?.email ?? ''}
          className="w-[34px] h-[34px] rounded-full bg-gradient-to-br from-cyan-500 to-violet-600 text-white flex items-center justify-center text-[13px] font-extrabold flex-shrink-0 cursor-pointer"
        >
          {inicial}
        </div>
      </div>

      {aberto && (
        <div className="absolute left-0 right-0 top-full mt-2 z-40 bg-[var(--card)] border border-[var(--border)] rounded-xl shadow-xl overflow-hidden">
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--border)]">
            <div className="flex items-center gap-2 text-[13px] font-bold">
              <span className="w-6 h-6 rounded-md bg-gradient-to-br from-cyan-500 to-violet-600 text-white flex items-center justify-center"><Sparkles size={13} /></span>
              Scout
              <span className="font-normal text-[var(--muted-foreground)] text-[12px]">responde com os números do sistema</span>
            </div>
            <div className="flex items-center gap-1">
              {trocas.length > 0 && (
                <button onClick={novaConversa} className="inline-flex items-center gap-1 text-[12px] text-[var(--muted-foreground)] hover:text-[var(--foreground)] px-2 py-1 rounded-md hover:bg-[var(--muted)]"><RotateCcw size={12} />Nova conversa</button>
              )}
              <button onClick={() => setAberto(false)} title="Fechar" className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--muted-foreground)] hover:bg-[var(--muted)]"><X size={15} /></button>
            </div>
          </div>

          <div className="max-h-[min(70vh,560px)] overflow-y-auto px-4 py-3 space-y-4">
            {trocas.length === 0 && !pensando && (
              <div>
                <div className="text-[12.5px] text-[var(--muted-foreground)] mb-2">Experimente perguntar:</div>
                <div className="flex flex-wrap gap-2">
                  {SUGESTOES.map(s => (
                    <button key={s} onClick={() => perguntar(s)} className="text-[12.5px] rounded-full border border-[var(--border)] px-3 py-1.5 hover:bg-[var(--accent)] hover:border-[var(--primary)]">{s}</button>
                  ))}
                </div>
              </div>
            )}

            {trocas.map((t, i) => (
              <div key={i}>
                <div className="flex justify-end mb-2">
                  <div className="max-w-[80%] rounded-2xl rounded-br-sm bg-cyan-500/10 border border-cyan-500/20 px-3.5 py-2 text-[13px]">{t.pergunta}</div>
                </div>
                <div className="flex gap-2.5 items-start">
                  <span className="w-6 h-6 rounded-md bg-gradient-to-br from-cyan-500 to-violet-600 text-white flex items-center justify-center flex-shrink-0 mt-0.5"><Sparkles size={13} /></span>
                  <div className={`flex-1 min-w-0 text-[13.5px] ${t.erro ? 'text-red-600' : ''}`}>
                    <TextoScout texto={t.texto} />
                    {t.orcamento && t.orcamento.pecas.length > 0 && <CartaoOrcamento o={t.orcamento} aoAbrir={() => abrirNoOrcamento(t.orcamento!)} />}
                    {t.atalhos.length > 0 && (
                      <div className="flex flex-wrap gap-2 mt-2.5">
                        {t.atalhos.map(a => (
                          <button key={a.rota} onClick={() => { navigate(a.rota); setAberto(false) }} className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--primary)] rounded-md border border-[var(--border)] px-2.5 py-1 hover:bg-[var(--accent)]">
                            {a.rotulo}<ArrowRight size={12} />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}

            {pensando && (
              <div className="flex gap-2.5 items-center text-[13px] text-[var(--muted-foreground)]">
                <span className="w-6 h-6 rounded-md bg-gradient-to-br from-cyan-500 to-violet-600 text-white flex items-center justify-center animate-pulse"><Sparkles size={13} /></span>
                Olhando os números...
              </div>
            )}
            <div ref={fimRef} />
          </div>

          {uso && (
            <div className="px-4 py-1.5 border-t border-[var(--border)] text-[11px] text-[var(--muted-foreground)] text-right">
              {uso.hoje} de {uso.limite} perguntas hoje
            </div>
          )}
        </div>
      )}
    </div>
  )
}
