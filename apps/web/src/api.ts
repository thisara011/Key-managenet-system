const demoUserStorageKey = 'bkms-demo-user';
const demoEnabled = import.meta.env.DEV || import.meta.env.VITE_DEMO_MODE === 'true';

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

export function isDemoMode() { return demoEnabled && Boolean(localStorage.getItem(demoUserStorageKey)); }

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method || 'GET').toUpperCase();
  if (demoEnabled) {
    const { demoData, demoMutation, getDemoUser, getDemoUserById } = await import('./demo');
    const activeDemoUser = getDemoUserById(localStorage.getItem(demoUserStorageKey));

    if (path === '/meta/public') return demoData(path, activeDemoUser) as T;

    if (path === '/auth/me') {
      return { user: activeDemoUser } as T;
    }

    if (path === '/auth/login' && method === 'POST' && typeof init.body === 'string') {
      const credentials = JSON.parse(init.body) as { staffNumber?: string; password?: string };
      const user = getDemoUser(credentials.staffNumber || '', credentials.password || '');
      if (user) {
        localStorage.setItem(demoUserStorageKey, user.id);
        return { user } as T;
      }
      throw new ApiError(401, 'Invalid staff number or password.', 'INVALID_CREDENTIALS');
    }

    if (path === '/auth/logout') {
      localStorage.removeItem(demoUserStorageKey);
      return {} as T;
    }

    if (activeDemoUser) {
      if (method === 'GET') return demoData(path, activeDemoUser) as T;
      if (method === 'POST' && typeof init.body === 'string') {
        return demoMutation(path, activeDemoUser, JSON.parse(init.body)) as T;
      }
      throw new ApiError(400, 'The demo supports starting and accepting handovers only. Other changes are not saved.', 'DEMO_ACTION_UNSUPPORTED');
    }

    if (path === '/auth/register' || path.startsWith('/auth/password/')) {
      throw new ApiError(400, 'Registration and password recovery are unavailable in the static demo.', 'DEMO_ACTION_UNSUPPORTED');
    }
    throw new ApiError(401, 'Sign in with one of the demo accounts to continue.', 'DEMO_SIGN_IN_REQUIRED');
  }

  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(`/api${path}`, {
    ...init,
    credentials: 'include',
    cache: 'no-store',
    headers
  });
  const raw = await response.text();
  let body: unknown;
  try { body = raw ? JSON.parse(raw) : {}; } catch { body = { error: raw }; }
  if (!response.ok) {
    const value = body as Record<string, unknown>;
    const code = typeof value.error === 'string' ? value.error : undefined;
    const message = typeof value.message === 'string' ? value.message : code || `Request failed (${response.status})`;
    throw new ApiError(response.status, message.replaceAll('_', ' ').toLowerCase(), code);
  }
  return body as T;
}

export async function resetDemoData() {
  if (!demoEnabled) return;
  const { resetDemoState } = await import('./demo');
  resetDemoState();
}

export function post<T>(path: string, value?: unknown): Promise<T> {
  return api<T>(path, { method: 'POST', body: value === undefined ? undefined : JSON.stringify(value) });
}

export function patch<T>(path: string, value: unknown): Promise<T> {
  return api<T>(path, { method: 'PATCH', body: JSON.stringify(value) });
}

export function downloadUrl(path: string): string { return `/api${path}`; }
