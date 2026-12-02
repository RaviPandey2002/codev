import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import DOMPurify from 'dompurify';
import {
  Bookmark,
  BookmarkPlus,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  Code2,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Folder,
  ListOrdered,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Timer,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { getExtensionDownloadUrl } from '@/api/extension';
import { importProblemApi } from '@/api/problems';
import { addWishlistItemsBulkApi, createWishlistApi, listWishlistsApi } from '@/api/wishlists';
import { type ColumnId, DEFAULT_PROBLEM_NOTES } from '@/components/room/room.constants';
import { SaveToWishlistButton } from '@/components/room/SaveToWishlistButton';
import { WishlistsPanel } from '@/components/room/WishlistsPanel';
import { getApiErrorMessage } from '@/lib/api';
import {
  getProblemExternalUrl,
  type ArenaPlatform,
  type ProblemData,
  type QueueProblemItem,
  type QueueProblemStatus,
  type WishlistDTO,
} from '@codev/shared';

// ─── Utility ────────────────────────────────────────────────────────────────

export function cleanProblemHtml(html: string): string {
  if (!html) return '';
  return html
    // Strip MathJax preview & assistive hidden elements that duplicate formulas (e.g. nn, 11)
    .replace(/<span[^>]*class="[^"]*(?:MathJax_Preview|MJX_Assistive_MathML|MathJax_Assistive_MathML)[^"]*"[^>]*>[\s\S]*?<\/span>/gi, '')
    // Remove empty spacer paragraphs like <p>&nbsp;</p>, <p><br></p>, etc.
    .replace(/<p>\s*(?:&nbsp;|\s|<br\s*\/?>)*\s*<\/p>/gi, '')
    // Replace non-breaking spaces with standard space
    .replace(/&nbsp;/g, ' ')
    // Collapse multiple consecutive br tags into at most one
    .replace(/(<br\s*\/?>\s*){2,}/gi, '<br />')
    // Normalize font face tags
    .replace(/<font[^>]*>/gi, '')
    .replace(/<\/font>/gi, '')
    .trim();
}

// ─── Props ───────────────────────────────────────────────────────────────────

interface ContextColumnProps {
  colIndex: number;
  flexOrder: number;
  isHidden: boolean;
  isContextFolded: boolean;
  maximizedColumn: ColumnId | null;
  onToggleContextFold: (force?: boolean) => void;
  onToggleMaximize: () => void;
  isEffectiveReadOnly: boolean;
  problemNotes: string;
  onProblemNotesChange: (val: string) => void;
  arenaPlatform?: ArenaPlatform | null;
  problemData?: ProblemData | null;
  onProblemDataChange?: (data: ProblemData | null) => void;
  onLoadSampleCase?: (input: string, output: string) => void;
  onLoadAllCases?: (cases: Array<{ input: string; output?: string }>) => void;
  queue?: QueueProblemItem[];
  activeProblemIndex?: number;
  onSelectProblem?: (index: number) => void;
  onAddProblem?: (problem: ProblemData, autoSelect?: boolean) => void;
  onRemoveProblem?: (id: string) => void;
  onUpdateStatus?: (id: string, status: QueueProblemStatus) => void;
  onClearSolvedProblems?: () => void;
  onClearSession?: () => void;
  sessionSeconds?: number;
  isTimerRunning?: boolean;
  onToggleSessionTimer?: () => void;
  onResetSessionTimer?: () => void;
  wishlistSyncVersion?: number;
  onRoomWishlistsMutated?: () => void;
  roomId?: string;
}

// ─── Component ───────────────────────────────────────────────────────────────

export function ContextColumn({
  colIndex,
  flexOrder,
  isHidden,
  isContextFolded,
  maximizedColumn,
  onToggleContextFold,
  onToggleMaximize,
  isEffectiveReadOnly,
  problemNotes,
  onProblemNotesChange,
  arenaPlatform,
  problemData,
  onProblemDataChange,
  onLoadSampleCase,
  onLoadAllCases,
  queue = [],
  activeProblemIndex = 0,
  onSelectProblem,
  onAddProblem,
  onRemoveProblem,
  onUpdateStatus,
  onClearSolvedProblems,
  onClearSession,
  sessionSeconds = 0,
  isTimerRunning = false,
  onToggleSessionTimer,
  onResetSessionTimer,
  wishlistSyncVersion = 0,
  onRoomWishlistsMutated,
  roomId: _roomId,
}: ContextColumnProps) {
  const isLeftEdge = colIndex === 0;
  const showFolded = isContextFolded && maximizedColumn !== 'context';
  const isCpMode = Boolean(arenaPlatform);

  // Active view tab: 'PROBLEM' | 'SESSION' | 'WISHLISTS' | 'NOTES' (persisted per room in sessionStorage)
  const [activeTab, setActiveTab] = useState<'PROBLEM' | 'SESSION' | 'WISHLISTS' | 'NOTES'>(() => {
    const fallback = isCpMode ? 'PROBLEM' : 'NOTES';
    if (!_roomId) return fallback;
    try {
      const saved = sessionStorage.getItem(`codev_room_tab_${_roomId}`);
      if (
        saved === 'PROBLEM' ||
        saved === 'SESSION' ||
        saved === 'WISHLISTS' ||
        saved === 'NOTES'
      ) {
        if (!isCpMode && saved !== 'NOTES') return 'NOTES';
        return saved;
      }
    } catch {
      // Ignore storage access restrictions
    }
    return fallback;
  });

  useEffect(() => {
    if (!_roomId) return;
    try {
      sessionStorage.setItem(`codev_room_tab_${_roomId}`, activeTab);
    } catch {
      // Ignore storage errors
    }
  }, [_roomId, activeTab]);

  // Persistent database-backed wishlists state (synced between Problem, Session, and Wishlists tabs)
  const [wishlists, setWishlists] = useState<WishlistDTO[]>([]);
  const [selectedWishlistId, setSelectedWishlistId] = useState<string | null>(null);
  const [isLoadingWishlists, setIsLoadingWishlists] = useState(false);
  const [wishlistsError, setWishlistsError] = useState<string | null>(null);
  const [confirmClearSession, setConfirmClearSession] = useState(false);

  useEffect(() => {
    if (!queue || queue.length === 0) {
      setConfirmClearSession(false);
    }
  }, [queue?.length]);

  const refreshWishlists = useCallback(async () => {
    if (!isCpMode) return;
    try {
      setIsLoadingWishlists(true);
      setWishlistsError(null);
      const data = await listWishlistsApi(_roomId);
      setWishlists(data);
    } catch (err) {
      setWishlistsError(getApiErrorMessage(err, 'Failed to load wishlists'));
    } finally {
      setIsLoadingWishlists(false);
    }
  }, [isCpMode, _roomId]);

  useEffect(() => {
    refreshWishlists();
  }, [refreshWishlists]);

  useEffect(() => {
    if (wishlistSyncVersion > 0) {
      void refreshWishlists();
    }
  }, [wishlistSyncVersion, refreshWishlists]);

  // Auto-switch to PROBLEM tab when a problem first arrives (without yanking away from NOTES)
  const prevProblemTitleRef = useRef<string | null>(problemData?.title || null);
  useEffect(() => {
    const nextTitle = problemData?.title || null;
    if (nextTitle && !prevProblemTitleRef.current && activeTab !== 'NOTES') {
      setActiveTab('PROBLEM');
    }
    prevProblemTitleRef.current = nextTitle;
  }, [problemData?.title, activeTab]);

  // Extension detection handshake via CODEV_PING / CODEV_PONG
  const [extensionConnected, setExtensionConnected] = useState(false);
  useEffect(() => {
    const handlePong = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      if (event.data?.type === 'CODEV_PONG' || event.data?.type === 'CODEV_AUTH_TOKEN') {
        setExtensionConnected(true);
      }
    };
    window.addEventListener('message', handlePong);
    window.postMessage({ type: 'CODEV_PING' }, window.location.origin);
    return () => window.removeEventListener('message', handlePong);
  }, []);

  useEffect(() => {
    const handleExtensionWishlistSync = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      if (event.data?.type === 'CODEV_WISHLIST_UPDATED') {
        void refreshWishlists();
      }
    };
    window.addEventListener('message', handleExtensionWishlistSync);
    return () => window.removeEventListener('message', handleExtensionWishlistSync);
  }, [refreshWishlists]);

  // Session UI state
  const [sessionUrlInput, setSessionUrlInput] = useState('');
  const [isSessionImporting, setIsSessionImporting] = useState(false);
  const [sessionImportError, setSessionImportError] = useState<string | null>(null);
  const [showSaveSessionMenu, setShowSaveSessionMenu] = useState(false);
  const [newSessionWishlistName, setNewSessionWishlistName] = useState('');
  const [shareSessionWishlist, setShareSessionWishlist] = useState(false);
  const [savingSessionId, setSavingSessionId] = useState<string | null>(null);
  const [saveSessionFeedback, setSaveSessionFeedback] = useState<string | null>(null);

  const formatSessionTime = (totalSeconds: number) => {
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    if (hrs > 0) {
      return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const queueToProblemPayload = (item: QueueProblemItem): ProblemData => ({
    title: item.title,
    platform: item.platform,
    url:
      getProblemExternalUrl({
        platform: item.platform,
        url: item.url,
        urlOrId: item.urlOrId,
        contestId: item.contestId,
        index: item.index,
        title: item.title,
      }) || undefined,
    contestId: item.contestId,
    index: item.index,
    timeLimit: item.timeLimit,
    memoryLimit: item.memoryLimit,
    difficulty: item.difficulty,
    tags: item.tags,
    description: item.description,
    inputSpecification: item.inputSpecification,
    outputSpecification: item.outputSpecification,
    sampleCases: item.sampleCases.map((c) => ({
      input: c.input,
      output: c.output,
    })),
    codeSnippets: item.codeSnippets,
  });

  const handleBulkSaveSessionToWishlist = async (wishlistId: string, wishlistName: string, isRoomShared: boolean) => {
    if (queue.length === 0 || savingSessionId) return;
    try {
      setSavingSessionId(wishlistId);
      setSaveSessionFeedback(null);
      await addWishlistItemsBulkApi(wishlistId, {
        items: queue.map((item) => ({ problem: queueToProblemPayload(item) })),
      });
      await refreshWishlists();
      if (isRoomShared) {
        onRoomWishlistsMutated?.();
      }
      setSaveSessionFeedback(`Saved ${queue.length} problems to "${wishlistName}"`);
      setShowSaveSessionMenu(false);
      setTimeout(() => setSaveSessionFeedback(null), 2500);
    } catch (err) {
      setSaveSessionFeedback(getApiErrorMessage(err, 'Failed to save session to wishlist'));
    } finally {
      setSavingSessionId(null);
    }
  };

  const handleCreateAndSaveSession = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newSessionWishlistName.trim();
    if (!trimmed || queue.length === 0 || savingSessionId) return;
    const createRoomShared = Boolean(_roomId && shareSessionWishlist);
    try {
      setSavingSessionId('__NEW__');
      setSaveSessionFeedback(null);
      const created = await createWishlistApi({
        name: trimmed,
        visibility: createRoomShared ? 'ROOM' : 'PRIVATE',
        roomId: createRoomShared ? _roomId : undefined,
      });
      await addWishlistItemsBulkApi(created.id, {
        items: queue.map((item) => ({ problem: queueToProblemPayload(item) })),
      });
      setNewSessionWishlistName('');
      setShareSessionWishlist(false);
      await refreshWishlists();
      if (createRoomShared) {
        onRoomWishlistsMutated?.();
      }
      setSaveSessionFeedback(`Saved ${queue.length} problems to "${created.name}"`);
      setShowSaveSessionMenu(false);
      setTimeout(() => setSaveSessionFeedback(null), 2500);
    } catch (err) {
      setSaveSessionFeedback(getApiErrorMessage(err, 'Failed to create wishlist'));
    } finally {
      setSavingSessionId(null);
    }
  };

  const cycleStatus = (current: QueueProblemStatus): QueueProblemStatus => {
    switch (current) {
      case 'TODO':
        return 'SOLVING';
      case 'SOLVING':
        return 'SOLVED';
      case 'SOLVED':
        return 'SKIPPED';
      case 'SKIPPED':
      default:
        return 'TODO';
    }
  };

  const handleSessionImportAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = sessionUrlInput.trim();
    if (!trimmed) return;

    try {
      setIsSessionImporting(true);
      setSessionImportError(null);
      const isLeetCode = trimmed.includes('leetcode.com');
      const data = await importProblemApi({
        urlOrId: trimmed,
        platform: isLeetCode ? 'LEETCODE' : (arenaPlatform || 'CODEFORCES'),
      });
      onAddProblem?.(data);
      setSessionUrlInput('');
    } catch (err) {
      setSessionImportError(getApiErrorMessage(err, 'Failed to import problem'));
    } finally {
      setIsSessionImporting(false);
    }
  };

  // Problem URL import state
  const [urlInput, setUrlInput] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) return;

    try {
      setIsImporting(true);
      setImportError(null);
      const data = await importProblemApi({
        urlOrId: trimmed,
        platform: arenaPlatform || undefined,
      });
      onProblemDataChange?.(data);
      setUrlInput('');
      // If multiple sample cases were found, automatically populate all into arena tabs!
      if (data.sampleCases && data.sampleCases.length > 0 && onLoadAllCases) {
        onLoadAllCases(data.sampleCases);
      } else if (data.sampleInput && onLoadSampleCase) {
        onLoadSampleCase(data.sampleInput, data.sampleOutput || '');
      }
    } catch (err) {
      setImportError(getApiErrorMessage(err, 'Failed to import problem'));
    } finally {
      setIsImporting(false);
    }
  };

  // Tags visibility (spoiler protection): default to hidden unless user opted in
  const [showTags, setShowTags] = useState<boolean>(() => {
    try {
      return localStorage.getItem('codev_show_tags') === 'true';
    } catch {
      return false;
    }
  });

  const toggleShowTags = () => {
    setShowTags((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('codev_show_tags', String(next));
      } catch {}
      return next;
    });
  };

  // Reader Settings Toolbox Popover state
  const [isReaderSettingsOpen, setIsReaderSettingsOpen] = useState(false);
  const readerSettingsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isReaderSettingsOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (readerSettingsRef.current && !readerSettingsRef.current.contains(e.target as Node)) {
        setIsReaderSettingsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsReaderSettingsOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isReaderSettingsOpen]);

  // Statement Reader Font Size (12px to 20px, default 15px)
  const [statementFontSize, setStatementFontSize] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('codev_statement_font_size');
      if (saved) {
        const parsed = parseInt(saved, 10);
        if (!isNaN(parsed) && parsed >= 12 && parsed <= 20) return parsed;
      }
    } catch {}
    return 15;
  });

  const updateFontSize = (newSize: number) => {
    const clamped = Math.max(12, Math.min(20, newSize));
    setStatementFontSize(clamped);
    try {
      localStorage.setItem('codev_statement_font_size', String(clamped));
    } catch {}
  };

  // Micro-interaction feedback for testcase loads
  const [caseFeedback, setCaseFeedback] = useState<string | null>(null);

  const handleLoadAllCasesWithFeedback = (cases: Array<{ input: string; output?: string }>) => {
    if (!onLoadAllCases) return;
    onLoadAllCases(cases);
    setCaseFeedback('ALL');
    setTimeout(() => setCaseFeedback(null), 1500);
  };

  const handleLoadSingleCaseWithFeedback = (caseId: string, input: string, output: string) => {
    if (!onLoadSampleCase) return;
    onLoadSampleCase(input, output);
    setCaseFeedback(caseId);
    setTimeout(() => setCaseFeedback(null), 1500);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const newValue = problemNotes.substring(0, start) + '  ' + problemNotes.substring(end);
      onProblemNotesChange(newValue);
      requestAnimationFrame(() => {
        target.selectionStart = target.selectionEnd = start + 2;
      });
    }
  };

  // Folded vertical rail view
  if (showFolded) {
    return (
      <div
        style={{ order: flexOrder, flex: '0 0 auto' }}
        className="w-9 shrink-0 h-full rounded-xl border border-border/70 bg-card flex flex-col items-center py-2 select-none shadow-xs"
      >
        <button
          type="button"
          onClick={() => onToggleContextFold(false)}
          className="h-6 w-6 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/60 cursor-pointer mb-1"
          title="Expand Panel"
        >
          {isLeftEdge ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
        </button>

        <div className="w-5 h-[1px] bg-border/60 my-1" />

        <button
          type="button"
          onClick={() => {
            setActiveTab('PROBLEM');
            onToggleContextFold(false);
          }}
          className="py-2.5 px-1 rounded-md flex flex-col items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/60 cursor-pointer"
          title="Problem Statement"
        >
          <BookOpen size={13} className="text-sky-500 shrink-0" />
          <span className="[writing-mode:vertical-rl] tracking-wide text-[11px] whitespace-nowrap">
            Problem
          </span>
        </button>

        <div className="w-4 h-[1px] bg-border/50" />

        {isCpMode && (
          <button
            type="button"
            onClick={() => {
              setActiveTab('SESSION');
              onToggleContextFold(false);
            }}
            className="py-2.5 px-1 rounded-md flex flex-col items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/60 cursor-pointer"
            title="Practice Session"
          >
            <ListOrdered size={13} className="text-amber-500 shrink-0" />
            <span className="[writing-mode:vertical-rl] tracking-wide text-[11px] whitespace-nowrap">
              Session
            </span>
          </button>
        )}

        {isCpMode && (
          <>
            <div className="w-4 h-[1px] bg-border/50" />
            <button
              type="button"
              onClick={() => {
                setActiveTab('WISHLISTS');
                onToggleContextFold(false);
              }}
              className="py-2.5 px-1 rounded-md flex flex-col items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/60 cursor-pointer"
              title="Saved Wishlists"
            >
              <Bookmark size={13} className="text-amber-500 shrink-0" />
              <span className="[writing-mode:vertical-rl] tracking-wide text-[11px] whitespace-nowrap">
                Wishlists
              </span>
            </button>
          </>
        )}

        <div className="w-4 h-[1px] bg-border/50" />

        <button
          type="button"
          onClick={() => {
            setActiveTab('NOTES');
            onToggleContextFold(false);
          }}
          className="py-2.5 px-1 rounded-md flex flex-col items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/60 cursor-pointer"
          title="Shared Notes"
        >
          <FileText size={13} className="text-emerald-500 shrink-0" />
          <span className="[writing-mode:vertical-rl] tracking-wide text-[11px] whitespace-nowrap">
            Notes
          </span>
        </button>
      </div>
    );
  }

  return (
    <div
      style={{
        order: flexOrder,
        flex: showFolded ? '0 0 auto' : '1 1 var(--col-context-w, 28%)',
      }}
      className={`${isHidden ? 'hidden' : 'flex'} min-h-0 min-w-0 h-full rounded-xl border border-border/70 bg-card flex-col overflow-hidden shadow-xs relative`}
    >
      {/* ── Panel Header with Tab Navigation ────────────────────────────── */}
      <div className="h-9 border-b border-border/60 bg-muted/35 px-2 flex items-center justify-between gap-1 shrink-0 select-none">
        <div className="flex items-center gap-1 min-w-0 overflow-x-auto no-scrollbar">
          {isCpMode && (
            <button
              type="button"
              onClick={() => setActiveTab('PROBLEM')}
              className={`px-1.5 py-1 rounded text-[11px] font-medium flex items-center gap-1 shrink-0 transition-colors cursor-pointer ${
                activeTab === 'PROBLEM'
                  ? 'bg-background text-foreground font-semibold shadow-xs border border-border/60'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <BookOpen size={12} className="text-sky-500" />
              <span>Problem</span>
            </button>
          )}

          {isCpMode && (
            <button
              type="button"
              onClick={() => setActiveTab('SESSION')}
              className={`px-1.5 py-1 rounded text-[11px] font-medium flex items-center gap-1 shrink-0 transition-colors cursor-pointer ${
                activeTab === 'SESSION'
                  ? 'bg-background text-foreground font-semibold shadow-xs border border-border/60'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <ListOrdered size={12} className="text-amber-500" />
              <span>Session</span>
              {queue && queue.length > 0 && (
                <span className="px-1.5 py-0.5 leading-none rounded-full bg-amber-500/20 text-amber-500 dark:text-amber-300 text-[10px] font-bold">
                  {queue.length}
                </span>
              )}
            </button>
          )}

          {isCpMode && (
            <button
              type="button"
              onClick={() => setActiveTab('WISHLISTS')}
              className={`px-1.5 py-1 rounded text-[11px] font-medium flex items-center gap-1 shrink-0 transition-colors cursor-pointer ${
                activeTab === 'WISHLISTS'
                  ? 'bg-background text-foreground font-semibold shadow-xs border border-border/60'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Bookmark size={12} className="text-amber-500" />
              <span>Wishlists</span>
              {wishlists.length > 0 && (
                <span className="px-1.5 py-0.5 leading-none rounded-full bg-muted text-muted-foreground text-[10px] font-bold">
                  {wishlists.length}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('NOTES')}
            className={`px-1.5 py-1 rounded text-[11px] font-medium flex items-center gap-1 shrink-0 transition-colors cursor-pointer ${
              activeTab === 'NOTES'
                ? 'bg-background text-foreground font-semibold shadow-xs border border-border/60'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <FileText size={12} className="text-emerald-500" />
            <span>Notes</span>
          </button>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={onToggleMaximize}
            className="h-6 w-6 rounded flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/60 cursor-pointer"
            title={maximizedColumn === 'context' ? 'Restore panel size' : 'Maximize panel'}
          >
            {maximizedColumn === 'context' ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
          </button>
          {maximizedColumn !== 'context' && (
            <button
              type="button"
              onClick={() => onToggleContextFold(true)}
              className="h-6 w-6 rounded flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/60 cursor-pointer"
              title="Fold panel into vertical rail"
            >
              {isLeftEdge ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
            </button>
          )}
        </div>
      </div>

      {/* ── TAB CONTENT: PROBLEM STATEMENT ─────────────────────────────── */}
      {activeTab === 'PROBLEM' && (
        <div className="flex-1 min-h-0 flex flex-col overflow-y-auto custom-scrollbar bg-background/60 p-3 space-y-3">
          {/* URL Import Bar */}
          <form onSubmit={handleImport} className="space-y-1.5">
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                placeholder={
                  arenaPlatform === 'LEETCODE'
                    ? 'LeetCode URL or slug (e.g. two-sum)...'
                    : 'Codeforces URL or ID (e.g. 2290/H, 1990A)...'
                }
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                disabled={isEffectiveReadOnly || isImporting}
                className="flex-1 h-7 text-xs rounded-lg bg-card border border-border/70 px-2.5 font-mono text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={isEffectiveReadOnly || !urlInput.trim() || isImporting}
                className="h-7 px-2.5 rounded-lg bg-primary text-primary-foreground font-semibold text-xs flex items-center gap-1 hover:opacity-90 disabled:opacity-50 cursor-pointer shrink-0 transition-opacity shadow-xs"
              >
                {isImporting ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <Sparkles size={12} />
                )}
                <span>Import</span>
              </button>
            </div>

            {importError && (
              <p className="text-[11px] text-destructive bg-destructive/10 border border-destructive/20 rounded p-1.5 font-mono">
                {importError}
              </p>
            )}
          </form>


          {/* ── Problem Display ─────────────────────────────────────────── */}
          {problemData ? (
            <div className="space-y-3 pt-1 animate-in fade-in-0 duration-150">
              {/* Problem Title & Platform */}
              <div className="space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-bold text-sm text-foreground leading-snug">
                    {problemData.title}
                  </h3>
                  <div className="flex items-center gap-1 shrink-0">
                    <SaveToWishlistButton
                      problem={problemData}
                      wishlists={wishlists}
                      roomId={_roomId}
                      onWishlistsUpdated={(meta) => {
                        void refreshWishlists();
                        if (meta?.roomSharedChanged) {
                          onRoomWishlistsMutated?.();
                        }
                      }}
                    />
                    {onProblemDataChange && !isEffectiveReadOnly && (
                      <button
                        type="button"
                        onClick={() => onProblemDataChange(null)}
                        className="text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded transition-colors shrink-0 p-1 cursor-pointer"
                        title="Clear problem statement"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                  <span className="px-1.5 py-0.5 rounded bg-primary/15 text-primary font-bold">
                    {problemData.platform}
                  </span>
                  {problemData.difficulty && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 font-semibold">
                      {problemData.difficulty}
                    </span>
                  )}
                  {(() => {
                    const extUrl = getProblemExternalUrl(problemData);
                    if (!extUrl) return null;
                    const label =
                      problemData.platform === 'LEETCODE'
                        ? 'LeetCode'
                        : problemData.platform === 'CODEFORCES'
                          ? 'Codeforces'
                          : 'Source';
                    return (
                      <a
                        href={extUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/10 hover:bg-sky-500/20 text-sky-500 dark:text-sky-400 border border-sky-500/25 font-medium transition-colors"
                        title={`Open problem on ${label} to submit solution`}
                      >
                        <span>Open on {label}</span>
                        <ExternalLink size={10} />
                      </a>
                    );
                  })()}
                </div>
              </div>

              {/* Consolidated Metadata Chip Row with Tag Spoiler Protection */}
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono pt-0.5">
                {/* Time Limit */}
                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-card/60 border border-border/60 text-foreground">
                  <Clock size={11} className="text-amber-500 shrink-0" />
                  <span className="text-[11px] font-medium">{problemData.timeLimit || '2.0s'}</span>
                </div>

                {/* Memory Limit */}
                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-card/60 border border-border/60 text-foreground">
                  <Cpu size={11} className="text-emerald-500 shrink-0" />
                  <span className="text-[11px] font-medium">{problemData.memoryLimit || '256 MB'}</span>
                </div>

                {/* Tag Spoiler Eye Toggle */}
                {problemData.tags && problemData.tags.length > 0 && (
                  <button
                    type="button"
                    onClick={toggleShowTags}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium transition-all cursor-pointer border ${
                      showTags
                        ? 'bg-amber-500/15 border-amber-500/30 text-amber-400 hover:bg-amber-500/25'
                        : 'bg-muted/60 border-border/60 text-muted-foreground hover:text-foreground hover:bg-muted'
                    }`}
                    title={showTags ? 'Hide problem tags (avoid spoilers)' : 'Show problem tags'}
                  >
                    {showTags ? <EyeOff size={11} /> : <Eye size={11} />}
                    <span>{showTags ? 'Hide Tags' : `Tags (${problemData.tags.length})`}</span>
                  </button>
                )}
              </div>

              {/* Tags (Revealed smoothly on demand) */}
              {problemData.tags && problemData.tags.length > 0 && showTags && (
                <div className="flex flex-wrap gap-1 items-center pt-0.5 animate-in fade-in-0 duration-150">
                  <Tag size={11} className="text-muted-foreground mr-0.5 shrink-0" />
                  {problemData.tags.map((tag) => (
                    <span
                      key={tag}
                      className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-muted/80 text-muted-foreground border border-border/40"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              {/* Problem Description with Reader Toolbar */}
              {problemData.description && (
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between relative">
                    <h4 className="text-xs font-semibold text-foreground">Statement</h4>

                    {/* Reader Settings Toolbox Popover */}
                    <div className="relative" ref={readerSettingsRef}>
                      <button
                        type="button"
                        onClick={() => setIsReaderSettingsOpen((v) => !v)}
                        className={`h-6 px-2 rounded-md flex items-center gap-1.5 text-[11px] font-medium transition-all cursor-pointer border ${
                          isReaderSettingsOpen
                            ? 'bg-primary/15 text-primary border-primary/30 shadow-xs'
                            : 'text-muted-foreground hover:text-foreground hover:bg-muted/60 border-border/50'
                        }`}
                        title="Reader preferences (font size, spoilers)"
                      >
                        <SlidersHorizontal size={11} className={isReaderSettingsOpen ? 'text-primary' : 'text-muted-foreground'} />
                        <span className="text-[10px] font-mono">{statementFontSize}px</span>
                      </button>

                      {isReaderSettingsOpen && (
                        <div className="absolute right-0 top-full mt-1.5 w-64 z-50 rounded-xl border border-border/80 bg-popover/95 backdrop-blur-md p-3 shadow-xl space-y-3 animate-in fade-in-0 zoom-in-95 duration-150">
                          {/* Popover Header */}
                          <div className="flex items-center justify-between pb-2 border-b border-border/50">
                            <span className="text-[11px] font-semibold text-foreground flex items-center gap-1.5">
                              <SlidersHorizontal size={12} className="text-primary" />
                              Reader Settings
                            </span>
                            {statementFontSize !== 15 && (
                              <button
                                type="button"
                                onClick={() => updateFontSize(15)}
                                className="text-[10px] text-muted-foreground hover:text-foreground flex items-center gap-1 cursor-pointer transition-colors"
                                title="Reset to default font size (15px)"
                              >
                                <RotateCcw size={10} />
                                <span>Reset</span>
                              </button>
                            )}
                          </div>

                          {/* Font Size Scaling */}
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-muted-foreground">Text Size</span>
                              <span className="font-mono font-semibold text-foreground">{statementFontSize}px</span>
                            </div>

                            {/* Stepper + Presets */}
                            <div className="flex items-center justify-between gap-1 bg-muted/40 p-1 rounded-lg border border-border/50">
                              <button
                                type="button"
                                onClick={() => updateFontSize(statementFontSize - 1)}
                                disabled={statementFontSize <= 12}
                                className="h-6 w-7 rounded flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-30 cursor-pointer transition-colors"
                                title="Smaller text"
                              >
                                <Minus size={11} />
                              </button>
                              <div className="flex-1 flex justify-center gap-1">
                                {[
                                  { label: 'S', size: 13 },
                                  { label: 'M', size: 15 },
                                  { label: 'L', size: 17 },
                                  { label: 'XL', size: 19 },
                                ].map(({ label, size }) => (
                                  <button
                                    key={size}
                                    type="button"
                                    onClick={() => updateFontSize(size)}
                                    className={`h-6 px-1.5 rounded text-[10px] font-mono cursor-pointer transition-colors ${
                                      statementFontSize === size
                                        ? 'bg-primary text-primary-foreground font-bold shadow-xs'
                                        : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                                    }`}
                                    title={`${label} (${size}px)`}
                                  >
                                    {label}
                                  </button>
                                ))}
                              </div>
                              <button
                                type="button"
                                onClick={() => updateFontSize(statementFontSize + 1)}
                                disabled={statementFontSize >= 20}
                                className="h-6 w-7 rounded flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-30 cursor-pointer transition-colors"
                                title="Larger text"
                              >
                                <Plus size={11} />
                              </button>
                            </div>
                          </div>

                          {/* Problem Tag Spoiler Toggle */}
                          {problemData.tags && problemData.tags.length > 0 && (
                            <div className="pt-2 border-t border-border/50 flex items-center justify-between">
                              <div className="flex flex-col">
                                <span className="text-[11px] font-medium text-foreground">Tags Spoiler</span>
                                <span className="text-[9px] text-muted-foreground">Hide algorithm tags</span>
                              </div>
                              <button
                                type="button"
                                onClick={toggleShowTags}
                                className={`px-2 py-0.5 rounded text-[10px] font-medium flex items-center gap-1 cursor-pointer transition-colors border ${
                                  showTags
                                    ? 'bg-amber-500/15 border-amber-500/30 text-amber-400 hover:bg-amber-500/25'
                                    : 'bg-muted/60 border-border/60 text-muted-foreground hover:text-foreground hover:bg-muted'
                                }`}
                              >
                                {showTags ? <Eye size={10} /> : <EyeOff size={10} />}
                                <span>{showTags ? 'Shown' : 'Hidden'}</span>
                              </button>
                            </div>
                          )}

                          {onProblemDataChange && (
                            <div className="pt-2 border-t border-border/50 flex items-center justify-between">
                              <span className="text-[11px] text-muted-foreground">Statement View</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsReaderSettingsOpen(false);
                                  onProblemDataChange(null);
                                }}
                                className="px-2 py-0.5 rounded text-[10px] font-medium text-muted-foreground hover:text-destructive hover:bg-destructive/10 border border-border/50 transition-colors cursor-pointer"
                              >
                                Clear View
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div
                    style={{ fontSize: `${statementFontSize}px`, lineHeight: 1.65 }}
                    className="text-foreground/90 font-sans break-words bg-card/40 border border-border/60 p-3 rounded-xl overflow-x-hidden
                      [&_p]:mb-2 [&_p]:leading-relaxed
                      [&_:not(pre)>code]:bg-muted/80 [&_:not(pre)>code]:text-sky-400 [&_:not(pre)>code]:font-mono [&_:not(pre)>code]:text-[0.9em] [&_:not(pre)>code]:px-1.5 [&_:not(pre)>code]:py-0.5 [&_:not(pre)>code]:rounded-md [&_:not(pre)>code]:border [&_:not(pre)>code]:border-border/50
                      [&_pre]:bg-muted/30 [&_pre]:border [&_pre]:border-border/60 [&_pre]:rounded-lg [&_pre]:p-2.5 [&_pre]:my-2 [&_pre]:font-mono [&_pre]:text-[0.88em] [&_pre]:overflow-x-auto [&_pre]:custom-scrollbar
                      [&_pre_code]:bg-transparent [&_pre_code]:border-0 [&_pre_code]:p-0 [&_pre_code]:text-inherit
                      [&_img]:max-w-full [&_img]:h-auto [&_img]:my-2 [&_img]:rounded
                      [&_table]:w-full [&_table]:border-collapse [&_table]:my-2 [&_table]:text-[0.9em]
                      [&_th]:border [&_th]:border-border/60 [&_th]:px-2 [&_th]:py-1 [&_th]:bg-muted/40 [&_th]:text-left [&_th]:font-semibold
                      [&_td]:border [&_td]:border-border/60 [&_td]:px-2 [&_td]:py-1
                      [&_center]:text-center [&_center]:my-2
                      [&_strong]:text-foreground [&_strong]:font-semibold
                      [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-2 [&_ul]:space-y-1
                      [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:my-2 [&_ol]:space-y-1
                      [&_li]:text-foreground/90
                      [&_sup]:text-[0.75em] [&_sup]:font-mono [&_sup]:text-primary
                      [&_sub]:text-[0.75em] [&_sub]:font-mono
                      [&_.tex-font-style-tt]:font-mono [&_.tex-font-style-bf]:font-semibold [&_.tex-font-style-it]:italic
                      [&_.tex-span]:font-serif [&_.tex-span]:italic [&_.tex-span]:text-sky-300 [&_.tex-span]:px-0.5"
                    dangerouslySetInnerHTML={{
                      __html: DOMPurify.sanitize(cleanProblemHtml(problemData.description)),
                    }}
                  />
                </div>
              )}

              {/* Sample Cases with "Load into Arena" Buttons */}
              {problemData.sampleCases && problemData.sampleCases.length > 0 ? (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <span>Sample Testcases</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 leading-none bg-muted text-muted-foreground rounded-full font-bold">
                        {problemData.sampleCases.length}
                      </span>
                    </h4>
                    {onLoadAllCases && (
                      <button
                        type="button"
                        onClick={() => handleLoadAllCasesWithFeedback(problemData.sampleCases || [])}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                      >
                        {caseFeedback === 'ALL' ? (
                          <>
                            <Check size={11} className="text-emerald-400" />
                            <span className="text-emerald-400">Loaded All Cases!</span>
                          </>
                        ) : (
                          <>
                            <Play size={10} />
                            <span>Load All Cases</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    {problemData.sampleCases.map((tc, idx) => (
                      <div key={idx} className="rounded-lg border border-border/60 overflow-hidden text-xs font-mono">
                        <div className="bg-muted/40 px-2 py-1 flex items-center justify-between border-b border-border/40">
                          <span className="font-semibold text-foreground text-[10px]">
                            Case {idx + 1}
                          </span>
                          {onLoadSampleCase && (
                            <button
                              type="button"
                              onClick={() => handleLoadSingleCaseWithFeedback(String(idx), tc.input, tc.output || '')}
                              className="inline-flex items-center gap-1 text-[10px] font-semibold text-primary hover:underline cursor-pointer"
                            >
                              {caseFeedback === String(idx) ? (
                                <>
                                  <Check size={10} className="text-emerald-400" />
                                  <span className="text-emerald-400">Loaded</span>
                                </>
                              ) : (
                                <>
                                  <Play size={9} />
                                  <span>Load Case {idx + 1}</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                        <div className="p-2 bg-background/80 space-y-1.5">
                          <div>
                            <div className="text-[9px] text-muted-foreground uppercase font-bold">Input</div>
                            <pre className="whitespace-pre-wrap break-words text-foreground mt-0.5">
                              {tc.input}
                            </pre>
                          </div>
                          {tc.output && (
                            <div>
                              <div className="text-[9px] text-muted-foreground uppercase font-bold">Output</div>
                              <pre className="whitespace-pre-wrap break-words text-emerald-400 mt-0.5">
                                {tc.output}
                              </pre>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : problemData.sampleInput ? (
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold text-foreground">Sample Testcase</h4>
                    {onLoadSampleCase && (
                      <button
                        type="button"
                        onClick={() =>
                          handleLoadSingleCaseWithFeedback(
                            'single',
                            problemData.sampleInput || '',
                            problemData.sampleOutput || ''
                          )
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                      >
                        {caseFeedback === 'single' ? (
                          <>
                            <Check size={11} className="text-emerald-400" />
                            <span className="text-emerald-400">Loaded into Arena!</span>
                          </>
                        ) : (
                          <>
                            <Play size={10} />
                            <span>Load into Arena</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="rounded-lg border border-border/60 overflow-hidden text-xs font-mono">
                      <div className="bg-muted/40 px-2 py-1 text-[10px] font-semibold text-muted-foreground border-b border-border/40">
                        Input
                      </div>
                      <pre className="p-2 bg-background/80 whitespace-pre-wrap break-words text-foreground">
                        {problemData.sampleInput}
                      </pre>
                    </div>

                    {problemData.sampleOutput && (
                      <div className="rounded-lg border border-border/60 overflow-hidden text-xs font-mono">
                        <div className="bg-muted/40 px-2 py-1 text-[10px] font-semibold text-muted-foreground border-b border-border/40">
                          Expected Output
                        </div>
                        <pre className="p-2 bg-background/80 whitespace-pre-wrap break-words text-foreground">
                          {problemData.sampleOutput}
                        </pre>
                      </div>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            /* Empty State for Problem Tab */
            <div className="flex-1 flex flex-col items-center justify-center text-center p-4 space-y-3 text-muted-foreground">
              <div className="h-10 w-10 rounded-xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-500">
                <Code2 size={20} />
              </div>
              <div className="space-y-1">
                <p className="text-xs font-semibold text-foreground">No Problem Loaded</p>
                <p className="text-[11px] leading-relaxed max-w-[230px]">
                  Paste a Codeforces problem ID (e.g.{' '}
                  <span className="font-mono text-primary font-bold">2290/H</span>) or LeetCode URL above, or use the 1-click{' '}
                  <Link to="/extension" className="font-semibold text-foreground hover:text-primary underline underline-offset-2">
                    CodeV Extension
                  </Link>{' '}
                  directly on Codeforces &amp; LeetCode.
                </p>
              </div>
              <div className="flex items-center gap-2 pt-0.5">
                <a
                  href={getExtensionDownloadUrl()}
                  download="codev-arena-companion.zip"
                  className="px-2.5 py-1 rounded-md bg-emerald-500/15 text-emerald-500 dark:text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/25 text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors"
                >
                  <Download size={12} />
                  <span>Download Extension</span>
                </a>
                <Link
                  to="/extension"
                  className="px-2.5 py-1 rounded-md border border-border/60 bg-card/50 hover:bg-muted text-[11px] font-medium text-foreground transition-colors"
                >
                  Setup Guide
                </Link>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── TAB CONTENT: PRACTICE SESSION & WISHLISTS ───────────────────── */}
      {activeTab === 'SESSION' && (
        <div className="flex-1 min-h-0 flex flex-col p-3 space-y-3 overflow-y-auto custom-scrollbar bg-background/40">
          {/* 1. Synced Session Stopwatch Timer */}
          <div className="p-2.5 rounded-lg border border-border/70 bg-card/60 flex items-center justify-between">
            <div className="flex items-center gap-2 font-mono">
              <Clock className={`w-4 h-4 text-amber-500 ${isTimerRunning ? 'animate-pulse' : ''}`} />
              <span className="text-sm font-semibold text-foreground tracking-wider tabular-nums">
                {formatSessionTime(sessionSeconds)}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={isEffectiveReadOnly}
                onClick={() => onToggleSessionTimer?.()}
                className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/80 disabled:opacity-40 transition-colors cursor-pointer"
                title={isTimerRunning ? 'Pause Session' : 'Start Session'}
              >
                {isTimerRunning ? <Pause size={14} /> : <Play size={14} />}
              </button>
              <button
                type="button"
                disabled={isEffectiveReadOnly}
                onClick={() => onResetSessionTimer?.()}
                className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/80 disabled:opacity-40 transition-colors cursor-pointer"
                title="Reset Timer"
              >
                <RotateCcw size={14} />
              </button>
            </div>
          </div>

          {/* 2. Active Session Playlist */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground px-0.5 flex-wrap">
              <span className="font-semibold text-foreground flex items-center gap-1.5">
                <ListOrdered size={13} className="text-primary" />
                <span>Active Playlist</span>
                <span className="px-1.5 py-0.5 leading-none rounded-full bg-muted text-[10px] font-bold text-foreground">
                  {queue.length}
                </span>
              </span>

              <div className="flex items-center gap-1.5">
                <span className="text-[11px]">
                  {queue.filter((q) => q.status === 'SOLVED').length}/{queue.length} solved
                </span>

                {queue.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowSaveSessionMenu((v) => !v)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border inline-flex items-center gap-1 cursor-pointer transition-colors ${
                      showSaveSessionMenu
                        ? 'bg-amber-500/20 border-amber-500/40 text-amber-500'
                        : 'bg-muted/50 border-border/60 text-muted-foreground hover:text-foreground hover:bg-muted'
                    }`}
                    title="Save entire session playlist into a Wishlist folder"
                  >
                    <BookmarkPlus size={11} />
                    <span>Save All</span>
                  </button>
                )}
              </div>
            </div>

            {queue.length > 0 && !isEffectiveReadOnly && (
              <div className="flex items-center justify-end gap-2 px-0.5">
                {queue.some((q) => q.status === 'SOLVED') && onClearSolvedProblems && (
                  <button
                    type="button"
                    onClick={onClearSolvedProblems}
                    className="text-[10px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    Clear Solved
                  </button>
                )}
                {onClearSession &&
                  (confirmClearSession ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmClearSession(false);
                          onClearSession();
                        }}
                        className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-destructive text-destructive-foreground hover:opacity-90 cursor-pointer"
                      >
                        Confirm Clear ({queue.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearSession(false)}
                        className="text-[10px] text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearSession(true)}
                      className="text-[10px] font-medium text-muted-foreground hover:text-destructive cursor-pointer"
                    >
                      Clear Session
                    </button>
                  ))}
              </div>
            )}

            {saveSessionFeedback && (
              <p className="text-[10px] font-medium text-emerald-500 bg-emerald-500/10 border border-emerald-500/25 rounded-md px-2 py-1">
                {saveSessionFeedback}
              </p>
            )}

            {showSaveSessionMenu && queue.length > 0 && (
              <div className="p-2.5 rounded-lg border border-border/80 bg-popover/95 space-y-2 shadow-sm">
                <div className="flex items-center justify-between text-[11px] font-semibold text-foreground">
                  <span className="flex items-center gap-1.5">
                    <BookmarkPlus size={12} className="text-amber-500" />
                    Save {queue.length} Problems to Wishlist
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowSaveSessionMenu(false)}
                    className="text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X size={12} />
                  </button>
                </div>

                {wishlists.filter((w) => w.isOwner || w.visibility === 'ROOM').length > 0 && (
                  <div className="max-h-32 overflow-y-auto custom-scrollbar space-y-1">
                    {wishlists
                      .filter((w) => w.isOwner || w.visibility === 'ROOM')
                      .map((w) => (
                        <button
                          key={w.id}
                          type="button"
                          disabled={Boolean(savingSessionId)}
                          onClick={() =>
                            void handleBulkSaveSessionToWishlist(
                              w.id,
                              w.name,
                              w.visibility === 'ROOM'
                            )
                          }
                          className="w-full px-2 py-1.5 rounded-md text-left text-[11px] flex items-center justify-between gap-2 hover:bg-muted/70 cursor-pointer disabled:opacity-50"
                        >
                          <span className="flex items-center gap-1.5 min-w-0">
                            <Folder size={11} className="text-amber-500 shrink-0" />
                            <span className="truncate">{w.name}</span>
                            {w.visibility === 'ROOM' && <Users size={10} className="text-sky-400 shrink-0" />}
                          </span>
                          {savingSessionId === w.id ? (
                            <Loader2 size={11} className="animate-spin text-muted-foreground" />
                          ) : (
                            <Plus size={11} className="text-muted-foreground" />
                          )}
                        </button>
                      ))}
                  </div>
                )}

                <form onSubmit={handleCreateAndSaveSession} className="pt-1.5 border-t border-border/50 space-y-1.5">
                  <div className="flex gap-1">
                    <input
                      type="text"
                      placeholder="New wishlist name..."
                      value={newSessionWishlistName}
                      onChange={(e) => setNewSessionWishlistName(e.target.value)}
                      disabled={Boolean(savingSessionId)}
                      className="flex-1 min-w-0 px-2 py-1 text-[11px] bg-background border border-border/70 rounded-md text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                    <button
                      type="submit"
                      disabled={!newSessionWishlistName.trim() || Boolean(savingSessionId)}
                      className="px-2 py-1 text-[11px] font-semibold bg-primary text-primary-foreground rounded-md hover:opacity-90 disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      {savingSessionId === '__NEW__' ? <Loader2 size={11} className="animate-spin" /> : 'Save'}
                    </button>
                  </div>
                  {_roomId && (
                    <label className="flex items-center gap-1.5 text-[10px] text-muted-foreground hover:text-foreground cursor-pointer select-none px-0.5">
                      <input
                        type="checkbox"
                        checked={shareSessionWishlist}
                        onChange={(e) => setShareSessionWishlist(e.target.checked)}
                        className="rounded border-border accent-primary h-3 w-3 cursor-pointer"
                      />
                      <span>Share new folder with room</span>
                    </label>
                  )}
                </form>
              </div>
            )}

            {queue.length === 0 ? (
              <div className="py-6 text-center border border-dashed border-border/70 rounded-lg p-4 text-muted-foreground space-y-2">
                <p className="text-xs font-medium text-foreground">No problems in session</p>
                <p className="text-[11px] text-muted-foreground">
                  Add from URL below or pull saved problems from your{' '}
                  <button
                    type="button"
                    onClick={() => setActiveTab('WISHLISTS')}
                    className="text-primary font-semibold hover:underline cursor-pointer"
                  >
                    Wishlists →
                  </button>
                </p>
              </div>
            ) : (
              <div className="space-y-1.5">
                {queue.map((item, index) => {
                  const isActive = index === activeProblemIndex;
                  const itemExternalUrl = getProblemExternalUrl({
                    platform: item.platform,
                    url: item.url,
                    urlOrId: item.urlOrId,
                    contestId: item.contestId,
                    index: item.index,
                    title: item.title,
                  });
                  const itemAsProblemData = queueToProblemPayload(item);
                  return (
                    <div
                      key={item.id}
                      onClick={() => {
                        onSelectProblem?.(index);
                      }}
                      onDoubleClick={() => {
                        onSelectProblem?.(index);
                        setActiveTab('PROBLEM');
                      }}
                      title="Click to select · Double-click to open statement"
                      className={`group p-2.5 rounded-lg border transition-all cursor-pointer select-none ${
                        isActive
                          ? 'bg-primary/10 border-primary/40 shadow-xs ring-1 ring-primary/20'
                          : 'bg-card/60 border-border/60 hover:bg-accent/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-4 h-4 rounded text-[10px] font-mono font-bold flex items-center justify-center shrink-0 ${
                              isActive
                                ? 'bg-primary text-primary-foreground'
                                : 'bg-muted text-muted-foreground'
                            }`}
                          >
                            {index + 1}
                          </span>
                          <span className={`text-xs font-medium truncate ${isActive ? 'text-primary' : 'text-foreground'}`}>
                            {item.title}
                          </span>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <SaveToWishlistButton
                            compact
                            problem={itemAsProblemData}
                            wishlists={wishlists}
                            roomId={_roomId}
                            onWishlistsUpdated={(meta) => {
                              void refreshWishlists();
                              if (meta?.roomSharedChanged) {
                                onRoomWishlistsMutated?.();
                              }
                            }}
                          />

                          {/* Full Status Cycle Button (TODO -> SOLVING -> SOLVED -> SKIPPED) */}
                          <button
                            type="button"
                            disabled={isEffectiveReadOnly}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isEffectiveReadOnly) return;
                              onUpdateStatus?.(item.id, cycleStatus(item.status));
                            }}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium flex items-center gap-1 transition-colors disabled:opacity-50 ${
                              item.status === 'SOLVED'
                                ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                                : item.status === 'SOLVING'
                                  ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                                  : item.status === 'SKIPPED'
                                    ? 'bg-slate-500/15 text-slate-400 border border-slate-500/30'
                                    : 'bg-muted text-muted-foreground hover:text-foreground'
                            }`}
                            title="Click to cycle status (To-Do → Solving → Solved → Skipped)"
                          >
                            {item.status === 'SOLVED' ? (
                              <CheckCircle2 size={11} />
                            ) : item.status === 'SOLVING' ? (
                              <Timer size={11} />
                            ) : item.status === 'SKIPPED' ? (
                              <SkipForward size={11} />
                            ) : (
                              <Circle size={11} />
                            )}
                            <span>
                              {item.status === 'SOLVED'
                                ? 'Solved'
                                : item.status === 'SOLVING'
                                  ? 'Solving'
                                  : item.status === 'SKIPPED'
                                    ? 'Skipped'
                                    : 'To-Do'}
                            </span>
                          </button>

                          {!isEffectiveReadOnly && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRemoveProblem?.(item.id);
                              }}
                              className="opacity-0 group-hover:opacity-100 p-0.5 rounded text-muted-foreground hover:text-destructive transition-opacity"
                              title="Remove from session"
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 mt-1.5 pl-6 text-[10px] text-muted-foreground">
                        <span className="uppercase font-semibold tracking-wider text-muted-foreground">
                          {item.platform}
                        </span>
                        {item.difficulty && (
                          <span className="px-1 rounded bg-muted/60">{item.difficulty}</span>
                        )}
                        {(item.timeSpentSeconds || 0) > 0 && (
                          <span className="px-1 rounded bg-muted/60 font-mono tabular-nums inline-flex items-center gap-0.5">
                            <Clock size={9} />
                            {formatSessionTime(item.timeSpentSeconds!)}
                          </span>
                        )}
                        {itemExternalUrl && (
                          <a
                            href={itemExternalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            onDoubleClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 leading-none rounded bg-muted/60 hover:bg-sky-500/15 text-muted-foreground hover:text-sky-400 border border-border/50 transition-colors"
                            title="Open problem on official platform"
                          >
                            <ExternalLink size={10} />
                            <span>Source</span>
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectProblem?.(index);
                            setActiveTab('PROBLEM');
                          }}
                          className="ml-auto text-primary hover:underline cursor-pointer"
                        >
                          View Statement →
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3. Add to Session Form & Live Extension Status */}
          <div className="space-y-2.5 pt-1 border-t border-border/40">
            {/* 3.1 Add by URL / ID form */}
            {!isEffectiveReadOnly && (
              <form onSubmit={handleSessionImportAdd} className="space-y-1.5">
                <label className="text-[11px] font-semibold text-foreground flex items-center justify-between">
                  <span>Add Problem by URL or ID</span>
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    placeholder="LeetCode URL or CF ID (e.g. 2290H)..."
                    value={sessionUrlInput}
                    onChange={(e) => setSessionUrlInput(e.target.value)}
                    disabled={isSessionImporting}
                    className="flex-1 px-2.5 py-1 text-xs bg-background border border-border/70 rounded-md text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                  <button
                    type="submit"
                    disabled={isSessionImporting || !sessionUrlInput.trim()}
                    className="px-2.5 py-1 text-xs font-semibold bg-primary text-primary-foreground rounded-md hover:opacity-90 disabled:opacity-50 flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    {isSessionImporting ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <>
                        <Plus size={12} />
                        <span>Add</span>
                      </>
                    )}
                  </button>
                </div>
                {sessionImportError && (
                  <p className="text-[10px] text-destructive">{sessionImportError}</p>
                )}
              </form>
            )}

            {/* 3.2 CodeV Extension Live Detection Status */}
            <div className="p-2.5 rounded-lg border border-border/60 bg-card/40 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    extensionConnected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500/80'
                  }`}
                />
                <span className="text-[11px] font-medium text-foreground truncate">
                  {extensionConnected ? 'Extension Connected' : 'Extension Not Detected'}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Link
                  to="/extension"
                  className="text-[10px] font-medium text-muted-foreground hover:text-foreground underline-offset-2 hover:underline"
                >
                  Guide
                </Link>
                {!extensionConnected && (
                  <a
                    href={getExtensionDownloadUrl()}
                    download="codev-arena-companion.zip"
                    className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-500 dark:text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/25 text-[10px] font-semibold inline-flex items-center gap-1 transition-colors"
                    title="Download pre-configured Chrome extension ZIP"
                  >
                    <Download size={10} />
                    <span>Get .zip</span>
                  </a>
                )}
              </div>
            </div>

            {/* 3.3 Quick link to separated Wishlists tab */}
            <button
              type="button"
              onClick={() => setActiveTab('WISHLISTS')}
              className="w-full p-2.5 rounded-lg border border-border/60 bg-card/40 hover:bg-accent/30 flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-1.5 font-medium text-foreground">
                <Bookmark size={12} className="text-amber-500" />
                <span>Saved Wishlist Folders</span>
              </span>
              <span className="text-[10px] font-semibold text-primary">
                Browse ({wishlists.length}) →
              </span>
            </button>
          </div>
        </div>
      )}

      {/* ── TAB CONTENT: WISHLIST FOLDERS & COLLECTIONS ────────────────── */}
      {activeTab === 'WISHLISTS' && (
        <WishlistsPanel
          wishlists={wishlists}
          isLoadingWishlists={isLoadingWishlists}
          wishlistsError={wishlistsError}
          onRefreshWishlists={refreshWishlists}
          onRoomWishlistsMutated={onRoomWishlistsMutated}
          selectedWishlistId={selectedWishlistId}
          onSelectWishlistId={setSelectedWishlistId}
          isEffectiveReadOnly={isEffectiveReadOnly}
          roomId={_roomId}
          queue={queue}
          onAddProblemToSession={onAddProblem}
          onSwitchToSessionTab={() => setActiveTab('SESSION')}
        />
      )}

      {/* ── TAB CONTENT: SCRATCHPAD NOTES ───────────────────────────────── */}
      {activeTab === 'NOTES' && (
        <div className="flex-1 min-h-0 flex flex-col p-3 bg-background/60">
          <div className="flex items-center justify-between mb-2 shrink-0">
            <span className="text-[11px] font-mono text-muted-foreground">
              Shared Problem Scratchpad
            </span>
            {!isEffectiveReadOnly && (
              <button
                type="button"
                onClick={() => onProblemNotesChange(DEFAULT_PROBLEM_NOTES)}
                className="text-[11px] font-mono text-muted-foreground hover:text-foreground cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
          <textarea
            value={problemNotes}
            onChange={(e) => onProblemNotesChange(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isEffectiveReadOnly}
            placeholder="Paste problem description, examples, or shared algorithm notes here..."
            className="flex-1 w-full resize-none bg-transparent font-mono text-xs text-foreground placeholder:text-muted-foreground/50 focus:outline-none leading-relaxed custom-scrollbar"
          />
        </div>
      )}
    </div>
  );
}
