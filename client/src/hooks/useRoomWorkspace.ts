import { useCallback, useEffect, useRef, useState } from 'react';
import type * as Y from 'yjs';
import { executeCodeApi } from '@/api/execution';
import type { CollaborativeEditorHandle } from '@/components/editor/CollaborativeEditor';
import { computeVerdict } from '@/components/room/IoColumn';
import {
  CUSTOM_TEMPLATES_STORAGE_KEY,
  DEFAULT_PROBLEM_NOTES,
  LANGUAGE_META,
  LEETCODE_DEFAULT_TEMPLATES,
  isBuiltInBoilerplate,
  loadSavedTemplates,
} from '@/components/room/room.constants';
import { getApiErrorMessage } from '@/lib/api';
import {
  getCanonicalProblemKey,
  type ArenaPlatform,
  type CompilerProfile,
  type ExecutionLanguage,
  type ExecutionResult,
  type ProblemData,
  type QueueProblemItem,
  type QueueProblemStatus,
  type RoomRole,
  type TestCaseItem,
} from '@codev/shared';

interface SessionTimerState {
  baseElapsedSeconds: number;
  isRunning: boolean;
  startedAt: number | null;
}

interface UseRoomWorkspaceParams {
  username?: string;
  userRole: RoomRole | null;
  isSelfViewOnly: boolean;
  isEffectiveReadOnly: boolean;
  isIoFolded: boolean;
  toggleIoFold: (force?: boolean) => void;
  arenaPlatform?: ArenaPlatform | null;
}

const COMPILER_PROFILES: ReadonlySet<CompilerProfile> = new Set([
  'default',
  'debug',
  'o3',
  'cpp17',
]);

function isPlaceholderDescription(desc?: string): boolean {
  if (!desc || !desc.trim()) return true;
  return (
    desc.startsWith('Imported from curated wishlist:') ||
    desc.startsWith('Cloned from curated wishlist')
  );
}

function computeDisplaySeconds(timer: SessionTimerState): number {
  if (!timer.isRunning || !timer.startedAt) {
    return Math.max(0, timer.baseElapsedSeconds);
  }
  const delta = Math.max(0, Math.floor((Date.now() - timer.startedAt) / 1000));
  return Math.max(0, timer.baseElapsedSeconds + delta);
}

