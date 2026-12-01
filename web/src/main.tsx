import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { request, RequestError } from './api'
import type { Collection, Place, User } from './api'
import { AddForm, AuthForm, DeleteVisitForm, Dialog, EditForm, errorMessage, NoteForm, VisitForm } from './forms'
import { RecommendationView } from './recommendations'
import { ExternalLink, formatUserRating, placeName, PlacePhoto, PlacePrice, PlaceRating } from './place-content'
import { PlanChoice, PlanEntry, PlannerView } from './planner'
import { plansHref, plannerHref, readPlannerLocation } from './planner-model'
import type { PlannerContext, PlannerLocation } from './planner-model'
import { useLoad } from './use-load'
import { Icon } from './icons'
import type { IconName } from './icons'
import './styles.css'
import './recommendations.css'

const route = new URLSearchParams(window.location.search)
const placeID = route.get('place')
const catalogHref = '/?tab=catalog'
const catalogFields = ['q', 'category', 'maxPrice']
const section = route.get('tab') ?? (placeID || catalogFields.some((key) => route.has(key)) ? 'catalog' : 'home')
const inCollection = section === 'collection'
const inRecommendations = section === 'recommendations'
const onHome = section === 'home'

function withPhotosFirst(places: Place[]) {
  return [...places].sort((left, right) => Number(!!right.photo) - Number(!!left.photo))
}

function placeHref(place: Place) {
  const next = new URLSearchParams(window.location.search)
  next.delete('view')
  next.delete('plan')
  next.delete('edit')
  next.set('place', String(place.id))
  if (place.owned) next.set('owned', '1')
  else next.delete('owned')
  return '/?' + next.toString()
}

function listHref() {
  const next = new URLSearchParams(window.location.search)
  next.delete('place')
  next.delete('owned')
  if (section === 'catalog' && !next.has('tab')) next.set('tab', 'catalog')
  return '/?' + next.toString()
}

function Bookmark({ place, onClick, iconOnly = false }: { place: Place; onClick: () => void; iconOnly?: boolean }) {
  return (
    <button type="button" className={iconOnly ? 'secondary bookmark icon-button' : 'bookmark detail-bookmark'} aria-pressed={place.bookmarked} onClick={onClick}
      aria-label={(place.bookmarked ? 'Снять закладку: ' : 'Сохранить: ') + placeName(place)}>
      <Icon name="bookmark" filled={place.bookmarked} />
      {!iconOnly && (place.bookmarked ? 'Сохранено' : 'Хочу посетить')}
    </button>
  )
}

function PlaceCard({ place, bookmark, addToPlan, planScope, variant = 'catalog' }: {
  place: Place; bookmark: () => void; addToPlan: () => void; planScope: string; variant?: 'catalog' | 'compact' | 'discovery'
}) {
  const compact = variant === 'compact'
  const Heading = variant === 'catalog' ? 'h2' : 'h3'
  return (
    <li className={'place place-' + variant}>
      <div className="place-media">
        <a href={placeHref(place)} tabIndex={-1} aria-hidden="true"><PlacePhoto place={place} placeholder /></a>
        {!compact && <Bookmark iconOnly place={place} onClick={bookmark} />}
      </div>
      <div className="place-body">
        <Heading><a href={placeHref(place)}>{placeName(place)}</a></Heading>
        {(place.category || place.address) && <p className="place-meta">{[place.category, place.address].filter(Boolean).join(' · ')}</p>}
        <p><PlacePrice place={place} compact /></p>
        {compact && place.visit?.rating != null && <p className="rating-line public-rating"><Icon name="star" filled />
          <span>Личная оценка: {formatUserRating(place.visit.rating)}</span>
        </p>}
        {!compact && <PlaceRating place={place} />}
      </div>
      <div className="place-tools">
        {compact && <Bookmark iconOnly place={place} onClick={bookmark} />}
        <PlanEntry place={place} scope={planScope} onClick={addToPlan} />
      </div>
    </li>
  )
}

