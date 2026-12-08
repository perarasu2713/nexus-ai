import { useCallback, useEffect, useState } from 'react'
import {
  BrainCircuit,
  Server,
  Activity,
  RefreshCw,
  CheckCircle2,
  XCircle,
  MessageSquare,
  Files,
  LogOut,
  Loader2,
  KeyRound,
  MonitorSmartphone,
  UserPlus,
  Users,
  Settings,
} from 'lucide-react'

import { checkBackendHealth } from './services/api'
import { onSessionExpired } from './services/session'
import {
  logoutUser,
  restoreSession,
  type AuthUser,
} from './services/authService'
import ChatWindow from './components/chat/ChatWindow'
import DocumentLibrary from './components/documents/DocumentLibrary'
import DocumentUpload from './components/documents/DocumentUpload'
import AuthPage from './components/auth/AuthPage'
import ChangePasswordDialog from './components/auth/ChangePasswordDialog'
import EmailVerificationBanner from './components/auth/EmailVerificationBanner'
import SessionsDialog from './components/auth/SessionsDialog'
import WorkspaceSwitcher, {
  rememberWorkspace,
} from './components/workspaces/WorkspaceSwitcher'
import InviteDialog from './components/invitations/InviteDialog'
import MembersDialog from './components/workspaces/MembersDialog'
import WorkspaceSettingsDialog from './components/workspaces/WorkspaceSettingsDialog'
import type {
  WorkspaceRole,
  WorkspaceSummary,
} from './services/workspaceService'

// Keys used by the previous sessionStorage-based login. Removed on start.
const LEGACY_STORAGE_KEYS = ['nexus_user', 'nexus_token', 'nexus_workspace_id']

