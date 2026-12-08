import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react'
import {
  AlertTriangle,
  ArchiveRestore,
  CheckCircle2,
  Crown,
  Loader2,
  Settings,
  X,
} from 'lucide-react'

import { listMembers, type WorkspaceMemberInfo } from '../../services/memberService'
import {
  deleteWorkspace,
  getWorkspace,
  listDeletedWorkspaces,
  restoreWorkspace,
  transferOwnership,
  updateWorkspace,
  type DeletedWorkspace,
  type WorkspaceRole,
} from '../../services/workspaceService'
import { getErrorMessage } from '../../utils/apiError'

interface WorkspaceSettingsDialogProps {
  open: boolean
  onClose: () => void
  workspaceId: string
  myRole: WorkspaceRole
  /** Reload the app after a change that affects names, roles or the list. */
  onChanged: () => void
  /** Called after this workspace is deleted. */
  onDeleted: () => void
}

const inputClass =
  'w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm text-white outline-none transition placeholder:text-gray-600 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20'

function Section({
  title,
  children,
  danger = false,
}: {
  title: string
  children: ReactNode
  danger?: boolean
}) {
  return (
    <section
      className={`rounded-2xl border p-5 ${
        danger ? 'border-red-500/25 bg-red-500/[0.04]' : 'border-white/10 bg-white/[0.02]'
      }`}
    >
      <h3
        className={`mb-4 text-sm font-semibold tracking-wide ${
          danger ? 'text-red-300' : 'text-gray-200'
        }`}
      >
        {title}
      </h3>
      {children}
    </section>
  )
}

function Feedback({ message, error }: { message: string; error: string }) {
  if (error) {
    return (
      <p role="alert" className="mt-3 text-sm text-red-400">
        {error}
      </p>
    )
  }
  if (message) {
    return (
      <p role="status" className="mt-3 flex items-center gap-2 text-sm text-emerald-400">
        <CheckCircle2 size={15} />
        {message}
      </p>
    )
  }
  return null
}

/**
 * Confirmation and password inputs that browsers must not autofill.
 * Browsers skip read-only fields, so the field becomes editable only
 * when the user clicks or tabs into it.
 */
function NoAutofillInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const [armed, setArmed] = useState(false)

  return (
    <input
      {...props}
      readOnly={!armed}
      onFocus={(event) => {
        setArmed(true)
        props.onFocus?.(event)
      }}
    />
  )
}

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

