/**
 * Proteção da API: só passa quem está logado no sistema (Firebase).
 *
 * O site manda o "crachá" do login (ID token do Firebase) em cada chamada, no
 * cabeçalho Authorization. Aqui a gente confere a assinatura do Google, se o
 * crachá é deste projeto e se não venceu. Não precisa de chave secreta: as
 * chaves públicas do Google são baixadas (e guardadas em cache) automaticamente.
 *
 * Reforço opcional: variável ALLOWED_EMAILS na Vercel (e-mails separados por
 * vírgula). Se existir, só esses e-mails entram, mesmo que alguém crie conta
 * no Firebase.
 *
 * Arquivo começa com "_" de propósito: a Vercel não transforma em função
 * (não conta no limite de 12).
 */
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'

const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
let jwksPadrao: JWTVerifyGetKey | null = null

export interface UsuarioLogado { uid: string; email: string | null }

export function projetoFirebase(): string {
  return (process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || '').trim()
}

export function emailsPermitidos(): string[] {
  return (process.env.ALLOWED_EMAILS ?? '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean)
}

/** Confere o token. Lança erro com mensagem curta se não valer. */
export async function verificarToken(token: string, opcoes: { projeto?: string; chaves?: JWTVerifyGetKey; permitidos?: string[] } = {}): Promise<UsuarioLogado> {
  const projeto = opcoes.projeto ?? projetoFirebase()
  if (!projeto) throw new Error('servidor sem FIREBASE_PROJECT_ID configurado')
  const chaves = opcoes.chaves ?? (jwksPadrao ??= createRemoteJWKSet(new URL(JWKS_URL)))
  const { payload } = await jwtVerify(token, chaves, {
    issuer: `https://securetoken.google.com/${projeto}`,
    audience: projeto,
    algorithms: ['RS256']
  })
  if (!payload.sub) throw new Error('token sem usuário')
  const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : null
  const permitidos = opcoes.permitidos ?? emailsPermitidos()
  if (permitidos.length > 0 && (!email || !permitidos.includes(email))) throw new Error('e-mail sem permissão')
  return { uid: payload.sub, email }
}

/**
 * Use no começo de cada rota:
 *   const usuario = await exigirLogin(req, res); if (!usuario) return
 * Responde 401 sozinho quando não estiver logado.
 */
export async function exigirLogin(req: VercelRequest, res: VercelResponse): Promise<UsuarioLogado | null> {
  const cab = String(req.headers.authorization ?? req.headers.Authorization ?? '')
  const token = cab.startsWith('Bearer ') ? cab.slice(7).trim() : ''
  if (!token) {
    res.status(401).json({ error: 'Faça login pra usar o sistema.' })
    return null
  }
  try {
    return await verificarToken(token)
  } catch (err) {
    const motivo = err instanceof Error ? err.message : 'inválido'
    if (/FIREBASE_PROJECT_ID/.test(motivo)) {
      // eslint-disable-next-line no-console
      console.error('[auth] Configure FIREBASE_PROJECT_ID (ou VITE_FIREBASE_PROJECT_ID) nas variáveis da Vercel.')
      res.status(500).json({ error: 'Servidor sem configuração de login (FIREBASE_PROJECT_ID).' })
      return null
    }
    res.status(401).json({ error: motivo === 'e-mail sem permissão' ? 'Este e-mail não tem acesso ao sistema.' : 'Sessão expirada. Entre de novo.' })
    return null
  }
}
