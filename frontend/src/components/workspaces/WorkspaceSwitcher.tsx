import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import {
  Building2,
  Check,
  ChevronDown,
  Loader2,
  Plus,
  X,
} from 'lucide-react'

import {
  createWorkspace,
  listWorkspaces,
  type WorkspaceSummary,
} from '../../services/workspaceService'
import { getErrorMessage } from '../../utils/apiError'

interface WorkspaceSwitcherProps {
  userId: string
  currentWorkspaceId: string
  onSelect: (workspace: WorkspaceSummary) => void
}

const ROLE_LABEL: Record<WorkspaceSummary['role'], string> = {
  owner: 'Owner',
  admin: 'Admin',
  editor: 'Editor',
  viewer: 'Viewer',
}

// Only the workspace ID is remembered (per user), never any content.
const storageKey = (userId: string) => `nexus_last_workspace:${userId}`

function readRememberedWorkspace(userId: string): string | null {
  try {
    return window.localStorage.getItem(storageKey(userId))
  } catch {
    return null
  }
}

export function rememberWorkspace(userId: string, workspaceId: string): void {
  try {
    window.localStorage.setItem(storageKey(userId), workspaceId)
  } catch {
    // Storage can be unavailable (private mode); remembering is optional.
  }
}

const inputClass =
  'w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm text-white outline-none transition placeholder:text-gray-600 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20'

