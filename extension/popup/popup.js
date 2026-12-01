const ICON_PLUS_SVG =
  '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
const ICON_SPINNER_SVG =
  '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>';

document.addEventListener('DOMContentLoaded', async () => {
  const statusPill = document.getElementById('status-pill');
  const statusText = document.getElementById('status-text');
  const problemTitleEl = document.getElementById('problem-title');
  const problemMetaEl = document.getElementById('problem-meta');
  const platformBadge = document.getElementById('platform-badge');
  const authStatusText = document.getElementById('auth-status-text');
  const authSigninBtn = document.getElementById('auth-signin-btn');
  const targetRoomSelect = document.getElementById('target-room-select');
  const sendBtn = document.getElementById('send-btn');
  const feedbackBanner = document.getElementById('feedback-banner');
  const lastSentSection = document.getElementById('last-sent-section');
  const lastSentTitle = document.getElementById('last-sent-title');
  const footerLink = document.getElementById('arena-footer-link');

  const settingsToggleBtn = document.getElementById('settings-toggle-btn');
  const settingsPanel = document.getElementById('settings-panel');
  const inputApiUrl = document.getElementById('input-api-url');
  const inputClientUrl = document.getElementById('input-client-url');
  const saveSettingsBtn = document.getElementById('save-settings-btn');
  const resetSettingsBtn = document.getElementById('reset-settings-btn');

  let currentProblem = null;
  let activeConfig = await getCodevConfig();
  let selectedTarget = { type: 'launcher', id: '__LAUNCHER__', label: 'New Arena' };

  function setSendButtonState(sending) {
    sendBtn.disabled = sending || !currentProblem;
    sendBtn.innerHTML = sending ? ICON_SPINNER_SVG : ICON_PLUS_SVG;
    const labelSpan = document.createElement('span');
    if (sending) {
      labelSpan.textContent = 'Adding...';
    } else if (selectedTarget?.type === 'wishlist') {
      labelSpan.textContent = `Save to "${selectedTarget.label || 'Wishlist'}"`;
    } else if (selectedTarget?.type === 'session') {
      labelSpan.textContent = `Add to "${selectedTarget.label || 'Room'}"`;
    } else if (selectedTarget?.type === 'room') {
      labelSpan.textContent = `Open "${selectedTarget.label || 'Room'}" & Add`;
    } else {
      labelSpan.textContent = 'Open in CodeV (/import)';
    }
    sendBtn.appendChild(labelSpan);
  }

  function syncUiToConfig(cfg) {
    activeConfig = cfg;
    inputApiUrl.value = cfg.apiUrl;
    inputClientUrl.value = cfg.clientUrl;
    footerLink.href = cfg.clientUrl;
    try {
      const host = new URL(cfg.clientUrl).host;
      footerLink.innerText = `Open CodeV Arena (${host}) ↗`;
    } catch {
      footerLink.innerText = 'Open CodeV Arena ↗';
    }
  }

  function isLocalUrl(urlStr) {
    try {
      const h = new URL(urlStr).hostname;
      return h === 'localhost' || h === '127.0.0.1';
    } catch {
      return false;
    }
  }

  async function checkServer(cfg) {
    statusPill.className = 'status-pill checking';
    statusText.innerText = 'Checking...';

    try {
      const res = await fetch(`${cfg.apiUrl}/health`);
      if (res.ok) {
        statusPill.className = 'status-pill online';
        statusText.innerText = 'Online';
        return true;
      }
    } catch {}

    if (cfg.localCompanionUrl && isLocalUrl(cfg.apiUrl)) {
      try {
        const res = await fetch(`${cfg.localCompanionUrl}/health`);
        if (res.ok) {
          statusPill.className = 'status-pill online';
          statusText.innerText = 'Online (:10043)';
          return true;
        }
      } catch {}
    }

    statusPill.className = 'status-pill offline';
    statusText.innerText = 'Offline';
    return false;
  }

  function serializeTarget(t) {
    return JSON.stringify({ type: t.type, id: t.id || '', label: t.label || '' });
  }

  function appendOptGroup(label, items) {
    if (!items || items.length === 0) return;
    const grp = document.createElement('optgroup');
    grp.label = label;
    for (const item of items) {
      const opt = document.createElement('option');
      opt.value = serializeTarget(item.target);
      opt.textContent = item.text;
      grp.appendChild(opt);
    }
    targetRoomSelect.appendChild(grp);
  }

  function populateTargets() {
    chrome.runtime.sendMessage({ action: 'GET_TARGETS' }, (res) => {
      if (chrome.runtime.lastError || !res) return;

      if (res.authenticated) {
        const uname = res.user?.username ? `@${res.user.username}` : 'CodeV Account';
        authStatusText.textContent = `Connected: ${uname}`;
        authStatusText.className = 'auth-status-text authed';
        authSigninBtn.classList.add('hidden');
      } else {
        authStatusText.textContent = 'Sign in to enable Wishlists & Saved Rooms';
        authStatusText.className = 'auth-status-text';
        authSigninBtn.classList.remove('hidden');
      }

      const openRooms = Array.isArray(res.openRooms) ? res.openRooms : [];
      const wishlists = Array.isArray(res.wishlists) ? res.wishlists : [];
      const recentRooms = Array.isArray(res.recentRooms) ? res.recentRooms : [];
      selectedTarget = res.selectedTarget || { type: 'launcher', id: '__LAUNCHER__', label: 'New Arena' };

      targetRoomSelect.innerHTML = '';

      appendOptGroup(
        'Open Room Sessions (Live)',
        openRooms.map((r) => ({
          target: { type: 'session', id: r.roomId, label: r.title },
          text: `${r.title} (#${r.roomId})`,
        }))
      );

      appendOptGroup(
        'Wishlists (Saves Directly)',
        wishlists.map((w) => ({
          target: { type: 'wishlist', id: w.id, label: w.name },
          text: `${w.name} (${w.itemCount})`,
        }))
      );

      appendOptGroup(
        'Recent Rooms (Opens Tab)',
        recentRooms.map((r) => ({
          target: { type: 'room', id: r.id, label: r.name },
          text: `${r.name} (#${r.id})`,
        }))
      );

      appendOptGroup('Launcher', [
        {
          target: { type: 'launcher', id: '__LAUNCHER__', label: 'New Arena' },
          text: 'Open CodeV Launcher (/import) ↗',
        },
      ]);

      const desiredValue = serializeTarget(selectedTarget);
      if (Array.from(targetRoomSelect.options).some((o) => o.value === desiredValue)) {
        targetRoomSelect.value = desiredValue;
      }
      setSendButtonState(false);
    });
  }

  authSigninBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ action: 'OPEN_CODEV', path: '/login' }, () => {});
  });

  targetRoomSelect.addEventListener('change', () => {
    try {
      const parsed = JSON.parse(targetRoomSelect.value);
      selectedTarget = parsed;
      setSendButtonState(false);
      chrome.runtime.sendMessage({ action: 'SET_TARGET', target: parsed }, () => {});
    } catch {}
  });

  syncUiToConfig(activeConfig);
  checkServer(activeConfig);
  populateTargets();

  // Settings Panel Handlers
  settingsToggleBtn.addEventListener('click', () => {
    settingsPanel.classList.toggle('hidden');
  });

  saveSettingsBtn.addEventListener('click', async () => {
    const rawApi = inputApiUrl.value.trim().replace(/\/+$/, '');
    const rawClient = inputClientUrl.value.trim().replace(/\/+$/, '');
    if (!rawApi || !rawClient) {
      feedbackBanner.className = 'feedback-banner error';
      feedbackBanner.innerText = 'Both Backend API URL and Web App URL are required.';
      return;
    }

    let parsedApi;
    let parsedClient;
    try {
      parsedApi = new URL(rawApi);
      parsedClient = new URL(rawClient);
      if (
        !['http:', 'https:'].includes(parsedApi.protocol) ||
        !['http:', 'https:'].includes(parsedClient.protocol)
      ) {
        throw new Error('Only http/https URLs are supported');
      }
    } catch {
      feedbackBanner.className = 'feedback-banner error';
      feedbackBanner.innerText = 'Please enter valid http:// or https:// URLs.';
      return;
    }

    const originsToRequest = [
      `${parsedApi.protocol}//${parsedApi.host}/*`,
      `${parsedClient.protocol}//${parsedClient.host}/*`,
    ];

    if (chrome.permissions?.request) {
      try {
        await chrome.permissions.request({ origins: originsToRequest });
      } catch {}
    }

    await chrome.storage.sync.set({
      codevApiUrl: rawApi,
      codevClientUrl: rawClient,
    });

    const refreshed = await getCodevConfig();
    syncUiToConfig(refreshed);
    populateTargets();
    const ok = await checkServer(refreshed);
    feedbackBanner.className = ok ? 'feedback-banner success' : 'feedback-banner error';
    feedbackBanner.innerText = ok
      ? `Connected to ${parsedApi.host}`
      : `Could not reach ${refreshed.apiUrl}/health`;
  });

  resetSettingsBtn.addEventListener('click', async () => {
    await chrome.storage.sync.remove(['codevApiUrl', 'codevClientUrl']);
    const defaults = await getCodevConfig();
    syncUiToConfig(defaults);
    populateTargets();
    await checkServer(defaults);
    feedbackBanner.className = 'feedback-banner hidden';
  });

  // Query Active Tab for Problem Data
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.id) {
      const isCf =
        tab.url &&
        (tab.url.includes('codeforces.com/contest/') ||
          tab.url.includes('codeforces.com/problemset/problem/') ||
          tab.url.includes('codeforces.com/gym/'));
      const isLc = tab.url && tab.url.includes('leetcode.com/problems/');

      if (isCf || isLc) {
        platformBadge.innerText = isCf ? 'Codeforces' : 'LeetCode';
        platformBadge.className = `badge ${isCf ? 'codeforces' : 'leetcode'}`;

        chrome.tabs.sendMessage(tab.id, { action: 'GET_PROBLEM_DATA' }, (response) => {
          if (!chrome.runtime.lastError && response && response.problem) {
            currentProblem = response.problem;
            problemTitleEl.innerText = currentProblem.title;
            const casesCount = currentProblem.sampleCases?.length || 0;
            problemMetaEl.innerText = `${casesCount} test cases | Limits: ${currentProblem.timeLimit || '2s'}, ${currentProblem.memoryLimit || '256MB'}`;
            setSendButtonState(false);
          } else {
            problemTitleEl.innerText = tab.title.replace(/ - Codeforces.*| - LeetCode.*/i, '');
            problemMetaEl.innerText = 'Refresh this problem tab once to activate extension';
            sendBtn.disabled = true;
          }
        });
      } else {
        platformBadge.innerText = 'Inactive';
        platformBadge.className = 'badge';
        problemTitleEl.innerText = 'No CP Problem Detected';
        problemMetaEl.innerText = 'Navigate to a problem on Codeforces or LeetCode';
        sendBtn.disabled = true;
      }
    }
  } catch (err) {
    console.error('Failed to query tab:', err);
  }

  // Load Last Sent Problem
  chrome.storage.local.get(['lastProblem', 'lastSentAt'], (res) => {
    if (res.lastProblem) {
      lastSentSection.classList.remove('hidden');
      const timeStr = res.lastSentAt
        ? new Date(res.lastSentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : '';
      lastSentTitle.innerText = `${res.lastProblem.title} (${timeStr})`;
    }
  });

  // Send Problem Handler
  sendBtn.addEventListener('click', async () => {
    if (!currentProblem) return;

    setSendButtonState(true);
    feedbackBanner.className = 'feedback-banner hidden';

    chrome.runtime.sendMessage(
      { action: 'SEND_PROBLEM', problem: currentProblem, target: selectedTarget },
      (response) => {
        setSendButtonState(false);

        if (!chrome.runtime.lastError && response && response.success) {
          feedbackBanner.className = 'feedback-banner success';
          if (response.mode === 'wishlist') {
            feedbackBanner.innerText = response.alreadyExists
              ? `"${currentProblem.title}" is already in "${response.wishlistName}"`
              : `Saved "${currentProblem.title}" to Wishlist "${response.wishlistName}"`;
          } else if (response.mode === 'launcher') {
            feedbackBanner.innerText = `Opening CodeV Arena launcher for "${currentProblem.title}"...`;
          } else if (response.openedTab) {
            feedbackBanner.innerText = `Opening "${response.roomName}" with "${currentProblem.title}"...`;
          } else {
            feedbackBanner.innerText = `Added "${currentProblem.title}" to "${response.roomName}"`;
          }
          lastSentSection.classList.remove('hidden');
          lastSentTitle.innerText = `${currentProblem.title} (Just now)`;
        } else {
          feedbackBanner.className = 'feedback-banner error';
          feedbackBanner.innerText = `Failed: ${response?.error || 'Check CodeV Server URL in Settings'}`;
        }
      }
    );
  });
});
