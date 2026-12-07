import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Crown, Loader2, LogOut, Users, X } from 'lucide-react'

import {
  changeMemberRole,
  leaveWorkspace,
  listMembers,
  removeMember,
  type WorkspaceMemberInfo,
} from '../../services/memberService'
import type { WorkspaceRole } from '../../services/workspaceService'
import { getErrorMessage } from '../../utils/apiError'

interface MembersDialogProps {
  open: boolean
  onClose: () => void
  workspaceId: string
  workspaceName: string
  /** Called after the current user leaves the workspace. */
  onLeft: () => void
}

type EditableRole = Exclude<WorkspaceRole, 'owner'>

const ROLE_LABEL: Record<WorkspaceRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  editor: 'Editor',
  viewer: 'Viewer',
}

/** Mirrors the backend rules so only allowed controls are shown. */
function canManage(myRole: WorkspaceRole, member: WorkspaceMemberInfo): boolean {
  if (member.is_me || member.role === 'owner') return false
  if (myRole === 'owner') return true
  if (myRole === 'admin') return member.role !== 'admin'
  return false
}

export default function MembersDialog({
  open,
  onClose,
  workspaceId,
  workspaceName,
  onLeft,
}: MembersDialogProps) {
  const [members, setMembers] = useState<WorkspaceMemberInfo[]>([])
  const [myRole, setMyRole] = useState<WorkspaceRole>('viewer')
  const [loading, setLoading] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [confirmLeave, setConfirmLeave] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const result = await listMembers(workspaceId)
      setMembers(result.members)
      setMyRole(result.myRole)
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load members.'))
    } finally {
      setLoading(false)
    }
  }, [workspaceId])

  useEffect(() => {
    if (!open) return
    setMessage('')
    setError('')
    setConfirmLeave(false)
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

  const run = async (id: string, action: () => Promise<{ message: string }>) => {
    setBusyId(id)
    setMessage('')
    setError('')
    try {
      const response = await action()
      setMessage(response.message)
      await load()
    } catch (err) {
      setError(getErrorMessage(err, 'The action failed.'))
    } finally {
      setBusyId(null)
    }
  }

  const handleLeave = async () => {
    setBusyId('leave')
    setError('')
    try {
      await leaveWorkspace(workspaceId)
      onLeft()
    } catch (err) {
      setError(getErrorMessage(err, 'Could not leave the workspace.'))
      setBusyId(null)
    }
  }

  const roleChoices: EditableRole[] =
    myRole === 'owner' ? ['admin', 'editor', 'viewer'] : ['editor', 'viewer']

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="members-dialog-title"
        onClick={(event) => event.stopPropagation()}
        className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-white/10 bg-[#101019] p-7 shadow-2xl shadow-violet-950/30 sm:p-8"
      >
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <div className="mb-2 flex items-center gap-2 text-violet-400">
              <Users size={18} />
              <p className="text-sm font-medium tracking-widest">MEMBERS</p>
            </div>
            <h2 id="members-dialog-title" className="text-2xl font-bold">
              {workspaceName}
            </h2>
            <p className="mt-2 text-sm text-gray-500">
              {members.length} {members.length === 1 ? 'member' : 'members'} · you are{' '}
              {ROLE_LABEL[myRole].toLowerCase()}
            </p>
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

        {loading && members.length === 0 ? (
          <p className="flex items-center gap-2 py-6 text-sm text-gray-400">
            <Loader2 size={16} className="animate-spin text-violet-400" /> Loading members...
          </p>
        ) : (
          <ul className="space-y-2">
            {members.map((member) => {
              const manageable = canManage(myRole, member)
              const busy = busyId === member.user_id

              return (
                <li
                  key={member.user_id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {member.full_name}
                      {member.is_me && (
                        <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-xs text-violet-300">
                          You
                        </span>
                      )}
                    </p>
                    <p className="truncate text-xs text-gray-500">{member.email}</p>
                  </div>

                  <div className="flex items-center gap-2">
                    {busy && <Loader2 size={15} className="animate-spin text-gray-400" />}

                    {manageable ? (
                      <>
                        <select
                          value={member.role}
                          disabled={busyId !== null}
                          aria-label={`Role of ${member.full_name}`}
                          onChange={(e) =>
                            void run(member.user_id, () =>
                              changeMemberRole(
                                workspaceId,
                                member.user_id,
                                e.target.value as EditableRole
                              )
                            )
                          }
                          className="rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-sm outline-none focus:border-violet-500 [&>option]:bg-[#101019]"
                        >
                          {/* Keep an admin visible even when only owners may grant it. */}
                          {!roleChoices.includes(member.role as EditableRole) && (
                            <option value={member.role}>{ROLE_LABEL[member.role]}</option>
                          )}
                          {roleChoices.map((role) => (
                            <option key={role} value={role}>
                              {ROLE_LABEL[role]}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() =>
                            void run(member.user_id, () =>
                              removeMember(workspaceId, member.user_id)
                            )
                          }
                          className="rounded-lg border border-red-500/30 px-3 py-1.5 text-xs text-red-300 transition hover:bg-red-500/10 disabled:opacity-60"
                        >
                          Remove
                        </button>
                      </>
                    ) : (
                      <span className="flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1 text-xs text-gray-300">
                        {member.role === 'owner' && <Crown size={12} className="text-amber-400" />}
                        {ROLE_LABEL[member.role]}
                      </span>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        {message && (
          <p role="status" className="mt-4 flex items-center gap-2 text-sm text-emerald-400">
            <CheckCircle2 size={16} />
            {message}
          </p>
        )}

        {error && (
          <p role="alert" className="mt-4 text-sm text-red-400">
            {error}
          </p>
        )}

        {myRole !== 'owner' && (
          <div className="mt-8 border-t border-white/10 pt-5">
            {confirmLeave ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-gray-300">
                  Leave {workspaceName}? You will lose access to its documents.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmLeave(false)}
                    className="rounded-lg border border-white/10 px-4 py-2 text-sm transition hover:bg-white/10"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleLeave()}
                    disabled={busyId !== null}
                    className="flex items-center gap-2 rounded-lg bg-red-500/90 px-4 py-2 text-sm font-semibold transition hover:bg-red-500 disabled:opacity-60"
                  >
                    {busyId === 'leave' && <Loader2 size={14} className="animate-spin" />}
                    Leave workspace
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmLeave(true)}
                className="flex items-center gap-2 text-sm text-red-300 transition hover:text-red-200"
              >
                <LogOut size={15} />
                Leave this workspace
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}