export default function WorkspaceSwitcher({
  userId,
  currentWorkspaceId,
  onSelect,
}: WorkspaceSwitcherProps) {
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([])
  const [menuOpen, setMenuOpen] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [initialised, setInitialised] = useState(false)

  const menuRef = useRef<HTMLDivElement>(null)

  const load = useCallback(async (): Promise<WorkspaceSummary[]> => {
    try {
      const list = await listWorkspaces()
      setWorkspaces(list)
      setLoadError('')
      return list
    } catch (err) {
      setLoadError(getErrorMessage(err, 'Could not load workspaces.'))
      return []
    }
  }, [])

  // First load: restore the last workspace this user had open, or fall
  // back to the first one if the current workspace is no longer available.
  useEffect(() => {
    if (initialised) return

    void load().then((list) => {
      setInitialised(true)
      if (list.length === 0) return

      const remembered = readRememberedWorkspace(userId)
      const rememberedWorkspace = list.find((w) => w.id === remembered)
      const currentWorkspace = list.find((w) => w.id === currentWorkspaceId)

      if (rememberedWorkspace && rememberedWorkspace.id !== currentWorkspaceId) {
        onSelect(rememberedWorkspace)
      } else if (currentWorkspace) {
        onSelect(currentWorkspace)
      } else {
        onSelect(list[0])
      }
    })
  }, [initialised, load, userId, currentWorkspaceId, onSelect])

  // Close the menu on outside click or Escape.
  useEffect(() => {
    if (!menuOpen) return

    const handleClick = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false)
      }
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }

    document.addEventListener('mousedown', handleClick)
    window.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleClick)
      window.removeEventListener('keydown', handleKey)
    }
  }, [menuOpen])

  const current = workspaces.find((w) => w.id === currentWorkspaceId)

  const handlePick = (workspace: WorkspaceSummary) => {
    setMenuOpen(false)
    if (workspace.id !== currentWorkspaceId) onSelect(workspace)
  }

  const handleCreated = async (workspace: WorkspaceSummary) => {
    setCreateOpen(false)
    await load()
    onSelect(workspace)
  }

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setMenuOpen((open) => !open)
          if (!menuOpen) void load()
        }}
        aria-haspopup="listbox"
        aria-expanded={menuOpen}
        className="flex max-w-[260px] items-center gap-3 rounded-lg border border-white/10 px-3 py-2 text-left text-sm transition hover:bg-white/10"
      >
        <Building2 size={16} className="shrink-0 text-violet-400" />
        <span className="min-w-0">
          <span className="block truncate font-medium">
            {current?.name ?? 'Workspace'}
          </span>
          {current && (
            <span className="block text-xs text-gray-500">
              {ROLE_LABEL[current.role]}
            </span>
          )}
        </span>
        <ChevronDown size={15} className="shrink-0 text-gray-500" />
      </button>

      {menuOpen && (
        <div className="absolute left-0 z-40 mt-2 w-80 rounded-2xl border border-white/10 bg-[#101019] p-2 shadow-2xl shadow-black/50">
          <p className="px-3 pb-2 pt-1 text-xs font-medium tracking-widest text-gray-500">
            YOUR WORKSPACES
          </p>

          {loadError && (
            <p role="alert" className="px-3 py-2 text-sm text-red-400">
              {loadError}
            </p>
          )}

          <ul role="listbox" className="max-h-72 overflow-y-auto">
            {workspaces.map((workspace) => {
              const selected = workspace.id === currentWorkspaceId

              return (
                <li key={workspace.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => handlePick(workspace)}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition hover:bg-white/[0.06] ${
                      selected ? 'bg-violet-500/10' : ''
                    }`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {workspace.name}
                      </span>
                      <span className="block text-xs text-gray-500">
                        {ROLE_LABEL[workspace.role]} · {workspace.member_count}{' '}
                        {workspace.member_count === 1 ? 'member' : 'members'}
                      </span>
                    </span>
                    {selected && <Check size={16} className="shrink-0 text-violet-400" />}
                  </button>
                </li>
              )
            })}
          </ul>

          <div className="mt-2 border-t border-white/10 pt-2">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false)
                setCreateOpen(true)
              }}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm text-violet-300 transition hover:bg-white/[0.06]"
            >
              <Plus size={16} />
              New workspace
            </button>
          </div>
        </div>
      )}

      {createOpen && (
        <CreateWorkspaceDialog
          onClose={() => setCreateOpen(false)}
          onCreated={(workspace) => void handleCreated(workspace)}
        />
      )}
    </div>
  )
}

interface CreateWorkspaceDialogProps {
  onClose: () => void
  onCreated: (workspace: WorkspaceSummary) => void
}

function CreateWorkspaceDialog({ onClose, onCreated }: CreateWorkspaceDialogProps) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [onClose, submitting])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')

    const trimmedName = name.trim()

    if (trimmedName.length < 2) {
      setError('Workspace name must be at least 2 characters.')
      return
    }

    setSubmitting(true)

    try {
      const workspace = await createWorkspace({
        name: trimmedName,
        description: description.trim() || undefined,
      })
      onCreated(workspace)
    } catch (err) {
      setError(getErrorMessage(err, 'Could not create the workspace.'))
      setSubmitting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm"
      onClick={() => !submitting && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-workspace-title"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-md rounded-3xl border border-white/10 bg-[#101019] p-7 shadow-2xl shadow-violet-950/30"
      >
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <h2 id="create-workspace-title" className="text-2xl font-bold">
              New workspace
            </h2>
            <p className="mt-2 text-sm text-gray-500">
              A separate knowledge base with its own documents and members.
              You will be its owner.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close"
            className="rounded-lg p-2 text-gray-400 transition hover:bg-white/10 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label htmlFor="workspace-name" className="mb-2 block text-sm text-gray-300">
              Name
            </label>
            <input
              id="workspace-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Marketing Team"
              maxLength={150}
              autoFocus
              required
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="workspace-description" className="mb-2 block text-sm text-gray-300">
              Description <span className="text-gray-600">(optional)</span>
            </label>
            <textarea
              id="workspace-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What is this workspace for?"
              maxLength={500}
              rows={3}
              className={`${inputClass} resize-none`}
            />
          </div>

          {error && (
            <div role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-400">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-xl border border-white/10 px-5 py-3 text-sm transition hover:bg-white/10"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-5 py-3 text-sm font-semibold transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting && <Loader2 size={16} className="animate-spin" />}
              Create workspace
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}