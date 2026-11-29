import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { request, RequestError } from './api'
import type { NewPlan, Place, Plan, PlanUpdate, User } from './api'
import { AuthForm, Dialog, EditForm } from './forms'
import { placeName, rubles } from './place-content'
import { integerInput, matchesUpdate, planEndpoint, plansHref, plannerHref, planTitle, stopFromPlace, stopFromSaved, stopInput, summarize } from './planner-model'
import type { DraftStop, PlannerContext, PlannerLocation } from './planner-model'
import { PlannerPicker } from './planner-picker'
import { PlanTotals, StopValues } from './planner-summary'
import { useLoad } from './use-load'
import { Icon } from './icons'
import './planner.css'

type Navigate = (location: PlannerLocation, replace?: boolean) => void
const emptyContext: PlannerContext = { source: 'catalog' }
const dateLabel = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })
const statusIs = (error: unknown, status: number) => error instanceof RequestError && error.status === status

export function PlanEntry({ place, scope, onClick }: { place: Place; scope: string; onClick: () => void }) {
  return <button type="button" className="secondary plan-entry" data-plan-entry={`${scope}-${place.id}`} aria-label={`В план: ${placeName(place)}`} onClick={onClick}>
    <Icon name="plan" /><span>В план</span>
  </button>
}

function LoadError({ text, retry }: { text: string; retry: () => void }) {
  return <div role="alert" className="error"><p>{text}</p><button className="secondary" onClick={retry}>Повторить</button></div>
}

function PlanLoading({ text }: { text: string }) {
  return <div className="planner-loading" role="status"><p>{text}</p><div aria-hidden="true" /></div>
}

export function PlanChoice({ place, start, reauth }: { place: Place; start: (place: Place, id: number | null) => void; reauth: () => void }) {
  const [revision, setRevision] = useState(0)
  const validated = useLoad<Place>(`${place.owned ? '/me' : ''}/places/${place.id}`, revision)
  const plans = useLoad<{ items: Plan[] }>(planEndpoint, revision)
  const error = validated && 'error' in validated ? validated.error : plans && 'error' in plans ? plans.error : null
  if (statusIs(error, 401)) return <div className="error"><p>Войдите, чтобы открыть свои планы.</p><button onClick={reauth}>Войти</button></div>
  if (statusIs(error, 404)) return <p role="alert">Место недоступно. Выберите другое.</p>
  if (error) return <LoadError text="Не удалось загрузить планы." retry={() => setRevision(revision + 1)} />
  if (!validated || !plans || !('data' in validated) || !('data' in plans)) return <PlanLoading text="Загружаем планы…" />
  const candidate = validated.data
  return <>
    <p><strong>{placeName(candidate)}</strong></p>
    <button onClick={() => start(candidate, null)}>Новый план</button>
    <ul className="planner-choice">
      {plans.data.items.map((plan) => {
        const reason = plan.stops.some((stop) => stop.placeId === candidate.id) ? 'Место уже в плане'
          : plan.stops.length === 3 ? 'Уже 3 остановки' : null
        return <li key={plan.id}>{reason ? <><strong>{planTitle(plan)}</strong><p>{reason}</p></>
          : <button className="secondary" onClick={() => start(candidate, plan.id)}>{planTitle(plan)}</button>}</li>
      })}
    </ul>
  </>
}

