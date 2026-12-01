/**
 * CodeV Arena Companion - Background Service Worker
 * Handles split-button targets (Open Sessions, Wishlists, Recent Rooms, /import Launcher),
 * silent auth token sync with CodeV web tabs, and 1-click problem routing.
 */

importScripts('../config.js');

const STORAGE_KEYS = {
  AUTH: 'extensionAuth',
  TARGET: 'selectedTarget',
  PREFERRED_ROOM: 'preferredRoomId',
  LAST_PROBLEM: 'lastProblem',
  LAST_SENT_AT: 'lastSentAt',
};

function clearLegacyInboxAndBadge() {
  chrome.storage.local.remove(['pendingProblems']).catch(() => {});
  try {
    chrome.action.setBadgeText({ text: '' });
  } catch {}
}

chrome.runtime.onInstalled.addListener(clearLegacyInboxAndBadge);
chrome.runtime.onStartup.addListener(clearLegacyInboxAndBadge);
clearLegacyInboxAndBadge();

function normalizeUrl(urlStr) {
  return String(urlStr || '').trim().replace(/\/+$/, '');
}

function isLocalHostname(urlStr) {
  try {
    const host = new URL(urlStr).hostname;
    return host === 'localhost' || host === '127.0.0.1';
  } catch {
    return false;
  }
}

function toOriginPattern(urlStr) {
  try {
    const parsed = new URL(urlStr);
    return `${parsed.protocol}//${parsed.host}/*`;
  } catch {
    return null;
  }
}

function extractRoomIdFromUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    const match = parsed.pathname.match(/\/rooms\/([^/?#]+)/);
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

function isCodevWebTab(tabUrl, clientUrl) {
  if (!tabUrl || !/^https?:\/\//i.test(tabUrl)) return false;
  try {
    const parsedTab = new URL(tabUrl);
    const parsedClient = new URL(clientUrl);
    if (parsedTab.host === parsedClient.host) return true;
    if (
      (parsedTab.hostname === 'localhost' || parsedTab.hostname === '127.0.0.1') &&
      parsedTab.port === '5173'
    ) {
      return true;
    }
  } catch {}
  return false;
}

async function getStoredAuth(apiUrl) {
  const res = await chrome.storage.local.get([STORAGE_KEYS.AUTH]).catch(() => ({}));
  const auth = res?.[STORAGE_KEYS.AUTH];
  if (!auth?.token) return null;
  if (auth.apiUrl && normalizeUrl(auth.apiUrl) !== normalizeUrl(apiUrl)) {
    return null;
  }
  return auth;
}

async function setStoredAuth(payload) {
  if (!payload?.token) {
    await chrome.storage.local.remove([STORAGE_KEYS.AUTH]).catch(() => {});
    return null;
  }
  const authData = {
    token: payload.token,
    user: payload.user || null,
    apiUrl: normalizeUrl(payload.apiUrl),
    updatedAt: Date.now(),
  };
  await chrome.storage.local.set({ [STORAGE_KEYS.AUTH]: authData });
  return authData;
}

async function clearStoredAuth() {
  await chrome.storage.local.remove([STORAGE_KEYS.AUTH]).catch(() => {});
}

function cleanTabRoomTitle(rawTitle, roomId) {
  const title = String(rawTitle || '')
    .replace(/^CodeV\s*[—–\-|].*$/i, '')
    .replace(/\s*[—–\-|]\s*CodeV.*$/i, '')
    .trim();
  return title || `Room #${roomId}`;
}

async function notifyProblemTabsTargetsUpdated() {
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (
        tab.id !== undefined &&
        tab.url &&
        (/codeforces\.com\//i.test(tab.url) || /leetcode\.com\/problems\//i.test(tab.url))
      ) {
        chrome.tabs.sendMessage(tab.id, { action: 'CODEV_TARGETS_UPDATED' }).catch(() => {});
      }
    }
  } catch {}
}

async function notifyCodevTabsWishlistUpdated() {
  try {
    const config = await getCodevConfig();
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (tab.id !== undefined && isCodevWebTab(tab.url, config.clientUrl)) {
        chrome.scripting
          .executeScript({
            target: { tabId: tab.id },
            func: () => {
              window.postMessage({ type: 'CODEV_WISHLIST_UPDATED' }, window.location.origin);
            },
          })
          .catch(() => {});
      }
    }
  } catch {}
}

/**
 * Installs a lightweight listener in an open CodeV web tab so login/logout
 * syncs the extension auth token automatically.
 */
async function syncAuthBridgeToTab(tabId, tabUrl) {
  const config = await getCodevConfig();
  if (!isCodevWebTab(tabUrl, config.clientUrl)) return false;

  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        if (!window.__codevAuthBridgeInstalled) {
          window.__codevAuthBridgeInstalled = true;
          window.addEventListener('message', (event) => {
            if (event.source !== window || event.origin !== window.location.origin) return;
            const data = event.data;
            if (!data) return;
            if (data.type === 'CODEV_PING') {
              window.postMessage({ type: 'CODEV_PONG', version: '1.0.0' }, window.location.origin);
            } else if (data.type === 'CODEV_AUTH_TOKEN' && data.token) {
              chrome.runtime.sendMessage(
                {
                  action: 'SYNC_AUTH_TOKEN',
                  token: data.token,
                  user: data.user || null,
                  apiUrl: data.apiUrl || '',
                },
                () => {}
              );
            } else if (data.type === 'CODEV_AUTH_LOGOUT') {
              chrome.runtime.sendMessage({ action: 'SYNC_AUTH_LOGOUT' }, () => {});
            }
          });
        }
        window.postMessage({ type: 'CODEV_PONG', version: '1.0.0' }, window.location.origin);
        window.postMessage({ type: 'CODEV_REQUEST_AUTH' }, window.location.origin);
      },
    });
    return true;
  } catch {
    return false;
  }
}

