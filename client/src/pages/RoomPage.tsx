import { AlertCircle, ArrowLeft, CheckCircle2, Code2, Loader2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';

import { getRoomDetailsApi } from '@/api/rooms';
import { getCompanionProblemByTokenApi, getLatestCompanionProblemApi, importProblemApi } from '@/api/problems';
import { getWishlistDetailApi } from '@/api/wishlists';
import { ContextColumn } from '@/components/room/ContextColumn';
import { EditorColumn } from '@/components/room/EditorColumn';
import { IoColumn } from '@/components/room/IoColumn';
import { RoomNavbar } from '@/components/room/RoomNavbar';
import { ShareModal } from '@/components/room/ShareModal';
import { type ColumnId, inferInitialLanguage } from '@/components/room/room.constants';
import { CURATED_WISHLISTS, curatedWishlistToProblems } from '@/components/room/wishlists.constants';
import { Button } from '@/components/ui/button';
import { useRoomWorkspace } from '@/hooks/useRoomWorkspace';
import { useWorkspaceLayout } from '@/hooks/useWorkspaceLayout';
import { getApiErrorMessage } from '@/lib/api';
import { decodeProblemData } from '@/lib/problemImporter';
import { useAuthStore } from '@/stores/auth.store';
import type { ArenaPlatform, ProblemData, RoomDTO, RoomRole } from '@codev/shared';

export default function RoomPage() {
  const { roomId } = useParams<{ roomId: string }>();
  return <RoomWorkspaceView key={roomId || 'unknown'} roomId={roomId} />;
}

function RoomWorkspaceView({ roomId }: { roomId: string | undefined }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const consumedImportRef = useRef<string | null>(null);
  const user = useAuthStore((s) => s.user);

  const [room, setRoom] = useState<RoomDTO | null>(null);
  const [userRole, setUserRole] = useState<RoomRole | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [peerCount, setPeerCount] = useState(1);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [importNotification, setImportNotification] = useState<{
    title: string;
    count: number;
    subtitle?: string;
  } | null>(null);
  const importToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showImportToast = useCallback(
    (toast: { title: string; count: number; subtitle?: string }) => {
      if (importToastTimerRef.current) {
        clearTimeout(importToastTimerRef.current);
      }
      setImportNotification(toast);
      importToastTimerRef.current = setTimeout(() => {
        setImportNotification(null);
        importToastTimerRef.current = null;
      }, 4500);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (importToastTimerRef.current) {
        clearTimeout(importToastTimerRef.current);
      }
    };
  }, []);

  // Personal safety lock: lets any editor switch to read-only viewing mode
  const [isSelfViewOnly, setIsSelfViewOnly] = useState(false);
  const isEffectiveReadOnly = userRole === 'VIEWER' || isSelfViewOnly;

  // 1. 3-Column Foldable & Reorderable Layout Hook
  const {
    columnOrder,
    isContextFolded,
    isIoFolded,
    maximizedColumn,
    setMaximizedColumn,
    isLayoutMenuOpen,
    setIsLayoutMenuOpen,
    setWorkspaceContainerRef,
    workspaceStyle,
    ioContainerRef,
    dragShieldRef,
    isColFolded,
    startColumnResize,
    startIoResize,
    toggleContextFold,
    toggleIoFold,
    updateColumnOrder,
    handleSwapColumns,
    resetColumnWidths,
    resetIoSplit,
    handleResetLayout,
  } = useWorkspaceLayout();

  // 2. Collaborative Yjs State, Templates & Execution Hook
  const {
    language,
    setLanguage,
    compilerProfile,
    handleCompilerProfileChange,
    stdin,
    expectedOutput,
    testCases,
    activeCaseIndex,
    caseResults,
    problemNotes,
    problemData,
    problemQueue,
    activeProblemIndex,
    handleSelectQueueProblem,
    handleAddToQueue,
    handleRemoveFromQueue,
    handleUpdateProblemStatus,
    handleClearSolvedFromQueue,
    handleClearSession,
    sessionSeconds,
    isTimerRunning,
    handleToggleSessionTimer,
    handleResetSessionTimer,
    wishlistSyncVersion,
    notifyRoomWishlistsChanged,
    isRunning,
    runningBy,
    executionResult,
    isSynced,
    customTemplates,
    savedTemplateFlash,
    handleDocReady,
    handleSyncChange,
    handleLanguageChange,
    handleResetToTemplate,
    handleSaveCustomTemplate,
    handleClearCustomTemplate,
    handleStdinChange,
    handleExpectedOutputChange,
    handleSelectCase,
    handleAddCase,
    handleRemoveCase,
    handleLoadAllCases,
    handleProblemNotesChange,
    handleProblemDataChange,
    handleClearOutput,
    handleFormatCode,
    handleRunCode,
    handleRunAllCases,
  } = useRoomWorkspace({
    username: user?.username,
    userRole,
    isSelfViewOnly,
    isEffectiveReadOnly,
    isIoFolded,
    toggleIoFold,
    arenaPlatform: room?.sourceType === 'COMPILER' ? (room?.arenaPlatform || 'CODEFORCES') : null,
  });

  const handleRunCurrent = useCallback(() => {
    if (testCases.length > 1) {
      return handleRunAllCases();
    }
    return handleRunCode();
  }, [testCases.length, handleRunAllCases, handleRunCode]);

  const activeProblem = problemQueue[activeProblemIndex] || problemData;
  const effectivePlatform: ArenaPlatform | null =
    (activeProblem?.platform as ArenaPlatform | undefined) ||
    (room?.sourceType === 'COMPILER' ? (room?.arenaPlatform || 'CODEFORCES') : null);

  useEffect(() => {
    if (!roomId) return;

    let mounted = true;
    async function loadRoom() {
      try {
        setIsLoading(true);
        setError(null);
        const data = await getRoomDetailsApi(roomId!);
        if (mounted) {
          setRoom(data.room);
          setUserRole(data.userRole);
          setLanguage(inferInitialLanguage(data.files[0]?.path));
        }
      } catch (err) {
        if (mounted) {
          setError(getApiErrorMessage(err, 'Failed to load workspace.'));
        }
      } finally {
        if (mounted) {
          setIsLoading(false);
        }
      }
    }

    loadRoom();
    return () => {
      mounted = false;
    };
  }, [roomId, setLanguage]);

  const enrichChainRef = useRef<Promise<void>>(Promise.resolve());

  const enrichProblemIfNeeded = useCallback(
    async (prob: ProblemData, autoSelect: boolean) => {
      const hasPlaceholderDesc =
        !prob.description ||
        prob.description.startsWith('Imported from curated wishlist:') ||
        prob.description.startsWith('Cloned from curated wishlist');
      const needsLcSnippets =
        prob.platform === 'LEETCODE' && (!prob.codeSnippets || prob.codeSnippets.length === 0);
      const needsCfLimits = prob.platform === 'CODEFORCES' && !prob.timeLimit;

      if (!hasPlaceholderDesc && !needsLcSnippets && !needsCfLimits) {
        return;
      }

      const targetUrlOrId =
        prob.url ||
        (prob.contestId && prob.index ? `${prob.contestId}/${prob.index}` : prob.title);
      if (!targetUrlOrId) return;

      enrichChainRef.current = enrichChainRef.current
        .then(async () => {
          const enriched = await importProblemApi({
            urlOrId: targetUrlOrId,
            platform: prob.platform,
          });
          handleAddToQueue(
            {
              ...prob,
              url: prob.url || enriched.url,
              contestId: prob.contestId ?? enriched.contestId,
              index: prob.index ?? enriched.index,
              timeLimit: enriched.timeLimit || prob.timeLimit,
              memoryLimit: enriched.memoryLimit || prob.memoryLimit,
              difficulty: enriched.difficulty || prob.difficulty,
              tags: enriched.tags?.length ? enriched.tags : prob.tags,
              description: enriched.description || prob.description,
              inputSpecification: enriched.inputSpecification || prob.inputSpecification,
              outputSpecification: enriched.outputSpecification || prob.outputSpecification,
              sampleCases: enriched.sampleCases?.length ? enriched.sampleCases : prob.sampleCases,
              codeSnippets: enriched.codeSnippets?.length ? enriched.codeSnippets : prob.codeSnippets,
            },
            autoSelect
          );
        })
        .catch(() => {
          // Keep existing lightweight problem data on transient failure
        });

      await enrichChainRef.current;
    },
    [handleAddToQueue]
  );

  // Keep browser tab title synced to active Room name (shown in Chrome tabs & extension sessions)
  useEffect(() => {
    const defaultTitle = 'CodeV — Real-Time Collaborative Code Editor';
    document.title = room?.name ? `${room.name} - CodeV` : defaultTitle;
    return () => {
      document.title = defaultTitle;
    };
  }, [room?.name]);

  // Listen for externally imported problems (Bookmarklet, extension, or deep link)
  useEffect(() => {
    // Set tab name so bookmarklet window.open targets this existing workspace tab directly
    window.name = 'codev_workspace';

    const processHash = () => {
      const hash = window.location.hash;
      if (hash.startsWith('#addProblem=')) {
        const encoded = hash.replace('#addProblem=', '');
        const problem = decodeProblemData(encoded);
        if (problem && !isEffectiveReadOnly) {
          handleAddToQueue(problem, true);
          showImportToast({
            title: problem.title,
            count: problem.sampleCases?.length || 0,
          });
          void enrichProblemIfNeeded(problem, true);
        }
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    };

    processHash();
    window.addEventListener('hashchange', processHash);

    const handleMessage = (e: MessageEvent) => {
      if (e.data?.type === 'CODEV_ADD_PROBLEM' && e.data.problem) {
        if (isEffectiveReadOnly) return;
        const prob = e.data.problem as ProblemData;
        const shouldAutoSelect = room?.sourceType === 'COMPILER' || problemQueue.length > 0;
        handleAddToQueue(prob, shouldAutoSelect);
        showImportToast({
          title: prob.title,
          count: prob.sampleCases?.length || 0,
          subtitle: shouldAutoSelect
            ? undefined
            : 'Added to Session Playlist (click in Session to load)',
        });
        void enrichProblemIfNeeded(prob, shouldAutoSelect);
      }
    };
    window.addEventListener('message', handleMessage);

    return () => {
      window.removeEventListener('hashchange', processHash);
      window.removeEventListener('message', handleMessage);
    };
  }, [handleAddToQueue, isEffectiveReadOnly, showImportToast, enrichProblemIfNeeded, room?.sourceType, problemQueue.length]);

  // Listen for Competitive Companion & Chrome Extension problems scoped to this room
  useEffect(() => {
    let lastChecked = Date.now();
    const interval = setInterval(async () => {
      if (isEffectiveReadOnly || (typeof document !== 'undefined' && document.hidden)) return;
      try {
        const latest = await getLatestCompanionProblemApi(lastChecked, roomId);
        if (latest && latest.problem) {
          lastChecked = latest.timestamp;
          const shouldAutoSelect = room?.sourceType === 'COMPILER' || problemQueue.length > 0;
          handleAddToQueue(latest.problem, shouldAutoSelect);
          showImportToast({
            title: `[Companion] ${latest.problem.title}`,
            count: latest.problem.sampleCases?.length || 0,
          });
        }
      } catch {
        // Silently ignore if unauthenticated or network hiccup
      }
    }, 2000);

    return () => clearInterval(interval);
  }, [handleAddToQueue, roomId, isEffectiveReadOnly, showImportToast, room?.sourceType, problemQueue.length]);

  // Handle problem(s) forwarded from /import launcher or Dashboard Wishlist launcher
  useEffect(() => {
    if (!isSynced || isLoading || isEffectiveReadOnly) return;
    const token = searchParams.get('importToken');
    const wishlistIdParam = searchParams.get('wishlistId');
    const curatedIdParam = searchParams.get('curatedId');

    const navState = location.state as {
      importedProblem?: ProblemData;
      importedProblems?: ProblemData[];
      wishlistName?: string;
    } | null;

    const stateProblem = navState?.importedProblem;
    const stateProblems = navState?.importedProblems;

    const importKey =
      token ||
      wishlistIdParam ||
      curatedIdParam ||
      (stateProblem ? `state:${stateProblem.title}` : null) ||
      (stateProblems && stateProblems.length > 0
        ? `wishlistState:${navState?.wishlistName || stateProblems[0].title}:${stateProblems.length}`
        : null);

    if (!importKey || consumedImportRef.current === importKey) return;
    consumedImportRef.current = importKey;

    const cleanupQueryParams = () => {
      if (token || wishlistIdParam || curatedIdParam) {
        const next = new URLSearchParams(searchParams);
        next.delete('importToken');
        next.delete('wishlistId');
        next.delete('curatedId');
        setSearchParams(next, { replace: true });
      }
    };

    const finishBatchImport = (probs: ProblemData[], label?: string) => {
      if (probs.length === 0) {
        cleanupQueryParams();
        return;
      }
      probs.forEach((prob, idx) => {
        const shouldSelect = idx === 0;
        handleAddToQueue(prob, shouldSelect);
      });
      void (async () => {
        for (let idx = 0; idx < probs.length; idx++) {
          await enrichProblemIfNeeded(probs[idx], idx === 0);
        }
      })();
      showImportToast({
        title: probs.length === 1 ? probs[0].title : label || 'Wishlist Folder',
        count: probs.length === 1 ? probs[0].sampleCases?.length || 0 : probs.length,
        subtitle:
          probs.length > 1
            ? `Loaded ${probs.length} problems into Session Playlist`
            : undefined,
      });
      cleanupQueryParams();
    };

    if (stateProblem) {
      finishBatchImport([stateProblem]);
      return;
    }

    if (stateProblems && stateProblems.length > 0) {
      finishBatchImport(stateProblems, navState?.wishlistName);
      return;
    }

    if (token) {
      getCompanionProblemByTokenApi(token)
        .then((prob) => finishBatchImport([prob]))
        .catch(() => {
          cleanupQueryParams();
        });
      return;
    }

    if (wishlistIdParam) {
      getWishlistDetailApi(wishlistIdParam)
        .then((detail) =>
          finishBatchImport(
            detail.items.map((item) => item.problem),
            detail.name
          )
        )
        .catch(() => {
          cleanupQueryParams();
        });
      return;
    }

    if (curatedIdParam) {
      const curated = CURATED_WISHLISTS.find((c) => c.id === curatedIdParam);
      if (curated) {
        finishBatchImport(curatedWishlistToProblems(curated), curated.title);
      } else {
        cleanupQueryParams();
      }
    }
  }, [
    isSynced,
    isLoading,
    isEffectiveReadOnly,
    searchParams,
    setSearchParams,
    location.state,
    handleAddToQueue,
    showImportToast,
    enrichProblemIfNeeded,
  ]);

  const copyRoomLink = () => {
    if (!roomId) return;
    navigator.clipboard.writeText(window.location.href);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1500);
  };

  const handleLoadSampleCase = (sampleIn: string, sampleOut: string) => {
    handleStdinChange(sampleIn);
    handleExpectedOutputChange(sampleOut);
  };

  if (isLoading) {
    return (
      <div className="h-screen h-[100dvh] flex flex-col items-center justify-center bg-background text-foreground space-y-4 p-4 animate-in fade-in-0 duration-200">
        <div className="relative">
          <div className="h-12 w-12 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
            <Code2 size={22} />
          </div>
          <span className="absolute -bottom-1 -right-1 h-4 w-4 rounded-full bg-background border-2 border-background flex items-center justify-center">
            <Loader2 size={10} className="animate-spin text-primary" />
          </span>
        </div>
        <div className="text-center space-y-1">
          <p className="text-sm font-semibold">Connecting to Workspace…</p>
          <p className="text-xs text-muted-foreground font-mono">#{roomId}</p>
        </div>
        {/* Layout skeleton hint */}
        <div className="absolute inset-x-0 bottom-0 h-[calc(100vh-160px)] flex gap-0.5 p-0.5 opacity-[0.04] pointer-events-none">
          <div className="w-1/4 bg-foreground rounded-tl-xl" />
          <div className="flex-1 bg-foreground" />
          <div className="w-1/4 bg-foreground rounded-tr-xl" />
        </div>
      </div>
    );
  }

  if (error || !room) {
    return (
      <div className="h-screen h-[100dvh] flex flex-col items-center justify-center bg-background text-foreground p-4 sm:p-6">
        <div className="max-w-md w-full p-6 sm:p-8 rounded-2xl border border-destructive/30 bg-card/60 backdrop-blur-md text-center space-y-4 shadow-xl">
          <div className="h-12 w-12 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mx-auto">
            <AlertCircle size={24} />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-bold text-foreground">Unable to join workspace</h2>
            <p className="text-xs text-muted-foreground">
              {error || 'This room does not exist or you do not have access.'}
            </p>
          </div>
          <Button asChild size="sm" variant="outline" className="text-xs">
            <Link to="/dashboard">
              <ArrowLeft size={14} className="mr-1.5" />
              <span>Back to Dashboard</span>
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  const hasCustomTemplateForLang = Boolean(customTemplates[language]?.trim());

  const contextIndex = Math.max(0, columnOrder.indexOf('context'));
  const editorIndex = Math.max(0, columnOrder.indexOf('editor'));
  const ioIndex = Math.max(0, columnOrder.indexOf('io'));

  const renderGutterBetween = (slotIdx: 0 | 1) => {
    if (maximizedColumn) return null;
    const leftCol: ColumnId = columnOrder[slotIdx];
    const rightCol: ColumnId = columnOrder[slotIdx + 1];
    if (!leftCol || !rightCol) return null;

    const canDrag = !isColFolded(leftCol) && !isColFolded(rightCol);
    const flexOrder = slotIdx * 2 + 1;

    if (!canDrag) {
      return <div style={{ order: flexOrder }} className="w-1.5 shrink-0" />;
    }

    return (
      <div
        style={{ order: flexOrder }}
        onPointerDown={(e) => startColumnResize(e, leftCol, rightCol)}
        onDoubleClick={resetColumnWidths}
        title="Drag to resize columns (double-click to reset)"
        className="group w-2.5 -mx-0.5 shrink-0 flex items-center justify-center cursor-col-resize select-none relative z-10 hover:bg-primary/20 active:bg-primary/40 transition-colors"
      >
        <div className="w-0.5 h-8 rounded-full bg-border/80 group-hover:bg-primary transition-colors" />
      </div>
    );
  };

  return (
    <div className="h-screen h-[100dvh] max-h-screen w-screen overflow-hidden flex flex-col bg-background text-foreground font-sans selection:bg-primary/20 selection:text-primary">
      {/* Unmanaged DOM drag shield: shown only during active pointer drag with 0 React re-renders */}
      <div
        ref={dragShieldRef}
        style={{ display: 'none' }}
        className="fixed inset-0 z-50 select-none"
      />

      <RoomNavbar
        room={room}
        userRole={userRole}
        copiedId={copiedId}
        onCopyRoomLink={copyRoomLink}
        onOpenShareModal={() => setIsShareModalOpen(true)}
        isRunning={isRunning}
        onRunCode={handleRunCurrent}
        testCaseCount={testCases.length}
        isLayoutMenuOpen={isLayoutMenuOpen}
        setIsLayoutMenuOpen={setIsLayoutMenuOpen}
        columnOrder={columnOrder}
        onUpdateColumnOrder={updateColumnOrder}
        onToggleContextFold={toggleContextFold}
        onToggleIoFold={toggleIoFold}
        onSetMaximizedColumn={setMaximizedColumn}
        onSwapColumns={handleSwapColumns}
        onResetLayout={handleResetLayout}
        isSynced={isSynced}
        peerCount={peerCount}
        queue={problemQueue}
        activeProblemIndex={activeProblemIndex}
        onSelectProblem={handleSelectQueueProblem}
        sessionSeconds={sessionSeconds}
        isTimerRunning={isTimerRunning}
      />

      {room && (
        <ShareModal
          room={room}
          userRole={userRole}
          isOpen={isShareModalOpen}
          onClose={() => setIsShareModalOpen(false)}
        />
      )}

      {/* ================= MAIN 3-COLUMN DOCKABLE WORKSPACE ================= */}
      <main className="flex-1 min-h-0 w-full p-1.5 sm:p-2 bg-muted/20 overflow-hidden flex flex-col">
        <div
          ref={setWorkspaceContainerRef}
          style={workspaceStyle}
          className="flex-1 min-h-0 w-full flex flex-row items-stretch overflow-hidden"
        >
          {/* Fixed DOM order for all 3 columns: visual ordering is driven purely by CSS flex `order` */}
          <ContextColumn
            colIndex={contextIndex}
            flexOrder={contextIndex * 2}
            isHidden={maximizedColumn !== null && maximizedColumn !== 'context'}
            isContextFolded={isContextFolded}
            maximizedColumn={maximizedColumn}
            onToggleContextFold={toggleContextFold}
            onToggleMaximize={() =>
              setMaximizedColumn((m) => (m === 'context' ? null : 'context'))
            }
            isEffectiveReadOnly={isEffectiveReadOnly}
            problemNotes={problemNotes}
            onProblemNotesChange={handleProblemNotesChange}
            arenaPlatform={effectivePlatform}
            problemData={problemData}
            onProblemDataChange={(data) => {
              handleProblemDataChange(data);
              if (data) handleAddToQueue(data);
            }}
            onLoadSampleCase={handleLoadSampleCase}
            onLoadAllCases={handleLoadAllCases}
            queue={problemQueue}
            activeProblemIndex={activeProblemIndex}
            onSelectProblem={handleSelectQueueProblem}
            onAddProblem={(problem, autoSelect) => {
              handleAddToQueue(problem, autoSelect);
              void enrichProblemIfNeeded(problem, Boolean(autoSelect));
            }}
            onRemoveProblem={handleRemoveFromQueue}
            onUpdateStatus={handleUpdateProblemStatus}
            onClearSolvedProblems={handleClearSolvedFromQueue}
            onClearSession={handleClearSession}
            sessionSeconds={sessionSeconds}
            isTimerRunning={isTimerRunning}
            onToggleSessionTimer={handleToggleSessionTimer}
            onResetSessionTimer={handleResetSessionTimer}
            wishlistSyncVersion={wishlistSyncVersion}
            onRoomWishlistsMutated={notifyRoomWishlistsChanged}
            roomId={roomId || room.id}
          />

          <EditorColumn
            flexOrder={editorIndex * 2}
            isHidden={maximizedColumn !== null && maximizedColumn !== 'editor'}
            roomId={room.id}
            language={language}
            compilerProfile={compilerProfile}
            onCompilerProfileChange={handleCompilerProfileChange}
            userRole={userRole}
            isSelfViewOnly={isSelfViewOnly}
            onToggleSelfViewOnly={() => setIsSelfViewOnly((v) => !v)}
            isEffectiveReadOnly={isEffectiveReadOnly}
            maximizedColumn={maximizedColumn}
            onToggleMaximize={() =>
              setMaximizedColumn((m) => (m === 'editor' ? null : 'editor'))
            }
            hasCustomTemplateForLang={hasCustomTemplateForLang}
            savedTemplateFlash={savedTemplateFlash}
            onLanguageChange={handleLanguageChange}
            onFormatCode={handleFormatCode}
            onSaveCustomTemplate={handleSaveCustomTemplate}
            onResetToTemplate={handleResetToTemplate}
            onClearCustomTemplate={handleClearCustomTemplate}
            isSynced={isSynced}
            onPeerCountChange={setPeerCount}
            onSyncChange={handleSyncChange}
            onDocReady={handleDocReady}
            onRunCode={handleRunCurrent}
          />

          <IoColumn
            colIndex={ioIndex}
            totalColumns={columnOrder.length}
            flexOrder={ioIndex * 2}
            isHidden={maximizedColumn !== null && maximizedColumn !== 'io'}
            isIoFolded={isIoFolded}
            maximizedColumn={maximizedColumn}
            ioContainerRef={ioContainerRef}
            onToggleIoFold={toggleIoFold}
            onToggleMaximize={() => setMaximizedColumn((m) => (m === 'io' ? null : 'io'))}
            onStartIoResize={startIoResize}
            onResetIoSplit={resetIoSplit}
            isRunning={isRunning}
            runningBy={runningBy}
            executionResult={executionResult}
            onClearOutput={handleClearOutput}
            stdin={stdin}
            onStdinChange={handleStdinChange}
            expectedOutput={expectedOutput}
            onExpectedOutputChange={handleExpectedOutputChange}
            isEffectiveReadOnly={isEffectiveReadOnly}
            canRun={userRole !== 'VIEWER'}
            arenaPlatform={effectivePlatform}
            testCases={testCases}
            activeCaseIndex={activeCaseIndex}
            caseResults={caseResults}
            onSelectCase={handleSelectCase}
            onAddCase={handleAddCase}
            onRemoveCase={handleRemoveCase}
            onRunAllCases={handleRunAllCases}
            onRunCode={handleRunCode}
          />

          {renderGutterBetween(0)}
          {renderGutterBetween(1)}
        </div>
      </main>

      {/* External Problem Ingestion Toast */}
      {importNotification && (
        <div className="fixed bottom-4 right-4 z-50 flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-emerald-500/30 bg-card/95 text-foreground backdrop-blur-md shadow-xl animate-in fade-in slide-in-from-bottom-2 duration-200">
          <div className="h-7 w-7 rounded-lg bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
            <CheckCircle2 size={16} />
          </div>
          <div className="space-y-0.5 min-w-0 pr-1">
            <p className="text-xs font-semibold text-foreground truncate max-w-[280px]">
              {importNotification.title}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {importNotification.subtitle ||
                `Added to Session Playlist • ${importNotification.count} testcases loaded`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setImportNotification(null)}
            className="p-1 rounded text-muted-foreground hover:text-foreground cursor-pointer ml-1"
            title="Dismiss"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
