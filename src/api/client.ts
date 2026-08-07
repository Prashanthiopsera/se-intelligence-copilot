/**
 * Axios instance with response interceptors for transparent token refresh
 * and 401/403 handling.
 *
 * Interceptor behaviour:
 *   - 401: attempt a single silent refresh via POST /api/v1/auth/refresh,
 *     then retry the original request.  If the retry also returns 401,
 *     navigate to /session-expired.
 *   - 403: navigate to /access-denied immediately.
 *   - Other errors: propagate unchanged.
 *
 * A mutex flag (isRefreshing) prevents concurrent refresh requests when
 * multiple in-flight requests all receive a 401 simultaneously.
 */

import axios, {
  AxiosError,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios'

export const apiClient = axios.create({
  baseURL: '',
  withCredentials: true, // required to send the httpOnly session cookie
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
})

// ─── Single-flight refresh mutex ─────────────────────────────────────────────

let isRefreshing = false
let refreshSubscribers: Array<(success: boolean) => void> = []

function subscribeToRefresh(cb: (success: boolean) => void): void {
  refreshSubscribers.push(cb)
}

function notifySubscribers(success: boolean): void {
  refreshSubscribers.forEach((cb) => cb(success))
  refreshSubscribers = []
}

// ─── Response interceptor ────────────────────────────────────────────────────

interface RetryConfig extends InternalAxiosRequestConfig {
  _retry?: boolean
}

apiClient.interceptors.response.use(
  (response: AxiosResponse) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as RetryConfig | undefined

    // 403 — access denied; navigate to the access-denied page
    if (error.response?.status === 403) {
      window.location.assign('/access-denied')
      return Promise.reject(error)
    }

    // 401 — attempt silent refresh (only once per request)
    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry
    ) {
      originalRequest._retry = true

      if (isRefreshing) {
        // Another request is already refreshing; queue and wait
        return new Promise<AxiosResponse>((resolve, reject) => {
          subscribeToRefresh((success) => {
            if (success) {
              resolve(apiClient(originalRequest))
            } else {
              reject(error)
            }
          })
        })
      }

      isRefreshing = true

      try {
        await apiClient.post('/api/v1/auth/refresh')
        isRefreshing = false
        notifySubscribers(true)
        return apiClient(originalRequest)
      } catch {
        isRefreshing = false
        notifySubscribers(false)
        // Refresh failed — session is expired
        window.location.assign('/session-expired')
        return Promise.reject(error)
      }
    }

    return Promise.reject(error)
  },
)
