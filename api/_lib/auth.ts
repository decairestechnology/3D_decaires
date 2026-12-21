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

/** Quem abriu o endereço direto no navegador (quer uma página, não dados). */
function abriuNoNavegador(req: VercelRequest): boolean {
  const accept = String(req.headers.accept ?? '')
  return req.method === 'GET' && accept.includes('text/html')
}

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Página amigável com a marca: mostra o aviso e leva pro login em alguns segundos. */
export function paginaSemLogin(mensagem: string, segundos = 5): string {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="${segundos};url=/login">
<meta name="robots" content="noindex">
<title>Acesso restrito — DeCaires 3D</title>
<link rel="icon" href="/logo.png">
<style>
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;
    font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#F8FAFC;color:#0F172A}
  .card{width:100%;max-width:420px;background:#fff;border:1px solid #E2E8F0;border-radius:20px;padding:36px 32px 30px;
    text-align:center;box-shadow:0 20px 50px -20px rgba(15,23,42,.18)}
  .logo{width:84px;height:84px;border-radius:50%;object-fit:cover;margin:0 auto 14px;display:block}
  .marca{font-weight:800;font-size:18px;letter-spacing:-.01em}
  .sub{font-size:12px;color:#64748B;margin-top:2px}
  .cadeado{width:52px;height:52px;border-radius:14px;margin:26px auto 14px;display:flex;align-items:center;justify-content:center;
    background:linear-gradient(135deg,#06B6D4,#7C3AED);color:#fff}
  h1{font-size:20px;margin:0 0 6px}
  p{margin:0;color:#64748B;font-size:14px;line-height:1.5}
  .btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;margin-top:24px;width:100%;padding:12px 16px;border-radius:12px;
    background:linear-gradient(135deg,#06B6D4,#7C3AED);color:#fff;font-weight:700;font-size:15px;text-decoration:none}
  .btn:hover{opacity:.92}
  .conta{margin-top:14px;font-size:12px;color:#94A3B8}
  .barra{height:4px;border-radius:4px;background:#E2E8F0;overflow:hidden;margin-top:8px}
  .barra i{display:block;height:100%;width:100%;background:linear-gradient(90deg,#06B6D4,#7C3AED);animation:enche ${segundos}s linear forwards;transform-origin:left}
  @keyframes enche{from{transform:scaleX(0)}to{transform:scaleX(1)}}
  @media (prefers-color-scheme:dark){
    body{background:#0F172A;color:#F8FAFC}.card{background:#1E293B;border-color:#334155}.barra{background:#334155}p,.sub{color:#94A3B8}
  }
</style>
</head>
<body>
  <main class="card">
    <img class="logo" src="/logo.png" alt="" onerror="this.style.display='none'">
    <div class="marca">DeCaires 3D</div>
    <div class="sub">Sistema de gestão</div>
    <div class="cadeado" aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
    </div>
    <h1>Acesso restrito</h1>
    <p>${esc(mensagem)}</p>
    <a class="btn" href="/login">Ir para o login →</a>
    <div class="conta">Levando você para o login em <span id="s">${segundos}</span>s…</div>
    <div class="barra"><i></i></div>
  </main>
  <script>
    (function(){var n=${segundos},el=document.getElementById('s');var t=setInterval(function(){n--;if(el)el.textContent=String(Math.max(n,0));if(n<=0){clearInterval(t);location.replace('/login')}},1000)})()
  </script>
</body>
</html>`
}

/** Responde "sem acesso": página bonita pra quem abriu no navegador, JSON pro sistema. */
function negar(req: VercelRequest, res: VercelResponse, status: number, mensagem: string) {
  if (abriuNoNavegador(req)) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.status(status).send(paginaSemLogin(mensagem))
    return
  }
  res.status(status).json({ error: mensagem })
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
    negar(req, res, 401, 'Faça login pra usar o sistema.')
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
    negar(req, res, 401, motivo === 'e-mail sem permissão' ? 'Este e-mail não tem acesso ao sistema.' : 'Sessão expirada. Entre de novo.')
    return null
  }
}
