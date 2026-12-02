import { useEffect } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Code2,
  Copy,
  ExternalLink,
  LayoutGrid,
  Loader2,
  Play,
  Share2,
} from 'lucide-react';
import { Link } from 'react-router';
import { ThemeToggle } from '@/components/ThemeToggle';
import type { ColumnId } from '@/components/room/room.constants';
import { Button } from '@/components/ui/button';
import { getProblemExternalUrl, type QueueProblemItem, type RoomDTO, type RoomRole } from '@codev/shared';

interface RoomNavbarProps {
  room: RoomDTO;
  userRole?: RoomRole | null;
  copiedId: boolean;
  onCopyRoomLink: () => void;
  onOpenShareModal: () => void;
  isRunning: boolean;
  onRunCode: () => void;
  testCaseCount?: number;
  isLayoutMenuOpen: boolean;
  setIsLayoutMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  columnOrder: ColumnId[];
  onUpdateColumnOrder: (order: ColumnId[]) => void;
  onToggleContextFold: (force?: boolean) => void;
  onToggleIoFold: (force?: boolean) => void;
  onSetMaximizedColumn: (col: ColumnId | null) => void;
  onSwapColumns: (idxA: number, idxB: number) => void;
  onResetLayout: () => void;
  isSynced: boolean;
  peerCount: number;
  queue?: QueueProblemItem[];
  activeProblemIndex?: number;
  onSelectProblem?: (index: number) => void;
  sessionSeconds?: number;
  isTimerRunning?: boolean;
}

