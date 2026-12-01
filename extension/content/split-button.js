/**
 * Shared Split-Pill Button ([ + | Target ▾ ]) and Portal Dropdown Widget
 * Used by both Codeforces and LeetCode content scripts.
 */
(function () {
  'use strict';

  const ICON_PLUS =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
  const ICON_SPINNER =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>';
  const ICON_CHECK =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
  const ICON_ALERT =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';
  const ICON_BOLT =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>';
  const ICON_BOOKMARK =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>';
  const ICON_EXTERNAL =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>';
  const ICON_CHEVRON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>';
  const ICON_FOLDER =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>';

  let toastTimer = null;

  function showToast(message, options = {}) {
    const { isError = false, actionLabel, onAction } =
      typeof options === 'boolean' ? { isError: options } : options;

    const existing = document.getElementById('codev-toast-msg');
    if (existing) existing.remove();
    if (toastTimer) clearTimeout(toastTimer);

    const toast = document.createElement('div');
    toast.id = 'codev-toast-msg';
    toast.className = 'codev-toast';
    toast.style.borderColor = isError ? '#ef4444' : '#10b981';

    const iconWrap = document.createElement('span');
    iconWrap.style.color = isError ? '#f87171' : '#34d399';
    iconWrap.style.display = 'inline-flex';
    iconWrap.innerHTML = isError ? ICON_ALERT : ICON_BOLT;

    const textSpan = document.createElement('span');
    textSpan.textContent = message;

    toast.appendChild(iconWrap);
    toast.appendChild(textSpan);

    if (actionLabel && typeof onAction === 'function') {
      const actionBtn = document.createElement('button');
      actionBtn.type = 'button';
      actionBtn.className = 'codev-toast-action';
      actionBtn.textContent = actionLabel;
      actionBtn.addEventListener('click', () => {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
        onAction();
      });
      toast.appendChild(actionBtn);
    }

    document.body.appendChild(toast);

    toastTimer = setTimeout(() => {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 4200);
  }

  function getCanonicalKeyFromLocation() {
    const host = window.location.hostname.toLowerCase();
    const path = window.location.pathname;

    if (host.includes('leetcode.com')) {
      const m = path.match(/\/problems\/([^/?#]+)/i);
      if (m?.[1]) return `leetcode:${m[1].toLowerCase()}`;
    }

    if (host.includes('codeforces.com')) {
      const cfContest = path.match(/\/contest\/(\d+)\/problem\/([A-Za-z0-9]+)/i);
      if (cfContest?.[1] && cfContest?.[2]) {
        return `codeforces:${cfContest[1]}/${cfContest[2].toUpperCase()}`;
      }
      const cfProblemset = path.match(/\/problemset\/problem\/(\d+)\/([A-Za-z0-9]+)/i);
      if (cfProblemset?.[1] && cfProblemset?.[2]) {
        return `codeforces:${cfProblemset[1]}/${cfProblemset[2].toUpperCase()}`;
      }
      const cfGym = path.match(/\/gym\/(\d+)\/problem\/([A-Za-z0-9]+)/i);
      if (cfGym?.[1] && cfGym?.[2]) {
        return `codeforces:gym/${cfGym[1]}/${cfGym[2].toUpperCase()}`;
      }
    }

    return null;
  }

  function truncateLabel(str, maxLen = 20) {
    const clean = String(str || '').trim();
    if (clean.length <= maxLen) return clean;
    return `${clean.slice(0, maxLen - 1)}…`;
  }

  function formatTargetSummary(target) {
    if (!target) {
      return { icon: ICON_EXTERNAL, text: 'New Arena ↗', tooltip: 'Open problem in CodeV (/import)' };
    }
    if (target.type === 'wishlist') {
      const name = target.label || 'Wishlist';
      return {
        icon: ICON_BOOKMARK,
        text: `Wishlist · ${truncateLabel(name, 16)}`,
        tooltip: `Save directly to Wishlist: ${name}`,
      };
    }
    if (target.type === 'session') {
      const name = target.label || `Room #${target.id}`;
      return {
        icon: ICON_BOLT,
        text: `Session · ${truncateLabel(name, 16)}`,
        tooltip: `Add directly to open Room Session: ${name}`,
      };
    }
    if (target.type === 'room') {
      const name = target.label || `Room #${target.id}`;
      return {
        icon: ICON_FOLDER,
        text: `Room · ${truncateLabel(name, 16)} ↗`,
        tooltip: `Open Room "${name}" and add problem`,
      };
    }
    return {
      icon: ICON_EXTERNAL,
      text: 'New Arena ↗',
      tooltip: 'Open CodeV Launcher (/import) with this problem',
    };
  }

  function createSplitWidget({ idPrefix, extractProblem }) {
    const wrap = document.createElement('div');
    wrap.id = `${idPrefix}-split-wrap`;
    wrap.className = 'codev-split-wrap';

    const pill = document.createElement('div');
    pill.id = `${idPrefix}-export-btn`;
    pill.className = 'codev-split-pill';

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'codev-split-add';
    addBtn.innerHTML = `${ICON_PLUS}<span>Add</span>`;

    const divider = document.createElement('span');
    divider.className = 'codev-split-divider';

    const targetBtn = document.createElement('button');
    targetBtn.type = 'button';
    targetBtn.className = 'codev-split-target';

    const targetIconSpan = document.createElement('span');
    targetIconSpan.className = 'codev-split-target-icon';

    const targetLabelSpan = document.createElement('span');
    targetLabelSpan.className = 'codev-split-target-label';

    const chevronSpan = document.createElement('span');
    chevronSpan.className = 'codev-split-chevron';
    chevronSpan.innerHTML = ICON_CHEVRON;

    targetBtn.appendChild(targetIconSpan);
    targetBtn.appendChild(targetLabelSpan);
    targetBtn.appendChild(chevronSpan);

    pill.appendChild(addBtn);
    pill.appendChild(divider);
    pill.appendChild(targetBtn);
    wrap.appendChild(pill);

    // Dropdown is portaled onto document.body while open to escape LeetCode pane overflow clipping
    const dropdown = document.createElement('div');
    dropdown.className = 'codev-dropdown hidden';

    let state = {
      authenticated: false,
      user: null,
      openRooms: [],
      recentRooms: [],
      wishlists: [],
      selectedTarget: { type: 'launcher', id: '__LAUNCHER__', label: 'New Arena' },
    };
    let isBusy = false;
    let isOpen = false;
    let isCreatingWishlist = false;
    let resetTimer = null;

    function updatePillLabel() {
      const summary = formatTargetSummary(state.selectedTarget);
      targetIconSpan.innerHTML = summary.icon;
      targetLabelSpan.textContent = summary.text;
      targetBtn.title = 'Click to switch destination (Session, Wishlist, or New Arena)';
      addBtn.title = summary.tooltip;
    }

    function setAddButtonVisual(mode, labelText) {
      pill.classList.remove('codev-loading', 'codev-success', 'codev-error');
      if (mode === 'loading') {
        pill.classList.add('codev-loading');
        addBtn.innerHTML = `${ICON_SPINNER}<span>${labelText || 'Adding...'}</span>`;
      } else if (mode === 'success') {
        pill.classList.add('codev-success');
        addBtn.innerHTML = `${ICON_CHECK}<span>${labelText || 'Added'}</span>`;
      } else if (mode === 'error') {
        pill.classList.add('codev-error');
        addBtn.innerHTML = `${ICON_ALERT}<span>${labelText || 'Retry'}</span>`;
      } else {
        addBtn.innerHTML = `${ICON_PLUS}<span>Add</span>`;
      }
    }

    function isSameTarget(a, b) {
      if (!a || !b) return false;
      return a.type === b.type && String(a.id || '') === String(b.id || '');
    }

    function closeDropdown() {
      if (!isOpen) return;
      isOpen = false;
      isCreatingWishlist = false;
      dropdown.classList.add('hidden');
      chevronSpan.classList.remove('open');
      if (dropdown.parentNode) {
        dropdown.parentNode.removeChild(dropdown);
      }
    }

    function chooseTarget(target) {
      state.selectedTarget = target;
      updatePillLabel();
      closeDropdown();
      chrome.runtime.sendMessage({ action: 'SET_TARGET', target }, () => {});
    }

    function buildSectionTitle(text) {
      const el = document.createElement('div');
      el.className = 'codev-dd-section';
      el.textContent = text;
      return el;
    }

    function buildMenuItem({ icon, title, badge, badgeClass, active, onClick }) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `codev-dd-item${active ? ' active' : ''}`;

      const left = document.createElement('span');
      left.className = 'codev-dd-item-left';

      const iconEl = document.createElement('span');
      iconEl.className = 'codev-dd-item-icon';
      iconEl.innerHTML = icon;

      const textEl = document.createElement('span');
      textEl.className = 'codev-dd-item-title';
      textEl.textContent = title;
      textEl.title = title;

      left.appendChild(iconEl);
      left.appendChild(textEl);
      btn.appendChild(left);

      if (badge !== null && badge !== undefined) {
        const badgeEl = document.createElement('span');
        badgeEl.className = `codev-dd-badge${badgeClass ? ` ${badgeClass}` : ''}`;
        badgeEl.textContent = badge;
        btn.appendChild(badgeEl);
      }

      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        onClick();
      });
      return btn;
    }

    function renderDropdown() {
      dropdown.innerHTML = '';
      const currentKey = getCanonicalKeyFromLocation();

      // 1. Open Room Sessions
      if (state.openRooms.length > 0) {
        dropdown.appendChild(buildSectionTitle('Open Room Sessions'));
        for (const room of state.openRooms) {
          const targetObj = { type: 'session', id: room.roomId, label: room.title };
          dropdown.appendChild(
            buildMenuItem({
              icon: '<span class="codev-live-dot"></span>',
              title: room.title,
              badge: 'Live',
              badgeClass: 'live',
              active: isSameTarget(state.selectedTarget, targetObj),
              onClick: () => chooseTarget(targetObj),
            })
          );
        }
      }

      // 2. Wishlists Section
      dropdown.appendChild(buildSectionTitle('Wishlists'));
      if (state.authenticated) {
        if (state.wishlists.length === 0) {
          const emptyHint = document.createElement('div');
          emptyHint.className = 'codev-dd-empty';
          emptyHint.textContent = 'No wishlist folders yet.';
          dropdown.appendChild(emptyHint);
        } else {
          for (const wl of state.wishlists) {
            const targetObj = { type: 'wishlist', id: wl.id, label: wl.name };
            const isAlreadySaved =
              currentKey &&
              Array.isArray(wl.problemKeys) &&
              wl.problemKeys.includes(currentKey);

            dropdown.appendChild(
              buildMenuItem({
                icon: ICON_BOOKMARK,
                title: wl.name,
                badge: isAlreadySaved ? `✓ ${wl.itemCount ?? 0}` : String(wl.itemCount ?? 0),
                badgeClass: isAlreadySaved ? 'saved' : '',
                active: isSameTarget(state.selectedTarget, targetObj),
                onClick: () => chooseTarget(targetObj),
              })
            );
          }
        }

        // Inline New Wishlist creator
        if (isCreatingWishlist) {
          const form = document.createElement('form');
          form.className = 'codev-dd-create-form';
          const input = document.createElement('input');
          input.type = 'text';
          input.className = 'codev-dd-input';
          input.placeholder = 'New wishlist name...';
          input.maxLength = 80;

          const saveBtn = document.createElement('button');
          saveBtn.type = 'submit';
          saveBtn.className = 'codev-dd-save-btn';
          saveBtn.textContent = 'Create';

          form.appendChild(input);
          form.appendChild(saveBtn);

          form.addEventListener('submit', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const val = input.value.trim();
            if (!val) return;
            saveBtn.disabled = true;
            saveBtn.textContent = '...';
            chrome.runtime.sendMessage({ action: 'CREATE_WISHLIST', name: val }, (res) => {
              if (!chrome.runtime.lastError && res?.success && res.selectedTarget) {
                isCreatingWishlist = false;
                refreshTargets().then(() => {
                  state.selectedTarget = res.selectedTarget;
                  updatePillLabel();
                  closeDropdown();
                  showToast(`Created Wishlist "${val}"`);
                });
              } else {
                saveBtn.disabled = false;
                saveBtn.textContent = 'Create';
                showToast(
                  res?.error || chrome.runtime.lastError?.message || 'Could not create wishlist',
                  { isError: true }
                );
              }
            });
          });

          dropdown.appendChild(form);
          setTimeout(() => input.focus(), 0);
        } else {
          dropdown.appendChild(
            buildMenuItem({
              icon: ICON_PLUS,
              title: 'New Wishlist folder...',
              badge: null,
              active: false,
              onClick: () => {
                isCreatingWishlist = true;
                renderDropdown();
              },
            })
          );
        }
      } else {
        dropdown.appendChild(
          buildMenuItem({
            icon: ICON_EXTERNAL,
            title: 'Sign in on CodeV to load Wishlists',
            badge: '↗',
            active: false,
            onClick: () => {
              closeDropdown();
              chrome.runtime.sendMessage({ action: 'OPEN_CODEV', path: '/login' }, () => {});
            },
          })
        );
      }

      // 3. Recent Closed Rooms (only shown if any exist)
      if (state.recentRooms.length > 0) {
        dropdown.appendChild(buildSectionTitle('Recent Rooms (Opens Tab)'));
        for (const room of state.recentRooms) {
          const targetObj = { type: 'room', id: room.id, label: room.name };
          dropdown.appendChild(
            buildMenuItem({
              icon: ICON_FOLDER,
              title: room.name,
              badge: '↗',
              active: isSameTarget(state.selectedTarget, targetObj),
              onClick: () => chooseTarget(targetObj),
            })
          );
        }
      }

      // 4. Launcher (/import)
      dropdown.appendChild(buildSectionTitle('CodeV Launcher'));
      const launcherTarget = { type: 'launcher', id: '__LAUNCHER__', label: 'New Arena' };
      dropdown.appendChild(
        buildMenuItem({
          icon: ICON_EXTERNAL,
          title: 'Open Launcher (/import)',
          badge: '↗',
          active: isSameTarget(state.selectedTarget, launcherTarget),
          onClick: () => chooseTarget(launcherTarget),
        })
      );
    }

    function positionDropdown() {
      if (!isOpen) return;
      const rect = pill.getBoundingClientRect();

      // Close cleanly if the pill was scrolled completely out of the visible viewport
      if (rect.bottom < 0 || rect.top > window.innerHeight || rect.width === 0) {
        closeDropdown();
        return;
      }

      const menuWidth = 268;
      const viewportMargin = 8;

      // Align right edge to the pill's right edge so it stays inside split panes cleanly
      let leftPos = rect.right - menuWidth;
      if (leftPos < viewportMargin) {
        leftPos = Math.min(rect.left, window.innerWidth - menuWidth - viewportMargin);
      }
      leftPos = Math.max(viewportMargin, leftPos);

      const spaceBelow = window.innerHeight - rect.bottom - 12;
      const spaceAbove = rect.top - 12;
      const openAbove = spaceBelow < 180 && spaceAbove > spaceBelow;

      dropdown.style.width = `${menuWidth}px`;
      dropdown.style.left = `${Math.round(leftPos)}px`;
      dropdown.style.right = 'auto';

      if (openAbove) {
        dropdown.style.top = 'auto';
        dropdown.style.bottom = `${Math.round(window.innerHeight - rect.top + 6)}px`;
        dropdown.style.maxHeight = `${Math.max(140, Math.min(340, spaceAbove))}px`;
      } else {
        dropdown.style.bottom = 'auto';
        dropdown.style.top = `${Math.round(rect.bottom + 6)}px`;
        dropdown.style.maxHeight = `${Math.max(140, Math.min(340, spaceBelow))}px`;
      }
    }

    function refreshTargets() {
      return new Promise((resolve) => {
        try {
          chrome.runtime.sendMessage({ action: 'GET_TARGETS' }, (res) => {
            if (!chrome.runtime.lastError && res) {
              state = {
                authenticated: Boolean(res.authenticated),
                user: res.user || null,
                openRooms: Array.isArray(res.openRooms) ? res.openRooms : [],
                recentRooms: Array.isArray(res.recentRooms) ? res.recentRooms : [],
                wishlists: Array.isArray(res.wishlists) ? res.wishlists : [],
                selectedTarget: res.selectedTarget || state.selectedTarget,
              };
              updatePillLabel();
              if (isOpen) {
                renderDropdown();
                positionDropdown();
              }
            }
            resolve(state);
          });
        } catch {
          resolve(state);
        }
      });
    }

    targetBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (isBusy) return;
      if (isOpen) {
        closeDropdown();
        return;
      }
      isOpen = true;
      chevronSpan.classList.add('open');
      renderDropdown();
      dropdown.classList.remove('hidden');
      if (!dropdown.parentNode) {
        document.body.appendChild(dropdown);
      }
      positionDropdown();
      await refreshTargets();
    });

    addBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (isBusy) return;
      closeDropdown();

      if (resetTimer) clearTimeout(resetTimer);
      isBusy = true;
      addBtn.disabled = true;
      setAddButtonVisual('loading', 'Adding...');

      let problemData = null;
      try {
        problemData = await extractProblem();
      } catch {
        problemData = null;
      }

      if (!problemData) {
        setAddButtonVisual('error', 'Failed');
        showToast('Could not extract problem statement', { isError: true });
        resetTimer = setTimeout(() => {
          isBusy = false;
          addBtn.disabled = false;
          setAddButtonVisual('idle');
        }, 2800);
        return;
      }

      chrome.runtime.sendMessage(
        { action: 'SEND_PROBLEM', problem: problemData, target: state.selectedTarget },
        (response) => {
          if (chrome.runtime.lastError || !response || !response.success) {
            setAddButtonVisual('error', 'Retry');
            const detail =
              response?.error ||
              chrome.runtime.lastError?.message ||
              'Check Server URL in CodeV extension popup';

            const needsLogin = /sign in/i.test(detail);
            showToast(detail, {
              isError: true,
              actionLabel: needsLogin ? 'Sign in ↗' : undefined,
              onAction: needsLogin
                ? () => chrome.runtime.sendMessage({ action: 'OPEN_CODEV', path: '/login' }, () => {})
                : undefined,
            });
          } else if (response.mode === 'wishlist') {
            setAddButtonVisual('success', response.alreadyExists ? 'Saved' : 'Saved ✓');
            const wlName = response.wishlistName || 'Wishlist';
            showToast(
              response.alreadyExists
                ? `"${problemData.title}" is already in "${wlName}"`
                : `Saved "${problemData.title}" to "${wlName}"`
            );
            refreshTargets();
          } else if (response.mode === 'launcher') {
            setAddButtonVisual('success', 'Opening...');
            showToast(`Opening CodeV Arena for "${problemData.title}"...`);
          } else if (response.openedTab) {
            setAddButtonVisual('success', 'Opening...');
            showToast(`Opening "${response.roomName || 'Room'}" with "${problemData.title}"...`);
          } else {
            setAddButtonVisual('success', 'Added');
            showToast(`Added "${problemData.title}" to "${response.roomName || 'Session'}"!`);
          }

          resetTimer = setTimeout(() => {
            isBusy = false;
            addBtn.disabled = false;
            setAddButtonVisual('idle');
          }, 2600);
        }
      );
    });

    const handleOutsideClick = (e) => {
      if (isOpen && !wrap.contains(e.target) && !dropdown.contains(e.target)) {
        closeDropdown();
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isOpen) {
        closeDropdown();
      }
    };
    const handleViewportUpdate = () => {
      if (isOpen) positionDropdown();
    };
    const handleFocusRefresh = () => {
      if (document.visibilityState === 'visible') {
        refreshTargets();
      }
    };
    const handleRuntimeMsg = (req) => {
      if (req?.action === 'CODEV_TARGETS_UPDATED') {
        refreshTargets();
      }
    };

    document.addEventListener('click', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleViewportUpdate, { passive: true, capture: true });
    window.addEventListener('resize', handleViewportUpdate, { passive: true });
    window.addEventListener('focus', handleFocusRefresh);
    document.addEventListener('visibilitychange', handleFocusRefresh);
    chrome.runtime.onMessage.addListener(handleRuntimeMsg);

    updatePillLabel();
    refreshTargets();

    return {
      element: wrap,
      refreshTargets,
      destroy() {
        closeDropdown();
        document.removeEventListener('click', handleOutsideClick);
        document.removeEventListener('keydown', handleKeyDown);
        window.removeEventListener('scroll', handleViewportUpdate, { capture: true });
        window.removeEventListener('resize', handleViewportUpdate);
        window.removeEventListener('focus', handleFocusRefresh);
        document.removeEventListener('visibilitychange', handleFocusRefresh);
        chrome.runtime.onMessage.removeListener(handleRuntimeMsg);
        if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
      },
    };
  }

  window.CodevSplitButton = {
    create: createSplitWidget,
    showToast,
  };
})();
