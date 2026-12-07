
import { useEffect, useState } from 'react'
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
} from 'lucide-react'

import { checkBackendHealth } from './services/api'
import ChatWindow from './components/chat/ChatWindow'
import DocumentLibrary from './components/documents/DocumentLibrary'
import DocumentUpload from './components/documents/DocumentUpload'
import AuthPage from './components/auth/AuthPage'
import type { AuthUser } from './services/authService'



function App() {
  const [user, setUser] = useState<AuthUser | null>(() => {
  const savedUser = sessionStorage.getItem('nexus_user')
  return savedUser ? JSON.parse(savedUser) as AuthUser : null
})

const [workspaceId, setWorkspaceId] = useState<string | null>(
  () => sessionStorage.getItem('nexus_workspace_id')
)

  const [status, setStatus] = useState('Checking...')
  const [loading, setLoading] = useState(true)
  const [selectedDocumentId, setSelectedDocumentId] =
    useState<string | null>(null)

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
  token: string,
  workspace: { id: string; name: string }
) => {
  sessionStorage.setItem('nexus_user', JSON.stringify(authenticatedUser))
  sessionStorage.setItem('nexus_token', token)
  sessionStorage.setItem('nexus_workspace_id', workspace.id)

  setUser(authenticatedUser)
  setWorkspaceId(workspace.id)
}

  const handleLogout = () => {
  sessionStorage.removeItem('nexus_user')
  sessionStorage.removeItem('nexus_token')
  sessionStorage.removeItem('nexus_workspace_id')

  setUser(null)
  setWorkspaceId(null)
  setSelectedDocumentId(null)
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

          <div className="flex items-center gap-4">
            <div className="text-right">
              <p className="text-sm font-semibold">{user.full_name}</p>
              <p className="text-xs text-gray-500">{user.email}</p>
            </div>

            <button
              onClick={handleLogout}
              className="flex items-center gap-2 rounded-lg border border-white/10 px-4 py-2 text-sm transition hover:bg-white/10"
            >
              <LogOut size={16} />
              Logout
            </button>
          </div>
        </header>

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

          {workspaceId && (
  <>
    <DocumentUpload
      workspaceId={workspaceId}
      onUploadComplete={() => window.location.reload()}
    />

    <div className="mt-8">
      <DocumentLibrary
        workspaceId={workspaceId}
        selectedDocumentId={selectedDocumentId}
        onSelectDocument={setSelectedDocumentId}
      />
    </div>
  </>
)}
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

          <ChatWindow selectedDocumentId={selectedDocumentId} />
        </section>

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
