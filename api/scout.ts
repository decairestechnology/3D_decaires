import type { VercelRequest, VercelResponse } from '@vercel/node'
import { neon } from '@neondatabase/serverless'
import { exigirLogin } from './_lib/auth.js'

if (!process.env.DATABASE_URL) {
  // eslint-disable-next-line no-console
  console.error(
    '[api] DATABASE_URL não encontrada. Confere Vercel → Settings → Environment Variables ' +
    '(e lembra de fazer Redeploy depois de adicionar/mudar uma variável).'
  )
}

const sql = neon(process.env.DATABASE_URL ?? '')

// Scout — a assistente do sistema, usando a IA da Anthropic (Claude).
// O navegador manda a pergunta junto com o "retrato" do negócio, calculado com as
// mesmas contas das telas (src/lib/scout.ts). Quando a pergunta é um orçamento, a IA
// pede o cálculo; o navegador faz a conta igual à página Orçamento e devolve.
// Precisa da variável ANTHROPIC_API_KEY na Vercel (console.anthropic.com).
// Opcional: SCOUT_MODELO (padrão claude-haiku-5-5) e SCOUT_LIMITE_DIA (padrão 60).

const MODELO = (process.env.SCOUT_MODELO || 'claude-haiku-5-5').trim()
const LIMITE_DIA = Math.max(1, Number(process.env.SCOUT_LIMITE_DIA) || 60)
const MAX_RETRATO = 80_000
const MAX_MENSAGENS = 14

const FERRAMENTAS = [{
  name: 'calcular_orcamento',
  description:
    'Calcula custo e preço de peças com as mesmas contas da página Orçamento do sistema ' +
    '(filamento, extras, energia, mão de obra, falhas, desgaste, manutenção, Markup e taxa de cada canal). ' +
    'Use SEMPRE que pedirem orçamento, preço ou custo de uma peça. Nunca faça essa conta de cabeça.',
  input_schema: {
    type: 'object',
    properties: {
      pecas: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            nome: { type: 'string', description: 'Nome da peça' },
            quantidade: { type: 'number', description: 'Quantidade (padrão 1)' },
            horas: { type: 'number', description: 'Horas de impressão de UMA unidade' },
            materiais: {
              type: 'array',
              description: 'Filamentos usados em UMA unidade. material_id deve vir de estoque.filamentos.',
              items: { type: 'object', properties: { material_id: { type: 'string' }, peso_g: { type: 'number' } }, required: ['material_id', 'peso_g'] }
            },
            extras: {
              type: 'array',
              description: 'Materiais extras (ímã, argola...). extra_id deve vir de estoque.materiais_extras.',
              items: { type: 'object', properties: { extra_id: { type: 'string' }, quantidade: { type: 'number' } }, required: ['extra_id', 'quantidade'] }
            },
            impressora_id: { type: 'string', description: 'Opcional. id de maquinas.impressoras' },
            horas_mao_obra: { type: 'number', description: 'Opcional. Horas de acabamento/montagem' },
            markup_pct: { type: 'number', description: 'Opcional. Só se o usuário pedir um Markup diferente do padrão' }
          },
          required: ['horas', 'materiais']
        }
      }
    },
    required: ['pecas']
  }
}]

function instrucoes(retrato: string): string {
  return `Você é a Scout, assistente do sistema de gestão da DeCaires 3D, uma empresa de impressão 3D em Ribeirão Preto/SP tocada pelo dono.
Fale em português do Brasil, direto e prático, como alguém do negócio. Respostas curtas: até 5 linhas ou uma lista curta. Use **negrito** só nos números principais.

Regras:
- Use SÓ os dados do retrato abaixo. Se faltar dado, diga o que falta. Nunca invente número.
- Os números do retrato já são os mesmos das telas do sistema; não refaça contas com eles além de somas simples.
- "Markup" é o percentual em cima do custo (o termo usado no sistema). "Margem" é lucro ÷ preço.
- Orçamento/preço/custo de peça: use a ferramenta calcular_orcamento. Escolha o filamento pelo nome/cor/tipo citado (estoque.filamentos). Se o usuário não disser o filamento e houver mais de um possível, escolha o mais provável e diga qual usou. Se faltar o peso ou as horas e houver produto parecido no catálogo, use os dados dele e avise; senão, pergunte.
- Depois do cálculo, responda com o preço do canal padrão e cite os outros canais em uma linha. O sistema mostra a tabela completa ao lado.
- No final, se ajudar, sugira até 2 atalhos no formato [[Rótulo|/rota]]. Rotas: / /agenda /pedidos /orcamento /clientes /estoque /catalogo /custos /financeiro /relatorios /maquinario /configuracoes
- Estoque: "materiais_extras" são os materiais de produção (vão junto com a peça); "materiais_uso_geral" são álcool, bico, lixa, caixa de envio etc. (não entram no custo da peça).
- Valores em reais no formato R$ 1.234,56. Datas no formato dd/mm.

Retrato do negócio (JSON, calculado agora):
${retrato}`
}

/** Dia de hoje no fuso de São Paulo. */
const hoje = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })

