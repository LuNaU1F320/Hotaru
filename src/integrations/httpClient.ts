/**
 * Universal HTTP Client supporting Tauri v2 native_fetch IPC (bypassing CORS)
 * with graceful fallback to standard browser / Node fetch.
 */

export interface HttpResponse<T = any> {
  ok: boolean;
  status: number;
  data: T;
  headers?: Record<string, string>;
  error?: string;
}

export interface UniversalFetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

export async function universalFetch<T = any>(
  url: string,
  options: UniversalFetchOptions = {}
): Promise<HttpResponse<T>> {
  // 1. Tauri v2 native_fetch command (CORS-free, allowlisted in Rust)
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const res = await invoke<HttpResponse<T>>('native_fetch', {
        url,
        options: {
          method: options.method,
          headers: options.headers,
          body: options.body
        }
      });
      return res;
    } catch (err: any) {
      return {
        ok: false,
        status: 500,
        data: null as any,
        error: err?.message || 'Tauri native_fetch invocation failed'
      };
    }
  }

  // 2. Fallback to standard fetch (Browser / Vite dev / Node.js)
  try {
    const res = await fetch(url, {
      method: options.method || 'GET',
      headers: options.headers,
      body: options.body
    });

    const respHeaders: Record<string, string> = {};
    res.headers?.forEach((value, key) => {
      respHeaders[key.toLowerCase()] = value;
    });

    const contentType = res.headers.get('content-type') || '';
    let data: any;
    if (contentType.includes('application/json')) {
      data = await res.json();
    } else {
      data = await res.text();
    }

    return {
      ok: res.ok,
      status: res.status,
      data,
      headers: respHeaders,
      error: res.ok
        ? undefined
        : (typeof data === 'object' && data?.message) || `HTTP error ${res.status}`
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 500,
      data: null as any,
      error: err?.message || 'Network fetch request failed'
    };
  }
}
