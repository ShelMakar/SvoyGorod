export type User = { id: number; username: string; email: string }

export type Visit = { id: number; rating: number | null; note: string; visitedAt: string }

export type Place = {
  id: number
  name: string
  category: string
  address: string
  priceRub: number | null
  demoPriceRub?: number
  sourceUrl: string
  verifiedOn: string
  description: string
  url: string
  latitude: number | null
  longitude: number | null
  minMinutes: number | null
  recommendedMinutes: number | null
  owned: boolean
  bookmarked: boolean
  favorite: boolean
  note: string
  visit: Visit | null
  publicRating: number | null
  ratingCount: number
  photo: { url: string; sourceUrl: string; author: string; license: string; licenseUrl: string } | null
  qualityRating: { score: number; year: number; sourceUrl: string } | null
}

export type Collection = {
  items: Place[]
  counts: { total: number; want: number; visited: number; favorites: number }
}

export type PlanValues = Pick<Place, 'priceRub' | 'minMinutes' | 'recommendedMinutes'>
export type PlanStop = PlanValues & {
  stopId: number
  placeId: number | null
  name: string
  fallbackName: string
  owned: boolean
}
export type PlanTotal = { known: number; missing: number; over: number }
export type PlanSummary = Record<'price' | 'minimum' | 'recommended', PlanTotal>
export type Plan = {
  id: number
  budgetRub: number
  availableMinutes: number
  version: number
  createdAt: string
  updatedAt: string
  stops: PlanStop[]
  summary: PlanSummary
}

export type NewPlan = {
  budgetRub: number
  availableMinutes: number
  stops: { placeId: number }[]
}
export type PlanUpdate = Omit<NewPlan, 'stops'> & {
  version: number
  stops: ({ placeId: number } | { stopId: number })[]
}

export class RequestError extends Error {
  constructor(public status: number, public code: string, public fields: Record<string, string> = {}) {
    super(code)
  }
}

export async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; signal?: AbortSignal; key?: string } = {},
): Promise<T> {
  const headers = new Headers({ Accept: 'application/json' })
  if (options.body !== undefined) headers.set('Content-Type', 'application/json')
  if (options.key) headers.set('Idempotency-Key', options.key)

  const response = await fetch('/api/v1' + path, {
    method: options.method,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
    headers,
  })
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    throw new RequestError(response.status, data.code ?? 'request_failed', data.fields)
  }

  return (response.status === 204 ? undefined : await response.json()) as T
}
