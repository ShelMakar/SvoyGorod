import { useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { Place } from './api'
import { Dialog } from './forms'
import { placeName, rubles } from './place-content'
import { reasonText, toQuery } from './recommendations'
import type { Recommendation, Result, Settings } from './recommendations'
import { summarize } from './planner-model'
import type { DraftStop, PlannerContext, PlannerSource } from './planner-model'
import { OverBudget, PlanTotals, StopValues } from './planner-summary'
import { useLoad } from './use-load'

const sources = { catalog: 'Каталог', collection: 'Коллекция', results: 'Выдача' }
type Candidate = { place: Place; result?: Result }

export function PlannerPicker({ context, stops, index, budget, minutes, close, select }: {
  context: PlannerContext; stops: DraftStop[]; index: number | null; budget: number | null; minutes: number | null
  close: () => void; select: (place: Place) => void
}) {
  const [source, setSource] = useState(context.source)
  const [revision, retry] = useState(0)
  const [preview, setPreview] = useState<Place | null>(null)
  const initialCatalog = new URLSearchParams(context.catalogQuery)
  const [catalogQuery, setCatalogQuery] = useState(initialCatalog.toString())
  const [catalogName, setCatalogName] = useState(initialCatalog.get('q') ?? '')
  const [category, setCategory] = useState(initialCatalog.get('category') ?? '')
  const [maxPrice, setMaxPrice] = useState(initialCatalog.get('maxPrice') ?? '')
  const [collectionName, setCollectionName] = useState(context.collectionSearch ?? '')
  const [resultName, setResultName] = useState('')
  const viewport = useRef<HTMLDivElement>(null)
  const scroll = useRef<Partial<Record<PlannerSource, number>>>({})
  const trigger = useRef<HTMLElement>(null)
  const preferences = useLoad<Settings | null>(source === 'results' && !context.recommendationQuery ? '/me/recommendation-preferences' : null, revision)
  const settings = preferences && 'data' in preferences ? preferences.data : null
  const recommendationQuery = context.recommendationQuery ?? (preferences && 'data' in preferences
    ? (settings ? toQuery(settings).toString() : 'source=all') + '&origin=voykovskaya'
    : null)
  const places = useLoad<{ items: Place[] }>(source === 'catalog' ? '/places?' + catalogQuery : source === 'collection' ? '/me/collection' : null, revision)
  const recommendations = useLoad<Recommendation>(source === 'results' && recommendationQuery ? '/recommendations?' + recommendationQuery : null, revision)
  const result = source === 'results' ? recommendations : places
  useLayoutEffect(() => {
    if (result && viewport.current) viewport.current.scrollTop = scroll.current[source] ?? 0
  }, [result, source])
  const error = result && 'error' in result || source === 'results' && preferences && 'error' in preferences
  const candidateList: Candidate[] = source === 'results'
    ? recommendations && 'data' in recommendations ? [...recommendations.data.confirmed, ...recommendations.data.incomplete].map((item) => ({ place: item.place, result: item })) : []
    : places && 'data' in places ? places.data.items.map((place) => ({ place })) : []
  const term = (source === 'collection' ? collectionName : source === 'results' ? resultName : '').trim().toLocaleLowerCase('ru')
  const inPlan = (id: number) => stops.some((stop) => stop.placeId === id)
  const candidates = candidateList.filter(({ place }) => placeName(place).toLocaleLowerCase('ru').includes(term) && (index === null || !inPlan(place.id)))
  const base = index === null ? stops : stops.filter((_, position) => position !== index)
  const remainder = summarize(base, budget, minutes)
  type Ranked = { candidate: Candidate; total: ReturnType<typeof summarize> }
  const groups: { label: string; entries: Ranked[] }[] = [
    { label: 'Укладываются по бюджету и минимуму времени', entries: [] },
    { label: 'Нужно уточнить данные', entries: [] },
    { label: 'Превышают лимит', entries: [] },
  ]
  if (index !== null) {
    for (const candidate of candidates) {
      const total = summarize([...base, candidate.place], budget, minutes)
      const group = total.price.over || total.minimum.over ? 2
        : total.price.missing || total.minimum.missing || budget === null || minutes === null ? 1 : 0
      groups[group].entries.push({ candidate, total })
    }
  }

  function changeSource(next: PlannerSource) {
    scroll.current[source] = viewport.current?.scrollTop ?? 0
    setSource(next)
  }

  function filterCatalog(event: FormEvent) {
    event.preventDefault()
    const query = new URLSearchParams()
    if (catalogName.trim()) query.set('q', catalogName.trim())
    if (category) query.set('category', category)
    if (maxPrice) query.set('maxPrice', maxPrice)
    setCatalogQuery(query.toString())
  }

  function resetFilters() {
    if (source === 'catalog') {
      setCatalogName(''); setCategory(''); setMaxPrice(''); setCatalogQuery('')
    } else if (source === 'collection') setCollectionName('')
    else setResultName('')
  }

  function dismiss() {
    if (preview) {
      setPreview(null)
      requestAnimationFrame(() => trigger.current?.focus())
    } else close()
  }

  function row({ place, result: reason }: Candidate, total?: ReturnType<typeof summarize>) {
    const name = placeName(place)
    const why = reason?.reasons.map(reasonText).filter(Boolean).join(' · ')
    return <li className="planner-option" key={place.id}>
      <h3>{name}</h3>
      <StopValues stop={place} />
      {why && <p className="muted">Почему в подборе · {why}</p>}
      {reason?.missing.includes('distance') && <p className="muted">Координаты не указаны</p>}
      {reason?.missing.includes('interests') && <p className="muted">Интересы места не указаны</p>}
      {total && <OverBudget summary={total} />}
      {inPlan(place.id) ? <p className="muted">Уже в плане</p> :
        <button type="button" className="secondary" aria-label={`${index === null ? 'Добавить' : 'Проверить замену'}: ${name}`} onClick={(event) => {
          if (index === null) select(place)
          else { trigger.current = event.currentTarget; setPreview(place) }
        }}>{index === null ? 'Добавить' : 'Проверить замену'}</button>}
    </li>
  }

  const hasFilter = source === 'catalog' ? !!catalogQuery : !!term
  const remainderBudget = budget === null ? null : budget - remainder.price.known
  const remainderMinutes = minutes === null ? null : minutes - remainder.minimum.known
  return <Dialog title={preview ? 'После замены' : index === null ? 'Добавить остановку' : 'Заменить остановку'}
    close={close} onEscape={dismiss} className="planner-picker">
    <div hidden={!!preview}>
      {index !== null && <div className="planner-remainder">
        <p><strong>Заменяем: {stops[index].name}</strong></p>
        <p>Остаток после остальных остановок</p>
        <ul>
          <li>{remainderBudget === null ? 'Задайте общий бюджет' : remainderBudget < 0 ? `Уже сверх бюджета на ${rubles.format(-remainderBudget)}` : rubles.format(remainderBudget)}
            {remainder.price.missing > 0 && ` · цен без данных: ${remainder.price.missing}`}</li>
          <li>{remainderMinutes === null ? 'Задайте доступное время' : remainderMinutes < 0 ? `Даже без этой остановки нужно ещё ${-remainderMinutes} мин` : `${remainderMinutes} мин по минимуму`}
            {remainder.minimum.missing > 0 && ` · минимумов без данных: ${remainder.minimum.missing}`}</li>
        </ul>
      </div>}
      <fieldset className="planner-sources">
        <legend>Источник мест</legend>
        {(Object.keys(sources) as PlannerSource[]).map((option) => <label key={option}>
          <input type="radio" name="planner-source" checked={option === source} onChange={() => changeSource(option)} />
          {sources[option]}
        </label>)}
      </fieldset>
      {source === 'catalog' ? <form className="planner-catalog-filters" onSubmit={filterCatalog}>
        <label className="field">Название<input type="search" maxLength={200} value={catalogName} onChange={(event) => setCatalogName(event.target.value)} /></label>
        <label className="field">Категория<select value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="">Все категории</option><option>Прогулки</option><option>Культура</option><option>Еда</option>
        </select></label>
        {initialCatalog.has('maxPrice') && maxPrice !== '' && <button type="button" className="secondary" onClick={() => {
          const query = new URLSearchParams(catalogQuery); query.delete('maxPrice'); setCatalogQuery(query.toString()); setMaxPrice('')
        }}>Сбросить фильтр цены</button>}
        <button type="submit" className="secondary">Найти</button>
      </form> : <label className="field">Название<input type="search" value={source === 'collection' ? collectionName : resultName}
        onChange={(event) => source === 'collection' ? setCollectionName(event.target.value) : setResultName(event.target.value)} /></label>}
      {hasFilter && <button type="button" className="planner-text-button" onClick={resetFilters}>Сбросить фильтры</button>}
      <div ref={viewport} className="planner-options">
        {error ? <div className="error" role="alert"><p>Не удалось загрузить места.</p><button type="button" className="secondary" onClick={() => retry(revision + 1)}>Повторить</button></div>
          : !result ? <p role="status">Загружаем места…</p>
          : index === null ? (candidates.length ? <ul>{candidates.map((item) => row(item))}</ul>
            : <p>{source === 'collection' && !term ? 'В коллекции пока нет мест.' : 'По этим фильтрам ничего не найдено.'}</p>)
          : <>
            {!groups[0].entries.length && budget !== null && minutes !== null && <p role="status">Нет вариантов в пределах обоих лимитов.</p>}
            {groups.map(({ label, entries }) => entries.length > 0 && <section key={label}>
              <h3>{label}</h3><ul>{entries.map(({ candidate, total }) => row(candidate, total))}</ul>
            </section>)}
          </>}
      </div>
    </div>
    {preview && <>
      <p><strong>{placeName(preview)}</strong></p>
      <StopValues stop={preview} />
      <PlanTotals title="Итог после замены" summary={summarize([...base, preview], budget, minutes)} count={stops.length} budget={budget} minutes={minutes} />
      <div className="actions planner-panel-actions">
        <button type="button" className="secondary" onClick={dismiss}>Назад к вариантам</button>
        <button type="button" onClick={() => select(preview)}>Заменить</button>
      </div>
    </>}
  </Dialog>
}