export function PlannerView({ location, user, sessionReady, seed, context, fromPlace, navigate, exit, onAccount, guard }: {
  location: PlannerLocation; user: User | null; sessionReady: boolean
  seed: Place | null; context: PlannerContext | null; fromPlace: boolean
  navigate: Navigate; exit: () => void; onAccount: (account: User) => void
  guard: (leave: ((proceed: () => void) => void) | null) => void
}) {
  const [revision, retry] = useState(0)
  const [lastSaved, setLastSaved] = useState<Plan | null>(null)
  const [notice, setNotice] = useState('')
  const [reauth, setReauth] = useState(false)
  const [replaceIndex, setReplaceIndex] = useState<number | null>(null)
  const [detail, setDetail] = useState<DraftStop | null>(null)
  const detailTrigger = useRef<HTMLElement>(null)
  const activePlan = location.id !== null
  const path = !user ? null : activePlan ? `${planEndpoint}/${location.id}` : location.edit ? null : planEndpoint
  const result = useLoad<Plan | { items: Plan[] }>(path, revision)
  const data = result && 'data' in result ? result.data : null
  const plan = data && 'id' in data ? data : lastSaved?.id === location.id && !(result && 'error' in result) ? lastSaved : null
  const error = result && 'error' in result ? result.error : null

  const title = location.edit ? activePlan ? 'Редактирование плана' : 'Новый план' : activePlan ? plan ? planTitle(plan) : 'План досуга' : 'Мои планы'
  useEffect(() => { document.getElementById('planner-title')?.focus() }, [location.id, location.edit])

  function open(next: PlannerLocation) {
    setNotice('')
    if (next.id === null) setLastSaved(null)
    navigate(next)
    if (!next.edit) retry((value) => value + 1)
  }

  function saved(value: Plan) {
    setLastSaved(value)
    setNotice('План сохранён')
    navigate({ id: value.id, edit: false }, true)
    retry((number) => number + 1)
  }

  function closeDetail() {
    setDetail(null)
    requestAnimationFrame(() => detailTrigger.current?.focus())
  }

  return <main className="container planner-page" key={user?.id ?? 'guest'}>
    {location.edit && user && (!activePlan || plan) ?
      <PlannerEditor key={location.id ?? 'new'} user={user} originalPlan={plan} seed={seed} context={context ?? emptyContext} replaceIndex={replaceIndex}
        title={title} fromPlace={fromPlace} guard={guard} exit={() => {
          setReplaceIndex(null)
          if (fromPlace) exit()
          else open({ id: location.id, edit: false })
        }} saved={saved} onAccount={(account) => {
          onAccount(account)
          if (account.id !== user.id) { setLastSaved(null); setNotice(''); open({ id: null, edit: false }) }
        }} /> : <>
        <a className="back" href={activePlan ? plansHref : '/?tab=collection'} onClick={(event) => {
          event.preventDefault()
          if (activePlan) open({ id: null, edit: false })
          else exit()
        }}>{activePlan ? '← Назад к моим планам' : '← Назад к моим местам'}</a>
        <div className="planner-heading">
          <h1 id="planner-title" tabIndex={-1}>{title}</h1>
          {!activePlan && !location.edit && user && !statusIs(error, 401) && data && 'items' in data && data.items.length > 0 &&
            <button onClick={() => open({ id: null, edit: true })}>Создать план</button>}
        </div>
        {notice && <p className="notice" role="status">{notice}</p>}
        {!sessionReady ? <PlanLoading text="Проверяем вход…" /> : !user || statusIs(error, 401) ? <div className="surface">
          <p>Войдите, чтобы открыть свои планы.</p><button onClick={() => setReauth(true)}>Войти</button>
        </div> : activePlan && plan ? <>
          <p className="planner-limits-read">Общий бюджет <strong>{rubles.format(plan.budgetRub)}</strong> · Доступное время <strong>{plan.availableMinutes} мин</strong></p>
          <div className="planner-columns">
            <section aria-labelledby="read-stops-title">
              <h2 id="read-stops-title">Остановки</h2>
              <ol className="planner-stops">{plan.stops.map((stop, index) => <li className="surface planner-stop" key={stop.stopId}>
                <span className="planner-position" aria-hidden="true">{index + 1}</span>
                <div><h3>{stop.placeId === null ? stop.name : <button className="planner-text-button planner-place-link" onClick={(event) => {
                  detailTrigger.current = event.currentTarget; setDetail(stopFromSaved(stop))
                }}>{stop.name}</button>}</h3>
                  {stop.placeId === null && <p className="planner-warning">Место недоступно</p>}
                  <StopValues stop={stop} />
                  {stop.placeId === null && <button className="secondary" onClick={() => { setReplaceIndex(index); open({ id: plan.id, edit: true }) }}>Заменить</button>}
                </div>
              </li>)}</ol>
            </section>
            <div><PlanTotals summary={plan.summary} count={plan.stops.length} budget={plan.budgetRub} minutes={plan.availableMinutes} current />
              <button className="planner-save" onClick={() => { setReplaceIndex(null); open({ id: plan.id, edit: true }) }}>Редактировать план</button>
            </div>
          </div>
        </> : statusIs(error, 404) ? <p role="alert">План недоступен.</p>
          : error ? <LoadError text={activePlan ? 'Не удалось загрузить план.' : 'Не удалось загрузить планы.'} retry={() => retry(revision + 1)} />
          : data && 'items' in data ? data.items.length ? <ul className="planner-plan-list">
            {data.items.map((item) => <li className="surface" key={item.id}>
              <h2><a href={plannerHref({ id: item.id, edit: false })} onClick={(event) => {
                if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
                event.preventDefault(); open({ id: item.id, edit: false })
              }}>{planTitle(item)}</a></h2>
              <p>{item.stops.length} остановки · {item.summary.price.missing === item.stops.length ? 'Стоимость пока неизвестна'
                : `${item.summary.price.missing ? 'Известно ' : ''}${rubles.format(item.summary.price.known)}`} · {item.summary.minimum.missing === item.stops.length
                ? 'Минимальное время пока неизвестно' : `${item.summary.minimum.missing ? 'Известный минимум ' : 'Минимум '}${item.summary.minimum.known} мин`}</p>
              <time dateTime={item.createdAt}>{dateLabel.format(new Date(item.createdAt))}</time>
              {item.summary.price.over > 0 && <p className="planner-warning">Бюджет превышен на {rubles.format(item.summary.price.over)}.</p>}
              {item.summary.minimum.over > 0 && <p className="planner-warning">Сверх доступного времени: {item.summary.minimum.over} мин.</p>}
              {(item.summary.price.missing > 0 || item.summary.minimum.missing > 0 || item.summary.recommended.missing > 0) && <p className="muted">Есть недостающие данные.</p>}
            </li>)}
          </ul> : <section className="surface planner-empty"><h2>У вас пока нет планов</h2><button onClick={() => open({ id: null, edit: true })}>Создать план</button></section>
          : <PlanLoading text={activePlan ? 'Загружаем план…' : 'Загружаем планы…'} />}
      </>}
    {reauth && <Dialog title="Войти в «Свой Город»" close={() => setReauth(false)}><AuthForm onSuccess={(account) => {
      setReauth(false)
      if (account.id !== user?.id) { setLastSaved(null); setNotice(''); setDetail(null) }
      onAccount(account); retry((value) => value + 1)
    }} /></Dialog>}
    {detail && <PlannerPlace stop={detail} close={closeDetail} saved={() => { closeDetail(); retry((value) => value + 1) }} />}
  </main>
}