export default function WorkspaceSettingsDialog({
  open,
  onClose,
  workspaceId,
  myRole,
  onChanged,
  onDeleted,
}: WorkspaceSettingsDialogProps) {
  const isOwner = myRole === 'owner'

  // General
  const [name, setName] = useState('')
  const [currentName, setCurrentName] = useState('')
  const [description, setDescription] = useState('')
  const [savingGeneral, setSavingGeneral] = useState(false)
  const [generalMsg, setGeneralMsg] = useState('')
  const [generalErr, setGeneralErr] = useState('')

  // Transfer
  const [members, setMembers] = useState<WorkspaceMemberInfo[]>([])
  const [newOwnerId, setNewOwnerId] = useState('')
  const [transferPassword, setTransferPassword] = useState('')
  const [transferring, setTransferring] = useState(false)
  const [transferErr, setTransferErr] = useState('')

  // Delete
  const [confirmName, setConfirmName] = useState('')
  const [deletePassword, setDeletePassword] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [deleteErr, setDeleteErr] = useState('')

  // Recently deleted
  const [deleted, setDeleted] = useState<DeletedWorkspace[]>([])
  const [restoringId, setRestoringId] = useState<string | null>(null)
  const [restoreMsg, setRestoreMsg] = useState('')
  const [restoreErr, setRestoreErr] = useState('')

  const load = useCallback(async () => {
    try {
      const workspace = await getWorkspace(workspaceId)
      setName(workspace.name)
      setCurrentName(workspace.name)
      setDescription(workspace.description ?? '')
    } catch (err) {
      setGeneralErr(getErrorMessage(err, 'Could not load workspace settings.'))
    }

    if (isOwner) {
      try {
        const result = await listMembers(workspaceId)
        setMembers(result.members.filter((member) => !member.is_me))
      } catch {
        setMembers([])
      }
    }

    try {
      setDeleted(await listDeletedWorkspaces())
    } catch {
      setDeleted([])
    }
  }, [workspaceId, isOwner])

  useEffect(() => {
    if (!open) return
    setGeneralMsg('')
    setGeneralErr('')
    setNewOwnerId('')
    setTransferPassword('')
    setTransferErr('')
    setConfirmName('')
    setDeletePassword('')
    setDeleteErr('')
    setRestoreMsg('')
    setRestoreErr('')
    void load()
  }, [open, load])

  useEffect(() => {
    if (!open) return
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [open, onClose])

  if (!open) return null

  const handleSaveGeneral = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setGeneralMsg('')
    setGeneralErr('')

    if (name.trim().length < 2) {
      setGeneralErr('Workspace name must be at least 2 characters.')
      return
    }

    setSavingGeneral(true)
    try {
      const updated = await updateWorkspace(workspaceId, {
        name: name.trim(),
        description: description.trim() || null,
      })
      const renamed = updated.name !== currentName
      setCurrentName(updated.name)
      setName(updated.name)
      setGeneralMsg('Saved.')
      // The switcher shows the name, so refresh the app after a rename.
      if (renamed) onChanged()
    } catch (err) {
      setGeneralErr(getErrorMessage(err, 'Could not save the changes.'))
    } finally {
      setSavingGeneral(false)
    }
  }

  const handleTransfer = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setTransferErr('')

    if (!newOwnerId) {
      setTransferErr('Choose the new owner.')
      return
    }
    if (!transferPassword) {
      setTransferErr('Enter your password to confirm.')
      return
    }

    setTransferring(true)
    try {
      await transferOwnership(workspaceId, newOwnerId, transferPassword)
      onChanged()
    } catch (err) {
      setTransferErr(getErrorMessage(err, 'Could not transfer ownership.'))
      setTransferring(false)
    }
  }

  const handleDelete = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setDeleteErr('')

    if (confirmName !== currentName) {
      setDeleteErr('Type the workspace name exactly as shown.')
      return
    }
    if (!deletePassword) {
      setDeleteErr('Enter your password to confirm.')
      return
    }

    setDeleting(true)
    try {
      await deleteWorkspace(workspaceId, confirmName, deletePassword)
      onDeleted()
    } catch (err) {
      setDeleteErr(getErrorMessage(err, 'Could not delete the workspace.'))
      setDeleting(false)
    }
  }

  const handleRestore = async (id: string) => {
    setRestoringId(id)
    setRestoreMsg('')
    setRestoreErr('')
    try {
      const response = await restoreWorkspace(id)
      setRestoreMsg(`${response.message} Reloading...`)
      onChanged()
    } catch (err) {
      setRestoreErr(getErrorMessage(err, 'Could not restore the workspace.'))
      setRestoringId(null)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="workspace-settings-title"
        onClick={(event) => event.stopPropagation()}
        className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-white/10 bg-[#101019] p-7 shadow-2xl shadow-violet-950/30 sm:p-8"
      >
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <div className="mb-2 flex items-center gap-2 text-violet-400">
              <Settings size={18} />
              <p className="text-sm font-medium tracking-widest">WORKSPACE SETTINGS</p>
            </div>
            <h2 id="workspace-settings-title" className="text-2xl font-bold">
              {currentName || 'Workspace'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-2 text-gray-400 transition hover:bg-white/10 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <div className="space-y-5">
          {/* GENERAL */}
          <Section title="General">
            <form onSubmit={handleSaveGeneral} className="space-y-4">
              <div>
                <label htmlFor="ws-name" className="mb-2 block text-sm text-gray-300">
                  Name
                </label>
                <input
                  id="ws-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={150}
                  required
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="ws-description" className="mb-2 block text-sm text-gray-300">
                  Description <span className="text-gray-600">(optional)</span>
                </label>
                <textarea
                  id="ws-description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={500}
                  rows={2}
                  className={`${inputClass} resize-none`}
                />
              </div>
              <button
                type="submit"
                disabled={savingGeneral}
                className="flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-semibold transition hover:bg-violet-500 disabled:opacity-60"
              >
                {savingGeneral && <Loader2 size={15} className="animate-spin" />}
                Save changes
              </button>
            </form>
            <Feedback message={generalMsg} error={generalErr} />
          </Section>

          {/* TRANSFER OWNERSHIP */}
          {isOwner && (
            <Section title="Transfer ownership">
              <p className="mb-4 text-sm leading-6 text-gray-400">
                The new owner gets full control, including deleting the workspace.
                You will stay in the workspace as an admin.
              </p>
              {members.length === 0 ? (
                <p className="text-sm text-gray-500">
                  Invite someone first. The new owner must already be a member.
                </p>
              ) : (
                <form onSubmit={handleTransfer} className="space-y-4">
                  <select
                    value={newOwnerId}
                    onChange={(e) => setNewOwnerId(e.target.value)}
                    aria-label="New owner"
                    className={`${inputClass} [&>option]:bg-[#101019]`}
                  >
                    <option value="">Choose the new owner…</option>
                    {members.map((member) => (
                      <option key={member.user_id} value={member.user_id}>
                        {member.full_name} ({member.email}) · {member.role}
                      </option>
                    ))}
                  </select>
                  <NoAutofillInput
                    type="password"
                    name="transfer-confirm-password"
                    value={transferPassword}
                    onChange={(e) => setTransferPassword(e.target.value)}
                    placeholder="Your password"
                    autoComplete="current-password"
                    className={inputClass}
                  />
                  <button
                    type="submit"
                    disabled={transferring}
                    className="flex items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-5 py-2.5 text-sm font-semibold text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-60"
                  >
                    {transferring ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <Crown size={15} />
                    )}
                    Transfer ownership
                  </button>
                </form>
              )}
              <Feedback message="" error={transferErr} />
            </Section>
          )}

          {/* DANGER ZONE */}
          {isOwner && (
            <Section title="Danger zone" danger>
              <div className="mb-4 flex items-start gap-3 text-sm leading-6 text-gray-400">
                <AlertTriangle size={18} className="mt-0.5 shrink-0 text-red-400" />
                <p>
                  Deleting hides this workspace from all members immediately. Its
                  documents are kept and you can restore it for 30 days.
                </p>
              </div>
              <form onSubmit={handleDelete} className="space-y-4">
                <div>
                  <label htmlFor="ws-confirm" className="mb-2 block text-sm text-gray-300">
                    Type <span className="font-semibold text-white">{currentName}</span> to
                    confirm
                  </label>
                  <NoAutofillInput
                    id="ws-confirm"
                    name="workspace-delete-confirm"
                    value={confirmName}
                    onChange={(e) => setConfirmName(e.target.value)}
                    autoComplete="off"
                    className={inputClass}
                  />
                </div>
                <NoAutofillInput
                  type="password"
                  name="delete-confirm-password"
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  placeholder="Your password"
                  autoComplete="current-password"
                  className={inputClass}
                />
                <button
                  type="submit"
                  disabled={deleting || confirmName !== currentName}
                  className="flex items-center gap-2 rounded-xl bg-red-500/90 px-5 py-2.5 text-sm font-semibold transition hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {deleting && <Loader2 size={15} className="animate-spin" />}
                  Delete workspace
                </button>
              </form>
              <Feedback message="" error={deleteErr} />
            </Section>
          )}

          {/* RECENTLY DELETED */}
          <Section title="Recently deleted (your workspaces)">
            {deleted.length === 0 ? (
              <p className="text-sm text-gray-500">No deleted workspaces.</p>
            ) : (
              <ul className="space-y-2">
                {deleted.map((workspace) => (
                  <li
                    key={workspace.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3"
                  >
                    <div>
                      <p className="text-sm font-medium">{workspace.name}</p>
                      <p className="text-xs text-gray-500">
                        Deleted {formatDate(workspace.deleted_at)} · restore until{' '}
                        {formatDate(workspace.restore_until)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRestore(workspace.id)}
                      disabled={restoringId !== null}
                      className="flex items-center gap-2 rounded-lg border border-emerald-500/30 px-3 py-1.5 text-xs text-emerald-300 transition hover:bg-emerald-500/10 disabled:opacity-60"
                    >
                      {restoringId === workspace.id ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <ArchiveRestore size={13} />
                      )}
                      Restore
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <Feedback message={restoreMsg} error={restoreErr} />
          </Section>
        </div>
      </div>
    </div>
  )
}