/**
 * Axios-based API client for Qelvora School CRM.
 * High-performance client with:
 *   - Stale-While-Revalidate (SWR) in-memory caching for ultra-fast page transitions (<5ms)
 *   - Automatic cache-busting on mutations (POST, PUT, DELETE, PATCH)
 *   - JWT auth token injection
 *   - Graceful offline/timeout error handling
 */
import axios from 'axios';

const getBaseUrl = () => {
  if (typeof window !== 'undefined') {
    const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    if (!isLocal) {
      // In production (e.g. school.qelvora.in), ALWAYS use relative /api
      // This eliminates Mixed Content security blocks and works seamlessly with SSL/Nginx reverse proxy.
      return '/api';
    }
    const raw = import.meta.env.VITE_API_URL || import.meta.env.VITE_GATEWAY_URL || 'http://localhost:8010/api';
    return raw.endsWith('/api') ? raw : `${raw.replace(/\/+$/, '')}/api`;
  }
  return '/api';
};

const API_BASE_URL = getBaseUrl();

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 45000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// ── In-Memory Cache Layer for Instant Page Navigation ────────────────────────
const memoryCache = new Map();
// ── In-Flight Request Deduplication Registry ─────────────────────────────────
const inflightRequests = new Map();

// URL patterns that are safe and beneficial to cache across pages (scoped by user token)
const CACHEABLE_PATTERNS = [
  /^\/auth\/settings/,
  /^\/settings\/company/,
  /^\/dashboard\/admin/,
  /^\/dashboard\/teacher/,
  /^\/classes/,
  /^\/subjects/,
  /^\/mappings/,
  /^\/timetables/,
  /^\/roles/,
  /^\/options/,
  /^\/auth\/profile/,
  /^\/auth\/admin\/employees/,
  /^\/examination\/types/,
  /^\/examination\/names/,
  /^\/examination\/grades/,
  /^\/examination\/cce-/,
  /^\/examination\/schedules/,
  /^\/fees\/settings/,
  /^\/fees\/heads/,
  /^\/fees\/quotas/,
  /^\/fees\/structures/,
  /^\/expenses\/categories/,
  /^\/student-attendance\/settings/,
  /^\/online-exam\/questions\/metadata/,
  /^\/teacher-work\/meta/,
  /^\/students\/next-admission/
];

/**
 * Manually invalidate or purge cached endpoints
 * @param {string} [pattern] - Optional substring to selectively purge (e.g. 'class', 'subject')
 */
export const clearApiCache = (pattern) => {
  if (!pattern) {
    memoryCache.clear();
    inflightRequests.clear();
    return;
  }
  for (const key of memoryCache.keys()) {
    if (key.includes(pattern)) {
      memoryCache.delete(key);
    }
  }
};

// Request interceptor — attach JWT token
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('access_token') || localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Custom caching adapter wrapper over Axios default adapter
const defaultAdapter = typeof axios.getAdapter === 'function'
  ? axios.getAdapter(api.defaults.adapter || ['xhr', 'http', 'fetch'])
  : (typeof api.defaults.adapter === 'function' ? api.defaults.adapter : axios.defaults.adapter);