/** Conta uma pergunta no dia. Devolve quantas já foram (contando esta) ou null se passou do limite. */
async function contarUso(): Promise<{ hoje: number; limite: number; estourou: boolean }> {
  const dia = hoje()
  try {
    const [linha] = await sql`
      INSERT INTO configuracoes (chave, valor, atualizado_em)
      VALUES ('scout_uso', ${JSON.stringify({ dia, qtd: 1 })}::jsonb, now())
      ON CONFLICT (chave) DO UPDATE SET
        valor = CASE WHEN configuracoes.valor->>'dia' = ${dia}
          THEN jsonb_build_object('dia', ${dia}::text, 'qtd', COALESCE((configuracoes.valor->>'qtd')::int, 0) + 1)
          ELSE jsonb_build_object('dia', ${dia}::text, 'qtd', 1) END,
        atualizado_em = now()
      RETURNING (valor->>'qtd')::int AS qtd
    `
    const qtd = Number(linha?.qtd ?? 1)
    return { hoje: Math.min(qtd, LIMITE_DIA), limite: LIMITE_DIA, estourou: qtd > LIMITE_DIA }
  } catch (err) {
    // Sem a tabela (migração 031) a Scout funciona, só não conta o uso.
    // eslint-disable-next-line no-console
    console.error('[scout] não consegui contar o uso:', err)
    return { hoje: 0, limite: LIMITE_DIA, estourou: false }
  }
}

type Bloco = { type: string; [k: string]: unknown }
type Mensagem = { role: 'user' | 'assistant'; content: string | Bloco[] }

/** Aceita só o formato esperado: alterna user/assistant, começa e termina com user. */
function mensagensValidas(x: unknown): Mensagem[] | null {
  if (!Array.isArray(x) || x.length === 0 || x.length > MAX_MENSAGENS) return null
  const ok = x.every((m, i) => m && typeof m === 'object'
    && (m.role === (i % 2 === 0 ? 'user' : 'assistant'))
    && (typeof m.content === 'string' ? m.content.length > 0 && m.content.length <= 4000 : Array.isArray(m.content)))
  if (!ok || x[x.length - 1].role !== 'user') return null
  if (JSON.stringify(x).length > 60_000) return null
  return x as Mensagem[]
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Só quem está logado no sistema usa a API (ver api/_lib/auth.ts)
  if (!(await exigirLogin(req, res))) return
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' })

  const corpo = (req.body ?? {}) as { mensagens?: unknown; retrato?: unknown; nova?: boolean; question?: string }
  // Compatível com o formato antigo { question }
  const mensagens = mensagensValidas(corpo.mensagens ?? (corpo.question ? [{ role: 'user', content: String(corpo.question).slice(0, 4000) }] : null))
  if (!mensagens) return res.status(400).json({ error: 'Pergunta inválida' })

  const retrato = corpo.retrato ? JSON.stringify(corpo.retrato) : ''
  if (retrato.length > MAX_RETRATO) return res.status(400).json({ error: 'Dados grandes demais pra Scout' })

  if (!process.env.ANTHROPIC_API_KEY) {
    return res.status(200).json({
      tipo: 'resposta',
      texto: 'A Scout ainda não está ligada: falta a variável **ANTHROPIC_API_KEY** na Vercel. Depois de criar, faça um Redeploy. [[Configurações|/configuracoes]]'
    })
  }

  // Limite por dia: conta só quando é uma pergunta nova (não a volta do cálculo)
  let uso: { hoje: number; limite: number } | undefined
  if (corpo.nova !== false) {
    const u = await contarUso()
    uso = { hoje: u.hoje, limite: u.limite }
    if (u.estourou) {
      return res.status(200).json({ tipo: 'resposta', uso, texto: `Chegamos no limite de **${u.limite} perguntas** de hoje. Amanhã a Scout volta. (Dá pra mudar o limite pela variável SCOUT_LIMITE_DIA na Vercel.)` })
    }
  }

  try {
    const resposta = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: MODELO,
        max_tokens: 1000,
        system: instrucoes(retrato || '(sem dados — avise que não foi possível carregar os dados)'),
        tools: FERRAMENTAS,
        messages: mensagens
      })
    })

    if (!resposta.ok) {
      const erroTexto = await resposta.text()
      // eslint-disable-next-line no-console
      console.error('[scout] erro da Anthropic:', resposta.status, erroTexto)
      const motivo = resposta.status === 401 ? 'a chave ANTHROPIC_API_KEY foi recusada. Confira se copiou certo.'
        : resposta.status === 429 ? 'muitas perguntas seguidas. Espere um minuto.'
        : /credit|billing|balance/i.test(erroTexto) ? 'acabaram os créditos no console da Anthropic.'
        : resposta.status === 404 ? `o modelo ${MODELO} não foi encontrado.`
        : `erro ${resposta.status} da Anthropic.`
      return res.status(200).json({ tipo: 'resposta', uso, texto: `A Scout não conseguiu responder: ${motivo}` })
    }

    const dados = await resposta.json() as { stop_reason?: string; content?: Bloco[] }
    const conteudo = dados.content ?? []
    if (dados.stop_reason === 'tool_use' && conteudo.some(b => b.type === 'tool_use')) {
      return res.status(200).json({ tipo: 'calcular', uso, conteudo })
    }
    const texto = conteudo.filter(b => b.type === 'text').map(b => String(b.text ?? '')).join('\n').trim()
    return res.status(200).json({ tipo: 'resposta', uso, texto: texto || 'Não consegui pensar numa resposta agora.' })
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[scout] falha ao chamar a Anthropic:', err)
    return res.status(200).json({ tipo: 'resposta', uso, texto: 'A Scout ficou sem conexão agora. Tente de novo daqui a pouco.' })
  }
}