const collectionSections = [
  { key: 'want', icon: 'bookmark', title: 'Хочу посетить', matches: (place: Place) => place.bookmarked, empty: 'Сохраните место из каталога или по ссылке.' },
  { key: 'visited', icon: 'check', title: 'Посещённые', matches: (place: Place) => place.visit !== null, empty: 'Отметьте посещение в карточке места.' },
  { key: 'favorites', icon: 'heart', title: 'Любимые', matches: (place: Place) => place.favorite, empty: 'Поставьте сердечко в карточке любимого места.' },
] as const

function CollectionView({ collection, bookmark, addToPlan, openPlans }: {
  collection: Collection; bookmark: (place: Place) => void; addToPlan: (place: Place, search: string) => void; openPlans: () => void
}) {
  const selected = collectionSections.find(({ key }) => key === route.get('list'))
  const [search, setSearch] = useState('')
  return (
    <>
      <div className="collection-summary">
        <div>{selected ? <a className="back" href="/?tab=collection"><Icon name="back" /> Все списки</a>
          : <p>Всего мест: <strong>{collection.counts.total}</strong></p>}</div>
        <div className="actions">
          <label className="collection-search"><Icon name="search" /><span className="sr-only">{selected ? 'Поиск по списку' : 'Поиск по коллекции'}</span>
            <input type="search" placeholder={selected ? 'Поиск по списку' : 'Поиск по коллекции'} value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
          <a href={plansHref} className="button-link secondary" id="open-plans" onClick={(event) => {
            if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
            event.preventDefault(); openPlans()
          }}><Icon name="plan" /> Мои планы</a>
        </div>
      </div>
      <div className={selected ? undefined : 'collection-groups'}>
        {(selected ? [selected] : collectionSections).map(({ key, icon, title, matches, empty }) => {
          const places = collection.items.filter(matches)
          const visible = places.filter((place) => placeName(place).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
          return (
            <section className="collection-group" key={key} aria-labelledby={'collection-' + key}>
              <h2 id={'collection-' + key} className={key}><Icon name={icon} /> {title}
                <span className="count">{search ? visible.length : collection.counts[key]}</span>
              </h2>
              {visible.length ? <ul className={'places ' + (selected ? 'collection-full' : 'collection-preview')}>
                {(selected || search ? visible : visible.slice(0, 3)).map((place) => <PlaceCard key={place.id} place={place} variant="compact" bookmark={() => bookmark(place)}
                  planScope={key} addToPlan={() => addToPlan(place, search)} />)}
              </ul> : <p>{places.length ? 'По этому запросу ничего не найдено.' : empty}</p>}
              {!selected && places.length > 0 && <a className="collection-more" href={'/?tab=collection&list=' + key}>Смотреть все <Icon name="arrow" /><span className="sr-only"> — {title}</span></a>}
            </section>
          )
        })}
      </div>
      <section className="collection-callout">
        <div><h2>Пора куда-нибудь сходить</h2><p>Найди подходящее место в своей коллекции.</p></div>
        <a href="/?tab=recommendations&source=mine" className="button-link">Подобрать из сохранённых <Icon name="arrow" /></a>
      </section>
    </>
  )
}

function CatalogFilters() {
  const category = route.get('category') ?? ''
  const [search, setSearch] = useState(route.get('q') ?? '')
  const [price, setPrice] = useState(route.get('maxPrice') ?? '')
  const [filters, setFilters] = useState(route.has('maxPrice'))

  function categoryHref(next: string) {
    const params = new URLSearchParams({ tab: 'catalog' })
    if (search) params.set('q', search)
    if (price && /^\d+$/.test(price) && Number(price) <= 2147483647) params.set('maxPrice', price)
    if (next) params.set('category', next)
    return '/?' + params
  }

  return (
    <div className="catalog-controls">
      <form className="catalog-search" method="get" action="/">
        <input type="hidden" name="tab" value="catalog" />
        <input type="hidden" name="category" value={category} />
        <label className="search-control" htmlFor="catalog-query"><span>Название места</span>
          <span className="search-input"><Icon name="search" /><input name="q" id="catalog-query" type="search" autoFocus={window.location.hash === '#catalog-query'}
            value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Найти место" maxLength={200} /></span>
        </label>
        <button className="secondary catalog-filter-button" type="button" aria-expanded={filters} aria-controls="catalog-filter-fields"
          onClick={() => setFilters(!filters)}><Icon name="filter" /> Фильтры</button>
        <button className="catalog-find">Найти</button>
        <div className="catalog-filter-fields surface" id="catalog-filter-fields" hidden={!filters}>
          <label className="field">Цена до, ₽<input name="maxPrice" type="number" min={0} max={2147483647} value={price}
            onChange={(event) => setPrice(event.target.value)} onInvalid={() => setFilters(true)} /></label>
          <a href={catalogHref}>Сбросить</a>
        </div>
      </form>
      <div className="catalog-categories" aria-label="Категории">
        {['', 'Еда', 'Культура', 'Прогулки'].map((item) => <a className="filter-chip" key={item}
          href={categoryHref(item)} aria-current={category === item ? 'true' : undefined}>{item || 'Все'}</a>)}
      </div>
    </div>
  )
}

function SiteHeader({ active, add, ready }: { active: string; add: () => void; ready: boolean }) {
  const navItems: { key: string; href: string; title: string; icon: IconName }[] = [
    { key: 'home', href: '/', title: 'Главная', icon: 'home' },
    { key: 'catalog', href: catalogHref, title: 'Открыть', icon: 'compass' },
    { key: 'collection', href: '/?tab=collection', title: 'Мои места', icon: 'bookmark' },
    { key: 'profile', href: '/?tab=profile', title: 'Профиль', icon: 'user' },
  ]
  return <header className="site-header">
    <div className="container header-inner">
      <a className="brand" href="/">свой город<span>.</span></a>
      <nav className="site-nav" aria-label="Разделы">
        {navItems.map(({ key, href, title, icon }) => <Fragment key={key}>
          {key === 'collection' && <button className="add add-mobile" type="button" disabled={!ready} onClick={add}
            aria-label="Добавить место"><Icon name="plus" /></button>}
          <a className={'nav-' + key} href={href} aria-current={active === key ? 'page' : undefined}>
            <Icon name={icon} filled={active === key && (icon === 'home' || icon === 'bookmark')} /><span>{title}</span>
          </a>
        </Fragment>)}
        <button className="add add-desktop" type="button" disabled={!ready} onClick={add}
          aria-label="Добавить место"><Icon name="plus" /><span>Добавить</span></button>
      </nav>
      <a className="header-search icon-button" href={catalogHref + '#catalog-query'} aria-label="Найти место"
        onClick={() => document.getElementById('catalog-query')?.focus()}><Icon name="search" /></a>
    </div>
  </header>
}

function ProfileView({ user, counts, signIn, logout, pending }: {
  user: User | null; counts?: Collection['counts']; signIn: () => void; logout: () => void; pending: boolean
}) {
  if (!user) return <section className="surface account account-guest">
    <span className="profile-avatar"><Icon name="user" /></span>
    <h2>Твои места в одном профиле</h2>
    <p>Войдите, чтобы сохранять места, отмечать визиты и составлять планы.</p>
    <button type="button" onClick={signIn}>Войти</button>
  </section>

  return <div className="profile-grid">
    <section className="surface profile-overview" aria-label="Ваш профиль">
      <div className="profile-identity">
        <span className="profile-avatar" aria-hidden="true">{Array.from(user.username)[0]?.toUpperCase()}</span>
        <div><h2>{user.username}</h2><p>{user.email}</p></div>
      </div>
      <div className="profile-counts">
        {collectionSections.map(({ key, title, icon }) => <a href={'/?tab=collection&list=' + key} key={key}>
          <Icon name={icon} /><span>{title}</span>{counts && <strong>{counts[key]}</strong>}
        </a>)}
      </div>
    </section>
    <div className="profile-options">
      <section className="surface"><h2>Подбор мест</h2>
        <a className="profile-row" href="/?tab=recommendations"><Icon name="filter" /> Параметры и интересы <Icon name="chevron" /></a>
      </section>
      <section className="surface"><h2>Аккаунт</h2>
        <div className="profile-row"><Icon name="user" /> <span>{user.email}</span></div>
        <button className="profile-logout" type="button" disabled={pending} onClick={logout}>Выйти из аккаунта</button>
      </section>
    </div>
  </div>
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
  const discoveryRail = useRef<HTMLUListElement>(null)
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
  const personalResult = useLoad<Collection>(user && (onHome || section === 'profile') ? '/me/collection' : null, revision)

  const refresh = useCallback(() => setRevision((previous) => previous + 1), [])

  useEffect(() => {
    function refreshRestoredPage(event: PageTransitionEvent) {
      // Browser Back can restore a collection snapshot from before a visit was saved.
      if (event.persisted) refresh()
    }
    window.addEventListener('pageshow', refreshRestoredPage)
    return () => window.removeEventListener('pageshow', refreshRestoredPage)
  }, [refresh])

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
  const discoveryItems = onHome ? withPhotosFirst((items ?? []).filter((item) => !item.bookmarked && !item.visit)).slice(0, 8) : []
  const catalogItems = section === 'catalog' && items && (filterParams.size === 0 ? withPhotosFirst(items) : items)
  const collection = list?.counts ? { items: list.items, counts: list.counts } : null
  const personal = personalResult && 'data' in personalResult ? personalResult.data : null
  const visitPlace = modal?.type === 'visit' && place?.id === modal.place.id ? place : null
  const error = result && 'error' in result ? result.error : null
  const title = section === 'profile' ? 'Профиль' : inCollection
    ? collectionSections.find(({ key }) => key === route.get('list'))?.title ?? 'Мои места' : 'Открыть город'
  const isRecommendationPage = (onHome || inRecommendations) && !placeID

  function scrollDiscovery(direction: number) {
    const rail = discoveryRail.current
    if (rail) rail.scrollBy({ left: direction * rail.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }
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
      <SiteHeader active={plannerLocation ? 'collection' : inRecommendations ? 'home' : section}
        ready={loaded} add={() => act({ kind: 'add' })} />
      <main hidden={!!plannerLocation} className={'container' + (isRecommendationPage ? ' recommendations-page' : '')}>
        {placeID && <a className="back" href={listHref()}><Icon name="back" /> Назад к местам</a>}
        {!isRecommendationPage && !place && <h1 id="page-title" tabIndex={-1}>{placeID ? 'Карточка места' : title}</h1>}
        {message && <p className="notice" role="status">{message}{message === 'Место добавлено' && <> · <a href="/?tab=collection">В коллекцию</a></>}</p>}
        {section === 'catalog' && !placeID && <CatalogFilters />}
        {isRecommendationPage ? (
          <RecommendationView userId={user?.id ?? null} sessionReady={loaded} revision={revision}
            renderBookmark={(item) => <Bookmark iconOnly place={item} onClick={() => act({ kind: 'bookmark', place: item })} />}
            renderPlanAction={(item, query) => <PlanEntry place={item} scope="results" onClick={() => act({ kind: 'plan', place: item,
              context: { source: 'results', recommendationQuery: query } })} />}
            onEdit={(item) => changePlace('edit', item)} onSignIn={() => act({ kind: 'account' })}
            placeHref={placeHref} home={onHome} discovery={onHome && <>
              <section className="home-discovery">
                <div className="section-heading"><h2>Открой новое</h2><div className="actions">
                  {discoveryItems.length > 4 && <div className="discovery-arrows">
                    <button className="secondary icon-button" type="button" aria-label="Предыдущие места" onClick={() => scrollDiscovery(-1)}><Icon name="back" /></button>
                    <button className="secondary icon-button" type="button" aria-label="Следующие места" onClick={() => scrollDiscovery(1)}><Icon name="arrow" /></button>
                  </div>}
                  <a href={catalogHref}>Все места <Icon name="arrow" /></a>
                </div></div>
                {!result ? <p role="status">Загружаем места…</p> : error ? <div className="error" role="alert">
                  <p>Не удалось загрузить места.</p><button className="secondary" type="button" onClick={refresh}>Повторить</button>
                </div> : discoveryItems.length > 0 ? <ul className="places discovery-rail" ref={discoveryRail}>
                  {discoveryItems.map((item) => <PlaceCard key={item.id} place={item} variant="discovery"
                      bookmark={() => act({ kind: 'bookmark', place: item })} planScope="home"
                      addToPlan={() => act({ kind: 'plan', place: item, context: { source: 'catalog', catalogQuery: '' } })} />)}
                </ul> : <p>Новые места появятся здесь. <a href={catalogHref}>Открыть каталог</a></p>}
              </section>
              <section className="home-collection">
                <div className="section-heading"><h2>Из твоей коллекции</h2>{user && <a href="/?tab=collection">Мои места <Icon name="arrow" /></a>}</div>
                {user ? <>
                  <div className="home-collection-grid">
                    {personal?.items.filter((item) => item.bookmarked).slice(0, 2).map((item) => <ul className="places" key={item.id}>
                      <PlaceCard place={item} variant="compact" bookmark={() => act({ kind: 'bookmark', place: item })} planScope="home-saved"
                        addToPlan={() => act({ kind: 'plan', place: item, context: { source: 'collection', collectionSearch: '' } })} />
                    </ul>)}
                    <a className="home-saved-cta" href="/?tab=recommendations&source=mine"><Icon name="bookmark" /> Подобрать из сохранённых <Icon name="arrow" /></a>
                  </div>
                  {personal && !personal.counts.want && <p className="muted">Сохраните первое место из каталога.</p>}
                  {personalResult && 'error' in personalResult && <p role="alert">Не удалось загрузить коллекцию. <button className="secondary" type="button" onClick={refresh}>Повторить</button></p>}
                </> : <div className="home-saved-cta">
                  <Icon name="bookmark" /><span>Войди, чтобы собрать коллекцию любимых мест.</span>
                  <button type="button" onClick={() => act({ kind: 'account' })}>Войти</button>
                </div>}
              </section>
            </>} />
        ) : section === 'profile' || collectionLocked ? (
          !loaded ? <p role="status">Проверяем вход…</p> : profileError
            ? <section className="error" role="alert"><p>Не удалось проверить вход.</p><button type="button" onClick={retrySession}>Повторить</button></section>
            : collectionLocked ? <section className="surface account account-guest"><span className="profile-avatar"><Icon name="bookmark" /></span>
              <h2>Твоя коллекция города</h2><p>Войдите, чтобы увидеть свои места.</p>
              <button type="button" onClick={() => act({ kind: 'account' })}>Войти</button>
            </section> : <ProfileView user={user} counts={personal?.counts} signIn={() => act({ kind: 'account' })}
              pending={pending} logout={() => void logout()} />
        ) : !result ? <div className="page-loading" role="status"><p>Загружаем места…</p><span /><span /><span /></div> : error ? (
          <section className="error" role="alert">
            <p>{error instanceof RequestError && error.status === 404 ? 'Место недоступно.' : 'Не удалось загрузить данные.'}</p>
            <button type="button" onClick={refresh}>Повторить</button>
          </section>
        ) : place ? (
          <article className="detail">
            <div className="detail-heading">
              <div><h1 id="page-title" tabIndex={-1}>{placeName(place)}</h1>
                {(place.category || place.address) && <p className="muted">{[place.category, place.address].filter(Boolean).join(' · ')}</p>}
              </div>
              <PlaceRating place={place} showEmpty />
            </div>
            {place.photo && <div className="detail-media"><PlacePhoto place={place} detailed /></div>}
            <div className="detail-actions">
              <dl className="detail-metrics surface">
                <div><dt><Icon name="wallet" /> Стоимость</dt><dd><PlacePrice place={place} /></dd></div>
                {(place.minMinutes !== null || place.recommendedMinutes !== null) && <div>
                  <dt><Icon name="clock" /> Время посещения</dt><dd>{place.recommendedMinutes ?? place.minMinutes} мин</dd>
                </div>}
              </dl>
              {!modal && feedback && <p className="error" role="alert">{feedback}</p>}
              <div className="surface detail-action-panel">
              <Bookmark place={place} onClick={() => act({ kind: 'bookmark', place })} />
                <div className="detail-secondary-actions">
                  {place.visit
                    ? <button className="secondary" type="button" onClick={() => changePlace('visit', place)}><Icon name="check" /> Изменить визит</button>
                    : <button className="secondary" type="button" disabled={!loaded} onClick={() => act({ kind: 'visit', place })}><Icon name="check" /> Уже посетил</button>}
                  {user && <button className="secondary favorite icon-button" type="button" aria-label="Любимое место" aria-pressed={place.favorite}
                    disabled={pending} onClick={() => void saveFavorite(place)}><Icon name="heart" filled={place.favorite} /></button>}
                </div>
                <div className="detail-extra-actions">
                  <PlanEntry place={place} scope="detail" onClick={() => act({ kind: 'plan', place, context: {
                    source: inRecommendations ? 'results' : inCollection ? 'collection' : 'catalog', catalogQuery: filterParams.toString(),
                    recommendationQuery: inRecommendations ? window.location.search.slice(1) : undefined,
                  } })} />
                  {user && <button className="secondary" type="button" onClick={() => changePlace('note', place)}>{place.note ? 'Изменить заметку' : 'Добавить заметку'}</button>}
                  {place.owned && <button type="button" onClick={() => changePlace('edit', place)}>Дополнить информацию</button>}
                </div>
              </div>
              {(place.latitude !== null && place.longitude !== null || place.address) && <section className="surface detail-location">
                <h2>Расположение</h2>
                {place.address && <p><Icon name="pin" /> {place.address}</p>}
                <ExternalLink className="map-link" href={'https://www.openstreetmap.org/' + (place.latitude !== null && place.longitude !== null
                  ? '?mlat=' + place.latitude + '&mlon=' + place.longitude + '#map=17/' + place.latitude + '/' + place.longitude
                  : 'search?query=' + encodeURIComponent(place.address))}><Icon name="external" /> Открыть на карте</ExternalLink>
              </section>}
            </div>
            <div className="detail-about">
              {place.description && <section><h2>О месте</h2><p className="preserve">{place.description}</p></section>}
              {user && place.visit && <section className="visit-summary" aria-label="Ваш визит">
                <p><strong>Посещено</strong> · {place.visit.rating === null ? 'Без личной оценки' : 'Личная оценка: ' + formatUserRating(place.visit.rating)}</p>
                {place.visit.note && <p className="preserve"><strong>Заметка визита</strong><br />{place.visit.note}</p>}
                <button className="secondary danger" type="button" onClick={() => changePlace('deleteVisit', place)}>Удалить визит</button>
              </section>}
              {user && place.note && <section><h2>Личная заметка</h2><p className="preserve">{place.note}</p></section>}
              {(place.url || place.sourceUrl) && <div className="actions sources">
                {place.url && <ExternalLink href={place.url}>Исходная ссылка</ExternalLink>}
                {place.sourceUrl && <ExternalLink href={place.sourceUrl}>
                  {place.sourceUrl.startsWith('https://www.openstreetmap.org/') ? '© Участники OpenStreetMap' : 'Источник данных'}
                </ExternalLink>}
              </div>}
            </div>
          </article>
        ) : collection ? <CollectionView collection={collection} bookmark={(item) => act({ kind: 'bookmark', place: item })}
          addToPlan={(item, search) => act({ kind: 'plan', place: item, context: { source: 'collection', collectionSearch: search } })}
          openPlans={() => { invokingElement.current = document.getElementById('open-plans'); invokingPlanEntry.current = undefined; navigatePlanner({ id: null, edit: false }) }} />
          : catalogItems && (
          <section aria-label="Каталог">
            {catalogItems.length === 0 ? <div className="surface empty-state"><Icon name="search" /><p>По этим параметрам ничего не найдено.</p>
              <a href={catalogHref}>Сбросить фильтры</a></div> : (
              <ul className="places catalog-grid">
                {catalogItems.map((item) => <PlaceCard key={item.id} place={item} bookmark={() => act({ kind: 'bookmark', place: item })} planScope="catalog"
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
          {modal.type === 'choose' && <div className="add-options">
            <button type="button" className="secondary" onClick={() => setModal({ type: 'link' })}><Icon name="link" /><span><strong>По ссылке</strong><small>Соцсети и сайты</small></span><Icon name="chevron" /></button>
            <a className="button-link secondary" href={catalogHref}><Icon name="search" /><span><strong>Из каталога</strong><small>Найти существующее место</small></span><Icon name="chevron" /></a>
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
