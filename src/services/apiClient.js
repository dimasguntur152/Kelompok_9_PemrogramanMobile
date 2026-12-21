import { getItem } from './secureStoreService';
import { getBaseUrl, API_BASE_URL } from './menuService';

const DEFAULT_REQUEST_TIMEOUT_MS = 15000;

/**
 * Shared Authenticated API Client for Kedai Tong Djajakarta
 * Week 5: Task 02 — Attach Token to API Request
 *
 * Automatically attaches `Authorization: Bearer <access_token>`
 * retrieved from SecureStore to outgoing protected HTTP requests.
 */
export const authenticatedFetch = async (endpoint, options = {}) => {
  const token = await getItem('access_token');
  const isMultipart =
    typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers = {
    'Accept': 'application/json',
    ...(options.headers || {}),
  };
  if (!isMultipart && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const baseUrl = getBaseUrl();
  const url = endpoint.startsWith('http') ? endpoint : `${baseUrl}${endpoint}`;
  const timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const controller =
    !options.signal && timeoutMs > 0 && typeof AbortController !== 'undefined'
      ? new AbortController()
      : null;
  const timeoutId = controller
    ? setTimeout(() => {
        try {
          controller.abort();
        } catch {}
      }, timeoutMs)
    : null;

  try {
    return await fetch(url, {
      ...options,
      headers,
      ...(controller ? { signal: controller.signal } : {}),
    });
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
};

export { API_BASE_URL, getBaseUrl };
