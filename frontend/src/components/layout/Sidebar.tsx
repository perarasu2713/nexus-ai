import { useEffect, useRef, useState } from 'react'
import {
  Activity,
  Bot,
  BrainCircuit,
  Files,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  MonitorSmartphone,
  Orbit,
  Settings,
  Table2,
  UserPlus,
  Users,
  X,
} from 'lucide-react'

import WorkspaceSwitcher from '../workspaces/WorkspaceSwitcher'
import type { AuthUser } from '../../services/authService'
import type { WorkspaceRole, WorkspaceSummary } from '../../services/workspaceService'

export type Page = 'dashboard' | 'chat' | 'agent' | 'extract' | 'documents' | 'quiz' | 'galaxy' | 'activity'

interface SidebarProps {
  user: AuthUser
  workspaceId: string
  workspaceRole: WorkspaceRole | null
  page: Page
  backendOnline: boolean | null
  open: boolean
  onClose: () => void
  onNavigate: (page: Page) => void
  onSelectWorkspace: (workspace: WorkspaceSummary) => void
  onOpenMembers: () => void
  onOpenInvite: () => void
  onOpenSettings: () => void
  onOpenSessions: () => void
  onOpenChangePassword: () => void
  onLogout: () => void
}

const NAV: { page: Page; label: string; icon: typeof LayoutDashboard; badge?: string }[] = [
  { page: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { page: 'chat', label: 'AI Chat', icon: MessageSquare },
  { page: 'agent', label: 'Research Agent', icon: Bot, badge: 'AI' },
  { page: 'extract', label: 'Extraction Studio', icon: Table2, badge: 'NEW' },
  { page: 'documents', label: 'Documents', icon: Files },
  { page: 'quiz', label: 'Quiz Lab', icon: GraduationCap },
  { page: 'galaxy', label: 'Knowledge Galaxy', icon: Orbit, badge: '3D' },
  { page: 'activity', label: 'Activity', icon: Activity },
]

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join('') || '?'
  )
}

export default function Sidebar({
  user,
  workspaceId,
  workspaceRole,
  page,
  backendOnline,
  open,
  onClose,
  onNavigate,
  onSelectWorkspace,
  onOpenMembers,
  onOpenInvite,
  onOpenSettings,
  onOpenSessions,
  onOpenChangePassword,
  onLogout,
}: SidebarProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const isAdmin = workspaceRole === 'owner' || workspaceRole === 'admin'

  useEffect(() => {
    if (!menuOpen) return
    const handleClick = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [menuOpen])

  const navButton = (
    key: string,
    label: string,
    Icon: typeof LayoutDashboard,
    onClick: () => void,
    active = false,
    badge?: string
  ) => (
    <button
      key={key}
      type="button"
      onClick={onClick}
      className={`group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition ${
        active
          ? 'bg-gradient-to-r from-violet-500/20 to-blue-500/5 text-white'
          : 'text-gray-400 hover:bg-white/[0.04] hover:text-white'
      }`}
    >
      {active && (
        <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-gradient-to-b from-violet-400 to-cyan-400" />
      )}
      <Icon
        size={18}
        className={active ? 'text-violet-300' : 'text-gray-500 transition group-hover:text-gray-300'}
      />
      {label}
      {badge && (
        <span className="ml-auto rounded-md bg-gradient-to-r from-fuchsia-500 to-violet-500 px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-wider text-white shadow-[0_0_12px_rgb(217_70_239/0.5)]">
          {badge}
        </span>
      )}
    </button>
  )

  return (
    <>
      {/* Mobile backdrop */}
      {open && (
        <div className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm lg:hidden" onClick={onClose} />
      )}

      <aside
        className={`glass-strong fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-y-0 border-l-0 transition-transform duration-300 lg:static lg:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand */}
        <div className="flex items-center justify-between px-5 pb-4 pt-6">
          <div className="flex items-center gap-3">
            <div className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-blue-600 shadow-lg shadow-violet-900/40">
              <BrainCircuit size={22} className="text-white" />
            </div>
            <div>
              <p className="text-[15px] font-bold tracking-wide text-white">NEXUS AI</p>
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-gray-500">
                Doc Intelligence
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="rounded-lg p-2 text-gray-400 hover:bg-white/10 lg:hidden"
          >
            <X size={18} />
          </button>
        </div>

        {/* Workspace */}
        <div className="px-4 pb-4 [&>div>button]:w-full [&>div>button]:max-w-none [&>div>button]:rounded-xl [&>div>button]:bg-white/[0.03] [&>div>button]:py-2.5">
          <WorkspaceSwitcher
            key={user.id}
            userId={user.id}
            currentWorkspaceId={workspaceId}
            onSelect={onSelectWorkspace}
          />
        </div>

        <nav className="flex-1 space-y-6 overflow-y-auto px-3">
          <div className="space-y-1">
            <p className="px-3 pb-1 font-mono text-[10px] uppercase tracking-[0.2em] text-gray-600">
              Workspace
            </p>
            {NAV.map((item) =>
              navButton(item.page, item.label, item.icon, () => onNavigate(item.page), page === item.page, item.badge)
            )}
          </div>

          <div className="space-y-1">
            <p className="px-3 pb-1 font-mono text-[10px] uppercase tracking-[0.2em] text-gray-600">
              Team
            </p>
            {navButton('members', 'Members', Users, onOpenMembers)}
            {isAdmin && navButton('invite', 'Invite people', UserPlus, onOpenInvite)}
            {isAdmin && navButton('settings', 'Workspace settings', Settings, onOpenSettings)}
          </div>
        </nav>

        {/* Status + account */}
        <div className="space-y-3 border-t border-white/[0.06] p-4">
          <div className="flex items-center gap-2 rounded-xl bg-white/[0.02] px-3 py-2 font-mono text-[11px] text-gray-500">
            <span
              className={`h-2 w-2 rounded-full ${
                backendOnline === null
                  ? 'bg-gray-500'
                  : backendOnline
                    ? 'animate-pulse-glow bg-emerald-400'
                    : 'bg-red-500'
              }`}
            />
            {backendOnline === null ? 'Checking systems…' : backendOnline ? 'All systems online' : 'Backend offline'}
            <span className="ml-auto text-gray-600">Local AI</span>
          </div>

          <div ref={menuRef} className="relative">
            {menuOpen && (
              <div className="animate-fade-up glass-strong absolute bottom-full left-0 right-0 mb-2 rounded-2xl p-1.5 shadow-2xl shadow-black/60">
                {[
                  { label: 'Active sessions', icon: MonitorSmartphone, action: onOpenSessions },
                  { label: 'Change password', icon: KeyRound, action: onOpenChangePassword },
                ].map(({ label, icon: Icon, action }) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => {
                      setMenuOpen(false)
                      action()
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-gray-300 transition hover:bg-white/[0.06]"
                  >
                    <Icon size={16} className="text-gray-500" />
                    {label}
                  </button>
                ))}
                <div className="my-1 border-t border-white/[0.06]" />
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false)
                    onLogout()
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-red-300 transition hover:bg-red-500/10"
                >
                  <LogOut size={16} />
                  Sign out
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setMenuOpen((value) => !value)}
              className="flex w-full items-center gap-3 rounded-xl p-2 text-left transition hover:bg-white/[0.04]"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500/30 to-cyan-500/20 text-xs font-semibold text-white ring-1 ring-white/10">
                {initials(user.full_name)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-white">{user.full_name}</span>
                <span className="block truncate text-xs text-gray-500">{user.email}</span>
              </span>
            </button>
          </div>
        </div>
      </aside>
    </>
  )
}
