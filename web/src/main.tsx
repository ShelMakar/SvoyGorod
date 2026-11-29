import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { request, RequestError } from './api'
import type { Collection, Place, User } from './api'
import { AddForm, AuthForm, DeleteVisitForm, Dialog, EditForm, errorMessage, NoteForm, VisitForm } from './forms'
import { RecommendationView } from './recommendations'
import { placeName, PlacePhoto, PlaceQuality, priceLabel } from './place-content'
import { PlanChoice, PlanEntry, PlannerView } from './planner'
import { plansHref, plannerHref, readPlannerLocation } from './planner-model'
import type { PlannerContext, PlannerLocation } from './planner-model'
import { useLoad } from './use-load'
import './styles.css'
import './recommendations.css'

const route = new URLSearchParams(window.location.search)
const section = route.get('tab') ?? 'catalog'
const placeID = route.get('place')
const inCollection = section === 'collection'
const inRecommendations = section === 'recommendations'
const rating = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })

function placeHref(place: Place) {
  const next = new URLSearchParams(window.location.search)
  next.delete('view')
  next.delete('plan')
  next.delete('edit')
  next.set('place', String(place.id))
  if (place.owned) next.set('owned', '1')
  return '/?' + next.toString()
}

function listHref() {
  const next = new URLSearchParams(window.location.search)
  next.delete('place')
  next.delete('owned')
  return '/?' + next.toString()
}

