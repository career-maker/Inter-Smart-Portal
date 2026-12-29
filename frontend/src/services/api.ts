import axios from 'axios';
import { apiCache } from './cache';
import { formatFriendlyErrorMessage } from '@/lib/errorUtils';

const api = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8002/api',
  headers: {
    'Content-Type': 'application/json',
    'Accept': 'application/json'
  },
  withCredentials: true, // For Sanctum CSRF and session cookies
});

const NO_CACHE_URLS = [
  '/me',
  '/dashboard',
  '/profile',
  '/attendance',
  '/notifications',
  '/direct-chat',
  '/employees',
  '/users',
  '/teams',
  '/wfh-requests',
  '/client-meetings',
  '/leave-requests',
  '/leaves',
  '/customization',
  '/game-scores',
];

function getScopedCacheKey(baseURL: string | undefined, url: string | undefined, params: any, token: string | null): string | null {
  if (!url) return null;
  if (NO_CACHE_URLS.some((pattern) => url.includes(pattern))) {
    return null;
  }
  const queryStr = params ? (typeof params === 'string' ? params : new URLSearchParams(params).toString()) : '';
  const scope = token ? token.slice(-16) : 'guest';
  return `${scope}:${baseURL || ''}${url}${queryStr ? `?${queryStr}` : ''}`;
}

// Request interceptor for adding auth token and caching GET requests
api.interceptors.request.use((config) => {
  // If you use token-based auth instead of cookies, attach it here
  if (typeof window !== 'undefined') {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    // Selectively invalidate cache for the mutated domain
    if (config.method && config.method.toLowerCase() !== 'get') {
      const url = config.url || '';
      if (url.includes('/direct-chat')) {
        apiCache.clearPattern('/direct-chat');
      } else if (url.includes('/leaves') || url.includes('/leave-requests') || url.includes('/wfh-requests')) {
        apiCache.clearPattern(/leave|wfh/i);
      } else if (url.includes('/attendance')) {
        apiCache.clearPattern('/attendance');
      } else if (url.includes('/employees') || url.includes('/teams')) {
        apiCache.clearPattern(/employees|teams/i);
      } else if (url.includes('/notifications')) {
        apiCache.clearPattern('/notifications');
      } else if (url.includes('/project-tasks') || url.match(/\/projects\/\d+\/tasks/)) {
        // Clear both project-tasks list cache AND projects cache when tasks are mutated
        apiCache.clearPattern(/project-tasks|projects/i);
      } else {
        // Fallback for general resource mutations
        const rootPath = url.split('/')[1];
        if (rootPath) {
          apiCache.clearPattern(rootPath);
        }
      }
    }

    // Cache GET requests only for safe, static, token-scoped endpoints
    if (config.method?.toLowerCase() === 'get') {
      const cacheKey = getScopedCacheKey(config.baseURL, config.url, config.params, token);
      if (cacheKey) {
        const cachedData = apiCache.get(cacheKey);
        if (cachedData) {
          return Promise.reject({
            config,
            response: { data: cachedData, status: 200, statusText: 'OK (cached)' },
            isFromCache: true,
          });
        }
      }
    }
  }
  return config;
});

// Response interceptor for handling common errors and caching responses
api.interceptors.response.use(
  (response) => {
    // A slow GET already in flight can re-cache stale data after the request-time clear; clear again once a work mutation lands
    if (typeof window !== 'undefined' && response.config.method?.toLowerCase() !== 'get' && response.config.url?.startsWith('/work/')) {
      apiCache.clearPattern('/work/');
    }
    // Cache successful GET responses only if safe and scoped
    if (typeof window !== 'undefined' && response.config.method?.toLowerCase() === 'get') {
      const token = localStorage.getItem('token');
      const cacheKey = getScopedCacheKey(response.config.baseURL, response.config.url, response.config.params, token);
      if (cacheKey) {
        apiCache.set(cacheKey, response.data, 2 * 60 * 1000);
      }
    }
    return response;
  },
  (error) => {
    // Handle cached responses
    if (error.isFromCache) {
      return Promise.resolve(error.response);
    }

    if (error.response?.status === 401) {
      if (typeof window !== 'undefined') {
        const currentPath = window.location.pathname;
        const isAuthPage =
          currentPath.startsWith('/login') ||
          currentPath.startsWith('/forgot-password') ||
          currentPath.startsWith('/reset-password');
        const isLoginRequest = error.config?.url?.includes('/login');

        // A request sent with an older token (user just signed in again, maybe in another tab) must not wipe the new login
        const sentToken = String(error.config?.headers?.Authorization || '').replace(/^Bearer\s+/i, '');
        const storedToken = localStorage.getItem('token');
        const isStaleRequest = !!sentToken && !!storedToken && sentToken !== storedToken;

        // Never force-reload if we are already on an auth page or it is a login request
        if (!isAuthPage && !isLoginRequest && !isStaleRequest) {
          // Some endpoints answer 401 for reasons other than a dead token. Only sign out if /me confirms the token is rejected.
          axios.get(`${api.defaults.baseURL}/me`, { headers: { Authorization: `Bearer ${storedToken || sentToken}`, Accept: 'application/json' } })
            .catch((e) => {
              if (e?.response?.status !== 401) return; // network/server hiccup: keep the login
              apiCache.clearAll();
              localStorage.removeItem('token');
              localStorage.removeItem('auth-storage');
              try {
                const isSecure = window.location.protocol === 'https:';
                document.cookie = `token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax${isSecure ? '; secure' : ''}`;
              } catch {}
              window.location.href = '/login';
            });
        }
      }
    }

    // Sanitize technical error message to be human-friendly
    const friendly = formatFriendlyErrorMessage(error);
    if (error.response) {
      if (typeof error.response.data === 'string' || !error.response.data) {
        error.response.data = { message: friendly };
      } else if (typeof error.response.data === 'object') {
        error.response.data.message = friendly;
      }
    }
    error.message = friendly;

    return Promise.reject(error);
  }
);

/** Ends this login on the server. Call it before clearing the stored login: without the token the server cannot tell which one to end. */
export function revokeLogin() {
  const token = localStorage.getItem('token');
  if (token) axios.post(`${api.defaults.baseURL}/logout`, null, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }).catch(() => {});
}

export default api;
export { apiCache };