async function requestAuthFromAnyOpenCodevTab(config) {
  try {
    const tabs = await chrome.tabs.query({});
    let syncedAny = false;
    for (const tab of tabs) {
      if (tab.id !== undefined && isCodevWebTab(tab.url, config.clientUrl)) {
        const ok = await syncAuthBridgeToTab(tab.id, tab.url);
        if (ok) syncedAny = true;
      }
    }
    if (syncedAny) {
      await new Promise((r) => setTimeout(r, 220));
    }
  } catch {}
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (!tab.url) return;
  if (changeInfo.status === 'complete' || changeInfo.url) {
    const config = await getCodevConfig();
    if (isCodevWebTab(tab.url, config.clientUrl)) {
      syncAuthBridgeToTab(tabId, tab.url);
      notifyProblemTabsTargetsUpdated();
    }
  }
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab?.url) return;
    if (/codeforces\.com\//i.test(tab.url) || /leetcode\.com\/problems\//i.test(tab.url)) {
      chrome.tabs.sendMessage(tabId, { action: 'CODEV_TARGETS_UPDATED' }).catch(() => {});
    } else {
      syncAuthBridgeToTab(tabId, tab.url);
    }
  } catch {}
});

chrome.tabs.onRemoved.addListener(() => {
  notifyProblemTabsTargetsUpdated();
});

async function findMatchingRoomTabs(clientUrl) {
  try {
    const tabs = await chrome.tabs.query({});
    const matching = tabs.filter((tab) => {
      if (!tab.url || !tab.url.includes('/rooms/')) return false;
      return isCodevWebTab(tab.url, clientUrl);
    });
    matching.sort((a, b) => Number(Boolean(b.active)) - Number(Boolean(a.active)));
    return matching;
  } catch {
    return [];
  }
}

async function hasApiOriginPermission(apiUrl) {
  const apiPattern = toOriginPattern(apiUrl);
  if (!apiPattern || !chrome.permissions?.contains) return true;
  try {
    return await chrome.permissions.contains({ origins: [apiPattern] });
  } catch {
    return true;
  }
}

