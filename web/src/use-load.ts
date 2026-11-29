import { useEffect, useState } from 'react'
import { request } from './api'

export function useLoad<T>(path: string | null, revision: number) {
  type Load = { data: T } | { error: unknown }
  const [result, setResult] = useState<{ path: string; revision: number; value: Load } | null>(null)
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    request<T>(path, { signal: controller.signal }).then(
      (data) => { if (!controller.signal.aborted) setResult({ path, revision, value: { data } }) },
      (error: unknown) => { if (!controller.signal.aborted) setResult({ path, revision, value: { error } }) },
    )
    return () => controller.abort()
  }, [path, revision])
  return result?.path === path && result?.revision === revision ? result.value : null
}
