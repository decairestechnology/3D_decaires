import { useEffect, useState } from 'react'
import { sincronizarPreferencias } from '@/lib/settings'
import { Outlet } from 'react-router-dom'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'

export function Layout() {
  const [collapsed, setCollapsed] = useState(false)
  // Configurações valem igual no PC e no celular: ao abrir, puxa do banco se lá estiver mais novo
  const [versaoPrefs, setVersaoPrefs] = useState(0)
  useEffect(() => { sincronizarPreferencias().then(mudou => { if (mudou) setVersaoPrefs(v => v + 1) }) }, [])

  return (
    <div className="flex min-h-screen">
      <Sidebar collapsed={collapsed} onToggle={() => setCollapsed(c => !c)} />
      <main className="flex-1 px-5 py-5 w-full min-w-0">
        <Topbar />
        <Outlet key={versaoPrefs} />
      </main>
    </div>
  )
}
