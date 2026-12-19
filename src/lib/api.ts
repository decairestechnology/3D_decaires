// Camada fina pra chamar as funções serverless em /api.
// Toda chamada leva o "crachá" do login (ID token do Firebase): sem ele a API
// recusa (ver api/_lib/auth.ts). O Firebase renova o token sozinho.
// Firebase é carregado só na hora (assim settings/contas podem usar a api sem puxar o login junto)
const carregarLogin = () => Promise.all([import('@/lib/firebase'), import('firebase/auth')])

async function lerErro(res: Response): Promise<string> {
  try {
    const texto = await res.text()
    return `${res.status} ${res.statusText} — ${texto.slice(0, 300)}`
  } catch {
    return `${res.status} ${res.statusText}`
  }
}

/** Token do usuário logado (espera o Firebase terminar de restaurar a sessão). */
async function tokenDoLogin(): Promise<string | null> {
  try {
    const [{ auth }] = await carregarLogin()
    const a = auth as typeof auth & { authStateReady?: () => Promise<void> }
    if (typeof a.authStateReady === 'function') await a.authStateReady()
    const u = a.currentUser
    return u ? await u.getIdToken() : null
  } catch {
    return null
  }
}

let indoProLogin = false
async function chamar(metodo: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<Response> {
  const token = await tokenDoLogin()
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await fetch(path, {
    method: metodo,
    headers,
    cache: metodo === 'GET' ? 'no-store' : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined
  })
  if (!res.ok) {
    const detalhe = await lerErro(res)
    // eslint-disable-next-line no-console
    console.error(`[api] ${metodo} ${path} falhou:`, detalhe)
    // Sessão acabou ou e-mail sem acesso: volta pro login (uma vez só)
    if (res.status === 401 && typeof window !== 'undefined' && !window.location.pathname.startsWith('/login') && !indoProLogin) {
      indoProLogin = true
      try { const [{ auth }, { signOut }] = await carregarLogin(); await signOut(auth) } catch { /* já saiu */ }
      window.location.assign('/login')
    }
    throw new Error(detalhe)
  }
  return res
}

export const api = {
  async get<T>(path: string): Promise<T> {
    return (await chamar('GET', path)).json()
  },
  async post<T>(path: string, body: unknown): Promise<T> {
    return (await chamar('POST', path, body)).json()
  },
  async patch<T>(path: string, body: unknown): Promise<T> {
    return (await chamar('PATCH', path, body)).json()
  },
  async del(path: string): Promise<void> {
    await chamar('DELETE', path)
  }
}
