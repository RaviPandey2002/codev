import React, { useState, useEffect } from 'react';
import {
  X,
  Copy,
  Check,
  Lock,
  Globe,
  UserPlus,
  Users,
  Trash2,
  Shield,
  Loader2,
  Mail,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { RoomDTO, RoomMemberDTO, RoomRole } from '@codev/shared';
import {
  listRoomMembersApi,
  inviteRoomMemberApi,
  removeRoomMemberApi,
} from '@/api/rooms';

interface ShareModalProps {
  room: RoomDTO;
  userRole: RoomRole | null;
  isOpen: boolean;
  onClose: () => void;
}

export function ShareModal({ room, userRole, isOpen, onClose }: ShareModalProps) {
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Collaborator management
  const [members, setMembers] = useState<RoomMemberDTO[]>([]);
  const [owner, setOwner] = useState<{ userId: string; username: string; email: string } | null>(null);
  const [isLoadingMembers, setIsLoadingMembers] = useState(false);
  const [inviteIdentifier, setInviteIdentifier] = useState('');
  const [inviteRole, setInviteRole] = useState<RoomRole>('EDITOR');
  const [isInviting, setIsInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteUnregisteredEmail, setInviteUnregisteredEmail] = useState<string | null>(null);
  const [inviteSuccess, setInviteSuccess] = useState<string | null>(null);
  const [updatingRoleUserId, setUpdatingRoleUserId] = useState<string | null>(null);
  const [confirmRemoveUserId, setConfirmRemoveUserId] = useState<string | null>(null);
  const [removingUserId, setRemovingUserId] = useState<string | null>(null);

  const isOwner = userRole === 'OWNER';
  const shareUrl = `${window.location.origin}/rooms/${room.id}`;

  const copyToClipboard = async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback below for non-HTTPS origins or restricted clipboard permissions
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  };

  const buildMailtoHref = (recipientEmail = '') => {
    const subject = `Join "${room.name}" workspace on CodeV`;
    const body = [
      `Hi,`,
      ``,
      `Join my collaborative CodeV workspace "${room.name}":`,
      `${shareUrl}`,
      ``,
      `Room Code: ${room.id}`,
    ].join('\n');
    const addr = recipientEmail ? encodeURIComponent(recipientEmail.trim()) : '';
    return `mailto:${addr}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  useEffect(() => {
    if (!isOpen) {
      setConfirmRemoveUserId(null);
      setInviteError(null);
      setInviteUnregisteredEmail(null);
      setInviteSuccess(null);
      return;
    }

    const fetchMembers = async () => {
      setIsLoadingMembers(true);
      try {
        const data = await listRoomMembersApi(room.id);
        setOwner(data.owner);
        // Exclude owner from the members list to prevent duplication
        setMembers(data.members.filter((m) => m.userId !== data.owner.userId));
      } catch {
        // May fail if viewer or unauth; ignore gracefully
      } finally {
        setIsLoadingMembers(false);
      }
    };

    fetchMembers();
  }, [isOpen, room.id]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCopyLink = async () => {
    if (await copyToClipboard(shareUrl)) {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  const handleCopyCode = async () => {
    if (await copyToClipboard(room.id)) {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawIdentifier = inviteIdentifier.trim();
    if (!rawIdentifier || isInviting) return;

    setIsInviting(true);
    setInviteError(null);
    setInviteUnregisteredEmail(null);
    setInviteSuccess(null);

    try {
      const newMember = await inviteRoomMemberApi(room.id, {
        identifier: rawIdentifier,
        role: inviteRole,
      });

      setMembers((prev) => {
        const filtered = prev.filter((m) => m.userId !== newMember.userId);
        return [newMember, ...filtered];
      });

      setInviteSuccess(
        `Added @${newMember.username} as ${newMember.role}. Share the workspace link above so they can jump in.`
      );
      setInviteIdentifier('');
      setTimeout(() => setInviteSuccess(null), 4500);
    } catch (err: any) {
      const code = err.response?.data?.error?.code;
      const msg =
        err.response?.data?.error?.message ||
        err.message ||
        'Failed to add collaborator';
      if (code === 'USER_NOT_FOUND' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawIdentifier)) {
        setInviteError(`No CodeV account found for "${rawIdentifier}". You can still send them an email invite with the link.`);
        setInviteUnregisteredEmail(rawIdentifier);
      } else {
        setInviteError(msg);
      }
    } finally {
      setIsInviting(false);
    }
  };

  const handleRoleChange = async (member: RoomMemberDTO, nextRole: RoomRole) => {
    if (member.role === nextRole || updatingRoleUserId) return;
    setUpdatingRoleUserId(member.userId);
    setInviteError(null);
    try {
      const updated = await inviteRoomMemberApi(room.id, {
        identifier: member.username,
        role: nextRole,
      });
      setMembers((prev) => prev.map((m) => (m.userId === member.userId ? updated : m)));
    } catch (err: any) {
      setInviteError(err.response?.data?.error?.message || 'Failed to update role');
    } finally {
      setUpdatingRoleUserId(null);
    }
  };

  const handleRemoveMember = async (userId: string) => {
    setRemovingUserId(userId);
    setInviteError(null);
    try {
      await removeRoomMemberApi(room.id, userId);
      setMembers((prev) => prev.filter((m) => m.userId !== userId));
      setConfirmRemoveUserId(null);
    } catch (err: any) {
      setInviteError(err.response?.data?.error?.message || 'Failed to remove member');
    } finally {
      setRemovingUserId(null);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-xs animate-in fade-in-0 duration-150"
    >
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-card border border-border/80 rounded-2xl p-5 sm:p-6 shadow-2xl space-y-5 relative animate-in zoom-in-95 fade-in-0 duration-200">
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 text-muted-foreground hover:text-foreground cursor-pointer p-1 rounded-md hover:bg-muted transition-colors"
          aria-label="Close modal"
        >
          <X size={16} />
        </button>

        {/* Header */}
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-bold text-foreground">Share Workspace</h3>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-medium ${
                room.isPrivate
                  ? 'bg-amber-500/10 text-amber-500 border border-amber-500/20'
                  : 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
              }`}
            >
              {room.isPrivate ? <Lock size={10} /> : <Globe size={10} />}
              {room.isPrivate ? 'Private' : 'Public'}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            {room.isPrivate
              ? 'Only invited collaborators can access and view this workspace.'
              : 'Anyone with the room link or code can join this workspace.'}
          </p>
        </div>

        {/* Share Link & Room Code Box */}
        <div className="space-y-3 bg-muted/40 border border-border/70 rounded-xl p-3.5">
          <div className="space-y-1">
            <label className="text-[11px] font-mono text-muted-foreground font-medium uppercase tracking-wider">
              Workspace Invite Link
            </label>
            <div className="flex items-center gap-2">
              <Input
                readOnly
                value={shareUrl}
                className="h-8 text-xs font-mono bg-background select-all"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleCopyLink}
                className="h-8 px-3 text-xs shrink-0 cursor-pointer gap-1.5"
              >
                {copiedLink ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
                <span>{copiedLink ? 'Copied' : 'Copy'}</span>
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs pt-1 border-t border-border/40 gap-2">
            <span className="text-muted-foreground font-mono">
              Room Code: <span className="font-semibold text-foreground">{room.id}</span>
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleCopyCode}
                className="text-muted-foreground hover:text-foreground cursor-pointer text-[11px] underline"
              >
                {copiedCode ? 'Copied!' : 'Copy Code'}
              </button>
              <a
                href={buildMailtoHref()}
                className="inline-flex items-center gap-1 text-primary hover:underline text-[11px] font-medium"
                title="Open your email app with workspace link and room code"
              >
                <Mail size={11} />
                <span>Email Link</span>
              </a>
            </div>
          </div>
        </div>

        {/* Collaborators Management Section (Available for Owner or Viewers) */}
        <div className="space-y-3.5 pt-1">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Users size={14} className="text-primary" />
              <span>Workspace Collaborators</span>
            </div>
            <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
              {1 + members.length} total
            </span>
          </div>

          {/* Add Registered User Form (Owner Only) */}
          {isOwner && (
            <form onSubmit={handleInvite} className="space-y-2">
              <div className="flex gap-2">
                <Input
                  type="text"
                  placeholder="Registered username or email..."
                  value={inviteIdentifier}
                  onChange={(e) => {
                    setInviteIdentifier(e.target.value);
                    if (inviteError) {
                      setInviteError(null);
                      setInviteUnregisteredEmail(null);
                    }
                  }}
                  className="h-8 text-xs flex-1"
                />
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as RoomRole)}
                  className="h-8 px-2 rounded-md border border-input bg-background text-xs font-mono text-foreground focus:outline-hidden focus:ring-1 focus:ring-ring"
                >
                  <option value="EDITOR">Editor</option>
                  <option value="VIEWER">Viewer</option>
                </select>
                <Button
                  type="submit"
                  size="sm"
                  disabled={isInviting || !inviteIdentifier.trim()}
                  className="h-8 px-3 text-xs gap-1.5 cursor-pointer shrink-0"
                >
                  {isInviting ? <Loader2 size={12} className="animate-spin" /> : <UserPlus size={12} />}
                  <span>Add</span>
                </Button>
              </div>
              <p className="text-[10px] text-muted-foreground">
                Grants instant workspace access to existing CodeV accounts (use &ldquo;Email Link&rdquo; above to notify peers).
              </p>

              {inviteError && (
                <div className="text-[11px] text-destructive bg-destructive/10 border border-destructive/20 rounded-md p-2 space-y-1.5">
                  <p>{inviteError}</p>
                  {inviteUnregisteredEmail && (
                    <a
                      href={buildMailtoHref(inviteUnregisteredEmail)}
                      className="inline-flex items-center gap-1 font-medium text-foreground bg-background/80 hover:bg-background border border-border/70 px-2 py-1 rounded text-[11px]"
                    >
                      <Mail size={11} className="text-primary" />
                      <span>Compose invite email to {inviteUnregisteredEmail}</span>
                    </a>
                  )}
                </div>
              )}
              {inviteSuccess && (
                <p className="text-[11px] text-emerald-500 bg-emerald-500/10 border border-emerald-500/20 rounded-md p-2">
                  {inviteSuccess}
                </p>
              )}
            </form>
          )}

          {/* Members List */}
          <div className="border border-border/70 rounded-xl overflow-hidden divide-y divide-border/50 max-h-48 overflow-y-auto bg-muted/20">
            {/* Owner Row */}
            {owner && (
              <div className="flex items-center justify-between px-3 py-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="h-6 w-6 rounded-full bg-primary/20 text-primary flex items-center justify-center font-bold text-[10px] shrink-0">
                    {owner.username.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="font-medium text-foreground truncate">@{owner.username}</p>
                    <p className="text-[10px] text-muted-foreground truncate">{owner.email}</p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-primary/10 text-primary">
                  <Shield size={10} />
                  Owner
                </span>
              </div>
            )}

            {/* Invited Collaborators Rows */}
            {isLoadingMembers ? (
              <div className="py-4 flex items-center justify-center text-xs text-muted-foreground gap-2">
                <Loader2 size={14} className="animate-spin text-primary" />
                <span>Loading collaborators...</span>
              </div>
            ) : members.length === 0 ? (
              <div className="py-4 text-center text-xs text-muted-foreground">
                No external collaborators added yet.
              </div>
            ) : (
              members.map((member) => (
                <div
                  key={member.id}
                  className="flex items-center justify-between px-3 py-2 text-xs hover:bg-muted/40 transition-colors gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="h-6 w-6 rounded-full bg-muted border border-border/60 text-muted-foreground flex items-center justify-center font-bold text-[10px] shrink-0">
                      {member.username.slice(0, 2).toUpperCase()}
                    </div>
                    <span className="font-medium text-foreground truncate">
                      @{member.username}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isOwner ? (
                      <select
                        value={member.role}
                        disabled={updatingRoleUserId === member.userId}
                        onChange={(e) => handleRoleChange(member, e.target.value as RoomRole)}
                        className="h-6 px-1.5 rounded border border-border/60 bg-background text-[10px] font-mono text-foreground cursor-pointer disabled:opacity-50"
                        title={`Change role for @${member.username}`}
                      >
                        <option value="EDITOR">EDITOR</option>
                        <option value="VIEWER">VIEWER</option>
                      </select>
                    ) : (
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono ${
                          member.role === 'EDITOR'
                            ? 'bg-blue-500/10 text-blue-500'
                            : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        {member.role}
                      </span>
                    )}

                    {isOwner &&
                      (confirmRemoveUserId === member.userId ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={removingUserId === member.userId}
                            onClick={() => handleRemoveMember(member.userId)}
                            className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-destructive text-destructive-foreground hover:opacity-90 cursor-pointer disabled:opacity-50"
                          >
                            {removingUserId === member.userId ? '...' : 'Remove'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveUserId(null)}
                            className="px-1.5 py-0.5 rounded text-[10px] text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveUserId(member.userId)}
                          className="text-muted-foreground hover:text-destructive p-1 rounded hover:bg-destructive/10 cursor-pointer transition-colors"
                          title={`Remove @${member.username}`}
                        >
                          <Trash2 size={12} />
                        </button>
                      ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="pt-2 flex justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            className="text-xs cursor-pointer"
          >
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}