api.defaults.adapter = async (config) => {
  const method = (config.method || 'get').toLowerCase();
  const url = config.url || '';

  // 1. Invalidate matching cache entries on mutation methods
  if (['post', 'put', 'delete', 'patch'].includes(method)) {
    for (const key of memoryCache.keys()) {
      if (url.includes('class') && key.includes('class')) memoryCache.delete(key);
      else if (url.includes('subject') && key.includes('subject')) memoryCache.delete(key);
      else if (url.includes('mapping') && key.includes('mapping')) memoryCache.delete(key);
      else if (url.includes('timetable') && (key.includes('timetable') || key.includes('teacher-work/meta') || key.includes('dashboard'))) memoryCache.delete(key);
      else if (url.includes('setting') && key.includes('setting')) memoryCache.delete(key);
      else if (url.includes('role') && key.includes('role')) memoryCache.delete(key);
      else if ((url.includes('profile') || url.includes('employee') || url.includes('teacher')) && (key.includes('profile') || key.includes('employee') || key.includes('teacher') || key.includes('dashboard'))) memoryCache.delete(key);
      else if (url.includes('exam') && key.includes('exam')) memoryCache.delete(key);
      else if (url.includes('fee') && key.includes('fee')) memoryCache.delete(key);
      else if (url.includes('expense') && key.includes('expense')) memoryCache.delete(key);
      else if (url.includes('student') && (key.includes('student') || key.includes('dashboard') || key.includes('class'))) memoryCache.delete(key);
      else if (url.includes('/auth/login') || url.includes('/auth/logout')) {
        memoryCache.clear();
        break;
      }
    }
    return defaultAdapter(config);
  }

  // 2. In-flight request deduplication for concurrent GET requests (scoped by auth token)
  const authHeader = config.headers?.Authorization || '';
  const authScope = authHeader ? authHeader.slice(-16) : 'anon';
  const flightKey = `${authScope}|${url}:${JSON.stringify(config.params || {})}`;
  if (method === 'get' && !config.signal && inflightRequests.has(flightKey)) {
    return inflightRequests.get(flightKey);
  }

  // Helper executor that cleans up inflightRequests on completion
  const executeWithInflight = async () => {
    try {
      // 3. Check if GET request matches cacheable patterns
      const shouldCache = method === 'get' && CACHEABLE_PATTERNS.some(p => p.test(url));

      if (shouldCache) {
        const cacheKey = flightKey;
        const cached = memoryCache.get(cacheKey);
        const now = Date.now();

        // Default TTL: 3 minutes for master data, 5 minutes for settings/roles, 30s for dashboard
        const ttl = (url.includes('/auth/settings') || url.includes('/roles') || url.includes('/settings/company')) ? 300000 : (url.includes('/dashboard/') ? 30000 : 180000);
        const staleThreshold = url.includes('/dashboard/') ? 10000 : 20000;

        if (cached && (now - cached.timestamp < ttl)) {
          // Stale-while-revalidate: refresh quietly in background
          if ((now - cached.timestamp > staleThreshold) && !cached.isRevalidating) {
            cached.isRevalidating = true;
            defaultAdapter(config)
              .then((freshResponse) => {
                memoryCache.set(cacheKey, {
                  response: freshResponse,
                  timestamp: Date.now(),
                  isRevalidating: false
                });
              })
              .catch(() => {
                cached.isRevalidating = false;
              });
          }
          // Return cached copy immediately (0ms latency!)
          return cached.response;
        }

        // Cache miss: execute network request and cache response
        const freshResponse = await defaultAdapter(config);
        if (freshResponse.status >= 200 && freshResponse.status < 300) {
          memoryCache.set(cacheKey, {
            response: freshResponse,
            timestamp: Date.now(),
            isRevalidating: false
          });
        }
        return freshResponse;
      }

      // Non-cacheable GET request: execute directly
      return await defaultAdapter(config);
    } finally {
      inflightRequests.delete(flightKey);
    }
  };

  const promise = executeWithInflight();
  if (method === 'get') {
    inflightRequests.set(flightKey, promise);
  }
  return promise;
};

// Response interceptor — handle errors globally
api.interceptors.response.use(
  (response) => response,
  (error) => {
    // Timeout or network error
    if (error.code === 'ECONNABORTED' || !error.response) {
      console.error('Network/API connection failure on URL:', error.config?.url, error.message);
      error.isTimeout = true;
      error.friendlyMessage = 'Server is taking longer than expected. Please retry in a moment.';
      return Promise.reject(error);
    }
    if (error.response?.status === 401) {
      const url = error.config?.url || '';
      // Only auto-redirect for expired tokens, not for login/register failures
      if (!url.includes('/auth/login') && !url.includes('/auth/register')) {
        localStorage.removeItem('access_token');
        localStorage.removeItem('refresh_token');
        localStorage.removeItem('user_id');
        if (typeof window !== 'undefined' && window.location.pathname !== '/login' && window.location.pathname !== '/register') {
          window.location.href = '/login';
        }
      }
    }
    return Promise.reject(error);
  }
);

export function getSecureUploadUrl(url) {
  if (!url || typeof url !== 'string') return url;
  const privatePrefixes = ['/uploads/expenses/', '/uploads/online_exams/', '/uploads/resources/', '/uploads/study-materials/', '/uploads/employee_docs/', '/uploads/summary_tmp/'];
  if (!privatePrefixes.some((p) => url.startsWith(p))) {
    return url;
  }
  const token = localStorage.getItem('access_token') || localStorage.getItem('token');
  if (!token) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}token=${encodeURIComponent(token)}`;
}

export default api;