export function useRoomWorkspace({
  username,
  userRole,
  isSelfViewOnly,
  isEffectiveReadOnly,
  isIoFolded,
  toggleIoFold,
  arenaPlatform,
}: UseRoomWorkspaceParams) {
  const isStrictViewer = userRole === 'VIEWER';
  const canMutateShared = !isStrictViewer && !isSelfViewOnly;
  const canMutateSharedRef = useRef(canMutateShared);
  canMutateSharedRef.current = canMutateShared;

  const isStrictViewerRef = useRef(isStrictViewer);
  isStrictViewerRef.current = isStrictViewer;

  const isSelfViewOnlyRef = useRef(isSelfViewOnly);
  isSelfViewOnlyRef.current = isSelfViewOnly;

  const ydocRef = useRef<Y.Doc | null>(null);
  const editorHandleRef = useRef<CollaborativeEditorHandle | null>(null);

  const [language, setLanguage] = useState<ExecutionLanguage>('cpp');
  const [compilerProfile, setCompilerProfile] = useState<CompilerProfile>(() => {
    try {
      const saved = localStorage.getItem('codev_compiler_profile') as CompilerProfile | null;
      if (saved && COMPILER_PROFILES.has(saved)) return saved;
    } catch {}
    return 'default';
  });
  const compilerProfileRef = useRef(compilerProfile);
  compilerProfileRef.current = compilerProfile;

  const [stdin, setStdin] = useState('');
  const stdinRef = useRef('');
  stdinRef.current = stdin;

  const [expectedOutput, setExpectedOutput] = useState('');
  const expectedOutputRef = useRef('');
  expectedOutputRef.current = expectedOutput;

  // Multi-testcase state for CP / LeetCode modes
  const [testCases, setTestCases] = useState<TestCaseItem[]>([
    { id: '1', name: 'Case 1', input: '', output: '' },
  ]);
  const [activeCaseIndex, setActiveCaseIndex] = useState(0);
  const testCasesRef = useRef(testCases);
  testCasesRef.current = testCases;
  const activeCaseIndexRef = useRef(activeCaseIndex);
  activeCaseIndexRef.current = activeCaseIndex;

  // Per-case execution results map (case index -> ExecutionResult)
  const [caseResults, setCaseResults] = useState<Record<number, ExecutionResult>>({});

  // Problem Queue & Session state
  const [problemQueue, setProblemQueue] = useState<QueueProblemItem[]>([]);
  const problemQueueRef = useRef(problemQueue);
  problemQueueRef.current = problemQueue;
  const [activeProblemIndex, setActiveProblemIndex] = useState(0);
  const activeProblemIndexRef = useRef(activeProblemIndex);
  activeProblemIndexRef.current = activeProblemIndex;

  const [problemNotes, setProblemNotes] = useState(DEFAULT_PROBLEM_NOTES);
  const [problemData, setProblemData] = useState<ProblemData | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const isRunningRef = useRef(false);
  isRunningRef.current = isRunning;
  const [runningBy, setRunningBy] = useState<string | null>(null);
  const [executionResult, setExecutionResult] = useState<ExecutionResult | null>(null);
  const [isSynced, setIsSynced] = useState(false);
  const [wishlistSyncVersion, setWishlistSyncVersion] = useState(0);

  // Synced Session Stopwatch
  const [timerState, setTimerState] = useState<SessionTimerState>({
    baseElapsedSeconds: 0,
    isRunning: false,
    startedAt: null,
  });
  const timerStateRef = useRef(timerState);
  timerStateRef.current = timerState;
  const [sessionSeconds, setSessionSeconds] = useState(0);
  const problemActiveSinceRef = useRef<number | null>(Date.now());

  // Custom per-language user templates persisted in localStorage
  const [customTemplates, setCustomTemplates] = useState<
    Partial<Record<ExecutionLanguage, string>>
  >(() => loadSavedTemplates());
  const [savedTemplateFlash, setSavedTemplateFlash] = useState(false);

  const stdinSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const expectedOutputSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notesSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runningWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setSessionSeconds(computeDisplaySeconds(timerState));
    if (!timerState.isRunning || !timerState.startedAt) return;

    const interval = setInterval(() => {
      setSessionSeconds(computeDisplaySeconds(timerStateRef.current));
    }, 1000);
    return () => clearInterval(interval);
  }, [timerState]);

  useEffect(() => {
    const handleBeforeUnload = () => {
      const doc = ydocRef.current;
      if (doc && canMutateSharedRef.current) {
        const meta = doc.getMap<any>('workspaceMeta');
        if (meta.get('isRunning')) {
          doc.transact(() => {
            meta.set('isRunning', false);
            meta.set('runningBy', null);
            meta.delete('runStartedAt');
          });
        }
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (stdinSyncTimerRef.current) clearTimeout(stdinSyncTimerRef.current);
      if (expectedOutputSyncTimerRef.current) clearTimeout(expectedOutputSyncTimerRef.current);
      if (notesSyncTimerRef.current) clearTimeout(notesSyncTimerRef.current);
      if (runningWatchdogRef.current) clearTimeout(runningWatchdogRef.current);
    };
  }, []);

  const getEffectiveTemplate = useCallback(
    (lang: ExecutionLanguage, overrides?: Partial<Record<ExecutionLanguage, string>>) => {
      const map = overrides ?? customTemplates;
      const custom = map[lang];
      if (typeof custom === 'string' && custom.trim().length > 0) {
        return custom;
      }
      const isLeetCode =
        problemData?.platform === 'LEETCODE' ||
        arenaPlatform === 'LEETCODE' ||
        problemQueueRef.current[activeProblemIndexRef.current]?.platform === 'LEETCODE';
      if (isLeetCode && LEETCODE_DEFAULT_TEMPLATES[lang]) {
        return LEETCODE_DEFAULT_TEMPLATES[lang]!;
      }
      return LANGUAGE_META[lang].template;
    },
    [customTemplates, problemData, arenaPlatform]
  );

  const commitActiveProblemElapsed = useCallback(() => {
    if (!canMutateSharedRef.current) return;
    const now = Date.now();
    const since = problemActiveSinceRef.current;
    problemActiveSinceRef.current = now;
    if (!since || !timerStateRef.current.isRunning) return;

    const delta = Math.floor((now - since) / 1000);
    if (delta < 2) return;

    const queue = problemQueueRef.current;
    const idx = activeProblemIndexRef.current;
    if (idx < 0 || idx >= queue.length) return;

    const updated = queue.map((p, i) =>
      i === idx ? { ...p, timeSpentSeconds: (p.timeSpentSeconds || 0) + delta } : p
    );
    setProblemQueue(updated);
    problemQueueRef.current = updated;
    ydocRef.current?.getMap('workspaceMeta').set('problemQueue', updated);
  }, []);

  const handleDocReady = useCallback((doc: Y.Doc, handle: CollaborativeEditorHandle) => {
    ydocRef.current = doc;
    editorHandleRef.current = handle;
    const meta = doc.getMap<any>('workspaceMeta');

    const syncFromYjs = () => {
      const syncedLang = meta.get('language') as ExecutionLanguage | undefined;
      if (syncedLang && LANGUAGE_META[syncedLang]) {
        setLanguage(syncedLang);
      }

      const syncedProfile = meta.get('compilerProfile') as CompilerProfile | undefined;
      if (syncedProfile && COMPILER_PROFILES.has(syncedProfile)) {
        setCompilerProfile(syncedProfile);
        compilerProfileRef.current = syncedProfile;
      }

      const syncedWishlistVer = meta.get('wishlistSyncVersion') as number | undefined;
      if (typeof syncedWishlistVer === 'number') {
        setWishlistSyncVersion(syncedWishlistVer);
      }

      const syncedTimer = meta.get('sessionTimer') as SessionTimerState | undefined;
      if (syncedTimer && typeof syncedTimer.baseElapsedSeconds === 'number') {
        setTimerState(syncedTimer);
        timerStateRef.current = syncedTimer;
        setSessionSeconds(computeDisplaySeconds(syncedTimer));
      }

      // Skip overwriting user's local browsing view when in Self View-Only mode
      if (!isSelfViewOnlyRef.current) {
        const syncedCases = meta.get('testCases') as TestCaseItem[] | undefined;
        if (Array.isArray(syncedCases) && syncedCases.length > 0) {
          setTestCases(syncedCases);
          testCasesRef.current = syncedCases;
          const curIdx = Math.min(activeCaseIndexRef.current, syncedCases.length - 1);
          if (syncedCases[curIdx]) {
            setStdin(syncedCases[curIdx].input);
            setExpectedOutput(syncedCases[curIdx].output);
            stdinRef.current = syncedCases[curIdx].input;
            expectedOutputRef.current = syncedCases[curIdx].output;
          }
        } else {
          const syncedStdin = meta.get('stdin') as string | undefined;
          if (typeof syncedStdin === 'string') {
            setStdin(syncedStdin);
            stdinRef.current = syncedStdin;
          }
          const syncedExpected = meta.get('expectedOutput') as string | undefined;
          if (typeof syncedExpected === 'string') {
            setExpectedOutput(syncedExpected);
            expectedOutputRef.current = syncedExpected;
          }
        }

        const syncedQueue = meta.get('problemQueue') as QueueProblemItem[] | undefined;
        if (Array.isArray(syncedQueue)) {
          setProblemQueue(syncedQueue);
          problemQueueRef.current = syncedQueue;
        }

        const syncedProbIdx = meta.get('activeProblemIndex') as number | undefined;
        if (typeof syncedProbIdx === 'number') {
          setActiveProblemIndex(syncedProbIdx);
          activeProblemIndexRef.current = syncedProbIdx;
          if (syncedProbIdx >= 0 && syncedQueue && syncedQueue[syncedProbIdx]) {
            setProblemData(syncedQueue[syncedProbIdx] as any);
          } else if (syncedProbIdx < 0 || (syncedQueue && syncedQueue.length === 0)) {
            setProblemData(null);
          }
        } else {
          const syncedProblem = meta.get('problemData') as ProblemData | null | undefined;
          if (syncedProblem !== undefined) {
            setProblemData(syncedProblem);
          }
        }
      } else {
        // Still keep the list of queued items up to date without switching away from local selection
        const syncedQueue = meta.get('problemQueue') as QueueProblemItem[] | undefined;
        if (Array.isArray(syncedQueue)) {
          setProblemQueue(syncedQueue);
          problemQueueRef.current = syncedQueue;
        }
      }

      const syncedNotes = meta.get('problemNotes') as string | undefined;
      if (typeof syncedNotes === 'string') {
        setProblemNotes(syncedNotes);
      }

      const syncedRunning = Boolean(meta.get('isRunning'));
      const syncedRunningBy = meta.get('runningBy') as string | null | undefined;
      const runStartedAt = meta.get('runStartedAt') as number | undefined;
      const isExpired = runStartedAt ? Date.now() - runStartedAt > 12_000 : false;

      if (syncedRunning && (isExpired || !runStartedAt)) {
        if (canMutateSharedRef.current) {
          doc.transact(() => {
            meta.set('isRunning', false);
            meta.set('runningBy', null);
            meta.delete('runStartedAt');
          });
        }
        setIsRunning(false);
        setRunningBy(null);
      } else if (syncedRunning) {
        setIsRunning(true);
        setRunningBy(syncedRunningBy || null);

        if (runningWatchdogRef.current) clearTimeout(runningWatchdogRef.current);
        const remaining = Math.max(100, 12_000 - (Date.now() - (runStartedAt || 0)));
        runningWatchdogRef.current = setTimeout(() => {
          if (canMutateSharedRef.current) {
            doc.transact(() => {
              meta.set('isRunning', false);
              meta.set('runningBy', null);
              meta.delete('runStartedAt');
            });
          }
          setIsRunning(false);
          setRunningBy(null);
        }, remaining);
      } else if (!isSelfViewOnlyRef.current) {
        if (runningWatchdogRef.current) {
          clearTimeout(runningWatchdogRef.current);
          runningWatchdogRef.current = null;
        }
        setIsRunning(false);
        setRunningBy(null);
      }

      if (!isSelfViewOnlyRef.current) {
        const syncedResult = meta.get('executionResult') as
          | (ExecutionResult & { caseIndex?: number })
          | null
          | undefined;
        if (syncedResult !== undefined) {
          setExecutionResult(syncedResult);
          if (syncedResult) {
            const resIdx =
              typeof syncedResult.caseIndex === 'number'
                ? syncedResult.caseIndex
                : activeCaseIndexRef.current;
            setCaseResults((prev) => ({ ...prev, [resIdx]: syncedResult }));
          } else {
            setCaseResults({});
          }
        }
      }
    };

    meta.observe(syncFromYjs);
    syncFromYjs();
  }, []);

  const handleSyncChange = useCallback(
    (synced: boolean) => {
      setIsSynced(synced);
      if (!synced || !canMutateSharedRef.current) return;

      const doc = ydocRef.current;
      if (!doc) return;

      const sharedText = doc.getText('monaco');
      if (sharedText.length === 0) {
        const meta = doc.getMap<any>('workspaceMeta');
        const activeLang = (meta.get('language') as ExecutionLanguage | undefined) || language;
        const preferred = getEffectiveTemplate(activeLang);
        doc.transact(() => {
          sharedText.insert(0, preferred);
        });
      }
    },
    [language, getEffectiveTemplate]
  );

  const handleLanguageChange = useCallback(
    (newLang: ExecutionLanguage) => {
      if (newLang === language || isEffectiveReadOnly) return;

      const doc = ydocRef.current;
      const editorHandle = editorHandleRef.current;
      const currentCode = editorHandle?.getCode() ?? '';

      let nextCode = getEffectiveTemplate(newLang);

      if (doc) {
        const codeByLang = doc.getMap<string>('codeByLanguage');
        const codeByProblem = doc.getMap<string>('codeByProblem');
        const meta = doc.getMap<any>('workspaceMeta');

        const currentProb = problemQueueRef.current[activeProblemIndexRef.current] || problemData;

        if (currentCode.trim().length > 0 && !isBuiltInBoilerplate(currentCode)) {
          codeByLang.set(language, currentCode);
          if (currentProb) {
            codeByProblem.set(`${currentProb.id}:${language}`, currentCode);
          }
        }

        const savedProblemLangCode = currentProb
          ? codeByProblem.get(`${currentProb.id}:${newLang}`)
          : null;
        if (typeof savedProblemLangCode === 'string' && savedProblemLangCode.trim().length > 0) {
          nextCode = savedProblemLangCode;
        } else {
          const newLangSlug = newLang === 'python' ? 'python3' : newLang;
          const snippet = currentProb?.codeSnippets?.find(
            (s) => s.langSlug === newLangSlug || s.langSlug === newLang || s.lang === newLang
          );
          if (snippet?.code) {
            nextCode = snippet.code;
          } else {
            const existingLangCode = codeByLang.get(newLang);
            if (typeof existingLangCode === 'string' && existingLangCode.trim().length > 0) {
              nextCode = existingLangCode;
            }
          }
        }

        const sharedText = doc.getText('monaco');
        doc.transact(() => {
          sharedText.delete(0, sharedText.length);
          sharedText.insert(0, nextCode);
          meta.set('language', newLang);
        });
      }

      setLanguage(newLang);
      editorHandle?.setCode(nextCode);
    },
    [language, isEffectiveReadOnly, getEffectiveTemplate, problemData]
  );

  const handleCompilerProfileChange = useCallback((profile: CompilerProfile) => {
    if (!COMPILER_PROFILES.has(profile)) return;
    if (isStrictViewerRef.current) return;

    setCompilerProfile(profile);
    compilerProfileRef.current = profile;
    try {
      localStorage.setItem('codev_compiler_profile', profile);
    } catch {}

    if (canMutateSharedRef.current) {
      ydocRef.current?.getMap('workspaceMeta').set('compilerProfile', profile);
    }
  }, []);

  const handleToggleSessionTimer = useCallback(() => {
    if (!canMutateSharedRef.current) return;
    const doc = ydocRef.current;
    if (!doc) return;
    const current = timerStateRef.current;
    const next: SessionTimerState = current.isRunning && current.startedAt
      ? {
          baseElapsedSeconds:
            current.baseElapsedSeconds +
            Math.max(0, Math.floor((Date.now() - current.startedAt) / 1000)),
          isRunning: false,
          startedAt: null,
        }
      : {
          baseElapsedSeconds: current.baseElapsedSeconds,
          isRunning: true,
          startedAt: Date.now(),
        };

    if (current.isRunning) {
      commitActiveProblemElapsed();
    } else {
      problemActiveSinceRef.current = Date.now();
    }

    setTimerState(next);
    timerStateRef.current = next;
    setSessionSeconds(computeDisplaySeconds(next));
    doc.getMap('workspaceMeta').set('sessionTimer', next);
  }, [commitActiveProblemElapsed]);

  const handleResetSessionTimer = useCallback(() => {
    if (!canMutateSharedRef.current) return;
    const doc = ydocRef.current;
    if (!doc) return;
    const next: SessionTimerState = {
      baseElapsedSeconds: 0,
      isRunning: false,
      startedAt: null,
    };
    problemActiveSinceRef.current = Date.now();
    setTimerState(next);
    timerStateRef.current = next;
    setSessionSeconds(0);
    doc.getMap('workspaceMeta').set('sessionTimer', next);
  }, []);

  const notifyRoomWishlistsChanged = useCallback(() => {
    if (isStrictViewerRef.current) return;
    const doc = ydocRef.current;
    if (!doc) return;
    const nextVer = Date.now();
    setWishlistSyncVersion(nextVer);
    doc.getMap('workspaceMeta').set('wishlistSyncVersion', nextVer);
  }, []);

  const handleResetToTemplate = useCallback((skipConfirm = false) => {
    if (isEffectiveReadOnly) return;
    const currentCode = editorHandleRef.current?.getCode() ?? '';
    if (!skipConfirm && currentCode.trim().length > 0) {
      const confirmed = window.confirm(
        'Reset editor code to template? Your current changes in this file will be replaced.'
      );
      if (!confirmed) return;
    }

    const currentProb = problemQueueRef.current[activeProblemIndexRef.current] || problemData;
    const langSlug = language === 'python' ? 'python3' : language;
    const snippet = currentProb?.codeSnippets?.find(
      (s) => s.langSlug === langSlug || s.langSlug === language
    );
    const targetTemplate = snippet?.code || getEffectiveTemplate(language);
    editorHandleRef.current?.setCode(targetTemplate);

    const doc = ydocRef.current;
    if (doc) {
      doc.getMap<string>('codeByLanguage').set(language, targetTemplate);
      const sharedText = doc.getText('monaco');
      doc.transact(() => {
        sharedText.delete(0, sharedText.length);
        sharedText.insert(0, targetTemplate);
      });
    }
  }, [isEffectiveReadOnly, getEffectiveTemplate, language, problemData]);

  const handleSaveCustomTemplate = useCallback(() => {
    const currentCode = editorHandleRef.current?.getCode() ?? '';
    if (!currentCode.trim()) return;

    const updated: Partial<Record<ExecutionLanguage, string>> = {
      ...customTemplates,
      [language]: currentCode,
    };
    setCustomTemplates(updated);
    try {
      localStorage.setItem(CUSTOM_TEMPLATES_STORAGE_KEY, JSON.stringify(updated));
      setSavedTemplateFlash(true);
      setTimeout(() => setSavedTemplateFlash(false), 1800);
    } catch {}
  }, [customTemplates, language]);

  const handleClearCustomTemplate = useCallback(() => {
    const updated = { ...customTemplates };
    delete updated[language];
    setCustomTemplates(updated);
    try {
      localStorage.setItem(CUSTOM_TEMPLATES_STORAGE_KEY, JSON.stringify(updated));
    } catch {}
    if (!isEffectiveReadOnly) {
      const defaultCode = LANGUAGE_META[language].template;
      editorHandleRef.current?.setCode(defaultCode);
      ydocRef.current?.getMap<string>('codeByLanguage').set(language, defaultCode);
    }
  }, [customTemplates, language, isEffectiveReadOnly]);

  const handleStdinChange = useCallback(
    (val: string) => {
      if (isEffectiveReadOnly) return;
      stdinRef.current = val;
      setStdin(val);
      const curIdx = activeCaseIndexRef.current;
      setTestCases((prev) => {
        const next = [...prev];
        if (next[curIdx]) {
          next[curIdx] = { ...next[curIdx], input: val };
        }
        return next;
      });
      if (stdinSyncTimerRef.current) clearTimeout(stdinSyncTimerRef.current);
      stdinSyncTimerRef.current = setTimeout(() => {
        if (!canMutateSharedRef.current) return;
        const updatedCases = [...testCasesRef.current];
        if (updatedCases[curIdx]) {
          updatedCases[curIdx] = { ...updatedCases[curIdx], input: val };
        }
        ydocRef.current?.getMap('workspaceMeta').set('testCases', updatedCases);
        ydocRef.current?.getMap('workspaceMeta').set('stdin', val);
      }, 200);
    },
    [isEffectiveReadOnly]
  );

  const handleExpectedOutputChange = useCallback(
    (val: string) => {
      if (isEffectiveReadOnly) return;
      expectedOutputRef.current = val;
      setExpectedOutput(val);
      const curIdx = activeCaseIndexRef.current;
      setTestCases((prev) => {
        const next = [...prev];
        if (next[curIdx]) {
          next[curIdx] = { ...next[curIdx], output: val };
        }
        return next;
      });
      if (expectedOutputSyncTimerRef.current) clearTimeout(expectedOutputSyncTimerRef.current);
      expectedOutputSyncTimerRef.current = setTimeout(() => {
        if (!canMutateSharedRef.current) return;
        const updatedCases = [...testCasesRef.current];
        if (updatedCases[curIdx]) {
          updatedCases[curIdx] = { ...updatedCases[curIdx], output: val };
        }
        ydocRef.current?.getMap('workspaceMeta').set('testCases', updatedCases);
        ydocRef.current?.getMap('workspaceMeta').set('expectedOutput', val);
      }, 200);
    },
    [isEffectiveReadOnly]
  );

  const handleSelectCase = useCallback((idx: number) => {
    const cases = testCasesRef.current;
    if (idx < 0 || idx >= cases.length) return;
    setActiveCaseIndex(idx);
    activeCaseIndexRef.current = idx;
    const c = cases[idx];
    setStdin(c.input);
    setExpectedOutput(c.output);
    stdinRef.current = c.input;
    expectedOutputRef.current = c.output;
  }, []);

  const handleAddCase = useCallback(() => {
    if (isEffectiveReadOnly) return;
    const cur = testCasesRef.current;
    const newIdx = cur.length;
    const newCase: TestCaseItem = {
      id: String(Date.now()),
      name: `Case ${newIdx + 1}`,
      input: '',
      output: '',
    };
    const updated = [...cur, newCase];
    setTestCases(updated);
    setActiveCaseIndex(newIdx);
    activeCaseIndexRef.current = newIdx;
    setStdin('');
    setExpectedOutput('');
    stdinRef.current = '';
    expectedOutputRef.current = '';
    ydocRef.current?.getMap('workspaceMeta').set('testCases', updated);
  }, [isEffectiveReadOnly]);

  const handleRemoveCase = useCallback(
    (idx: number) => {
      if (isEffectiveReadOnly) return;
      const cur = testCasesRef.current;
      if (cur.length <= 1) return;
      const updated = cur
        .filter((_, i) => i !== idx)
        .map((c, i) => ({
          ...c,
          name: `Case ${i + 1}`,
        }));
      setTestCases(updated);
      const nextIdx = Math.max(0, Math.min(activeCaseIndexRef.current, updated.length - 1));
      setActiveCaseIndex(nextIdx);
      activeCaseIndexRef.current = nextIdx;
      const activeCase = updated[nextIdx];
      setStdin(activeCase.input);
      setExpectedOutput(activeCase.output);
      stdinRef.current = activeCase.input;
      expectedOutputRef.current = activeCase.output;
      setCaseResults((prev) => {
        const next = { ...prev };
        delete next[idx];
        return next;
      });
      ydocRef.current?.getMap('workspaceMeta').set('testCases', updated);
    },
    [isEffectiveReadOnly]
  );

  const handleLoadAllCases = useCallback(
    (cases: Array<{ input: string; output?: string }>) => {
      if (isEffectiveReadOnly || !cases || cases.length === 0) return;
      const loaded: TestCaseItem[] = cases.map((c, i) => ({
        id: String(i + 1),
        name: `Case ${i + 1}`,
        input: c.input,
        output: c.output || '',
      }));
      setTestCases(loaded);
      setActiveCaseIndex(0);
      activeCaseIndexRef.current = 0;
      setStdin(loaded[0].input);
      setExpectedOutput(loaded[0].output);
      stdinRef.current = loaded[0].input;
      expectedOutputRef.current = loaded[0].output;
      setCaseResults({});
      ydocRef.current?.getMap('workspaceMeta').set('testCases', loaded);
    },
    [isEffectiveReadOnly]
  );

  const handleProblemNotesChange = useCallback(
    (val: string) => {
      if (isEffectiveReadOnly) return;
      setProblemNotes(val);
      if (notesSyncTimerRef.current) clearTimeout(notesSyncTimerRef.current);
      notesSyncTimerRef.current = setTimeout(() => {
        if (!canMutateSharedRef.current) return;
        ydocRef.current?.getMap('workspaceMeta').set('problemNotes', val);
      }, 250);
    },
    [isEffectiveReadOnly]
  );

  const handleProblemDataChange = useCallback(
    (data: ProblemData | null) => {
      if (isEffectiveReadOnly) return;
      setProblemData(data);
      const doc = ydocRef.current;
      if (!doc) return;
      const meta = doc.getMap<any>('workspaceMeta');
      doc.transact(() => {
        meta.set('problemData', data);
        if (data === null) {
          setActiveProblemIndex(-1);
          activeProblemIndexRef.current = -1;
          meta.set('activeProblemIndex', -1);
        }
      });
    },
    [isEffectiveReadOnly]
  );

  const handleSelectQueueProblem = useCallback(
    (targetIndex: number) => {
      if (isStrictViewerRef.current) return;

      const queue = problemQueueRef.current;
      if (targetIndex < 0 || targetIndex >= queue.length) return;
      const targetProb = queue[targetIndex];
      const doc = ydocRef.current;
      if (!doc || !targetProb) return;

      // In Self View-Only mode: allow browsing statements & sample cases locally without mutating shared Yjs doc
      if (isSelfViewOnlyRef.current) {
        const nextCases: TestCaseItem[] =
          targetProb.sampleCases && targetProb.sampleCases.length > 0
            ? targetProb.sampleCases.map((c, i) => ({
                id: c.id || String(i + 1),
                name: c.name || `Case ${i + 1}`,
                input: c.input,
                output: c.output || '',
              }))
            : [{ id: '1', name: 'Case 1', input: '', output: '' }];

        setTestCases(nextCases);
        testCasesRef.current = nextCases;
        setActiveCaseIndex(0);
        activeCaseIndexRef.current = 0;
        setStdin(nextCases[0].input);
        setExpectedOutput(nextCases[0].output);
        stdinRef.current = nextCases[0].input;
        expectedOutputRef.current = nextCases[0].output;
        setCaseResults({});
        setActiveProblemIndex(targetIndex);
        activeProblemIndexRef.current = targetIndex;
        setProblemData(targetProb as any);
        return;
      }

      commitActiveProblemElapsed();

      const currentIdx = activeProblemIndexRef.current;
      const currentProb = queue[currentIdx];
      const codeByProblem = doc.getMap<string>('codeByProblem');
      const testCasesByProblem = doc.getMap<string>('testCasesByProblem');

      // 1. Save current problem code & testcases
      if (currentProb && currentIdx !== targetIndex) {
        const currentCode = editorHandleRef.current?.getCode() || doc.getText('monaco').toString();
        if (currentCode.trim().length > 0 && !isBuiltInBoilerplate(currentCode)) {
          codeByProblem.set(`${currentProb.id}:${language}`, currentCode);
          codeByProblem.set(currentProb.id, currentCode);
        }
        testCasesByProblem.set(currentProb.id, JSON.stringify(testCasesRef.current));
      }

      // 2. Retrieve or initialize target problem code
      const savedCode =
        codeByProblem.get(`${targetProb.id}:${language}`) || codeByProblem.get(targetProb.id);
      let nextCode = savedCode;
      if (!nextCode || nextCode.trim().length === 0 || isBuiltInBoilerplate(nextCode)) {
        const langSlug = language === 'python' ? 'python3' : language;
        const snippet = targetProb.codeSnippets?.find(
          (s) => s.langSlug === langSlug || s.langSlug === language
        );
        if (snippet?.code) {
          nextCode = snippet.code;
        } else if (targetProb.platform === 'LEETCODE' && language === 'cpp') {
          nextCode = `class Solution {\npublic:\n    \n};\n`;
        } else {
          nextCode = getEffectiveTemplate(language);
        }
      }

      const sharedText = doc.getText('monaco');
      doc.transact(() => {
        sharedText.delete(0, sharedText.length);
        sharedText.insert(0, nextCode);
      });
      editorHandleRef.current?.setCode(nextCode);

      // 3. Retrieve or initialize target problem testcases
      const savedCasesRaw = testCasesByProblem.get(targetProb.id);
      let nextCases: TestCaseItem[] = [];
      if (savedCasesRaw) {
        try {
          nextCases = JSON.parse(savedCasesRaw);
        } catch {}
      }
      if (nextCases.length === 0 && targetProb.sampleCases && targetProb.sampleCases.length > 0) {
        nextCases = targetProb.sampleCases.map((c, i) => ({
          id: c.id || String(i + 1),
          name: c.name || `Case ${i + 1}`,
          input: c.input,
          output: c.output || '',
        }));
      }
      if (nextCases.length === 0) {
        nextCases = [{ id: '1', name: 'Case 1', input: '', output: '' }];
      }

      setTestCases(nextCases);
      testCasesRef.current = nextCases;
      setActiveCaseIndex(0);
      activeCaseIndexRef.current = 0;
      setStdin(nextCases[0].input);
      setExpectedOutput(nextCases[0].output);
      stdinRef.current = nextCases[0].input;
      expectedOutputRef.current = nextCases[0].output;
      setCaseResults({});

      setActiveProblemIndex(targetIndex);
      activeProblemIndexRef.current = targetIndex;
      setProblemData(targetProb as any);

      doc.transact(() => {
        const meta = doc.getMap<any>('workspaceMeta');
        meta.set('activeProblemIndex', targetIndex);
        meta.set('problemData', targetProb);
        meta.set('testCases', nextCases);
        meta.set('stdin', nextCases[0].input);
        meta.set('expectedOutput', nextCases[0].output);
        meta.delete('executionResult');
      });
    },
    [language, getEffectiveTemplate, commitActiveProblemElapsed]
  );

  const handleAddToQueue = useCallback(
    (newProblem: ProblemData, autoSelect: boolean = true) => {
      if (!canMutateSharedRef.current) return;

      const existingQueue = problemQueueRef.current;
      const targetUrlOrId = newProblem.url || newProblem.title;
      const incomingCanonicalKey = getCanonicalProblemKey({
        platform: newProblem.platform,
        url: newProblem.url,
        urlOrId: targetUrlOrId,
        contestId: newProblem.contestId,
        index: newProblem.index,
        title: newProblem.title,
      });

      const existingIndex = existingQueue.findIndex((item) => {
        const itemKey = getCanonicalProblemKey({
          platform: item.platform,
          url: item.url,
          urlOrId: item.urlOrId,
          contestId: item.contestId,
          index: item.index,
          title: item.title,
        });
        return (
          itemKey === incomingCanonicalKey ||
          (item.urlOrId &&
            targetUrlOrId &&
            item.urlOrId.toLowerCase() === targetUrlOrId.toLowerCase()) ||
          (item.title &&
            newProblem.title &&
            item.title.toLowerCase() === newProblem.title.toLowerCase())
        );
      });

      if (existingIndex !== -1) {
        const existing = existingQueue[existingIndex];
        const hasNewSnippets =
          (!existing.codeSnippets || existing.codeSnippets.length === 0) &&
          Boolean(newProblem.codeSnippets && newProblem.codeSnippets.length > 0);
        const hasRicherDescription =
          isPlaceholderDescription(existing.description) &&
          !isPlaceholderDescription(newProblem.description);
        const hasRicherCases =
          existing.sampleCases.length === 0 &&
          Boolean(newProblem.sampleCases && newProblem.sampleCases.length > 0);

        const needsMerge =
          hasNewSnippets ||
          hasRicherDescription ||
          hasRicherCases ||
          (!existing.timeLimit && Boolean(newProblem.timeLimit)) ||
          (!existing.memoryLimit && Boolean(newProblem.memoryLimit)) ||
          (!existing.tags?.length && Boolean(newProblem.tags?.length)) ||
          (!existing.difficulty && Boolean(newProblem.difficulty));

        if (needsMerge) {
          const updatedItem: QueueProblemItem = {
            ...existing,
            url: existing.url || newProblem.url,
            contestId: existing.contestId ?? newProblem.contestId,
            index: existing.index ?? newProblem.index,
            timeLimit: newProblem.timeLimit || existing.timeLimit,
            memoryLimit: newProblem.memoryLimit || existing.memoryLimit,
            difficulty: existing.difficulty || newProblem.difficulty,
            tags: existing.tags?.length ? existing.tags : newProblem.tags,
            description: hasRicherDescription ? newProblem.description : existing.description,
            inputSpecification: existing.inputSpecification || newProblem.inputSpecification,
            outputSpecification: existing.outputSpecification || newProblem.outputSpecification,
            sampleCases: hasRicherCases
              ? (newProblem.sampleCases || []).map((c, i) => ({
                  id: String(i + 1),
                  name: `Case ${i + 1}`,
                  input: c.input,
                  output: c.output || '',
                }))
              : existing.sampleCases,
            codeSnippets: hasNewSnippets ? newProblem.codeSnippets : existing.codeSnippets,
          };

          const updated = [...existingQueue];
          updated[existingIndex] = updatedItem;
          setProblemQueue(updated);
          problemQueueRef.current = updated;
          ydocRef.current?.getMap('workspaceMeta').set('problemQueue', updated);

          if (activeProblemIndexRef.current === existingIndex) {
            setProblemData(updatedItem as any);
            const doc = ydocRef.current;
            if (doc) {
              const meta = doc.getMap<any>('workspaceMeta');
              doc.transact(() => {
                meta.set('problemData', updatedItem);
                if (hasRicherCases) {
                  meta.set('testCases', updatedItem.sampleCases);
                  meta.set('stdin', updatedItem.sampleCases[0]?.input || '');
                  meta.set('expectedOutput', updatedItem.sampleCases[0]?.output || '');
                }
              });
              if (hasRicherCases) {
                setTestCases(updatedItem.sampleCases);
                testCasesRef.current = updatedItem.sampleCases;
                setActiveCaseIndex(0);
                activeCaseIndexRef.current = 0;
                setStdin(updatedItem.sampleCases[0]?.input || '');
                setExpectedOutput(updatedItem.sampleCases[0]?.output || '');
              }
            }

            if (hasNewSnippets) {
              const currentCode =
                editorHandleRef.current?.getCode() ||
                ydocRef.current?.getText('monaco').toString() ||
                '';
              if (isBuiltInBoilerplate(currentCode)) {
                const langSlug = language === 'python' ? 'python3' : language;
                const snippet = updatedItem.codeSnippets?.find(
                  (s) => s.langSlug === langSlug || s.langSlug === language
                );
                if (snippet?.code) {
                  const docRef = ydocRef.current;
                  if (docRef) {
                    const sharedText = docRef.getText('monaco');
                    docRef.transact(() => {
                      sharedText.delete(0, sharedText.length);
                      sharedText.insert(0, snippet.code);
                    });
                  }
                  editorHandleRef.current?.setCode(snippet.code);
                }
              }
            }
          }
        }

        if (autoSelect) {
          handleSelectQueueProblem(existingIndex);
        }
        return;
      }

      const id =
        newProblem.url ||
        `${newProblem.platform.toLowerCase()}_${
          typeof crypto !== 'undefined' && crypto.randomUUID
            ? crypto.randomUUID()
            : `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
        }`;
      const item: QueueProblemItem = {
        id,
        platform: newProblem.platform,
        urlOrId: targetUrlOrId,
        url: newProblem.url,
        contestId: newProblem.contestId,
        index: newProblem.index,
        title: newProblem.title,
        timeLimit: newProblem.timeLimit,
        memoryLimit: newProblem.memoryLimit,
        difficulty: newProblem.difficulty,
        tags: newProblem.tags,
        description: newProblem.description,
        inputSpecification: newProblem.inputSpecification,
        outputSpecification: newProblem.outputSpecification,
        sampleCases: (newProblem.sampleCases || []).map((c, i) => ({
          id: String(i + 1),
          name: `Case ${i + 1}`,
          input: c.input,
          output: c.output || '',
        })),
        codeSnippets: newProblem.codeSnippets,
        status: 'TODO',
        timeSpentSeconds: 0,
      };

      const updated = [...existingQueue, item];
      setProblemQueue(updated);
      problemQueueRef.current = updated;
      ydocRef.current?.getMap('workspaceMeta').set('problemQueue', updated);

      if (autoSelect) {
        handleSelectQueueProblem(updated.length - 1);
      }
    },
    [handleSelectQueueProblem, language]
  );

  const handleRemoveFromQueue = useCallback(
    (id: string) => {
      if (!canMutateSharedRef.current) return;
      const currentQueue = problemQueueRef.current;
      const removedIdx = currentQueue.findIndex((p) => p.id === id);
      if (removedIdx === -1) return;

      const updated = currentQueue.filter((p) => p.id !== id);
      const doc = ydocRef.current;
      const prevActiveIdx = activeProblemIndexRef.current;

      setProblemQueue(updated);
      problemQueueRef.current = updated;
      doc?.getMap('workspaceMeta').set('problemQueue', updated);

      if (updated.length === 0) {
        setActiveProblemIndex(-1);
        activeProblemIndexRef.current = -1;
        setProblemData(null);
        doc?.transact(() => {
          const meta = doc.getMap<any>('workspaceMeta');
          meta.set('activeProblemIndex', -1);
          meta.set('problemData', null);
        });
        return;
      }

      if (removedIdx === prevActiveIdx) {
        const nextIdx = Math.min(removedIdx, updated.length - 1);
        handleSelectQueueProblem(nextIdx);
      } else if (removedIdx < prevActiveIdx) {
        const shiftedIdx = prevActiveIdx - 1;
        setActiveProblemIndex(shiftedIdx);
        activeProblemIndexRef.current = shiftedIdx;
        doc?.getMap('workspaceMeta').set('activeProblemIndex', shiftedIdx);
      }
    },
    [handleSelectQueueProblem]
  );

  const handleUpdateProblemStatus = useCallback((id: string, status: QueueProblemStatus) => {
    if (!canMutateSharedRef.current) return;
    const updated = problemQueueRef.current.map((p) =>
      p.id === id ? { ...p, status } : p
    );
    setProblemQueue(updated);
    problemQueueRef.current = updated;
    ydocRef.current?.getMap('workspaceMeta').set('problemQueue', updated);
  }, []);

  const handleClearSolvedFromQueue = useCallback(() => {
    if (!canMutateSharedRef.current) return;
    const current = problemQueueRef.current;
    const activeId = current[activeProblemIndexRef.current]?.id;
    const updated = current.filter((p) => p.status !== 'SOLVED');
    if (updated.length === current.length) return;

    const doc = ydocRef.current;
    setProblemQueue(updated);
    problemQueueRef.current = updated;
    doc?.getMap('workspaceMeta').set('problemQueue', updated);

    if (updated.length === 0) {
      setActiveProblemIndex(-1);
      activeProblemIndexRef.current = -1;
      setProblemData(null);
      doc?.transact(() => {
        const meta = doc.getMap<any>('workspaceMeta');
        meta.set('activeProblemIndex', -1);
        meta.set('problemData', null);
      });
      return;
    }

    const retainedIdx = activeId ? updated.findIndex((p) => p.id === activeId) : -1;
    if (retainedIdx !== -1) {
      setActiveProblemIndex(retainedIdx);
      activeProblemIndexRef.current = retainedIdx;
      doc?.getMap('workspaceMeta').set('activeProblemIndex', retainedIdx);
    } else {
      handleSelectQueueProblem(0);
    }
  }, [handleSelectQueueProblem]);

  const handleClearSession = useCallback(() => {
    if (!canMutateSharedRef.current) return;
    const doc = ydocRef.current;
    setProblemQueue([]);
    problemQueueRef.current = [];
    setActiveProblemIndex(-1);
    activeProblemIndexRef.current = -1;
    setProblemData(null);
    doc?.transact(() => {
      const meta = doc.getMap<any>('workspaceMeta');
      meta.set('problemQueue', []);
      meta.set('activeProblemIndex', -1);
      meta.set('problemData', null);
    });
  }, []);

  const handleClearOutput = useCallback(() => {
    if (isStrictViewerRef.current) return;
    const curIdx = activeCaseIndexRef.current;
    setCaseResults((prev) => {
      const next = { ...prev };
      delete next[curIdx];
      return next;
    });
    setExecutionResult(null);
    if (canMutateSharedRef.current) {
      ydocRef.current?.getMap('workspaceMeta').set('executionResult', null);
    }
  }, []);

  const handleFormatCode = useCallback(async () => {
    if (isEffectiveReadOnly) return false;
    return (await editorHandleRef.current?.formatCode()) ?? false;
  }, [isEffectiveReadOnly]);

  const handleRunCode = useCallback(async () => {
    if (isStrictViewerRef.current) return;
    const doc = ydocRef.current;
    if (!doc || isRunningRef.current) return;

    const rawCode = editorHandleRef.current?.getCode() || doc.getText('monaco').toString();
    if (!rawCode.trim()) return;

    const code = rawCode.replace(/\r\n/g, '\n');
    const meta = doc.getMap<any>('workspaceMeta');
    const currentLang = (meta.get('language') as ExecutionLanguage) || language;
    const currentProfile = compilerProfileRef.current || 'default';
    const currentStdin = (stdinRef.current || '').replace(/\r\n/g, '\n');

    const localOnlyRun = isSelfViewOnlyRef.current;
    if (!localOnlyRun) {
      meta.set('stdin', currentStdin);
      commitActiveProblemElapsed();
    }

    if (isIoFolded) {
      toggleIoFold(false);
    }

    isRunningRef.current = true;
    setIsRunning(true);
    setRunningBy(username || 'Peer');

    if (!localOnlyRun) {
      const now = Date.now();
      doc.transact(() => {
        meta.set('isRunning', true);
        meta.set('runningBy', username || 'Peer');
        meta.set('runStartedAt', now);
      });
    }

    const watchdogTimer = setTimeout(() => {
      if (!localOnlyRun && canMutateSharedRef.current) {
        doc.transact(() => {
          meta.set('isRunning', false);
          meta.set('runningBy', null);
          meta.delete('runStartedAt');
        });
      }
      isRunningRef.current = false;
      setIsRunning(false);
      setRunningBy(null);
    }, 10_000);

    try {
      const result = await executeCodeApi({
        language: currentLang,
        compilerProfile: currentProfile,
        code,
        stdin: currentStdin,
      });

      const curCaseIdx = activeCaseIndexRef.current;
      const resultWithCase = {
        ...result,
        caseIndex: curCaseIdx,
      };
      setExecutionResult(resultWithCase);
      setCaseResults((prev) => ({
        ...prev,
        [curCaseIdx]: resultWithCase,
      }));

      if (!localOnlyRun) {
        if (testCasesRef.current.length === 1 && expectedOutputRef.current.trim().length > 0) {
          if (computeVerdict(result.stdout, expectedOutputRef.current) === 'ACCEPTED') {
            const queue = problemQueueRef.current;
            const curProb = queue[activeProblemIndexRef.current];
            if (curProb && curProb.status !== 'SOLVED') {
              handleUpdateProblemStatus(curProb.id, 'SOLVED');
            }
          }
        }

        doc.transact(() => {
          meta.set('isRunning', false);
          meta.set('runningBy', null);
          meta.delete('runStartedAt');
          meta.set('executionResult', resultWithCase);
        });
      }
    } catch (err) {
      const curCaseIdx = activeCaseIndexRef.current;
      const fallbackError: ExecutionResult & { caseIndex?: number } = {
        stdout: '',
        stderr: getApiErrorMessage(err, 'Execution request failed.'),
        exitCode: 1,
        executionTimeMs: 0,
        status: 'RUNTIME_ERROR',
        triggeredBy: username || 'Peer',
        timestamp: new Date().toISOString(),
        caseIndex: curCaseIdx,
      };
      setExecutionResult(fallbackError);
      setCaseResults((prev) => ({
        ...prev,
        [curCaseIdx]: fallbackError,
      }));
      if (!localOnlyRun) {
        doc.transact(() => {
          meta.set('isRunning', false);
          meta.set('runningBy', null);
          meta.delete('runStartedAt');
          meta.set('executionResult', fallbackError);
        });
      }
    } finally {
      clearTimeout(watchdogTimer);
      if (!localOnlyRun && canMutateSharedRef.current) {
        doc.transact(() => {
          meta.set('isRunning', false);
          meta.set('runningBy', null);
          meta.delete('runStartedAt');
        });
      }
      isRunningRef.current = false;
      setIsRunning(false);
      setRunningBy(null);
    }
  }, [language, username, isIoFolded, toggleIoFold, handleUpdateProblemStatus, commitActiveProblemElapsed]);

  const handleRunAllCases = useCallback(async () => {
    if (isStrictViewerRef.current) return;
    const doc = ydocRef.current;
    if (!doc || isRunningRef.current) return;

    const rawCode = editorHandleRef.current?.getCode() || doc.getText('monaco').toString();
    if (!rawCode.trim()) return;
    const code = rawCode.replace(/\r\n/g, '\n');

    const cases = testCasesRef.current;
    if (!cases || cases.length === 0) return;

    const meta = doc.getMap<any>('workspaceMeta');
    const currentLang = (meta.get('language') as ExecutionLanguage) || language;
    const currentProfile = compilerProfileRef.current || 'default';
    const localOnlyRun = isSelfViewOnlyRef.current;

    if (!localOnlyRun) {
      commitActiveProblemElapsed();
    }

    if (isIoFolded) {
      toggleIoFold(false);
    }

    isRunningRef.current = true;
    setIsRunning(true);
    setRunningBy(username || 'Peer');

    if (!localOnlyRun) {
      const now = Date.now();
      doc.transact(() => {
        meta.set('isRunning', true);
        meta.set('runningBy', username || 'Peer');
        meta.set('runStartedAt', now);
      });
    }

    try {
      const results: Record<number, ExecutionResult & { caseIndex?: number }> = {};
      let allPassed = true;

      for (let i = 0; i < cases.length; i++) {
        // Renew lease before each testcase so multi-case batches > 12s never unlock prematurely
        if (!localOnlyRun && canMutateSharedRef.current) {
          meta.set('runStartedAt', Date.now());
        }

        const tc = cases[i];
        const currentStdin = (tc.input || '').replace(/\r\n/g, '\n');
        const res = await executeCodeApi({
          language: currentLang,
          compilerProfile: currentProfile,
          code,
          stdin: currentStdin,
        });

        const resWithCase = {
          ...res,
          caseIndex: i,
        };
        results[i] = resWithCase;

        if (res.status === 'COMPILE_ERROR') {
          for (let rem = i + 1; rem < cases.length; rem++) {
            results[rem] = {
              ...res,
              caseIndex: rem,
            };
          }
          allPassed = false;
          break;
        }

        if (tc.output && tc.output.trim().length > 0) {
          const verdict = computeVerdict(res.stdout, tc.output);
          if (verdict !== 'ACCEPTED') {
            allPassed = false;
          }
        } else if (res.status !== 'SUCCESS') {
          allPassed = false;
        }
      }

      setCaseResults(results);
      const curIdx = activeCaseIndexRef.current;

      let focusIdx = curIdx;
      for (let i = 0; i < cases.length; i++) {
        const r = results[i];
        const tc = cases[i];
        if (!r || r.status !== 'SUCCESS') {
          focusIdx = i;
          break;
        }
        if (tc.output && tc.output.trim().length > 0) {
          const v = computeVerdict(r.stdout, tc.output);
          if (v !== 'ACCEPTED') {
            focusIdx = i;
            break;
          }
        }
      }

      handleSelectCase(focusIdx);
      if (results[focusIdx]) {
        setExecutionResult(results[focusIdx]);
        if (!localOnlyRun) {
          doc.transact(() => {
            meta.set('executionResult', results[focusIdx]);
          });
        }
      }

      if (!localOnlyRun && allPassed && cases.length > 0) {
        const queue = problemQueueRef.current;
        const curProb = queue[activeProblemIndexRef.current];
        if (curProb && curProb.status !== 'SOLVED') {
          handleUpdateProblemStatus(curProb.id, 'SOLVED');
        }
      }
    } catch (err) {
      const curCaseIdx = activeCaseIndexRef.current;
      const fallbackError: ExecutionResult & { caseIndex?: number } = {
        stdout: '',
        stderr: getApiErrorMessage(err, 'Run all testcases failed.'),
        exitCode: 1,
        executionTimeMs: 0,
        status: 'RUNTIME_ERROR',
        triggeredBy: username || 'Peer',
        timestamp: new Date().toISOString(),
        caseIndex: curCaseIdx,
      };
      setExecutionResult(fallbackError);
    } finally {
      isRunningRef.current = false;
      setIsRunning(false);
      setRunningBy(null);
      if (!localOnlyRun && canMutateSharedRef.current) {
        doc.transact(() => {
          meta.set('isRunning', false);
          meta.set('runningBy', null);
          meta.delete('runStartedAt');
        });
      }
    }
  }, [
    language,
    username,
    isIoFolded,
    toggleIoFold,
    handleSelectCase,
    handleUpdateProblemStatus,
    commitActiveProblemElapsed,
  ]);

  return {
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
    isTimerRunning: timerState.isRunning,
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
  };
}