async function apiFetchWithAuth(config, path, options = {}, { skipTabSync = false } = {}) {
  let auth = await getStoredAuth(config.apiUrl);
  if (!auth && !skipTabSync) {
    await requestAuthFromAnyOpenCodevTab(config);
    auth = await getStoredAuth(config.apiUrl);
  }

  const headers = {
    ...(options.headers || {}),
  };
  if (auth?.token) {
    headers.Authorization = `Bearer ${auth.token}`;
  }
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${config.apiUrl}${path}`, {
    ...options,
    headers,
    // Extension API calls authenticate via Bearer JWT; omitting ambient cookies avoids CORS credential mismatches
    credentials: auth?.token ? 'omit' : 'include',
  });

  if (res.status === 401 && auth?.token) {
    await clearStoredAuth();
  }

  return { res, auth };
}

function parseCodeforcesIdsFromUrl(urlStr) {
  if (!urlStr) return {};
  try {
    const u = new URL(urlStr);
    const m = u.pathname.match(/\/(?:contest|problemset\/problem|gym)\/(\d+)(?:\/problem)?\/([A-Za-z0-9]+)/i);
    if (m) {
      const contestId = Number(m[1]);
      return {
        contestId: Number.isInteger(contestId) && contestId > 0 ? contestId : undefined,
        index: m[2].toUpperCase(),
      };
    }
  } catch {}
  return {};
}

function toSavedProblemPayload(problem) {
  const cfIds = problem.platform === 'CODEFORCES' ? parseCodeforcesIdsFromUrl(problem.url) : {};
  const payload = {
    title: String(problem.title || 'Untitled Problem').trim().slice(0, 300),
    platform: problem.platform === 'LEETCODE' ? 'LEETCODE' : 'CODEFORCES',
    url: problem.url || undefined,
    contestId: problem.contestId || cfIds.contestId || undefined,
    index: problem.index || cfIds.index || undefined,
    timeLimit: problem.timeLimit || undefined,
    memoryLimit: problem.memoryLimit || undefined,
    difficulty: problem.difficulty || undefined,
    tags: Array.isArray(problem.tags)
      ? problem.tags.map((t) => String(t).slice(0, 80)).slice(0, 50)
      : undefined,
    description: problem.description ? String(problem.description).slice(0, 250_000) : undefined,
    inputSpecification: problem.inputSpecification
      ? String(problem.inputSpecification).slice(0, 50_000)
      : undefined,
    outputSpecification: problem.outputSpecification
      ? String(problem.outputSpecification).slice(0, 50_000)
      : undefined,
    sampleCases: Array.isArray(problem.sampleCases)
      ? problem.sampleCases.slice(0, 50).map((c) => ({
          input: String(c?.input || '').slice(0, 50_000),
          output: c?.output !== undefined ? String(c.output).slice(0, 50_000) : undefined,
        }))
      : undefined,
    codeSnippets: Array.isArray(problem.codeSnippets)
      ? problem.codeSnippets.slice(0, 40).map((s) => ({
          lang: String(s.lang || '').slice(0, 60),
          langSlug: String(s.langSlug || '').slice(0, 60),
          code: String(s.code || '').slice(0, 50_000),
        }))
      : undefined,
  };
  return payload;
}

async function handleGetTargets() {
  const config = await getCodevConfig();
  const matchingTabs = await findMatchingRoomTabs(config.clientUrl);

  const openRoomsMap = new Map();
  for (const tab of matchingTabs) {
    const roomId = extractRoomIdFromUrl(tab.url);
    if (!roomId || openRoomsMap.has(roomId)) continue;
    openRoomsMap.set(roomId, {
      roomId,
      tabId: tab.id,
      title: cleanTabRoomTitle(tab.title, roomId),
      active: Boolean(tab.active),
      url: tab.url,
    });
  }
  const openRooms = Array.from(openRoomsMap.values());

  let authenticated = false;
  let user = null;
  let wishlists = [];
  let recentRooms = [];

  const canReachApi = await hasApiOriginPermission(config.apiUrl);
  if (canReachApi) {
    try {
      let auth = await getStoredAuth(config.apiUrl);
      if (!auth) {
        await requestAuthFromAnyOpenCodevTab(config);
        auth = await getStoredAuth(config.apiUrl);
      }

      if (auth?.token) {
        user = auth.user || null;

        const [wlResult, roomsResult] = await Promise.all([
          apiFetchWithAuth(config, '/wishlists', {}, { skipTabSync: true }).catch(() => null),
          apiFetchWithAuth(config, '/rooms', {}, { skipTabSync: true }).catch(() => null),
        ]);

        if (wlResult?.res?.ok) {
          authenticated = true;
          const wlData = await wlResult.res.json().catch(() => ({}));
          if (Array.isArray(wlData.wishlists)) {
            wishlists = wlData.wishlists
              .filter((w) => w.isOwner || w.visibility === 'ROOM')
              .map((w) => ({
                id: w.id,
                name: w.name,
                itemCount: w.itemCount ?? (Array.isArray(w.problemKeys) ? w.problemKeys.length : 0),
                problemKeys: Array.isArray(w.problemKeys) ? w.problemKeys : [],
                visibility: w.visibility,
              }));
          }
        }

        if (roomsResult?.res?.ok) {
          authenticated = true;
          const roomsData = await roomsResult.res.json().catch(() => ({}));
          if (Array.isArray(roomsData.rooms)) {
            const roomsById = new Map(roomsData.rooms.map((r) => [r.id, r]));
            for (const openRoom of openRooms) {
              const matched = roomsById.get(openRoom.roomId);
              if (matched?.name) {
                openRoom.title = matched.name;
              }
            }

            recentRooms = roomsData.rooms
              .filter((r) => !openRoomsMap.has(r.id))
              .sort((a, b) => {
                const aCp = a.sourceType === 'COMPILER' ? 1 : 0;
                const bCp = b.sourceType === 'COMPILER' ? 1 : 0;
                if (aCp !== bCp) return bCp - aCp;
                return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
              })
              .slice(0, 6)
              .map((r) => ({
                id: r.id,
                name: r.name,
                arenaPlatform: r.arenaPlatform || null,
                sourceType: r.sourceType,
              }));
          }
        }
      }
    } catch {
      // Server offline or unauthenticated
    }
  }

  const stored = await chrome.storage.local
    .get([STORAGE_KEYS.TARGET, STORAGE_KEYS.PREFERRED_ROOM])
    .catch(() => ({}));

  let selectedTarget = stored?.[STORAGE_KEYS.TARGET] || null;
  const legacyPreferred = stored?.[STORAGE_KEYS.PREFERRED_ROOM] || null;

  if (!selectedTarget && legacyPreferred) {
    selectedTarget = { type: 'session', id: legacyPreferred };
  }

  // Validate stored target against live state and upgrade/fallback cleanly
  let resolvedTarget = null;
  if (selectedTarget?.type === 'wishlist' && selectedTarget.id) {
    const matchWl = wishlists.find((w) => w.id === selectedTarget.id);
    if (matchWl) {
      resolvedTarget = { type: 'wishlist', id: matchWl.id, label: matchWl.name };
    } else if (!authenticated && selectedTarget.label) {
      // Keep optimistic label only if API failed temporarily; otherwise fall through
      resolvedTarget = null;
    }
  } else if (selectedTarget?.type === 'session' && selectedTarget.id) {
    const matchOpen = openRooms.find((r) => r.roomId === selectedTarget.id);
    if (matchOpen) {
      resolvedTarget = { type: 'session', id: matchOpen.roomId, label: matchOpen.title };
    }
  } else if (selectedTarget?.type === 'room' && selectedTarget.id) {
    const matchOpen = openRooms.find((r) => r.roomId === selectedTarget.id);
    if (matchOpen) {
      resolvedTarget = { type: 'session', id: matchOpen.roomId, label: matchOpen.title };
    } else {
      const matchRecent = recentRooms.find((r) => r.id === selectedTarget.id);
      if (matchRecent) {
        resolvedTarget = { type: 'room', id: matchRecent.id, label: matchRecent.name };
      }
    }
  } else if (selectedTarget?.type === 'launcher') {
    resolvedTarget = { type: 'launcher', id: '__LAUNCHER__', label: 'New Arena' };
  }

  if (!resolvedTarget) {
    if (openRooms.length > 0) {
      resolvedTarget = {
        type: 'session',
        id: openRooms[0].roomId,
        label: openRooms[0].title,
      };
    } else {
      resolvedTarget = {
        type: 'launcher',
        id: '__LAUNCHER__',
        label: 'New Arena',
      };
    }
  }

  return {
    authenticated,
    user,
    apiUrl: config.apiUrl,
    clientUrl: config.clientUrl,
    openRooms,
    recentRooms,
    wishlists,
    selectedTarget: resolvedTarget,
  };
}

async function handleCreateWishlist(name) {
  const trimmed = String(name || '').trim();
  if (!trimmed) {
    throw new Error('Wishlist name is required');
  }
  const config = await getCodevConfig();
  const hasPerm = await hasApiOriginPermission(config.apiUrl);
  if (!hasPerm) {
    throw new Error(`Permission missing for ${config.apiUrl}. Click Save & Test in extension popup.`);
  }

  const { res } = await apiFetchWithAuth(config, '/wishlists', {
    method: 'POST',
    body: JSON.stringify({ name: trimmed, visibility: 'PRIVATE' }),
  });

  if (res.status === 401) {
    throw new Error('Please sign in on CodeV first to create a wishlist');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.wishlist) {
    throw new Error(data?.error?.message || `Failed to create wishlist (HTTP ${res.status})`);
  }

  const target = {
    type: 'wishlist',
    id: data.wishlist.id,
    label: data.wishlist.name,
  };
  await chrome.storage.local.set({ [STORAGE_KEYS.TARGET]: target });
  await notifyProblemTabsTargetsUpdated();
  await notifyCodevTabsWishlistUpdated();
  return { wishlist: data.wishlist, selectedTarget: target };
}

async function postCompanionProblem(config, problem, roomId) {
  const { apiUrl, localCompanionUrl } = config;

  const hasPerm = await hasApiOriginPermission(apiUrl);
  if (!hasPerm) {
    throw new Error(
      `Permission missing for ${apiUrl}. Open the CodeV extension popup (⚙️) and click Save & Test.`
    );
  }

  const companionPayload = {
    name: problem.title,
    group: problem.platform === 'LEETCODE' ? 'LeetCode' : 'Codeforces',
    url: problem.url,
    timeLimit: problem.timeLimit,
    memoryLimit: problem.memoryLimit,
    description: problem.description,
    tests: (problem.sampleCases || []).map((c) => ({
      input: c.input || '',
      output: c.output || '',
    })),
    difficulty: problem.difficulty,
    tags: problem.tags,
    platform: problem.platform,
    inputSpecification: problem.inputSpecification,
    outputSpecification: problem.outputSpecification,
    codeSnippets: Array.isArray(problem.codeSnippets) ? problem.codeSnippets : undefined,
    roomId: roomId || undefined,
  };

  let importToken = null;
  let deliveredToServer = false;
  let lastErr = null;

  try {
    const endpoint = roomId
      ? `${apiUrl}/problems/companion?roomId=${encodeURIComponent(roomId)}`
      : `${apiUrl}/problems/companion`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(companionPayload),
    });

    if (res.ok) {
      deliveredToServer = true;
      const data = await res.json().catch(() => ({}));
      if (data?.importToken) {
        importToken = data.importToken;
      }
    } else {
      lastErr = new Error(`Server ${apiUrl} responded with HTTP ${res.status}`);
    }
  } catch (err) {
    lastErr = err;
  }

  if (!deliveredToServer && localCompanionUrl && isLocalHostname(apiUrl)) {
    try {
      const localUrl = roomId
        ? `${localCompanionUrl}/?roomId=${encodeURIComponent(roomId)}`
        : localCompanionUrl;

      const res = await fetch(localUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(companionPayload),
      });
      if (res.ok) {
        deliveredToServer = true;
      }
    } catch (err) {
      lastErr = lastErr || err;
    }
  }

  return { deliveredToServer, importToken, lastErr };
}

async function handleSendProblem(problem, explicitTarget) {
  const config = await getCodevConfig();
  const targetsState = await handleGetTargets();
  const target = explicitTarget || targetsState.selectedTarget;

  // Mode 1: Direct Wishlist Save (DB-backed)
  if (target?.type === 'wishlist' && target.id) {
    const hasPerm = await hasApiOriginPermission(config.apiUrl);
    if (!hasPerm) {
      throw new Error(`Permission missing for ${config.apiUrl}. Open extension settings (⚙️) and click Save & Test.`);
    }

    const { res } = await apiFetchWithAuth(config, `/wishlists/${encodeURIComponent(target.id)}/items`, {
      method: 'POST',
      body: JSON.stringify({ problem: toSavedProblemPayload(problem) }),
    });

    if (res.status === 401) {
      throw new Error('Not signed in on CodeV. Click target dropdown -> Sign in on CodeV.');
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error?.message || `Wishlist save failed (HTTP ${res.status})`);
    }

    await chrome.storage.local.set({
      [STORAGE_KEYS.LAST_PROBLEM]: problem,
      [STORAGE_KEYS.LAST_SENT_AT]: Date.now(),
    });
    await notifyCodevTabsWishlistUpdated();

    return {
      success: true,
      mode: 'wishlist',
      title: problem.title,
      wishlistId: target.id,
      wishlistName: target.label || 'Wishlist',
      alreadyExists: Boolean(data.alreadyExists),
    };
  }

  // Mode 2: Active Open Room Tab (Session)
  if (target?.type === 'session' && target.id) {
    const roomId = target.id;
    const matchingTabs = await findMatchingRoomTabs(config.clientUrl);
    const roomTabs = matchingTabs.filter((t) => extractRoomIdFromUrl(t.url) === roomId);

    let deliveredToOpenTab = false;
    for (const tab of roomTabs) {
      if (tab.id === undefined) continue;
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: (prob) => {
            window.postMessage({ type: 'CODEV_ADD_PROBLEM', problem: prob }, window.location.origin);
          },
          args: [problem],
        });
        deliveredToOpenTab = true;
      } catch {}
    }

    const { deliveredToServer, importToken, lastErr } = await postCompanionProblem(
      config,
      problem,
      roomId
    ).catch((err) => ({ deliveredToServer: false, importToken: null, lastErr: err }));

    if (!deliveredToOpenTab && !deliveredToServer) {
      throw new Error(lastErr?.message || `Could not reach ${config.apiUrl}`);
    }

    // Room tab was closed right before clicking -> open that room directly with importToken
    let openedTab = false;
    if (!deliveredToOpenTab) {
      const url = importToken
        ? `${config.clientUrl}/rooms/${encodeURIComponent(roomId)}?importToken=${encodeURIComponent(importToken)}`
        : `${config.clientUrl}/rooms/${encodeURIComponent(roomId)}`;
      await chrome.tabs.create({ url, active: true });
      openedTab = true;
    }

    await chrome.storage.local.set({
      [STORAGE_KEYS.LAST_PROBLEM]: problem,
      [STORAGE_KEYS.LAST_SENT_AT]: Date.now(),
    });

    return {
      success: true,
      mode: 'session',
      title: problem.title,
      roomId,
      roomName: target.label || `Room #${roomId}`,
      openedTab,
    };
  }

  // Mode 3: Saved Closed Room -> open /rooms/:id?importToken=...
  if (target?.type === 'room' && target.id) {
    const roomId = target.id;
    const { deliveredToServer, importToken, lastErr } = await postCompanionProblem(
      config,
      problem,
      undefined
    );

    if (!deliveredToServer || !importToken) {
      throw new Error(lastErr?.message || `Could not reach ${config.apiUrl}`);
    }

    const url = `${config.clientUrl}/rooms/${encodeURIComponent(roomId)}?importToken=${encodeURIComponent(importToken)}`;
    await chrome.tabs.create({ url, active: true });

    await chrome.storage.local.set({
      [STORAGE_KEYS.LAST_PROBLEM]: problem,
      [STORAGE_KEYS.LAST_SENT_AT]: Date.now(),
    });

    return {
      success: true,
      mode: 'room',
      title: problem.title,
      roomId,
      roomName: target.label || `Room #${roomId}`,
      openedTab: true,
    };
  }

  // Mode 4: Default / New Arena (/import Launcher)
  const { deliveredToServer, importToken, lastErr } = await postCompanionProblem(
    config,
    problem,
    undefined
  );

  if (!deliveredToServer) {
    throw new Error(lastErr?.message || `Could not reach ${config.apiUrl}. Check ⚙️ Server URL.`);
  }

  const launcherUrl = importToken
    ? `${config.clientUrl}/import?token=${encodeURIComponent(importToken)}`
    : `${config.clientUrl}/import`;
  await chrome.tabs.create({ url: launcherUrl, active: true });

  await chrome.storage.local.set({
    [STORAGE_KEYS.LAST_PROBLEM]: problem,
    [STORAGE_KEYS.LAST_SENT_AT]: Date.now(),
  });

  return {
    success: true,
    mode: 'launcher',
    title: problem.title,
    openedTab: true,
  };
}

chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request.action === 'SYNC_AUTH_TOKEN' && request.token) {
    setStoredAuth(request)
      .then(() => notifyProblemTabsTargetsUpdated())
      .then(() => sendResponse({ success: true }))
      .catch(() => sendResponse({ success: false }));
    return true;
  }

  if (request.action === 'SYNC_AUTH_LOGOUT') {
    clearStoredAuth()
      .then(() => notifyProblemTabsTargetsUpdated())
      .then(() => sendResponse({ success: true }))
      .catch(() => sendResponse({ success: false }));
    return true;
  }

  if (request.action === 'GET_TARGETS') {
    handleGetTargets()
      .then((res) => sendResponse(res))
      .catch((err) =>
        sendResponse({
          authenticated: false,
          user: null,
          openRooms: [],
          recentRooms: [],
          wishlists: [],
          selectedTarget: { type: 'launcher', id: '__LAUNCHER__', label: 'New Arena' },
          error: err.message,
        })
      );
    return true;
  }

  if (request.action === 'SET_TARGET' && request.target) {
    chrome.storage.local
      .set({ [STORAGE_KEYS.TARGET]: request.target })
      .then(() => {
        if (request.target.type === 'session' && request.target.id) {
          return chrome.storage.local.set({ [STORAGE_KEYS.PREFERRED_ROOM]: request.target.id });
        }
      })
      .then(() => notifyProblemTabsTargetsUpdated())
      .then(() => sendResponse({ success: true }))
      .catch(() => sendResponse({ success: false }));
    return true;
  }

  if (request.action === 'CREATE_WISHLIST') {
    handleCreateWishlist(request.name)
      .then((res) => sendResponse({ success: true, ...res }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (request.action === 'SEND_PROBLEM' && request.problem) {
    handleSendProblem(request.problem, request.target)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (request.action === 'OPEN_CODEV') {
    getCodevConfig()
      .then(async (cfg) => {
        const subPath = typeof request.path === 'string' ? request.path : '/dashboard';
        await chrome.tabs.create({ url: `${cfg.clientUrl}${subPath}`, active: true });
        sendResponse({ success: true });
      })
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (request.action === 'GET_EXTENSION_CONFIG') {
    getCodevConfig()
      .then((cfg) => sendResponse({ config: cfg }))
      .catch(() => sendResponse({ config: self.CODEV_DEFAULT_CONFIG }));
    return true;
  }
});
