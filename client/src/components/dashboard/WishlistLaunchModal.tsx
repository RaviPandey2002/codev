import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  ArrowRight,
  FolderGit2,
  Loader2,
  Play,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react';
import type { ProblemData, RoomDTO, RoomTemplate } from '@codev/shared';

import { createRoomApi } from '@/api/rooms';
import { inferArenaPlatformFromProblems } from '@/components/room/wishlists.constants';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getApiErrorMessage } from '@/lib/api';

export interface WishlistLaunchTarget {
  name: string;
  problems: ProblemData[];
  wishlistId?: string;
  curatedId?: string;
}

interface WishlistLaunchModalProps {
  target: WishlistLaunchTarget | null;
  workspaces: RoomDTO[];
  onClose: () => void;
}

export function WishlistLaunchModal({
  target,
  workspaces,
  onClose,
}: WishlistLaunchModalProps) {
  const navigate = useNavigate();
  const nameInputRef = useRef<HTMLInputElement>(null);

  const [roomName, setRoomName] = useState('');
  const [selectedLang, setSelectedLang] = useState<RoomTemplate>('cpp');
  const [isPrivate, setIsPrivate] = useState(false);
  const [isLaunching, setIsLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    setRoomName(target.name.slice(0, 60));
    setLaunchError(null);
    setIsLaunching(false);
    const timer = setTimeout(() => nameInputRef.current?.focus(), 50);
    return () => clearTimeout(timer);
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLaunching) onClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [target, isLaunching, onClose]);

  if (!target) return null;

  const inferredPlatform = inferArenaPlatformFromProblems(target.problems);
  const queryParams = target.wishlistId
    ? `?wishlistId=${encodeURIComponent(target.wishlistId)}`
    : target.curatedId
      ? `?curatedId=${encodeURIComponent(target.curatedId)}`
      : '';

  const buildNavigationState = () => ({
    importedProblems: target.problems,
    wishlistName: target.name,
  });

  const handleCreateAndStart = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = roomName.trim() || target.name.slice(0, 60);
    if (!trimmed || isLaunching || target.problems.length === 0) return;

    try {
      setIsLaunching(true);
      setLaunchError(null);
      const room = await createRoomApi({
        name: trimmed,
        template: selectedLang,
        sourceType: 'COMPILER',
        arenaPlatform: inferredPlatform,
        isPrivate,
      });
      navigate(`/rooms/${room.id}${queryParams}`, {
        state: buildNavigationState(),
      });
    } catch (err) {
      setLaunchError(getApiErrorMessage(err, 'Failed to create CP Arena workspace'));
      setIsLaunching(false);
    }
  };

  const handleLaunchIntoExisting = (roomId: string) => {
    if (isLaunching || target.problems.length === 0) return;
    navigate(`/rooms/${roomId}${queryParams}`, {
      state: buildNavigationState(),
    });
  };

  const sortedRooms = workspaces
    .filter((ws) => ws.role !== 'VIEWER')
    .sort((a, b) => {
      const aCp = a.sourceType === 'COMPILER' ? 1 : 0;
      const bCp = b.sourceType === 'COMPILER' ? 1 : 0;
      if (aCp !== bCp) return bCp - aCp;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    })
    .slice(0, 6);

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !isLaunching) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm animate-in fade-in-0 duration-150"
    >
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-card border border-border/80 rounded-2xl p-5 sm:p-6 shadow-2xl space-y-5 relative animate-in zoom-in-95 fade-in-0 duration-200">
        <button
          type="button"
          onClick={onClose}
          disabled={isLaunching}
          className="absolute top-4 right-4 text-muted-foreground hover:text-foreground cursor-pointer p-1 rounded-md hover:bg-muted transition-colors disabled:opacity-50"
          aria-label="Close modal"
        >
          <X size={16} />
        </button>

        {/* Modal Header */}
        <div className="space-y-1.5 pr-6">
          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
            <span className="px-1.5 py-0.5 rounded bg-primary/15 text-primary font-mono font-bold">
              {inferredPlatform}
            </span>
            <span className="px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-medium tabular-nums">
              {target.problems.length} {target.problems.length === 1 ? 'problem' : 'problems'}
            </span>
          </div>
          <h3 className="text-base font-bold text-foreground truncate">
            Start Room with “{target.name}”
          </h3>
          <p className="text-xs text-muted-foreground">
            Problems load straight into the room&apos;s Session Playlist with starter code and test cases ready.
          </p>
        </div>

        {launchError && (
          <p className="text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-lg p-2.5">
            {launchError}
          </p>
        )}

        {/* Option 1: Create New CP Arena */}
        <form onSubmit={handleCreateAndStart} className="space-y-3.5">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">Workspace Name</label>
            <Input
              ref={nameInputRef}
              type="text"
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              disabled={isLaunching}
              required
              maxLength={100}
              className="h-9 text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <Terminal size={12} className="text-primary" />
                <span>Starting Language</span>
              </label>
              <select
                value={selectedLang}
                onChange={(e) => setSelectedLang(e.target.value as RoomTemplate)}
                disabled={isLaunching}
                className="w-full h-9 rounded-lg border border-input bg-background px-3 py-1 text-xs font-mono text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              >
                <option value="cpp">C++20 (&lt;bits/stdc++.h&gt;)</option>
                <option value="python">Python 3</option>
                <option value="c">C17 (gcc)</option>
                <option value="typescript">TypeScript</option>
                <option value="javascript">JavaScript</option>
              </select>
            </div>

            <label className="flex items-center gap-2 h-9 px-3 rounded-lg border border-border/60 bg-background/40 text-xs text-muted-foreground cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isPrivate}
                onChange={(e) => setIsPrivate(e.target.checked)}
                disabled={isLaunching}
                className="rounded border-input text-primary focus:ring-primary h-3.5 w-3.5 cursor-pointer"
              />
              <span>Private room</span>
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isLaunching}
              onClick={onClose}
              className="text-xs cursor-pointer"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={isLaunching || !roomName.trim()}
              className="text-xs gap-1.5 font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
            >
              {isLaunching ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Play size={13} />
              )}
              <span>Create CP Arena &amp; Start</span>
              <ArrowRight size={13} />
            </Button>
          </div>
        </form>

        {/* Option 2: Or Push Into Existing Workspace */}
        {sortedRooms.length > 0 && (
          <div className="space-y-2.5 pt-4 border-t border-border/50">
            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Sparkles size={12} className="text-amber-500" />
              <span>Or Add to Existing Workspace</span>
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {sortedRooms.map((ws) => (
                <button
                  key={ws.id}
                  type="button"
                  disabled={isLaunching}
                  onClick={() => handleLaunchIntoExisting(ws.id)}
                  className="p-2.5 rounded-xl border border-border/70 bg-background/40 hover:bg-accent/40 hover:border-primary/40 transition-all text-left flex items-center justify-between gap-2 cursor-pointer group disabled:opacity-50"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <FolderGit2 size={12} className="text-primary shrink-0" />
                      <span className="text-xs font-semibold text-foreground truncate group-hover:text-primary transition-colors">
                        {ws.name}
                      </span>
                    </div>
                    <p className="text-[10px] text-muted-foreground pl-4 truncate">
                      <span className="font-mono">#{ws.id.slice(0, 8)}</span> ·{' '}
                      {ws.sourceType === 'COMPILER' ? ws.arenaPlatform || 'CP Arena' : 'Editor'}
                    </p>
                  </div>
                  <ArrowRight
                    size={12}
                    className="text-muted-foreground group-hover:text-primary shrink-0 transition-colors"
                  />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