function App() {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [workspaceId, setWorkspaceId] = useState<string | null>(null)
  const [workspaceRole, setWorkspaceRole] = useState<WorkspaceRole | null>(null)
  const [workspaceName, setWorkspaceName] = useState('')
  const [inviteOpen, setInviteOpen] = useState(false)
  const [membersOpen, setMembersOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [restoringSession, setRestoringSession] = useState(true)

  const [status, setStatus] = useState('Checking...')
  const [loading, setLoading] = useState(true)
  const [selectedDocumentId, setSelectedDocumentId] =
    useState<string | null>(null)
  const [libraryVersion, setLibraryVersion] = useState(0)
  const [changePasswordOpen, setChangePasswordOpen] = useState(false)
  const [sessionsOpen, setSessionsOpen] = useState(false)

  const resetSessionState = () => {
    setUser(null)
    setWorkspaceId(null)
    setWorkspaceRole(null)
    setWorkspaceName('')
    setInviteOpen(false)
    setMembersOpen(false)
    setSettingsOpen(false)
    setSelectedDocumentId(null)
    setChangePasswordOpen(false)
    setSessionsOpen(false)
  }

  // Restore the session from the refresh cookie after a page reload.
  useEffect(() => {
    LEGACY_STORAGE_KEYS.forEach((key) => sessionStorage.removeItem(key))

    let cancelled = false

    restoreSession()
      .then((response) => {
        if (cancelled) return
        setUser(response.data.user)
        setWorkspaceId(response.data.workspace.id)
      })
      .catch(() => {
        // No valid session: show the sign-in page.
      })
      .finally(() => {
        if (!cancelled) setRestoringSession(false)
      })

    return () => {
      cancelled = true
    }
  }, [])

  // If the session can't be renewed (expired, ended elsewhere), sign out.
  useEffect(() => {
    onSessionExpired(resetSessionState)
    return () => onSessionExpired(null)
  }, [])

  const checkConnection = async () => {
    setLoading(true)

    try {
      const data = await checkBackendHealth()
      setStatus(data.status === 'healthy' ? 'Connected' : 'Degraded')
    } catch (error) {
      console.error('Backend connection failed:', error)
      setStatus('Offline')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void checkConnection()
  }, [])

  const handleAuthenticated = (
    authenticatedUser: AuthUser,
    _token: string,
    workspace: { id: string; name: string }
  ) => {
    // The access token is already held in memory by authService.
    setUser(authenticatedUser)
    setWorkspaceId(workspace.id)
  }

  // Switching workspace: documents, selection and chat all follow it.
  const handleSelectWorkspace = useCallback(
    (workspace: WorkspaceSummary) => {
      setWorkspaceId(workspace.id)
      setWorkspaceRole(workspace.role)
      setWorkspaceName(workspace.name)
      setSelectedDocumentId(null)
      setLibraryVersion((version) => version + 1)

      if (user) rememberWorkspace(user.id, workspace.id)
    },
    [user]
  )

  const handleLogout = async () => {
    try {
      await logoutUser()
    } catch (error) {
      console.error('Sign-out request failed:', error)
    } finally {
      resetSessionState()
    }
  }

  if (restoringSession) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#08090d] text-gray-400">
        <div className="flex items-center gap-3 text-sm">
          <Loader2 size={18} className="animate-spin text-violet-400" />
          Restoring your session...
        </div>
      </main>
    )
  }

  if (!user || !workspaceId) {
    return <AuthPage onAuthenticated={handleAuthenticated} />
  }

  const connected = status === 'Connected'

  return (
    <main className="min-h-screen bg-[#08090d] text-white">
      <div className="mx-auto max-w-6xl px-6 py-12">

        {/* HEADER */}
        <header className="flex flex-wrap items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <div className="rounded-xl bg-violet-500/10 p-3">
              <BrainCircuit size={30} className="text-violet-400" />
            </div>

            <div>
              <h1 className="text-2xl font-bold">NEXUS AI</h1>
              <p className="text-sm text-gray-500">
                Enterprise Knowledge Intelligence
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <WorkspaceSwitcher
              key={user.id}
              userId={user.id}
              currentWorkspaceId={workspaceId}
              onSelect={handleSelectWorkspace}
            />

            <div className="text-right">
              <p className="text-sm font-semibold">{user.full_name}</p>
              <p className="text-xs text-gray-500">{user.email}</p>
            </div>

            <button
              onClick={() => setMembersOpen(true)}
              className="flex items-center gap-2 rounded-lg border border-white/10 px-4 py-2 text-sm transition hover:bg-white/10"
            >
              <Users size={16} />
              Members
            </button>

            {(workspaceRole === 'owner' || workspaceRole === 'admin') && (
              <button
                onClick={() => setSettingsOpen(true)}
                aria-label="Workspace settings"
                className="flex items-center gap-2 rounded-lg border border-white/10 px-4 py-2 text-sm transition hover:bg-white/10"
              >
                <Settings size={16} />
                Settings
              </button>
            )}

            {(workspaceRole === 'owner' || workspaceRole === 'admin') && (
              <button
                onClick={() => setInviteOpen(true)}
                className="flex items-center gap-2 rounded-lg border border-violet-500/30 bg-violet-500/10 px-4 py-2 text-sm text-violet-200 transition hover:bg-violet-500/20"
              >
                <UserPlus size={16} />
                Invite
              </button>
            )}

            <button
              onClick={() => setSessionsOpen(true)}
              className="flex items-center gap-2 rounded-lg border border-white/10 px-4 py-2 text-sm transition hover:bg-white/10"
            >
              <MonitorSmartphone size={16} />
              Sessions
            </button>

            <button
              onClick={() => setChangePasswordOpen(true)}
              className="flex items-center gap-2 rounded-lg border border-white/10 px-4 py-2 text-sm transition hover:bg-white/10"
            >
              <KeyRound size={16} />
              Change password
            </button>

            <button
              onClick={() => void handleLogout()}
              className="flex items-center gap-2 rounded-lg border border-white/10 px-4 py-2 text-sm transition hover:bg-white/10"
            >
              <LogOut size={16} />
              Logout
            </button>
          </div>
        </header>

        {/* EMAIL VERIFICATION */}
        {!user.email_verified && (
          <EmailVerificationBanner
            email={user.email}
            onVerified={() =>
              setUser((current) =>
                current ? { ...current, email_verified: true } : current
              )
            }
          />
        )}

        {/* HERO SECTION */}
        <section className="mt-20 max-w-3xl">
          <p className="text-sm font-medium tracking-widest text-violet-400">
            INTELLIGENT DOCUMENT SYSTEM
          </p>

          <h2 className="mt-5 text-5xl font-bold leading-tight">
            Your knowledge.
            <span className="block bg-gradient-to-r from-violet-400 to-blue-400 bg-clip-text text-transparent">
              Connected with AI.
            </span>
          </h2>

          <p className="mt-6 max-w-xl leading-7 text-gray-400">
            Interact with your enterprise documents using
            Retrieval Augmented Generation. Ask questions,
            discover relevant information and explore
            source-backed AI responses.
          </p>
        </section>

        {/* INFRASTRUCTURE STATUS */}
        <section className="mt-16">
          <div className="mb-6 flex items-center justify-between">
            <h3 className="font-semibold">Infrastructure Status</h3>

            <button
              onClick={checkConnection}
              disabled={loading}
              className="flex items-center gap-2 rounded-lg border border-white/10 px-4 py-2 text-sm transition hover:bg-white/10"
            >
              <RefreshCw
                size={15}
                className={loading ? 'animate-spin' : ''}
              />
              Refresh
            </button>
          </div>

          <div className="grid gap-5 md:grid-cols-2">

            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-7">
              <div className="flex justify-between">
                <Server size={25} className="text-violet-400" />

                {loading ? (
                  <span className="text-sm text-yellow-400">Checking</span>
                ) : connected ? (
                  <CheckCircle2 className="text-emerald-400" />
                ) : (
                  <XCircle className="text-red-400" />
                )}
              </div>

              <h3 className="mt-7 text-xl font-semibold">FastAPI Backend</h3>
              <p className="mt-2 text-sm text-gray-500">
                Python API infrastructure
              </p>

              <p className={`mt-5 text-sm font-medium ${
                connected ? 'text-emerald-400' : 'text-red-400'
              }`}>
                {status}
              </p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-7">
              <Activity size={25} className="text-blue-400" />

              <h3 className="mt-7 text-xl font-semibold">Application</h3>
              <p className="mt-2 text-sm text-gray-500">
                React frontend infrastructure
              </p>

              <p className="mt-5 text-sm font-medium text-emerald-400">
                Running
              </p>
            </div>

          </div>
        </section>

        {/* DOCUMENT LIBRARY */}
        <section id="documents" className="mt-20">
          <div className="mb-7">
            <div className="flex items-center gap-3">
              <Files className="text-violet-400" size={23} />
              <h2 className="text-2xl font-bold">Knowledge Base</h2>
            </div>

            <p className="mt-3 text-sm text-gray-500">
              View and manage your uploaded enterprise documents.
            </p>
          </div>

          {workspaceRole === 'viewer' ? (
            <p className="rounded-xl border border-white/10 bg-white/[0.03] px-5 py-4 text-sm text-gray-400">
              You have view-only access to this workspace. Ask an admin for
              editor access to upload documents.
            </p>
          ) : (
            <DocumentUpload
              workspaceId={workspaceId}
              onUploadComplete={() => setLibraryVersion((version) => version + 1)}
            />
          )}

          <div className="mt-8">
            <DocumentLibrary
              key={`${workspaceId}:${libraryVersion}`}
              workspaceId={workspaceId}
              selectedDocumentId={selectedDocumentId}
              onSelectDocument={setSelectedDocumentId}
            />
          </div>
        </section>

        {/* AI CHAT */}
        <section id="ai-chat" className="mt-24">
          <div className="mb-7">
            <div className="flex items-center gap-3">
              <MessageSquare className="text-violet-400" size={23} />
              <h2 className="text-2xl font-bold">
                AI Knowledge Assistant
              </h2>
            </div>

            <p className="mt-3 text-sm text-gray-500">
              Ask questions and get intelligent answers from your documents.
            </p>
          </div>

          <ChatWindow
            key={workspaceId}
            workspaceId={workspaceId}
            selectedDocumentId={selectedDocumentId}
          />
        </section>

        <ChangePasswordDialog
          open={changePasswordOpen}
          onClose={() => setChangePasswordOpen(false)}
        />

        <SessionsDialog
          open={sessionsOpen}
          onClose={() => setSessionsOpen(false)}
        />

        <MembersDialog
          open={membersOpen}
          onClose={() => setMembersOpen(false)}
          workspaceId={workspaceId}
          workspaceName={workspaceName}
          onLeft={() => {
            // Forget the left workspace and reload into the default one.
            if (user) rememberWorkspace(user.id, '')
            window.location.assign('/')
          }}
        />

        {(workspaceRole === 'owner' || workspaceRole === 'admin') && (
          <WorkspaceSettingsDialog
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            workspaceId={workspaceId}
            myRole={workspaceRole}
            onChanged={() => window.location.reload()}
            onDeleted={() => {
              // Forget the deleted workspace and reload into the default one.
              if (user) rememberWorkspace(user.id, '')
              window.location.assign('/')
            }}
          />
        )}

        {(workspaceRole === 'owner' || workspaceRole === 'admin') && (
          <InviteDialog
            open={inviteOpen}
            onClose={() => setInviteOpen(false)}
            workspaceId={workspaceId}
            workspaceName={workspaceName}
            myRole={workspaceRole}
          />
        )}

        <footer className="mt-24 border-t border-white/10 pt-6 text-xs text-gray-600">
          NEXUS AI © 2026

          <span className="float-right">
            Intelligent systems. Connected knowledge.
          </span>
        </footer>

      </div>
    </main>
  )
}

export default App