function PlannerPlace({ stop, close, saved, editFirst = false }: {
  stop: DraftStop; close: () => void; saved: (place: Place) => void; editFirst?: boolean
}) {
  const [editing, setEditing] = useState(editFirst)
  const [revision, retry] = useState(0)
  const result = useLoad<Place>(`${stop.owned ? '/me' : ''}/places/${stop.placeId}`, revision)
  const data = result && 'data' in result ? result.data : null
  return <Dialog title={editing ? 'Дополнить информацию' : data ? placeName(data) : stop.name} close={close}>
    {!result ? <PlanLoading text="Загружаем место…" /> : 'error' in result ? statusIs(result.error, 404) ? <p role="alert">Место недоступно.</p>
      : <LoadError text="Не удалось загрузить место." retry={() => retry(revision + 1)} /> : editing ? <EditForm place={result.data} onSuccess={saved} /> : <>
        <StopValues stop={result.data} />
        {result.data.address && <p>{result.data.address}</p>}
        {result.data.description && <p className="preserve">{result.data.description}</p>}
        {result.data.owned && <button onClick={() => setEditing(true)}>Дополнить информацию</button>}
      </>}
  </Dialog>
}

function PlannerEditor({ user, originalPlan, seed, context, replaceIndex, title, fromPlace, guard, exit, saved, onAccount }: {
  user: User; originalPlan: Plan | null; seed: Place | null; context: PlannerContext; replaceIndex: number | null
  title: string; fromPlace: boolean; guard: (leave: ((proceed: () => void) => void) | null) => void
  exit: () => void; saved: (plan: Plan) => void; onAccount: (account: User) => void
}) {
  const [base, setBase] = useState(originalPlan)
  const [budgetInput, setBudget] = useState(originalPlan ? String(originalPlan.budgetRub) : '')
  const [minutesInput, setMinutes] = useState(originalPlan ? String(originalPlan.availableMinutes) : '')
  const [stops, setStops] = useState(() => {
    const initial = originalPlan?.stops.map(stopFromSaved) ?? []
    return seed && initial.length < 3 && !initial.some((stop) => stop.placeId === seed.id) ? [...initial, stopFromPlace(seed)] : initial
  })
  const [announcement, announce] = useState(seed && originalPlan && stops.length === originalPlan.stops.length
    ? 'Место уже в плане или все 3 остановки заняты. Можно заменить остановку.' : '')
  const [picker, setPicker] = useState<{ index: number | null } | null>(replaceIndex === null ? null : { index: replaceIndex })
  const [detail, setDetail] = useState<{ stop: DraftStop; edit: boolean } | null>(null)
  const [leave, setLeave] = useState<{ proceed: () => void } | null>(null)
  const [checkingConflict, setCheckingConflict] = useState(false)
  const [actual, setActual] = useState<Plan | null>(null)
  const [conflict, setConflict] = useState(false)
  const [auth, setAuth] = useState(false)
  const [needsAuth, setNeedsAuth] = useState(false)
  const [failure, setFailure] = useState('')
  const [pending, setPending] = useState(false)
  const [touched, setTouched] = useState({ budget: false, minutes: false })
  const sending = useRef(false)
  const createAttempt = useRef<{ body: NewPlan; key: string } | null>(null)
  const updateAttempt = useRef<{ id: number; body: PlanUpdate } | null>(null)
  const trigger = useRef<HTMLElement>(null)
  const summaryRef = useRef<HTMLDivElement>(null)
  const stopList = useRef<HTMLOListElement>(null)
  useEffect(() => {
    if (replaceIndex === null) document.getElementById('planner-title')?.focus()
  }, [replaceIndex])

  const budget = integerInput(budgetInput, 0, 2147483647)
  const minutes = integerInput(minutesInput, 1, 720)
  const summary = summarize(stops, budget, minutes)
  const dirty = base ? budgetInput !== String(base.budgetRub) || minutesInput !== String(base.availableMinutes)
    || base.stops.length !== stops.length || base.stops.some((stop, index) => stop.stopId !== stops[index].stopId)
    : stops.length > 0 || !!budgetInput || !!minutesInput

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    guard((proceed) => setLeave({ proceed }))
    return () => { window.removeEventListener('beforeunload', warn); guard(null) }
  }, [dirty, guard])

  function focusStop(key: string, action?: string, fallback?: string) {
    requestAnimationFrame(() => {
      const row = Array.from(stopList.current?.children ?? []).find((node) => (node as HTMLElement).dataset.stopKey === key) as HTMLElement | undefined
      const first = action && row?.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)
      const other = fallback && row?.querySelector<HTMLButtonElement>(`[data-action="${fallback}"]`)
      if (first && !first.disabled) first.focus()
      else if (other && !other.disabled) other.focus()
      else row?.focus()
    })
  }

  function move(index: number, direction: number) {
    const next = index + direction
    if (next < 0 || next >= stops.length) return
    const moved = [...stops]
    const [item] = moved.splice(index, 1)
    moved.splice(next, 0, item)
    setStops(moved)
    announce(`${item.name}, остановка ${next + 1} из ${stops.length}`)
    focusStop(item.key, direction < 0 ? 'up' : 'down', direction < 0 ? 'down' : 'up')
  }

  function remove(index: number) {
    const next = stops.filter((_, position) => position !== index)
    setStops(next)
    announce(`${stops[index].name} убрано из плана`)
    const neighbor = next[Math.min(index, next.length - 1)]
    if (neighbor) focusStop(neighbor.key)
    else requestAnimationFrame(() => document.getElementById('planner-add-stop')?.focus())
  }

  function restoreTrigger() {
    requestAnimationFrame(() => {
      if (trigger.current?.isConnected) trigger.current.focus()
      else document.getElementById('planner-stops-title')?.focus()
    })
  }

  function selection(place: Place) {
    if (!picker || stops.some((stop) => stop.placeId === place.id)) return
    const stop = stopFromPlace(place)
    if (picker.index === null) {
      if (stops.length >= 3) return
      setStops([...stops, stop]); announce(`${stop.name} добавлено в план`)
    } else {
      const index = picker.index
      setStops(stops.map((item, position) => position === index ? stop : item))
      announce(`${stop.name}, остановка ${index + 1} из ${stops.length}`)
    }
    setPicker(null)
    focusStop(stop.key)
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (sending.current || budget === null || minutes === null || stops.length < 2) return
    if (needsAuth) { setAuth(true); return }
    sending.current = true
    setPending(true)
    setFailure('')
    setConflict(false)
    let current = base
    try {
      if (updateAttempt.current) {
        const { id, body } = updateAttempt.current
        const server = await request<Plan>(`${planEndpoint}/${id}`)
        updateAttempt.current = null
        if (server.version !== body.version) {
          if (!matchesUpdate(server, body)) {
            setActual(server); setConflict(true); return
          }
          current = server
          setBase(server)
        }
      }
      if (!current) {
        const body = { budgetRub: budget, availableMinutes: minutes, stops: stops.map((stop) => ({ placeId: stop.placeId! })) }
        const attempt = createAttempt.current ?? { body, key: crypto.randomUUID() }
        createAttempt.current = attempt
        current = await request<Plan>(planEndpoint, { method: 'POST', ...attempt })
        createAttempt.current = null
        if (JSON.stringify(body) === JSON.stringify(attempt.body)) { saved(current); return }
        setBase(current)
        if (!matchesUpdate(current, { ...attempt.body, version: current.version })) {
          setActual(current); setConflict(true); return
        }
      }
      const body = { budgetRub: budget, availableMinutes: minutes, version: current.version, stops: stops.map(stopInput) }
      if (matchesUpdate(current, body) && current !== base) { saved(current); return }
      const id = current.id
      updateAttempt.current = { id, body }
      saved(await request<Plan>(`${planEndpoint}/${id}`, { method: 'PUT', body }))
      updateAttempt.current = null
    } catch (error) {
      if (error instanceof RequestError && error.status < 500 && error.status !== 401) {
        createAttempt.current = null
        updateAttempt.current = null
      }
      if (statusIs(error, 401)) setNeedsAuth(true)
      else if (error instanceof RequestError && error.code === 'plan_version_conflict') setConflict(true)
      else setFailure(statusIs(error, 404) ? 'План или место недоступны. Проверьте остановки.'
        : 'Не удалось сохранить план. Попробуйте ещё раз.')
      requestAnimationFrame(() => summaryRef.current?.querySelector<HTMLButtonElement>('button[type=submit]')?.focus())
    } finally {
      sending.current = false
      setPending(false)
    }
  }

  async function compare() {
    if (!base) return
    setCheckingConflict(true)
    setFailure('')
    try { setActual(await request<Plan>(`${planEndpoint}/${base.id}`)) }
    catch (error) {
      if (statusIs(error, 401)) setNeedsAuth(true)
      else setFailure('Не удалось загрузить актуальный план. Попробуйте ещё раз.')
    } finally { setCheckingConflict(false) }
  }

  function adopt(plan: Plan) {
    setBase(plan); setBudget(String(plan.budgetRub)); setMinutes(String(plan.availableMinutes)); setStops(plan.stops.map(stopFromSaved))
    setActual(null); setConflict(false); setFailure(''); announce('Открыта актуальная версия плана')
    restoreTrigger()
  }

  function openPicker(index: number | null, control: HTMLElement) {
    trigger.current = control
    setPicker({ index })
  }

  function openDetail(stop: DraftStop, edit: boolean, control: HTMLElement) {
    trigger.current = control
    setDetail({ stop, edit })
  }

  return <>
    <a className="back" href={fromPlace ? '/?tab=catalog' : plansHref} onClick={(event) => {
      event.preventDefault()
      trigger.current = event.currentTarget
      if (dirty) setLeave({ proceed: exit }); else exit()
    }}>{fromPlace ? '← Назад к месту' : base ? '← Назад к плану' : '← Назад к моим планам'}</a>
    <h1 id="planner-title" tabIndex={-1}>{title}</h1>
    <form onSubmit={(event) => void save(event)} noValidate aria-busy={pending}>
      <div className="planner-fields">
        <label className="field">Общий бюджет, ₽<input inputMode="numeric" value={budgetInput} onChange={(event) => setBudget(event.target.value)}
          onBlur={() => setTouched({ ...touched, budget: true })} disabled={pending}
          aria-invalid={touched.budget && budget === null || undefined} aria-describedby={touched.budget && budget === null ? 'planner-budget-error' : undefined} />
          {touched.budget && budget === null && <span className="field-error" id="planner-budget-error">{Number(budgetInput) > 2147483647 ? 'Максимальный бюджет — 2 147 483 647 ₽.' : 'Введите общий бюджет в целых рублях от 0.'}</span>}
        </label>
        <label className="field">Доступное время, мин<input inputMode="numeric" value={minutesInput} onChange={(event) => setMinutes(event.target.value)}
          onBlur={() => setTouched({ ...touched, minutes: true })} disabled={pending}
          aria-invalid={touched.minutes && minutes === null || undefined} aria-describedby={touched.minutes && minutes === null ? 'planner-minutes-error' : undefined} />
          {touched.minutes && minutes === null && <span className="field-error" id="planner-minutes-error">Введите время от 1 до 720 минут.</span>}
        </label>
      </div>
      <p className="planner-sr-only" role="status">{announcement}</p>
      {seed && originalPlan && announcement.startsWith('Место уже') && <p className="notice">{announcement}</p>}
      <div className="planner-columns">
        <section aria-labelledby="planner-stops-title">
          <h2 id="planner-stops-title" tabIndex={-1}>Остановки</h2>
          {!stops.length && <p>Добавьте 2–3 места.</p>}
          <ol className="planner-stops" ref={stopList}>{stops.map((stop, index) => <li className="surface planner-stop" key={stop.key} tabIndex={-1} data-stop-key={stop.key}>
            <span className="planner-position" aria-hidden="true">{index + 1}</span>
            <div>
              <h3>{stop.placeId === null ? stop.name : <button type="button" className="planner-text-button planner-place-link" disabled={pending}
                onClick={(event) => openDetail(stop, false, event.currentTarget)}>{stop.name}</button>}</h3>
              {stop.placeId === null && <p className="planner-warning">Место недоступно</p>}
              <StopValues stop={stop} />
              <div className="actions planner-stop-actions">
                <button type="button" className="secondary planner-direction" data-action="up" aria-label={`Выше: ${stop.name}`} disabled={pending || index === 0} onClick={() => move(index, -1)}>↑</button>
                <button type="button" className="secondary planner-direction" data-action="down" aria-label={`Ниже: ${stop.name}`} disabled={pending || index === stops.length - 1} onClick={() => move(index, 1)}>↓</button>
                <button type="button" className="secondary" data-action="replace" aria-label={`Заменить: ${stop.name}`} disabled={pending} onClick={(event) => openPicker(index, event.currentTarget)}>Заменить</button>
                <button type="button" className="planner-text-button" aria-label={`Убрать: ${stop.name}`} disabled={pending} onClick={() => remove(index)}>Убрать</button>
              </div>
              {stop.owned && (stop.priceRub === null || stop.minMinutes === null || stop.recommendedMinutes === null) &&
                <button type="button" className="planner-text-button" disabled={pending} onClick={(event) => openDetail(stop, true, event.currentTarget)}>Дополнить информацию</button>}
            </div>
          </li>)}</ol>
          {stops.length < 3 && <button type="button" id="planner-add-stop" className="secondary planner-add-stop" disabled={pending} onClick={(event) => openPicker(null, event.currentTarget)}>Добавить остановку</button>}
        </section>
        <div ref={summaryRef}>
          <PlanTotals summary={summary} count={stops.length} budget={budget} minutes={minutes} onReplace={() => stopList.current?.querySelector<HTMLButtonElement>('[data-action=replace]:enabled')?.focus()} />
          {stops.length === 1 && <p className="muted">Добавьте ещё одну остановку.</p>}
          {pending && <p role="status">Сохраняем план…</p>}
          {conflict && <div className="error" role="alert"><p>Этот план изменился в другой вкладке. Откройте актуальную версию, чтобы сверить изменения.</p>
            <button type="button" className="secondary" disabled={checkingConflict} onClick={(event) => { trigger.current = event.currentTarget; void compare() }}>Показать актуальный план</button></div>}
          {failure && <p role="alert" className="error">{failure}</p>}
          {needsAuth && <p role="alert" className="error">Войдите, чтобы сохранить план.</p>}
          <button className="planner-save" type="submit" disabled={stops.length < 2 || budget === null || minutes === null || pending}>
            {needsAuth ? 'Войти' : failure && !conflict ? 'Повторить сохранение' : 'Сохранить план'}</button>
        </div>
      </div>
    </form>
    {picker && <PlannerPicker context={context} stops={stops} index={picker.index} budget={budget} minutes={minutes}
      close={() => { setPicker(null); restoreTrigger() }} select={selection} />}
    {detail && <PlannerPlace stop={detail.stop} editFirst={detail.edit} close={() => { setDetail(null); restoreTrigger() }} saved={(place) => {
      const key = detail.stop.key
      setStops(stops.map((item) => item.key === key ? { ...stopFromPlace(place), key, stopId: item.stopId } : item))
      setDetail(null); announce('Данные места и итог плана обновлены'); focusStop(key)
    }} />}
    {leave && <Dialog title="Выйти без сохранения?" close={() => { setLeave(null); restoreTrigger() }}>
      <div className="actions"><button onClick={() => { setLeave(null); restoreTrigger() }}>Продолжить редактирование</button>
        <button className="secondary" onClick={leave.proceed}>Выйти без сохранения</button></div>
    </Dialog>}
    {auth && <Dialog title="Войти в «Свой Город»" close={() => {
      setAuth(false)
      requestAnimationFrame(() => summaryRef.current?.querySelector<HTMLButtonElement>('button[type=submit]')?.focus())
    }}>
      <AuthForm onSuccess={(account) => {
        setAuth(false); setNeedsAuth(false); onAccount(account)
        requestAnimationFrame(() => summaryRef.current?.querySelector<HTMLButtonElement>('button[type=submit]')?.focus())
      }} />
    </Dialog>}
    {actual && <Dialog title="Сверить версии плана" close={() => { setActual(null); restoreTrigger() }}>
      <div className="planner-versions">
        <section><h3>Ваш черновик</h3><p>{budgetInput} ₽ · {minutesInput} мин</p><ol>{stops.map((stop) => <li key={stop.key}>{stop.name}</li>)}</ol></section>
        <section><h3>Актуальный план</h3><p>{actual.budgetRub} ₽ · {actual.availableMinutes} мин</p><ol>{actual.stops.map((stop) => <li key={stop.stopId}>{stop.name}</li>)}</ol></section>
      </div>
      <div className="actions"><button onClick={() => adopt(actual)}>Продолжить с актуальной версией</button>
        <button className="secondary" onClick={() => { setActual(null); restoreTrigger() }}>Вернуться к черновику</button></div>
    </Dialog>}
  </>
}
