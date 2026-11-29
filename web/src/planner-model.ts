import type { Place, Plan, PlanStop, PlanSummary, PlanUpdate, PlanValues } from './api'
import { placeName } from './place-content'

export const plansHref = '/?tab=collection&view=plans'
export const planEndpoint = '/me/plans'

export type PlannerLocation = { id: number | null; edit: boolean }
export type PlannerSource = 'catalog' | 'collection' | 'results'
export type PlannerContext = { source: PlannerSource; catalogQuery?: string; collectionSearch?: string; recommendationQuery?: string }
export type DraftStop = Omit<PlanStop, 'stopId'> & { stopId: number | null; key: string }

export function readPlannerLocation() {
  const params = new URLSearchParams(window.location.search)
  if (params.get('tab') !== 'collection' || params.get('view') !== 'plans') return null
  const plan = params.get('plan')
  return { id: plan ? Number(plan) : null, edit: params.has('edit') }
}

export function plannerHref({ id, edit }: PlannerLocation) {
  return plansHref + (id === null ? '' : `&plan=${id}`) + (edit ? '&edit=1' : '')
}

export function stopFromPlace(place: Place): DraftStop {
  const name = placeName(place)
  return { ...place, stopId: null, key: `place-${place.id}`, placeId: place.id, name, fallbackName: name }
}

export function stopFromSaved(stop: PlanStop): DraftStop {
  return { ...stop, key: `stop-${stop.stopId}` }
}

export function planTitle(plan: Plan) {
  return plan.stops.slice(0, 2).map((stop) => stop.name).join(' → ')
    + (plan.stops.length > 2 ? ` +${plan.stops.length - 2}` : '')
}

export function summarize(stops: PlanValues[], budget: number | null, minutes: number | null): PlanSummary {
  const total = (field: keyof PlanValues, limit: number | null) => {
    let known = 0
    let missing = 0
    for (const stop of stops) {
      const value = stop[field]
      if (value === null) missing++
      else known += value
    }
    return { known, missing, over: limit === null ? 0 : Math.max(0, known - limit) }
  }
  return { price: total('priceRub', budget), minimum: total('minMinutes', minutes), recommended: total('recommendedMinutes', minutes) }
}

export function stopInput(stop: DraftStop) {
  return stop.stopId === null ? { placeId: stop.placeId! } : { stopId: stop.stopId }
}

export function matchesUpdate(plan: Plan, body: PlanUpdate) {
  return plan.budgetRub === body.budgetRub && plan.availableMinutes === body.availableMinutes
    && plan.stops.length === body.stops.length && body.stops.every((stop, index) => (
      'stopId' in stop ? plan.stops[index].stopId === stop.stopId : plan.stops[index].placeId === stop.placeId
    ))
}

export function integerInput(value: string, min: number, max: number) {
  const trimmed = value.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const number = Number(trimmed)
  return number >= min && number <= max ? number : null
}