function formatNavDuration(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export function RoomNavbar({
  room,
  userRole,
  copiedId,
  onCopyRoomLink,
  onOpenShareModal,
  isRunning,
  onRunCode,
  testCaseCount = 1,
  isLayoutMenuOpen,
  setIsLayoutMenuOpen,
  columnOrder,
  onUpdateColumnOrder,
  onToggleContextFold,
  onToggleIoFold,
  onSetMaximizedColumn,
  onSwapColumns,
  onResetLayout,
  isSynced,
  peerCount,
  queue,
  activeProblemIndex = 0,
  onSelectProblem,
  sessionSeconds = 0,
  isTimerRunning = false,
}: RoomNavbarProps) {
  const isStrictViewer = userRole === 'VIEWER';

  useEffect(() => {
    if (!isLayoutMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsLayoutMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isLayoutMenuOpen, setIsLayoutMenuOpen]);

  const applyPreset = (
    order: ColumnId[],
    foldContext: boolean,
    foldIo: boolean
  ) => {
    onUpdateColumnOrder(order);
    onToggleContextFold(foldContext);
    onToggleIoFold(foldIo);
    onSetMaximizedColumn(null);
    setIsLayoutMenuOpen(false);
  };

  return (
    <header className="h-12 border-b border-border/60 bg-card/70 backdrop-blur-md px-2.5 sm:px-4 flex md:grid md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center justify-between md:justify-stretch z-30 shrink-0 gap-2">
      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 overflow-hidden justify-self-start w-full">
        <Button
          asChild
          variant="ghost"
          size="sm"
          className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground shrink-0"
        >
          <Link to="/dashboard" title="Back to Dashboard">
            <ArrowLeft size={15} />
          </Link>
        </Button>

        <div className="h-4 w-[1px] bg-border/60 shrink-0" />

        <div className="flex items-center gap-1.5 min-w-0 shrink">
          <div className="h-6 w-6 rounded-md bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
            <Code2 size={14} />
          </div>
          <h1
            className="text-xs font-bold text-foreground leading-none truncate max-w-[100px] sm:max-w-[150px] xl:max-w-[190px]"
            title={room.name}
          >
            {room.name}
          </h1>
        </div>

        <div className="hidden xl:flex items-center gap-1 px-2 py-0.5 rounded-md bg-muted/50 border border-border/50 text-xs font-mono shrink-0">
          <span className="text-muted-foreground text-[11px]">{room.id}</span>
          <button
            type="button"
            onClick={onCopyRoomLink}
            className="hover:text-foreground cursor-pointer text-muted-foreground transition-colors ml-1"
            title="Copy share link"
          >
            {copiedId ? <Check size={11} className="text-emerald-500" /> : <Copy size={11} />}
          </button>
        </div>

        {queue && queue.length > 0 && onSelectProblem && (
          <div className="hidden md:flex items-center gap-1 px-2 py-0.5 rounded-md bg-muted/40 border border-border/50 text-xs font-mono min-w-0 max-w-full">
            <button
              type="button"
              disabled={isStrictViewer || activeProblemIndex <= 0}
              onClick={() => onSelectProblem(activeProblemIndex - 1)}
              className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground disabled:opacity-30 disabled:pointer-events-none cursor-pointer shrink-0"
              title={isStrictViewer ? 'Read-only viewer' : 'Previous problem in session'}
            >
              <ChevronLeft size={13} />
            </button>
            <span className="text-[11px] font-semibold text-foreground whitespace-nowrap tabular-nums shrink-0">
              {activeProblemIndex + 1}/{queue.length}
            </span>
            <button
              type="button"
              disabled={isStrictViewer || activeProblemIndex >= queue.length - 1}
              onClick={() => onSelectProblem(activeProblemIndex + 1)}
              className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground disabled:opacity-30 disabled:pointer-events-none cursor-pointer shrink-0"
              title={isStrictViewer ? 'Read-only viewer' : 'Next problem in session'}
            >
              <ChevronRight size={13} />
            </button>
            <div className="h-3 w-[1px] bg-border/60 mx-0.5 shrink-0" />
            <span
              className="text-foreground text-[11px] font-sans font-medium truncate min-w-0 max-w-[110px] lg:max-w-[170px] xl:max-w-[220px]"
              title={queue[activeProblemIndex]?.title}
            >
              {queue[activeProblemIndex]?.title}
            </span>
            {queue[activeProblemIndex]?.difficulty && (
              <span className="px-1.5 py-0.5 rounded text-[9px] leading-none bg-muted/70 text-muted-foreground shrink-0">
                {queue[activeProblemIndex]?.difficulty}
              </span>
            )}
            {(() => {
              const cur = queue[activeProblemIndex];
              if (!cur) return null;
              const extUrl = getProblemExternalUrl({
                platform: cur.platform,
                url: cur.url,
                urlOrId: cur.urlOrId,
                contestId: cur.contestId,
                index: cur.index,
                title: cur.title,
              });
              if (!extUrl) return null;
              return (
                <a
                  href={extUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-0.5 rounded text-sky-500 hover:text-sky-400 hover:bg-sky-500/10 transition-colors"
                  title="Open problem on official platform"
                >
                  <ExternalLink size={12} />
                </a>
              );
            })()}
          </div>
        )}
      </div>

      {/* Center: Primary Run Button + Optional Running Timer Pill */}
      <div className="flex items-center gap-2 justify-self-center shrink-0">
        {(isTimerRunning || sessionSeconds > 0) && (
          <div
            className={`hidden sm:flex items-center gap-1 px-2 h-7 rounded-md border text-[11px] font-mono tabular-nums ${
              isTimerRunning
                ? 'bg-amber-500/10 border-amber-500/30 text-amber-500'
                : 'bg-muted/40 border-border/50 text-muted-foreground'
            }`}
            title={isTimerRunning ? 'Session timer running' : 'Session timer paused'}
          >
            <Clock size={11} className={isTimerRunning ? 'animate-pulse' : ''} />
            <span>{formatNavDuration(sessionSeconds)}</span>
          </div>
        )}

        <Button
          type="button"
          size="sm"
          onClick={onRunCode}
          disabled={isRunning || isStrictViewer}
          className={`h-7 px-3.5 text-xs font-mono font-semibold gap-1.5 rounded-md shadow-xs transition-all cursor-pointer disabled:opacity-50 ${
            isRunning
              ? 'bg-amber-500/20 text-amber-500 border border-amber-500/40 animate-pulse'
              : 'bg-emerald-600 hover:bg-emerald-500 text-white'
          }`}
          title={
            isStrictViewer
              ? 'View-only participants cannot trigger runs'
              : 'Run Code (Ctrl/Cmd + Enter)'
          }
        >
          {isRunning ? (
            <>
              <Loader2 size={12} className="animate-spin" />
              <span>Running...</span>
            </>
          ) : (
            <>
              <Play size={12} className="fill-current" />
              <span>{testCaseCount > 1 ? `Run All (${testCaseCount})` : 'Run'}</span>
            </>
          )}
        </Button>
      </div>

      {/* Right: Layout Switcher + Share + Peer Pill + Theme */}
      <div className="flex items-center gap-1.5 sm:gap-2 justify-self-end shrink-0">
        <div className="relative">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setIsLayoutMenuOpen((o) => !o)}
            className="h-7 px-2 text-xs font-mono gap-1 text-muted-foreground hover:text-foreground border-border/60 cursor-pointer"
            title="Customize 3-Column Layout & Order"
          >
            <LayoutGrid size={13} />
            <span className="hidden md:inline">Layout</span>
          </Button>

          {isLayoutMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setIsLayoutMenuOpen(false)}
              />
              <div className="absolute right-0 top-9 z-50 w-72 rounded-xl border border-border/80 bg-card p-3 shadow-xl space-y-3 text-xs">
                <div className="flex items-center justify-between border-b border-border/50 pb-2">
                  <span className="font-semibold text-foreground">Workspace Layout</span>
                  <button
                    type="button"
                    onClick={onResetLayout}
                    className="text-[11px] font-mono text-primary hover:underline cursor-pointer"
                  >
                    Reset Default
                  </button>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[10px] font-mono uppercase text-muted-foreground">
                    Quick Presets
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => applyPreset(['context', 'editor', 'io'], false, false)}
                      className="p-2 rounded-lg border border-border/60 hover:border-primary/50 bg-background/60 text-left space-y-0.5 cursor-pointer"
                    >
                      <div className="font-semibold text-[11px]">3-Column Studio</div>
                      <div className="text-[10px] text-muted-foreground font-mono">
                        Notes | Code | I/O
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => applyPreset(['context', 'editor', 'io'], true, false)}
                      className="p-2 rounded-lg border border-border/60 hover:border-primary/50 bg-background/60 text-left space-y-0.5 cursor-pointer"
                    >
                      <div className="font-semibold text-[11px]">2-Column Focus</div>
                      <div className="text-[10px] text-muted-foreground font-mono">
                        Code | I/O (Left Folded)
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => applyPreset(['editor', 'context', 'io'], false, false)}
                      className="p-2 rounded-lg border border-border/60 hover:border-primary/50 bg-background/60 text-left space-y-0.5 cursor-pointer"
                    >
                      <div className="font-semibold text-[11px]">Code First</div>
                      <div className="text-[10px] text-muted-foreground font-mono">
                        Code | Notes | I/O
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => applyPreset(['context', 'io', 'editor'], false, false)}
                      className="p-2 rounded-lg border border-border/60 hover:border-primary/50 bg-background/60 text-left space-y-0.5 cursor-pointer"
                    >
                      <div className="font-semibold text-[11px]">Code Right</div>
                      <div className="text-[10px] text-muted-foreground font-mono">
                        Notes | I/O | Code
                      </div>
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5 pt-1 border-t border-border/50">
                  <span className="text-[10px] font-mono uppercase text-muted-foreground">
                    Column Order
                  </span>
                  <div className="flex items-center justify-between gap-1 bg-muted/40 p-1.5 rounded-lg border border-border/60 font-mono text-[11px]">
                    {columnOrder.map((colId, idx) => (
                      <div key={idx} className="flex items-center gap-1">
                        <span className="px-2 py-1 rounded bg-card border border-border/60 font-semibold capitalize">
                          {colId === 'io' ? 'I/O' : colId === 'context' ? 'Notes' : 'Code'}
                        </span>
                        {idx < 2 && (
                          <button
                            type="button"
                            onClick={() => onSwapColumns(idx, idx + 1)}
                            className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
                            title="Swap adjacent columns"
                          >
                            <ArrowLeftRight size={11} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onOpenShareModal}
          className="h-7 px-2 sm:px-2.5 text-xs font-mono gap-1 text-muted-foreground hover:text-foreground border-border/60 cursor-pointer"
          title="Share workspace and manage collaborators"
        >
          <Share2 size={13} />
          <span className="hidden sm:inline">Share</span>
        </Button>

        <div className="flex items-center gap-1.5 px-2 h-7 rounded-md bg-emerald-500/10 border border-emerald-500/20 text-xs font-mono text-emerald-500">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isSynced ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
            } shrink-0`}
          />
          <span>
            {peerCount} <span className="hidden md:inline">{peerCount === 1 ? 'Peer' : 'Peers'}</span>
          </span>
        </div>

        <ThemeToggle />
      </div>
    </header>
  );
}
