import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  Clock,
  Copy,
  Edit2,
  ExternalLink,
  Folder,
  FolderOpen,
  FolderPlus,
  Loader2,
  Lock,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import {
  getProblemExternalUrl,
  type ProblemData,
  type RoomDTO,
  type WishlistDTO,
  type WishlistWithItemsDTO,
} from '@codev/shared';

import {
  addWishlistItemApi,
  addWishlistItemsBulkApi,
  createWishlistApi,
  deleteWishlistApi,
  getWishlistDetailApi,
  removeWishlistItemApi,
  updateWishlistApi,
} from '@/api/wishlists';
import {
  WishlistLaunchModal,
  type WishlistLaunchTarget,
} from '@/components/dashboard/WishlistLaunchModal';
import {
  CURATED_WISHLISTS,
  curatedWishlistToProblems,
  getDifficultyBadgeClass,
  type CuratedWishlist,
} from '@/components/room/wishlists.constants';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getApiErrorMessage } from '@/lib/api';
import { formatRelativeTime } from '@/lib/utils';

interface DashboardWishlistsSectionProps {
  wishlists: WishlistDTO[];
  isLoadingWishlists: boolean;
  wishlistsError: string | null;
  onRefreshWishlists: () => Promise<void>;
  workspaces: RoomDTO[];
  selectedWishlistId?: string | null;
  onSelectWishlistId?: (id: string | null, opts?: { replace?: boolean }) => void;
}

