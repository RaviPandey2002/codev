import { api } from '@/lib/api';

export interface ExtensionBridgeUser {
  id: string;
  username: string;
  email: string;
}

let bridgeInitialized = false;
let currentUser: ExtensionBridgeUser | null = null;
let cachedToken: string | null = null;
let cachedUserId: string | null = null;
let pendingFetch: Promise<string | null> | null = null;

function getResolvedApiUrl(): string {
  const base = api.defaults.baseURL || 'http://localhost:3007';
  return String(base).replace(/\/+$/, '');
}

async function fetchExtensionToken(): Promise<string | null> {
  if (!currentUser) return null;
  if (cachedToken && cachedUserId === currentUser.id) {
    return cachedToken;
  }
  if (!pendingFetch) {
    const activeUserId = currentUser.id;
    pendingFetch = api
      .get<{ token: string }>('/auth/extension-token')
      .then((res) => {
        if (currentUser?.id === activeUserId && res.data?.token) {
          cachedToken = res.data.token;
          cachedUserId = activeUserId;
          return cachedToken;
        }
        return null;
      })
      .catch(() => null)
      .finally(() => {
        pendingFetch = null;
      });
  }
  return pendingFetch;
}

export async function publishExtensionAuthState(user: ExtensionBridgeUser | null): Promise<void> {
  currentUser = user;
  if (typeof window === 'undefined') return;

  if (!user) {
    cachedToken = null;
    cachedUserId = null;
    window.postMessage(
      { type: 'CODEV_AUTH_LOGOUT', apiUrl: getResolvedApiUrl() },
      window.location.origin
    );
    return;
  }

  if (cachedUserId !== user.id) {
    cachedToken = null;
    cachedUserId = null;
  }

  const token = await fetchExtensionToken();
  if (!token || currentUser?.id !== user.id) return;

  window.postMessage(
    {
      type: 'CODEV_AUTH_TOKEN',
      token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
      },
      apiUrl: getResolvedApiUrl(),
    },
    window.location.origin
  );
}

export function initExtensionAuthBridge(): void {
  if (bridgeInitialized || typeof window === 'undefined') return;
  bridgeInitialized = true;

  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    if (event.data?.type === 'CODEV_REQUEST_AUTH') {
      void publishExtensionAuthState(currentUser);
    }
  });
}