function Bookmark({ place, onClick }: { place: Place; onClick: () => void }) {
  return (
    <button type="button" className="secondary bookmark" aria-pressed={place.bookmarked} onClick={onClick}
      aria-label={(place.bookmarked ? 'Снять закладку: ' : 'Сохранить: ') + placeName(place)}>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill={place.bookmarked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.5">
        <path d="M6 4h12v16l-6-4-6 4z" />
      </svg>
      {place.bookmarked ? 'Сохранено' : 'Сохранить'}
    </button>
  )
}

function PlaceCard({ place, bookmark, addToPlan, planScope, compact = false }: {
  place: Place; bookmark: () => void; addToPlan: () => void; planScope: string; compact?: boolean
}) {
  const Heading = compact ? 'h3' : 'h2'
  return (
    <li className="place">
      {!compact && <PlacePhoto place={place} />}
      {place.category && <span className="category">{place.category}</span>}
      <Heading><a href={placeHref(place)}>{placeName(place)}</a></Heading>
      {place.address && <p>{place.address}</p>}
      <p>{priceLabel(place.priceRub)}</p>
      {compact && place.visit?.rating != null && <p>Личная оценка: {place.visit.rating} из 5</p>}
      {!compact && place.publicRating !== null && <p>Общий рейтинг: {rating.format(place.publicRating)}</p>}
      {!compact && <PlaceQuality place={place} />}
      <div className="actions"><Bookmark place={place} onClick={bookmark} /><PlanEntry place={place} scope={planScope} onClick={addToPlan} /></div>
    </li>
  )
}

const collectionSections = [
  { key: 'want', title: 'Хочу посетить', matches: (place: Place) => place.bookmarked, empty: 'Сохраните место из каталога или по ссылке.' },
  { key: 'visited', title: 'Посещённые', matches: (place: Place) => place.visit !== null, empty: 'Отметьте посещение в карточке места.' },
  { key: 'favorites', title: 'Любимые', matches: (place: Place) => place.favorite, empty: 'Поставьте сердечко в карточке любимого места.' },
] as const

function CollectionView({ collection, bookmark, addToPlan, openPlans }: {
  collection: Collection; bookmark: (place: Place) => void; addToPlan: (place: Place, search: string) => void; openPlans: () => void
}) {
  const selected = collectionSections.find(({ key }) => key === route.get('list'))
  const [search, setSearch] = useState('')
  return (
    <>
      <div className="actions collection-summary">
        <p>Всего мест: <strong>{collection.counts.total}</strong></p>
        <div className="actions">
          <a href="/?tab=recommendations&source=mine">Подобрать из сохранённых</a>
          <a href={plansHref} id="open-plans" onClick={(event) => {
            if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
            event.preventDefault(); openPlans()
          }}>Мои планы</a>
        </div>
      </div>
      {selected && <>
        <a className="back" href="/?tab=collection">← Все списки</a>
        <label className="field collection-search">Поиск по списку
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
      </>}
      <div className={selected ? undefined : 'collection-groups'}>
        {(selected ? [selected] : collectionSections).map(({ key, title, matches, empty }) => {
          const places = collection.items.filter(matches)
          const visible = places.filter((place) => placeName(place).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
          return (
            <section className="collection-group" key={key} aria-labelledby={'collection-' + key}>
              <h2 id={'collection-' + key} className={key}>{title} <span className="count">{collection.counts[key]}</span></h2>
              {visible.length ? <ul className={'places ' + (selected ? 'collection-full' : 'collection-preview')}>
                {visible.map((place) => <PlaceCard key={place.id} place={place} compact bookmark={() => bookmark(place)}
                  planScope={key} addToPlan={() => addToPlan(place, search)} />)}
              </ul> : <p>{places.length ? 'По этому запросу ничего не найдено.' : empty}</p>}
              {!selected && places.length > 3 && <a className="collection-more" href={'/?tab=collection&list=' + key}>Весь список «{title}»</a>}
            </section>
          )
        })}
      </div>
    </>
  )
}

function CatalogFilters() {
  return (
    <form className="filters surface" method="get">
      <label className="field">Название<input name="q" defaultValue={route.get('q') ?? ''} maxLength={200} /></label>
      <label className="field">Категория
        <select name="category" defaultValue={route.get('category') ?? ''}>
          <option value="">Все категории</option>
          <option>Прогулки</option><option>Культура</option><option>Еда</option>
        </select>
      </label>
      <label className="field">Цена до, ₽<input name="maxPrice" type="number" min={0} max={2147483647} defaultValue={route.get('maxPrice') ?? ''} /></label>
      <button>Найти</button>
      <a href="/">Сбросить</a>
    </form>
  )
}

type PlanIntent = { kind: 'plan'; place: Place; context: PlannerContext }
type Intent = { kind: 'add' } | { kind: 'bookmark' | 'visit'; place: Place } | { kind: 'account' } | PlanIntent
type Modal = { type: 'auth'; intent: Intent } | { type: 'choose' } | { type: 'link' }
  | { type: 'plan'; intent: PlanIntent }
  | { type: 'bookmark' | 'edit' | 'note' | 'visit' | 'deleteVisit'; place: Place }

function App() {
  const [user, setUser] = useState<User | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [profileError, setProfileError] = useState(false)
  const [sessionRevision, setSessionRevision] = useState(0)
  const [revision, setRevision] = useState(0)
  const [modal, setModal] = useState<Modal | null>(null)
  const [message, setMessage] = useState('')
  const [feedback, setFeedback] = useState('')
  const [pending, setPending] = useState(false)
  const saving = useRef(false)
  const invokingElement = useRef<HTMLElement | null>(null)
  const invokingPlanEntry = useRef<string | undefined>(undefined)
  const [plannerLocation, setPlannerLocation] = useState(readPlannerLocation)
  const [plannerStart, setPlannerStart] = useState<{ place: Place; context: PlannerContext } | null>(null)
  const plannerOrigin = useRef<{ href: string; scroll: number } | null>(null)
  const plannerGuard = useRef<((leave: () => void) => void) | null>(null)
  const registerPlannerGuard = useCallback((guard: typeof plannerGuard.current) => { plannerGuard.current = guard }, [])

  function returnFocus() {
    const entry = invokingPlanEntry.current
    const original = invokingElement.current
    requestAnimationFrame(() => {
      const title = document.getElementById('page-title')
      function focusEntry() {
        if (document.querySelector('dialog[open]')) return false
        const candidate = original?.isConnected ? original
          : entry ? document.querySelector<HTMLElement>(`[data-plan-entry="${entry}"]`) : null
        if (!candidate?.getClientRects().length) return false
        candidate.focus({ preventScroll: true })
        return document.activeElement === candidate
      }
      if (focusEntry()) return
      title?.focus({ preventScroll: true })
      if (!entry) return
      // Signing in can replace result cards after the panel has already closed.
      const observer = new MutationObserver(() => {
        const active = document.activeElement
        if (active !== document.body && active !== title || focusEntry()) observer.disconnect()
      })
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] })
      window.setTimeout(() => observer.disconnect(), 2000)
    })
  }

  function navigatePlanner(next: PlannerLocation, replace = false) {
    if (!plannerLocation) plannerOrigin.current = { href: window.location.pathname + window.location.search, scroll: window.scrollY }
    if (!next.edit) setPlannerStart(null)
    const href = plannerHref(next)
    if (href !== window.location.pathname + window.location.search) {
      if (replace) history.replaceState(null, '', href)
      else history.pushState(null, '', href)
    }
    setPlannerLocation(next)
    window.scrollTo(0, 0)
  }

  function exitPlanner() {
    const origin = plannerOrigin.current
    if (!origin) { window.location.assign('/?tab=collection'); return }
    history.replaceState(null, '', origin.href)
    setPlannerLocation(null)
    setPlannerStart(null)
    plannerOrigin.current = null
    requestAnimationFrame(() => window.scrollTo(0, origin.scroll))
    returnFocus()
  }

  useEffect(() => {
    function applyHistory() {
      const next = readPlannerLocation()
      const url = window.location.pathname + window.location.search
      const proceed = () => {
        if (!next?.edit) setPlannerStart(null)
        setPlannerLocation(next)
        if (!next && plannerOrigin.current) {
          const scroll = plannerOrigin.current.scroll
          requestAnimationFrame(() => window.scrollTo(0, scroll))
          returnFocus()
        }
      }
      if (plannerLocation?.edit && plannerGuard.current) {
        history.pushState(null, '', plannerHref(plannerLocation))
        plannerGuard.current(() => { history.replaceState(null, '', url); proceed() })
      } else proceed()
    }
    window.addEventListener('popstate', applyHistory)
    return () => window.removeEventListener('popstate', applyHistory)
  }, [plannerLocation])

  useEffect(() => {
    const controller = new AbortController()
    request<User>('/me', { signal: controller.signal }).then(
      (account) => { if (!controller.signal.aborted) { setUser(account); setLoaded(true) } },
      (err: unknown) => {
        if (!controller.signal.aborted) {
          setProfileError(!(err instanceof RequestError && err.status === 401))
          setLoaded(true)
        }
      },
    )
    return () => controller.abort()
  }, [sessionRevision])

  const filterParams = new URLSearchParams()
  for (const name of ['q', 'category', 'maxPrice']) {
    const value = route.get(name)
    if (value) filterParams.set(name, value)
  }
  const collectionLocked = inCollection && !user
  const endpoint = section === 'profile' || collectionLocked || inRecommendations && !placeID ? null : placeID
    ? `${route.has('owned') ? '/me' : ''}/places/${encodeURIComponent(placeID)}`
    : inCollection ? '/me/collection' : '/places?' + filterParams.toString()
  const result = useLoad<Place | { items: Place[]; counts?: Collection['counts'] }>(endpoint, revision)

  function refresh() { setRevision((previous) => previous + 1) }

  function close() {
    if (saving.current) return
    setModal(null)
    setFeedback('')
    returnFocus()
  }

  function proceed(intent: Intent) {
    if (intent.kind === 'add') setModal({ type: 'choose' })
    else if (intent.kind === 'bookmark') setModal({ type: 'bookmark', place: intent.place })
    else if (intent.kind === 'visit') setModal({ type: 'visit', place: intent.place })
    else if (intent.kind === 'plan') setModal({ type: 'plan', intent })
    else close()
  }

  function act(intent: Intent) {
    if (saving.current) return
    invokingElement.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    invokingPlanEntry.current = invokingElement.current?.dataset.planEntry
    setFeedback('')
    if (user) proceed(intent)
    else setModal({ type: 'auth', intent })
  }

  function changePlace(type: 'edit' | 'note' | 'visit' | 'deleteVisit', place: Place) {
    if (saving.current) return
    invokingElement.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    invokingPlanEntry.current = undefined
    setModal({ type, place })
  }

  function done(message: string) {
    close()
    refresh()
    requestAnimationFrame(() => document.getElementById('page-title')?.focus())
    setMessage(message)
  }

  async function saveBookmark(place: Place) {
    if (saving.current) return
    saving.current = true
    setPending(true)
    setFeedback('')
    try {
      await request('/me/collection/' + place.id + '/bookmark', {
        method: 'PUT',
        body: { bookmark: !place.bookmarked },
      })
      saving.current = false
      done(place.bookmarked ? 'Закладка снята' : 'Место сохранено')
    } catch (error) {
      if (error instanceof RequestError && error.status === 401) {
        setUser(null)
        setModal({ type: 'auth', intent: { kind: 'bookmark', place } })
      } else setFeedback(errorMessage(error))
    } finally {
      saving.current = false
      setPending(false)
    }
  }

  async function saveFavorite(place: Place) {
    if (saving.current) return
    saving.current = true
    setPending(true)
    setMessage('')
    setFeedback('')
    try {
      const updated = await request<Place>('/me/collection/' + place.id + '/favorite', {
        method: 'PUT', body: { favorite: !place.favorite },
      })
      saving.current = false
      done(updated.favorite ? 'Место в любимых' : 'Место убрано из любимых')
    } catch (error) {
      setFeedback(errorMessage(error))
    } finally {
      saving.current = false
      setPending(false)
    }
  }

  async function logout() {
    if (pending) return
    setPending(true)
    try {
      await request('/auth/logout', { method: 'POST', body: {} })
      setUser(null)
      refresh()
      setMessage('Вы вышли из аккаунта')
    } catch (error) {
      setMessage(errorMessage(error))
    } finally {
      setPending(false)
    }
  }

  function retrySession() {
    setProfileError(false)
    setLoaded(false)
    setSessionRevision((previous) => previous + 1)
  }

  const data = result && 'data' in result ? result.data : null
  const place = data && 'id' in data ? data : null
  const list = data && 'items' in data ? data : null
  const items = list?.items
  const collection = list?.counts ? { items: list.items, counts: list.counts } : null
  const visitPlace = modal?.type === 'visit' && place?.id === modal.place.id ? place : null
  const error = result && 'error' in result ? result.error : null
  const title = section === 'profile' ? 'Профиль' : inCollection ? 'Мои места' : inRecommendations ? 'Куда можно сходить' : 'Открыть'
  const modalTitle = modal?.type === 'auth' ? 'Войти в «Свой Город»'
    : modal?.type === 'plan' ? 'В какой план добавить?'
    : modal?.type === 'choose' ? 'Добавить место'
    : modal?.type === 'link' ? 'Добавить по ссылке'
    : modal?.type === 'edit' ? 'Дополнить информацию'
    : modal?.type === 'note' ? 'Личная заметка'
    : modal?.type === 'visit' ? visitPlace?.visit ? 'Изменить визит' : 'Как тебе место?'
    : modal?.type === 'deleteVisit' ? 'Удалить визит?'
    : modal?.type === 'bookmark' && modal.place.bookmarked ? 'Снять закладку?' : 'Сохранить место?'

  return (
    <>
      <header className="site-header">
        <div className="container header-inner">
          <a className="brand" href="/">свой город<span>.</span></a>
          <nav aria-label="Разделы">
            <a href="/?tab=recommendations" aria-current={inRecommendations && !plannerLocation ? 'page' : undefined}>Подбор</a>
            <a href="/" aria-current={section === 'catalog' && !plannerLocation ? 'page' : undefined}>Открыть</a>
            <a href="/?tab=collection" aria-current={inCollection || plannerLocation ? 'page' : undefined}>Мои места</a>
            <button className="add" type="button" disabled={!loaded} onClick={() => act({ kind: 'add' })}>+ Добавить</button>
            <a href="/?tab=profile" aria-current={section === 'profile' ? 'page' : undefined}>Профиль</a>
          </nav>
        </div>
      </header>
      <main hidden={!!plannerLocation} className={'container' + (inRecommendations && !placeID ? ' recommendations-page' : '')}>
        {placeID && <a className="back" href={listHref()}>← Назад</a>}
        <h1 id="page-title" tabIndex={-1}>{place ? placeName(place) : placeID ? 'Карточка места' : title}</h1>
        {message && <p className="notice" role="status">{message}{message === 'Место добавлено' && <> · <a href="/?tab=collection">В коллекцию</a></>}</p>}
        {section === 'catalog' && !placeID && <CatalogFilters />}
        {inRecommendations && !placeID ? (
          <RecommendationView userId={user?.id ?? null} sessionReady={loaded} revision={revision}
            renderBookmark={(item) => <Bookmark place={item} onClick={() => act({ kind: 'bookmark', place: item })} />}
            renderPlanAction={(item, query) => <PlanEntry place={item} scope="results" onClick={() => act({ kind: 'plan', place: item,
              context: { source: 'results', recommendationQuery: query } })} />}
            onEdit={(item) => changePlace('edit', item)} onSignIn={() => act({ kind: 'account' })}
            placeHref={placeHref} priceLabel={priceLabel} />
        ) : section === 'profile' || collectionLocked ? (
          <section className="surface account">
            {!loaded ? <p role="status">Проверяем вход…</p> : profileError
              ? <><p role="alert">Не удалось проверить вход.</p><button type="button" onClick={retrySession}>Повторить</button></>
              : user
                ? <><p>{user.username}</p><p>{user.email}</p><button type="button" disabled={pending} onClick={() => void logout()}>Выйти</button></>
                : <><p>{inCollection ? 'Войдите, чтобы увидеть свои места.' : 'Войдите, чтобы сохранять места.'}</p>
                  <button type="button" onClick={() => act({ kind: 'account' })}>Войти</button></>}
          </section>
        ) : !result ? <p role="status">Загружаем места…</p> : error ? (
          <section className="error" role="alert">
            <p>{error instanceof RequestError && error.status === 404 ? 'Место недоступно.' : 'Не удалось загрузить данные.'}</p>
            <button type="button" onClick={refresh}>Повторить</button>
          </section>
        ) : place ? (
          <article className="surface detail">
            <PlacePhoto place={place} detailed />
            {place.category && <p className="category">{place.category}</p>}
            {!place.owned && <p className="public-rating">{place.publicRating === null ? 'Пока нет оценок' : <>Общий рейтинг: <strong>{rating.format(place.publicRating)}</strong> из 5 · Оценок: {place.ratingCount}</>}</p>}
            <PlaceQuality place={place} />
            <p>{priceLabel(place.priceRub)}</p>
            {!modal && feedback && <p className="error" role="alert">{feedback}</p>}
            <div className="actions">
              <Bookmark place={place} onClick={() => act({ kind: 'bookmark', place })} />
              <PlanEntry place={place} scope="detail" onClick={() => act({ kind: 'plan', place, context: {
                source: inRecommendations ? 'results' : inCollection ? 'collection' : 'catalog', catalogQuery: filterParams.toString(),
                recommendationQuery: inRecommendations ? window.location.search.slice(1) : undefined,
              } })} />
              {place.visit
                ? <button className="secondary" type="button" onClick={() => changePlace('visit', place)}>Изменить визит</button>
                : <button className="secondary" type="button" disabled={!loaded} onClick={() => act({ kind: 'visit', place })}>Уже посетил</button>}
              {user && <button className="secondary favorite" type="button" aria-label="Любимое место" aria-pressed={place.favorite}
                disabled={pending} onClick={() => void saveFavorite(place)}>
                <span aria-hidden="true">{place.favorite ? '♥' : '♡'}</span> {place.favorite ? 'В любимых' : 'Добавить в любимые'}
              </button>}
            </div>
            {user && place.visit && <section className="visit-summary" aria-label="Ваш визит">
              <p><strong>Посещено</strong> · {place.visit.rating === null ? 'Без личной оценки' : 'Личная оценка: ' + place.visit.rating + ' из 5'}</p>
              {place.visit.note && <p className="preserve"><strong>Заметка визита</strong><br />{place.visit.note}</p>}
              <button className="secondary danger" type="button" onClick={() => changePlace('deleteVisit', place)}>Удалить визит</button>
            </section>}
            {(place.latitude !== null && place.longitude !== null || place.address) && <p>
              {place.address && <>{place.address} · </>}
              <a href={'https://www.openstreetmap.org/' + (place.latitude !== null && place.longitude !== null
                ? '?mlat=' + place.latitude + '&mlon=' + place.longitude + '#map=17/' + place.latitude + '/' + place.longitude
                : 'search?query=' + encodeURIComponent(place.address))}>Открыть на карте</a>
            </p>}
            {(place.minMinutes !== null || place.recommendedMinutes !== null) && <p>Время посещения: {place.recommendedMinutes ?? place.minMinutes} мин</p>}
            {place.description && <p className="preserve">{place.description}</p>}
            {user && place.note && <p className="preserve"><strong>Личная заметка</strong><br />{place.note}</p>}
            <div className="actions">
              {user && <button className="secondary" type="button" onClick={() => changePlace('note', place)}>{place.note ? 'Изменить заметку' : 'Добавить заметку'}</button>}
              {place.owned && <button type="button" onClick={() => changePlace('edit', place)}>Дополнить информацию</button>}
            </div>
            <div className="actions sources">
              {place.url && <a href={place.url} rel="noreferrer">Исходная ссылка</a>}
              {place.sourceUrl && <a href={place.sourceUrl} rel="noreferrer">
                {place.sourceUrl.startsWith('https://www.openstreetmap.org/') ? '© Участники OpenStreetMap' : 'Источник данных'}
              </a>}
            </div>
          </article>
        ) : collection ? <CollectionView collection={collection} bookmark={(item) => act({ kind: 'bookmark', place: item })}
          addToPlan={(item, search) => act({ kind: 'plan', place: item, context: { source: 'collection', collectionSearch: search } })}
          openPlans={() => { invokingElement.current = document.getElementById('open-plans'); invokingPlanEntry.current = undefined; navigatePlanner({ id: null, edit: false }) }} />
          : items && (
          <section aria-label="Каталог">
            {items.length === 0 ? <p>По этим параметрам ничего не найдено.</p> : (
              <ul className="places">
                {items.map((item) => <PlaceCard key={item.id} place={item} bookmark={() => act({ kind: 'bookmark', place: item })} planScope="catalog"
                  addToPlan={() => act({ kind: 'plan', place: item, context: { source: 'catalog', catalogQuery: filterParams.toString() } })} />)}
              </ul>
            )}
          </section>
        )}
      </main>
      {plannerLocation && <PlannerView location={plannerLocation} user={user} sessionReady={loaded}
        seed={plannerStart?.place ?? null} context={plannerStart?.context ?? null} fromPlace={!!plannerStart}
        navigate={navigatePlanner} exit={exitPlanner} guard={registerPlannerGuard} onAccount={(account) => { setUser(account); refresh() }} />}
      {modal && (
        <Dialog title={modalTitle} close={close}>
          {modal.type === 'auth' && <AuthForm onSuccess={(account) => { setUser(account); refresh(); proceed(modal.intent) }} />}
          {modal.type === 'plan' && <PlanChoice place={modal.intent.place} reauth={() => { setUser(null); setModal({ type: 'auth', intent: modal.intent }) }}
            start={(place, id) => { setPlannerStart({ place, context: modal.intent.context }); setModal(null); navigatePlanner({ id, edit: true }) }} />}
          {modal.type === 'choose' && <div className="actions">
            <button type="button" onClick={() => setModal({ type: 'link' })}>По ссылке</button><a href="/">Из каталога</a>
          </div>}
          {modal.type === 'link' && <><AddForm onSuccess={() => done('Место добавлено')} /><button type="button" className="secondary" onClick={() => setModal({ type: 'choose' })}>Назад</button></>}
          {modal.type === 'bookmark' && <>
            <p>{placeName(modal.place)}</p>
            {feedback && <p className="error" role="alert">{feedback}</p>}
            <button type="button" disabled={pending} onClick={() => void saveBookmark(modal.place)}>
              {modal.place.bookmarked ? 'Снять закладку' : 'Подтвердить сохранение'}
            </button>
          </>}
          {modal.type === 'edit' && <EditForm place={modal.place} onSuccess={() => done('Изменения сохранены')} />}
          {modal.type === 'note' && <NoteForm place={modal.place} onSuccess={() => done('Заметка сохранена')} />}
          {modal.type === 'visit' && (visitPlace ? <VisitForm place={visitPlace} close={close}
            onSuccess={() => done(visitPlace.visit ? 'Визит обновлён' : 'Визит отмечен')} />
            : error ? <p role="alert">Не удалось загрузить карточку.</p> : <p role="status">Загружаем карточку…</p>)}
          {modal.type === 'deleteVisit' && <DeleteVisitForm place={modal.place} close={close} onSuccess={() => done('Визит удалён')} />}
        </Dialog>
      )}
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