export function DashboardWishlistsSection({
  wishlists,
  isLoadingWishlists,
  wishlistsError,
  onRefreshWishlists,
  workspaces,
  selectedWishlistId: controlledWishlistId,
  onSelectWishlistId,
}: DashboardWishlistsSectionProps) {
  const [internalWishlistId, setInternalWishlistId] = useState<string | null>(null);
  const selectedWishlistId =
    controlledWishlistId !== undefined ? controlledWishlistId : internalWishlistId;
  const setSelectedWishlistId = useCallback(
    (id: string | null, opts?: { replace?: boolean }) => {
      if (onSelectWishlistId) {
        onSelectWishlistId(id, opts);
      } else {
        setInternalWishlistId(id);
      }
    },
    [onSelectWishlistId]
  );
  const [selectedDetail, setSelectedDetail] = useState<WishlistWithItemsDTO | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Overview folder filter & creation
  const [folderSearch, setFolderSearch] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Drill-down controls
  const [addUrlInput, setAddUrlInput] = useState('');
  const [isAddingProblem, setIsAddingProblem] = useState(false);
  const [addProblemError, setAddProblemError] = useState<string | null>(null);
  const [itemSearch, setItemSearch] = useState('');
  const [isEditingMeta, setIsEditingMeta] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [isSavingMeta, setIsSavingMeta] = useState(false);

  // Curated cloning & launch state
  const [cloningCuratedId, setCloningCuratedId] = useState<string | null>(null);
  const [clonedCuratedId, setClonedCuratedId] = useState<string | null>(null);
  const cloneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hydratingLaunchId, setHydratingLaunchId] = useState<string | null>(null);
  const [launchTarget, setLaunchTarget] = useState<WishlistLaunchTarget | null>(null);

  useEffect(() => {
    return () => {
      if (cloneTimerRef.current) {
        clearTimeout(cloneTimerRef.current);
      }
    };
  }, []);

  const loadFolderDetail = useCallback(async (wishlistId: string) => {
    try {
      setIsLoadingDetail(true);
      setDetailError(null);
      const detail = await getWishlistDetailApi(wishlistId);
      setSelectedDetail(detail);
      setEditName(detail.name);
      setEditDescription(detail.description || '');
    } catch (err) {
      setDetailError(getApiErrorMessage(err, 'Failed to load folder items'));
    } finally {
      setIsLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    if (selectedWishlistId) {
      loadFolderDetail(selectedWishlistId);
    } else {
      setSelectedDetail(null);
      setItemSearch('');
      setIsEditingMeta(false);
      setAddProblemError(null);
    }
  }, [selectedWishlistId, loadFolderDetail]);

  const handleCreateWishlist = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed || isCreating) return;

    try {
      setIsCreating(true);
      setActionError(null);
      const created = await createWishlistApi({
        name: trimmed,
        description: newDescription.trim() || undefined,
        visibility: 'PRIVATE',
      });
      setNewName('');
      setNewDescription('');
      setShowCreateForm(false);
      await onRefreshWishlists();
      setSelectedWishlistId(created.id);
    } catch (err) {
      setActionError(getApiErrorMessage(err, 'Failed to create wishlist folder'));
    } finally {
      setIsCreating(false);
    }
  };

  const handleDeleteWishlist = async (wishlist: WishlistDTO, e: React.MouseEvent) => {
    e.stopPropagation();
    const confirmed = window.confirm(
      `Delete wishlist folder "${wishlist.name}"? Problems inside will be removed from this folder.`
    );
    if (!confirmed) return;

    try {
      setActionError(null);
      await deleteWishlistApi(wishlist.id);
      if (selectedWishlistId === wishlist.id) {
        setSelectedWishlistId(null, { replace: true });
      }
      await onRefreshWishlists();
    } catch (err) {
      setActionError(getApiErrorMessage(err, 'Failed to delete wishlist folder'));
    }
  };

  const handleStartFolderRoom = async (wishlistId: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (hydratingLaunchId) return;

    try {
      setHydratingLaunchId(wishlistId);
      setActionError(null);
      const detail =
        selectedDetail?.id === wishlistId
          ? selectedDetail
          : await getWishlistDetailApi(wishlistId);

      if (detail.items.length === 0) {
        setActionError(`"${detail.name}" is empty. Add at least one problem first.`);
        return;
      }

      setLaunchTarget({
        name: detail.name,
        problems: detail.items.map((item) => item.problem),
        wishlistId: detail.id,
      });
    } catch (err) {
      setActionError(getApiErrorMessage(err, 'Failed to load folder problems for launch'));
    } finally {
      setHydratingLaunchId(null);
    }
  };

  const handleStartCuratedRoom = (curated: CuratedWishlist) => {
    setLaunchTarget({
      name: curated.title,
      problems: curatedWishlistToProblems(curated, 'Imported from curated wishlist'),
      curatedId: curated.id,
    });
  };

  const handleStartSingleProblemRoom = (problem: ProblemData) => {
    setLaunchTarget({
      name: problem.title,
      problems: [problem],
    });
  };

  const handleCloneCurated = async (curated: CuratedWishlist) => {
    if (cloningCuratedId) return;
    try {
      setCloningCuratedId(curated.id);
      setActionError(null);

      // Avoid creating duplicate folder names when cloning repeatedly
      const existingNames = new Set(wishlists.map((w) => w.name.trim().toLowerCase()));
      let targetName = curated.title;
      let suffix = 2;
      while (existingNames.has(targetName.toLowerCase())) {
        targetName = `${curated.title} (${suffix})`;
        suffix++;
      }

      const created = await createWishlistApi({
        name: targetName,
        description: curated.description,
        visibility: 'PRIVATE',
      });
      const problems = curatedWishlistToProblems(curated, 'Cloned from curated wishlist');
      await addWishlistItemsBulkApi(created.id, {
        items: problems.map((problem) => ({ problem })),
      });
      await onRefreshWishlists();
      setClonedCuratedId(curated.id);
      if (cloneTimerRef.current) clearTimeout(cloneTimerRef.current);
      cloneTimerRef.current = setTimeout(() => {
        setClonedCuratedId(null);
        cloneTimerRef.current = null;
      }, 2000);
    } catch (err) {
      setActionError(getApiErrorMessage(err, 'Failed to clone starter collection'));
    } finally {
      setCloningCuratedId(null);
    }
  };

  const handleAddProblem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWishlistId || !addUrlInput.trim() || isAddingProblem) return;

    try {
      setIsAddingProblem(true);
      setAddProblemError(null);
      await addWishlistItemApi(selectedWishlistId, {
        urlOrId: addUrlInput.trim(),
      });
      setAddUrlInput('');
      await Promise.all([loadFolderDetail(selectedWishlistId), onRefreshWishlists()]);
    } catch (err) {
      setAddProblemError(getApiErrorMessage(err, 'Failed to import & save problem'));
    } finally {
      setIsAddingProblem(false);
    }
  };

  const handleRemoveItem = async (itemId: string) => {
    if (!selectedWishlistId) return;
    try {
      setDetailError(null);
      await removeWishlistItemApi(selectedWishlistId, itemId);
      await Promise.all([loadFolderDetail(selectedWishlistId), onRefreshWishlists()]);
    } catch (err) {
      setDetailError(getApiErrorMessage(err, 'Failed to remove problem from folder'));
    }
  };

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDetail || !editName.trim() || isSavingMeta) return;
    try {
      setIsSavingMeta(true);
      setDetailError(null);
      await updateWishlistApi(selectedDetail.id, {
        name: editName.trim(),
        description: editDescription.trim() || null,
      });
      setIsEditingMeta(false);
      await Promise.all([loadFolderDetail(selectedDetail.id), onRefreshWishlists()]);
    } catch (err) {
      setDetailError(getApiErrorMessage(err, 'Failed to update folder details'));
    } finally {
      setIsSavingMeta(false);
    }
  };

  const filteredFolders = useMemo(() => {
    const q = folderSearch.trim().toLowerCase();
    if (!q) return wishlists;
    return wishlists.filter(
      (w) =>
        w.name.toLowerCase().includes(q) ||
        (w.description || '').toLowerCase().includes(q)
    );
  }, [wishlists, folderSearch]);

  const filteredItems = useMemo(() => {
    if (!selectedDetail) return [];
    const q = itemSearch.trim().toLowerCase();
    if (!q) return selectedDetail.items;
    return selectedDetail.items.filter(
      (item) =>
        item.problem.title.toLowerCase().includes(q) ||
        item.problem.platform.toLowerCase().includes(q) ||
        (item.problem.difficulty || '').toLowerCase().includes(q)
    );
  }, [selectedDetail, itemSearch]);

  return (
    <div className="space-y-6">
      {(wishlistsError || actionError) && (
        <div className="p-3 text-xs font-medium rounded-xl bg-destructive/10 border border-destructive/20 text-destructive flex items-center justify-between gap-2">
          <span>{actionError || wishlistsError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-xs font-mono hover:underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {selectedWishlistId ? (
        /* ── VIEW B: Folder Drill-Down ───────────────────────────────────────── */
        <div className="space-y-5">
          {/* Top Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border/50">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setSelectedWishlistId(null)}
              className="gap-1.5 text-xs text-muted-foreground hover:text-foreground cursor-pointer -ml-2"
            >
              <ArrowLeft size={14} />
              <span>All Folders</span>
            </Button>

            {selectedDetail && selectedDetail.items.length > 0 && (
              <Button
                type="button"
                size="sm"
                onClick={() => handleStartFolderRoom(selectedDetail.id)}
                className="gap-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer shadow-xs"
              >
                <Play size={13} />
                <span>Start Room with All ({selectedDetail.items.length})</span>
                <ArrowRight size={13} />
              </Button>
            )}
          </div>

          {isLoadingDetail && !selectedDetail ? (
            <div className="rounded-xl border border-border/60 p-12 text-center space-y-3 bg-card/20">
              <Loader2 size={24} className="animate-spin text-primary mx-auto" />
              <p className="text-xs text-muted-foreground">Loading saved problems...</p>
            </div>
          ) : detailError && !selectedDetail ? (
            <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-8 text-center space-y-3">
              <p className="text-sm font-semibold text-destructive">{detailError}</p>
              <p className="text-xs text-muted-foreground">
                This wishlist folder may have been deleted or you no longer have access.
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setSelectedWishlistId(null, { replace: true })}
                className="text-xs gap-1.5 cursor-pointer"
              >
                <ArrowLeft size={13} />
                <span>Back to All Folders</span>
              </Button>
            </div>
          ) : selectedDetail ? (
            <>
              {/* Folder Info Card */}
              <div className="rounded-xl border border-border/70 bg-card/60 backdrop-blur-xs p-5 space-y-3">
                {isEditingMeta ? (
                  <form onSubmit={handleSaveMeta} className="space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <Input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        disabled={isSavingMeta}
                        placeholder="Folder name"
                        className="h-9 text-xs"
                        autoFocus
                      />
                      <Input
                        type="text"
                        value={editDescription}
                        onChange={(e) => setEditDescription(e.target.value)}
                        disabled={isSavingMeta}
                        placeholder="Optional description"
                        className="h-9 text-xs"
                      />
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setIsEditingMeta(false);
                          setEditName(selectedDetail.name);
                          setEditDescription(selectedDetail.description || '');
                        }}
                        className="h-7 text-xs cursor-pointer"
                      >
                        Cancel
                      </Button>
                      <Button
                        type="submit"
                        size="sm"
                        disabled={!editName.trim() || isSavingMeta}
                        className="h-7 text-xs cursor-pointer"
                      >
                        {isSavingMeta ? 'Saving...' : 'Save Changes'}
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <FolderOpen size={18} className="text-amber-500 shrink-0" />
                        <h2 className="text-lg font-bold text-foreground truncate">
                          {selectedDetail.name}
                        </h2>
                        <span className="px-2 py-0.5 rounded-full bg-muted text-[11px] font-medium tabular-nums text-muted-foreground shrink-0">
                          {selectedDetail.items.length} items
                        </span>
                        {selectedDetail.isOwner && (
                          <>
                            <button
                              type="button"
                              onClick={() => setIsEditingMeta(true)}
                              className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/70 cursor-pointer"
                              title="Edit folder name or description"
                            >
                              <Edit2 size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => handleDeleteWishlist(selectedDetail, e)}
                              className="p-1 rounded-md text-muted-foreground/70 hover:text-destructive hover:bg-destructive/10 cursor-pointer transition-colors"
                              title="Delete folder"
                            >
                              <Trash2 size={13} />
                            </button>
                          </>
                        )}
                      </div>
                      {selectedDetail.description && (
                        <p className="text-xs text-muted-foreground pl-6">
                          {selectedDetail.description}
                        </p>
                      )}
                    </div>

                    <span className="self-start sm:self-auto px-2 py-0.5 rounded-full text-[10px] font-medium border bg-muted/50 border-border/60 text-muted-foreground inline-flex items-center gap-1 shrink-0">
                      {selectedDetail.visibility === 'ROOM' ? (
                        <>
                          <Users size={10} />
                          <span>Room Shared</span>
                        </>
                      ) : (
                        <>
                          <Lock size={10} />
                          <span>Private Folder</span>
                        </>
                      )}
                    </span>
                  </div>
                )}

                {detailError && (
                  <p className="text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-lg p-2">
                    {detailError}
                  </p>
                )}

                {/* Add Problem Bar + Search */}
                <div className="flex flex-col sm:flex-row gap-2.5 pt-2 border-t border-border/40">
                  <form onSubmit={handleAddProblem} className="flex-1 flex gap-2">
                    <Input
                      type="text"
                      placeholder="Add LeetCode URL/slug (e.g. two-sum) or Codeforces ID (e.g. 2290H)..."
                      value={addUrlInput}
                      onChange={(e) => setAddUrlInput(e.target.value)}
                      disabled={isAddingProblem}
                      className="h-9 text-xs"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      disabled={!addUrlInput.trim() || isAddingProblem}
                      className="h-9 text-xs gap-1.5 shrink-0 cursor-pointer"
                    >
                      {isAddingProblem ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <Plus size={13} />
                      )}
                      <span>Add Problem</span>
                    </Button>
                  </form>

                  {selectedDetail.items.length > 2 && (
                    <div className="relative sm:w-56">
                      <Search
                        size={13}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                      />
                      <Input
                        type="text"
                        placeholder="Filter in folder..."
                        value={itemSearch}
                        onChange={(e) => setItemSearch(e.target.value)}
                        className="pl-8 h-9 text-xs"
                      />
                    </div>
                  )}
                </div>

                {addProblemError && (
                  <p className="text-xs text-destructive">{addProblemError}</p>
                )}
              </div>

              {/* Folder Items */}
              {filteredItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border/80 p-10 text-center space-y-2 bg-card/20">
                  <p className="text-sm font-semibold text-foreground">
                    {selectedDetail.items.length === 0
                      ? 'This folder is empty'
                      : 'No problems match your filter'}
                  </p>
                  <p className="text-xs text-muted-foreground max-w-md mx-auto">
                    {selectedDetail.items.length === 0
                      ? 'Paste any LeetCode or Codeforces problem URL above, or bookmark problems while practicing inside a room.'
                      : 'Try a different search term.'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {filteredItems.map((item) => {
                    const extUrl = getProblemExternalUrl(item.problem);
                    return (
                      <div
                        key={item.id}
                        className="group rounded-xl border border-border/70 bg-card/60 p-4 flex items-center justify-between gap-3 h-full hover:border-primary/40 transition-colors"
                      >
                        <div className="min-w-0 space-y-1.5">
                          <h4 className="text-sm font-semibold text-foreground truncate">
                            {item.problem.title}
                          </h4>
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                            <span className="px-1.5 py-0.5 rounded bg-primary/10 text-primary font-mono font-bold">
                              {item.problem.platform}
                            </span>
                            {item.problem.difficulty && (
                              <span
                                className={`px-1.5 py-0.5 rounded font-semibold ${getDifficultyBadgeClass(
                                  item.problem.difficulty
                                )}`}
                              >
                                {item.problem.difficulty}
                              </span>
                            )}
                            {item.problem.sampleCases && item.problem.sampleCases.length > 0 && (
                              <span className="text-muted-foreground tabular-nums">
                                {item.problem.sampleCases.length} cases
                              </span>
                            )}
                            {extUrl && (
                              <a
                                href={extUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-0.5 text-sky-500 hover:text-sky-400 transition-colors"
                                title="Open problem source"
                              >
                                <ExternalLink size={11} />
                              </a>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleStartSingleProblemRoom(item.problem)}
                            className="h-7 px-2.5 text-[11px] gap-1 border-primary/30 hover:bg-primary hover:text-primary-foreground cursor-pointer"
                            title="Start a CP Arena room with this problem"
                          >
                            <Play size={11} />
                            <span>Practice</span>
                          </Button>
                          {selectedDetail.isOwner && (
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(item.id)}
                              className="p-1.5 rounded-md text-muted-foreground/60 hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                              title="Remove from folder"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : null}
        </div>
      ) : (
        /* ── VIEW A: Overview Grid + Starter Collections ────────────────────── */
        <>
          {/* Section 1: User's Custom Folders */}
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-foreground flex items-center gap-2">
                  <Bookmark size={16} className="text-amber-500" />
                  <span>My Wishlist Folders</span>
                </h2>
                <p className="text-xs text-muted-foreground">
                  Organize problem sets once and launch collaborative CP rooms anytime.
                </p>
              </div>

              <div className="flex items-center gap-2">
                {wishlists.length > 0 && (
                  <div className="relative flex-1 sm:w-48">
                    <Search
                      size={13}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                      type="text"
                      placeholder="Filter folders..."
                      value={folderSearch}
                      onChange={(e) => setFolderSearch(e.target.value)}
                      className="pl-8 h-8 text-xs"
                    />
                  </div>
                )}
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setActionError(null);
                    setShowCreateForm((v) => {
                      if (v) {
                        setNewName('');
                        setNewDescription('');
                      }
                      return !v;
                    });
                  }}
                  className="h-8 gap-1.5 text-xs font-semibold cursor-pointer shrink-0"
                >
                  <FolderPlus size={14} />
                  <span>New Folder</span>
                </Button>
              </div>
            </div>

            {showCreateForm && (
              <form
                onSubmit={handleCreateWishlist}
                className="rounded-xl border border-primary/40 bg-card/80 p-4 space-y-3 animate-in fade-in-0 duration-150"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    type="text"
                    placeholder="Folder name (e.g. DP Essentials, Google Prep)..."
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    disabled={isCreating}
                    className="h-9 text-xs"
                    autoFocus
                  />
                  <Input
                    type="text"
                    placeholder="Optional description..."
                    value={newDescription}
                    onChange={(e) => setNewDescription(e.target.value)}
                    disabled={isCreating}
                    className="h-9 text-xs"
                  />
                </div>
                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setShowCreateForm(false);
                      setNewName('');
                      setNewDescription('');
                      setActionError(null);
                    }}
                    className="h-8 text-xs cursor-pointer"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={!newName.trim() || isCreating}
                    className="h-8 text-xs gap-1.5 cursor-pointer"
                  >
                    {isCreating && <Loader2 size={12} className="animate-spin" />}
                    <span>Create Folder</span>
                  </Button>
                </div>
              </form>
            )}

            {isLoadingWishlists && wishlists.length === 0 ? (
              <div className="rounded-xl border border-border/60 p-12 text-center space-y-3 bg-card/20">
                <Loader2 size={24} className="animate-spin text-primary mx-auto" />
                <p className="text-xs text-muted-foreground">Loading wishlist folders...</p>
              </div>
            ) : filteredFolders.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border/80 p-8 sm:p-10 text-center space-y-2.5 bg-card/20">
                <div className="h-10 w-10 rounded-full bg-amber-500/10 flex items-center justify-center mx-auto text-amber-500">
                  <Folder size={20} />
                </div>
                <p className="text-sm font-semibold text-foreground">
                  {folderSearch ? 'No matching wishlist folders' : 'No custom wishlist folders yet'}
                </p>
                <p className="text-xs text-muted-foreground max-w-md mx-auto">
                  {folderSearch
                    ? 'Try a different search keyword.'
                    : 'Create your first folder above or clone a curated Starter Collection below to begin curating problems.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
                {filteredFolders.map((w) => (
                  <div
                    key={w.id}
                    onClick={() => setSelectedWishlistId(w.id)}
                    className="rounded-xl border border-border/70 bg-card/60 backdrop-blur-xs p-4 sm:p-5 flex flex-col justify-between h-full gap-4 hover:border-primary/40 hover:-translate-y-0.5 hover:shadow-md transition-all duration-150 group cursor-pointer"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <Folder size={16} className="text-amber-500 shrink-0" />
                          <h3 className="font-semibold text-sm text-foreground group-hover:text-primary transition-colors truncate">
                            {w.name}
                          </h3>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {w.visibility === 'ROOM' && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-500 dark:text-sky-400 text-[10px] font-medium inline-flex items-center gap-1">
                              <Users size={10} />
                              <span>Room</span>
                            </span>
                          )}
                          {w.isOwner && (
                            <button
                              type="button"
                              onClick={(e) => handleDeleteWishlist(w, e)}
                              className="p-1 rounded-md text-muted-foreground/60 hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                              title="Delete folder"
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      </div>

                      {w.description && (
                        <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                          {w.description}
                        </p>
                      )}
                    </div>

                    <div className="space-y-2.5 pt-2.5 border-t border-border/40">
                      <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                        <span className="px-1.5 py-0.5 rounded bg-muted text-[10px] font-medium text-foreground">
                          {w.itemCount} {w.itemCount === 1 ? 'problem' : 'problems'}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px]">
                          <Clock size={11} />
                          {formatRelativeTime(w.updatedAt)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-muted-foreground group-hover:text-primary transition-colors inline-flex items-center gap-1">
                          <span>Manage</span>
                          <ArrowRight size={12} />
                        </span>

                        <Button
                          type="button"
                          size="sm"
                          disabled={w.itemCount === 0 || hydratingLaunchId === w.id}
                          onClick={(e) => handleStartFolderRoom(w.id, e)}
                          className="h-7 px-2.5 text-[11px] font-semibold gap-1 bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer disabled:opacity-40"
                          title={
                            w.itemCount === 0
                              ? 'Add at least 1 problem before launching'
                              : 'Create or open a CP Arena room with all problems in this folder'
                          }
                        >
                          {hydratingLaunchId === w.id ? (
                            <Loader2 size={11} className="animate-spin" />
                          ) : (
                            <Play size={11} />
                          )}
                          <span>Start Room</span>
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Section 2: Starter Collections */}
          <div className="space-y-3 pt-4 border-t border-border/40">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold tracking-tight text-foreground flex items-center gap-1.5">
                <Sparkles size={14} className="text-amber-400" />
                <span>Curated Starter Collections</span>
              </h3>
              <span className="text-[11px] text-muted-foreground">
                Clone to edit or launch immediately
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {CURATED_WISHLISTS.map((curated) => (
                <div
                  key={curated.id}
                  className="rounded-xl border border-border/70 bg-card/45 p-4 flex flex-col justify-between h-full gap-4"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-semibold text-foreground">{curated.title}</h4>
                      <span className="text-[10px] font-medium tabular-nums px-1.5 py-0.5 rounded bg-muted text-muted-foreground shrink-0">
                        {curated.problems.length} problems
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">{curated.description}</p>
                    <div className="flex flex-wrap gap-1 pt-1">
                      {curated.problems.slice(0, 3).map((p) => (
                        <span
                          key={p.urlOrId}
                          className="text-[10px] px-1.5 py-0.5 rounded border border-border/60 bg-background/60 text-muted-foreground truncate max-w-[170px]"
                        >
                          {p.title}
                        </span>
                      ))}
                      {curated.problems.length > 3 && (
                        <span className="text-[10px] tabular-nums text-muted-foreground px-1 py-0.5">
                          +{curated.problems.length - 3} more
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/40">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={Boolean(cloningCuratedId)}
                      onClick={() => handleCloneCurated(curated)}
                      className="h-7 px-2.5 text-[11px] gap-1 cursor-pointer"
                    >
                      {cloningCuratedId === curated.id ? (
                        <Loader2 size={11} className="animate-spin" />
                      ) : clonedCuratedId === curated.id ? (
                        <Check size={11} className="text-emerald-500" />
                      ) : (
                        <Copy size={11} />
                      )}
                      <span>{clonedCuratedId === curated.id ? 'Cloned' : 'Clone to Folders'}</span>
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      onClick={() => handleStartCuratedRoom(curated)}
                      className="h-7 px-2.5 text-[11px] font-semibold gap-1 bg-primary text-primary-foreground cursor-pointer"
                    >
                      <Play size={11} />
                      <span>Start Room</span>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      <WishlistLaunchModal
        target={launchTarget}
        workspaces={workspaces}
        onClose={() => setLaunchTarget(null)}
      />
    </div>
  );
}
