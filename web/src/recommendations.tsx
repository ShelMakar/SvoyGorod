import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { request, RequestError } from './api'
import type { Place } from './api'
import { Dialog } from './forms'
import { ExternalLink, placeName, PlacePhoto, PlacePrice, PlaceRating } from './place-content'
import { Icon } from './icons'
import type { IconName } from './icons'

type Source = 'all' | 'mine' | 'new'
export type Settings = {
  source: Source
  budget: number | null
  minutes: number | null
  radiusM: number | null
  interests: string[]
}
type Setting = 'budget' | 'minutes' | 'radiusM' | 'interests'
type Reason = { code: string; amount?: number; tags?: string[] }
export type Result = { place: Place; distanceM: number | null; reasons: Reason[]; missing: string[] }
export type Recommendation = { confirmed: Result[]; incomplete: Result[]; bestId: number | null; candidateCount: number }
type Location = { latitude: number; longitude: number }
type Origin = 'voykovskaya' | 'device'
type ResultGroup = 'confirmed' | 'incomplete'
const pageSize = 6
const pageParam: Record<ResultGroup, string> = { confirmed: 'page', incomplete: 'incompletePage' }
const distanceFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })

function distanceLabel(meters: number) {
  return meters >= 1000 ? distanceFormat.format(meters / 1000) + ' км' : Math.round(meters) + ' м'
}

function ResultPager({ count, page, onPage }: { count: number; page: number; onPage: (page: number) => void }) {
  const pages = Math.ceil(count / pageSize)
  if (pages < 2) return null
  return <div className="recommendation-pager">
    <span role="status">{(page - 1) * pageSize + 1}–{Math.min(page * pageSize, count)} из {count}</span>
    <button type="button" className="secondary" aria-label="Предыдущая страница" disabled={page === 1}
      onClick={() => onPage(page - 1)}>←</button>
    <button type="button" className="secondary" aria-label="Следующая страница" disabled={page === pages}
      onClick={() => onPage(page + 1)}>→</button>
  </div>
}

const defaults: Settings = { source: 'all', budget: null, minutes: null, radiusM: null, interests: [] }
const sourceLabels: Record<Source, string> = { all: 'Везде', mine: 'Мои места', new: 'Новые места' }
const titles: Record<Setting, string> = { budget: 'Бюджет', minutes: 'Время', radiusM: 'Расстояние', interests: 'Интересы' }
const settingIcons: Record<Setting, IconName> = { budget: 'wallet', minutes: 'clock', radiusM: 'pin', interests: 'coffee' }
const limits = {
  budget: { min: 0, max: 2147483647, label: 'Бюджет, ₽', presets: [0, 500, 1000, 1500, 3000] },
  minutes: { min: 1, max: 720, label: 'Доступное время, мин', presets: [30, 60, 120, 240] },
  radiusM: { min: 1, max: 50000, label: 'Радиус, м', presets: [500, 1000, 2000, 5000, 10000, 50000] },
}

function readFromURL(params: URLSearchParams): Settings {
  const number = (field: Exclude<Setting, 'interests'>) => {
    const raw = params.get(field)
    const n = raw === null ? NaN : Number(raw)
    return Number.isInteger(n) && n >= limits[field].min && n <= limits[field].max ? n : null
  }
  const source = params.get('source')
  return {
    source: source === 'mine' || source === 'new' ? source : 'all',
    budget: number('budget'), minutes: number('minutes'), radiusM: number('radiusM'),
    interests: params.getAll('interest').filter((name) => name.trim().length > 0 && name.length <= 80).slice(0, 20),
  }
}

export function toQuery(settings: Settings) {
  const query = new URLSearchParams({ source: settings.source })
  for (const field of ['budget', 'minutes', 'radiusM'] as const) {
    if (settings[field] !== null) query.set(field, String(settings[field]))
  }
  for (const name of settings.interests) query.append('interest', name)
  return query
}

function savedSettings(key: string): Settings {
  try {
    const saved = localStorage.getItem(key)
    if (saved) return readFromURL(new URLSearchParams(saved))
  } catch { /* Storage can be disabled in the browser. */ }
  return defaults
}

function valueLabel(field: Setting, p: Settings) {
  switch (field) {
    case 'budget': return p.budget === 0 ? 'Бесплатно' : p.budget === null ? 'Неважно' : `до ${p.budget} ₽`
    case 'minutes': return p.minutes === null ? 'Неважно' : `до ${p.minutes} мин`
    case 'radiusM': return p.radiusM === null ? 'Неважно' : p.radiusM >= 1000 ? `до ${p.radiusM / 1000} км` : `до ${p.radiusM} м`
    case 'interests': return p.interests.length ? p.interests.join(', ') : 'Любые'
  }
}

export function reasonText(reason: Reason): string {
  switch (reason.code) {
    case 'free': return 'Бесплатно'
    case 'budget_within': return 'В пределах бюджета'
    case 'budget_over': return `На ${reason.amount} ₽ дороже бюджета`
    case 'short_visit': return `Можно посетить за доступное время, рекомендуется ${reason.amount} мин`
    case 'time_within': return 'Подходит по времени'
    case 'distance_within': return 'В пределах радиуса'
    case 'interests_match': return 'По интересам: ' + (reason.tags ?? []).join(', ')
    case 'in_collection': return 'Из ваших мест'
    default: return ''
  }
}

const missingTitles: Record<string, string> = {
  price: 'Стоимость не указана',
  duration: 'Минимальная длительность не указана',
  distance: 'Координаты не указаны',
  interests: 'Интересы места не указаны',
}

function SettingsDialog({ field, settings, interests, signedIn, close, apply }: {
  field: Setting | 'all'; settings: Settings; interests: string[]; signedIn: boolean
  close: () => void; apply: (next: Settings) => void
}) {
  const [draft, setDraft] = useState(settings)
  const fields = field === 'all' ? (Object.keys(titles) as Setting[]) : [field]
  return (
    <Dialog title={field === 'all' ? 'Настройка подбора' : titles[field]} close={close}
      className={field === 'all' ? 'settings-dialog settings-full' : 'settings-dialog'}>
      <form className="settings-layout" onSubmit={(event) => { event.preventDefault(); apply(draft) }}>
        <div className="settings-fields">
        {fields.map((name) => name === 'interests' ? (
          <fieldset key={name}>
            <legend>Интересы</legend>
            {[...new Set([...interests, ...draft.interests])].map((interest) => (
              <label className="check" key={interest}>
                <input type="checkbox" checked={draft.interests.includes(interest)}
                  disabled={draft.interests.length === 20 && !draft.interests.includes(interest)}
                  onChange={(event) => setDraft({
                    ...draft, interests: event.target.checked ? [...draft.interests, interest] : draft.interests.filter((value) => value !== interest),
                  })} />
                {interest}
              </label>
            ))}
            <button className="secondary" type="button" onClick={() => setDraft({ ...draft, interests: [] })}>Любые интересы</button>
          </fieldset>
        ) : (
          <fieldset key={name}>
            <legend>{titles[name]}</legend>
            {name === 'radiusM' && <p className="muted">Радиус до 50 км по прямой от выбранной точки отсчёта.</p>}
            <div className="actions preset-list">
              {limits[name].presets.map((preset) => (
                <button key={preset} type="button" className="secondary" aria-pressed={draft[name] === preset}
                  onClick={() => setDraft({ ...draft, [name]: preset })}>
                  {valueLabel(name, { ...draft, [name]: preset })}
                </button>
              ))}
              <button type="button" className="secondary" aria-pressed={draft[name] === null}
                onClick={() => setDraft({ ...draft, [name]: null })}>Неважно</button>
            </div>
            <label className="field">{limits[name].label}
              <input type="number" step={1} min={limits[name].min} max={limits[name].max} value={draft[name] ?? ''}
                onChange={(event) => setDraft({ ...draft, [name]: event.target.value === '' ? null : Number(event.target.value) })} />
            </label>
          </fieldset>
        ))}
        {field === 'all' && <label className="field">Источник в настройках
          <select value={draft.source} onChange={(event) => setDraft({ ...draft, source: event.target.value as Source })}>
            {Object.entries(sourceLabels).map(([key, label]) => <option key={key} value={key} disabled={key === 'mine' && !signedIn}>{label}</option>)}
          </select>
        </label>}
        </div>
        <aside className={field === 'all' ? 'settings-aside surface' : 'settings-aside'}>
          {field === 'all' && <><h3>Текущий подбор</h3><dl>
            {fields.map((name) => <div key={name}>
              <dt><Icon name={settingIcons[name]} /> {titles[name]}</dt><dd>{valueLabel(name, draft)}</dd>
            </div>)}
            <div><dt>Источник</dt><dd>{sourceLabels[draft.source]}</dd></div>
          </dl></>}
          <div className="settings-buttons">
          <button>Применить</button>
          <button type="button" className="secondary" onClick={close}>Отмена</button>
          {field === 'all' && <button type="button" className="secondary" onClick={() => setDraft(defaults)}>Сбросить</button>}
          </div>
        </aside>
      </form>
    </Dialog>
  )
}

type ViewProps = {
  userId: number | null
  sessionReady: boolean
  revision: number
  renderBookmark: (place: Place) => ReactNode
  placeHref: (place: Place) => string
  onEdit: (place: Place) => void
  renderPlanAction: (place: Place, query: string) => ReactNode
  onSignIn: () => void
  home?: boolean
  discovery?: ReactNode
}

export function RecommendationView({ userId, sessionReady, revision, renderBookmark, renderPlanAction, placeHref, onEdit, onSignIn, home, discovery }: ViewProps) {
  const [initialRoute] = useState(() => new URLSearchParams(window.location.search))
  const [settings, setSettings] = useState<Settings>(() => readFromURL(initialRoute))
  const [initialized, setInitialized] = useState(false)
  const [run, setRun] = useState(initialRoute.get('run') === '1')
  const [showSettings, setShowSettings] = useState<Setting | 'all' | null>(null)
  const [interests, setInterests] = useState<string[]>([])
  const [attempt, setAttempt] = useState(0)
  const [feedback, setFeedback] = useState('')
  const [origin, setOrigin] = useState<Origin>('voykovskaya')
  const [location, setLocation] = useState<Location | null>(null)
  const [locating, setLocating] = useState(false)
  const [locationError, setLocationError] = useState('')
  const [response, setResponse] = useState<{ key: string; value?: Recommendation; error?: unknown } | null>(null)
  const [pages, setPages] = useState({ key: '', confirmed: 1, incomplete: 1 })
  const [expandedAlternatives, setExpandedAlternatives] = useState<string | null>(null)
  const [openIncomplete, setOpenIncomplete] = useState<{ query: string; open: boolean } | null>(null)
  const preferenceKey = 'svoy-gorod:recommendations:' + (userId ?? 'guest')
  const preferenceWrites = useRef(Promise.resolve())
  const settingsTrigger = useRef<HTMLElement | null>(null)
  const confirmedHeading = useRef<HTMLHeadingElement>(null)
  const incompleteHeading = useRef<HTMLElement>(null)
  const requestParams = toQuery(settings)
  requestParams.set('origin', origin)
  if (origin === 'device' && location) {
    requestParams.set('latitude', String(location.latitude))
    requestParams.set('longitude', String(location.longitude))
  }
  const query = requestParams.toString()
  const paginationKey = JSON.stringify([query, attempt])
  const responseKey = [userId, revision, query, attempt].join(':')
  const locked = settings.source === 'mine' && userId === null
  const needsLocation = origin === 'device' && settings.radiusM !== null && location === null

  useEffect(() => {
    if (!sessionReady || initialized) return
    const controller = new AbortController()
    const restore = async () => {
      let saved = savedSettings(preferenceKey)
      if (initialRoute.get('run') === '1') saved = readFromURL(initialRoute)
      else if (userId !== null) {
        try {
          const server = await request<Settings | null>('/me/recommendation-preferences', { signal: controller.signal })
          if (server) saved = server
        } catch { /* The locally retained settings are still available. */ }
      }
      if (controller.signal.aborted) return
      if (initialRoute.get('run') !== '1' && initialRoute.has('source')) saved = { ...saved, source: readFromURL(initialRoute).source }
      setSettings(saved)
      setInitialized(true)
    }
    void restore()
    return () => controller.abort()
  }, [initialized, initialRoute, preferenceKey, sessionReady, userId])

  useEffect(() => {
    if (!sessionReady) return
    const controller = new AbortController()
    request<{ interests: string[] }>('/recommendation-interests', { signal: controller.signal }).then(
      (data) => { if (!controller.signal.aborted) setInterests(data.interests) },
      () => { if (!controller.signal.aborted) setInterests([]) },
    )
    return () => controller.abort()
  }, [sessionReady, userId, revision])

  useEffect(() => {
    if (!initialized || !run || locked || needsLocation) return
    const controller = new AbortController()
    request<Recommendation>('/recommendations?' + query, { signal: controller.signal }).then(
      (value) => { if (!controller.signal.aborted) setResponse({ key: responseKey, value }) },
      (error: unknown) => { if (!controller.signal.aborted) setResponse({ key: responseKey, error }) },
    )
    return () => controller.abort()
  }, [initialized, locked, needsLocation, query, responseKey, run])

  function locate() {
    if (!navigator.geolocation) {
      setLocationError('Геопозиция недоступна в этом браузере или на этом адресе.')
      return
    }
    setLocating(true)
    setLocationError('')
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocation({ latitude: coords.latitude, longitude: coords.longitude })
        setLocating(false)
      },
      (error) => {
        setLocationError(error.code === error.PERMISSION_DENIED
          ? 'Доступ к геопозиции закрыт. Разрешите его в настройках сайта или уберите ограничение расстояния.'
          : 'Не удалось определить геопозицию. Попробуйте ещё раз.')
        setLocating(false)
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    )
  }

  function openSettings(field: Setting | 'all') {
    settingsTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setShowSettings(field)
  }

  function closeSettings() {
    setShowSettings(null)
    requestAnimationFrame(() => settingsTrigger.current?.focus())
  }

  function changeOrigin(next: Origin) {
    setOrigin(next)
    setAttempt((n) => n + 1)
    const params = new URLSearchParams(window.location.search)
    params.delete(pageParam.confirmed)
    params.delete(pageParam.incomplete)
    history.replaceState(null, '', '/?' + params.toString())
  }

  function apply(next: Settings, start: boolean) {
    setSettings(next)
    setRun(start)
    setAttempt((n) => n + 1)
    setFeedback('')
    const params = toQuery(next)
    try { localStorage.setItem(preferenceKey, params.toString()) } catch { /* Optional browser storage. */ }
    if (userId !== null) {
      preferenceWrites.current = preferenceWrites.current.then(async () => {
        try {
          await request('/me/recommendation-preferences', { method: 'PUT', body: next })
          setFeedback('')
        } catch { setFeedback('Не удалось сохранить параметры в аккаунте. Вы можете продолжить подбор.') }
      })
    }
    params.set('tab', home && !start ? 'home' : 'recommendations')
    if (start) params.set('run', '1')
    history.replaceState(null, '', '/?' + params.toString())
  }

  const current = response?.key === responseKey ? response : null
  const results = current?.value
  const best = results?.confirmed.find((item) => item.place.id === results.bestId)
  const alternatives = results?.confirmed.filter((item) => item.place.id !== best?.place.id) ?? []

  function groupPage(group: ResultGroup, count: number) {
    const restored = origin === 'voykovskaya' && attempt === 0 ? Number(initialRoute.get(pageParam[group])) : 1
    const page = pages.key === paginationKey ? pages[group] : restored
    return Number.isSafeInteger(page) && page > 0 ? Math.min(page, Math.max(1, Math.ceil(count / pageSize))) : 1
  }

  function changePage(group: ResultGroup, nextPage: number) {
    setPages({
      key: paginationKey,
      confirmed: confirmedPage,
      incomplete: incompletePage,
      [group]: nextPage,
    })
    if (origin === 'voykovskaya') {
      const params = new URLSearchParams(window.location.search)
      if (nextPage === 1) params.delete(pageParam[group])
      else params.set(pageParam[group], String(nextPage))
      history.replaceState(null, '', '/?' + params.toString())
    }
    requestAnimationFrame(() => (group === 'confirmed' ? confirmedHeading.current : incompleteHeading.current)?.focus())
  }

  const confirmedPage = groupPage('confirmed', alternatives.length)
  const incompletePage = groupPage('incomplete', results?.incomplete.length ?? 0)
  const showAllAlternatives = expandedAlternatives === paginationKey

  function resultCard(item: Result, featured = false) {
    const className = 'recommendation-card' + (featured ? ' surface recommendation-featured' : '')
    return (
      <article className={className} key={item.place.id}>
        <a className="recommendation-photo" href={placeHref(item.place)} tabIndex={-1} aria-hidden="true">
          <PlacePhoto place={item.place} placeholder />
        </a>
        <div className="recommendation-card-body">
          <div className="recommendation-card-heading">
            <h3><a href={placeHref(item.place)}>{placeName(item.place)}</a></h3>{renderBookmark(item.place)}
          </div>
          {(item.place.category || item.place.visit || item.place.bookmarked) && <p className="recommendation-category">
            {[item.place.category, item.place.visit ? 'Посещено' : item.place.bookmarked ? 'Из твоих мест' : ''].filter(Boolean).join(' · ')}
          </p>}
          {featured && item.place.description && <p className="recommendation-description">{item.place.description}</p>}
          <div className="recommendation-meta">
            {item.distanceM !== null && <span><Icon name="pin" /> {distanceLabel(item.distanceM)} по прямой</span>}
            <span><Icon name="wallet" /> <PlacePrice place={item.place} compact /></span>
            {(item.place.recommendedMinutes ?? item.place.minMinutes) !== null && <span><Icon name="clock" /> {item.place.recommendedMinutes ?? item.place.minMinutes} мин</span>}
          </div>
          <PlaceRating place={item.place} />
          {!!item.reasons.length && <div className="reason-panel">
            {featured && <strong>Почему подходит</strong>}
            <ul className="reasons">{item.reasons.map((reason) => <li key={reason.code} className={reason.code === 'budget_over' ? 'reason-warning' : undefined}>
              <Icon name="check" /> {reasonText(reason)}
              {item.place.demoPriceRub != null && ['free', 'budget_within', 'budget_over'].includes(reason.code) && ' (демо-цена)'}
            </li>)}</ul>
          </div>}
          {!!item.missing.length && <ul className="missing">{item.missing.map((key) => <li key={key}>{missingTitles[key] ?? key}</li>)}</ul>}
          <div className="actions recommendation-card-actions">
            {renderPlanAction(item.place, query)}
            {item.place.owned && !!item.missing.length && <button type="button" onClick={() => onEdit(item.place)}>Дополнить информацию</button>}
          </div>
          {featured && <a href={placeHref(item.place)} className="button-link recommendation-detail">Подробнее о месте <Icon name="arrow" /></a>}
        </div>
      </article>
    )
  }

  const showHero = !run
  if (!initialized) return <><h1 id="page-title" tabIndex={-1}>Куда сходить сегодня?</h1><p role="status">Загружаем настройки…</p></>
  return (
    <>
      {!showHero && <header className="results-heading">
        <h1 id="page-title" tabIndex={-1}>Результаты рекомендаций</h1>
        {results && <p>Подходящие места: <strong>{results.confirmed.length}</strong></p>}
      </header>}
      <section className={showHero ? 'surface recommendation-controls home-hero' : 'recommendation-controls result-controls'} aria-label="Параметры подбора">
        <div className="recommendation-origin">
          <label><Icon name="pin" /><span className="sr-only">Точка отсчёта</span>
            <select value={origin} onChange={(event) => changeOrigin(event.target.value as Origin)}>
              <option value="voykovskaya">Москва, Войковская · выход № 4</option>
              <option value="device">Моя геопозиция</option>
            </select>
          </label>
          {origin === 'device' && <button type="button" className="secondary" disabled={locating} onClick={locate}>
            {locating ? 'Определяем геопозицию…' : location ? 'Обновить геопозицию' : 'Определить геопозицию'}
          </button>}
        </div>
        {showHero && <div className="hero-heading">
          <h1 id="page-title" tabIndex={-1}>Куда сходить сегодня?</h1>
          <p>Подберём места под время, бюджет и интересы.</p>
        </div>}
        <div className="actions recommendation-chips">
          {(Object.keys(titles) as Setting[]).map((field) => (
            <button type="button" key={field} className="secondary" onClick={() => openSettings(field)}>
              <Icon name={settingIcons[field]} /><span><span className="chip-label">{titles[field]}</span><strong>{valueLabel(field, settings)}</strong></span>
            </button>
          ))}
          <button className="text-button" type="button" onClick={() => openSettings('all')}><Icon name="filter" /> {showHero ? 'Все параметры' : 'Изменить параметры'}</button>
        </div>
        <div className="recommendation-actions">
          {(!showHero || !home || settings.source !== 'all') && <div className="source-switch" role="group" aria-label="Источник мест">
            {(Object.entries(sourceLabels) as [Source, string][]).map(([key, label]) => <button type="button" key={key}
              disabled={key === 'mine' && userId === null} aria-pressed={settings.source === key}
              onClick={() => apply({ ...settings, source: key }, true)}>{label}</button>)}
          </div>}
          {showHero && <button type="button" className="hero-submit" onClick={() => apply(settings, true)}>Подобрать места <Icon name="arrow" /></button>}
        </div>
        {showHero && <small className="hero-credit"><ExternalLink href="https://commons.wikimedia.org/wiki/File:Moscow._VDNKh_DSC_3753_2350.jpg">Фото Alexxx1979</ExternalLink>
          {' · '}<ExternalLink href="https://creativecommons.org/licenses/by-sa/4.0">CC BY-SA 4.0</ExternalLink>
        </small>}
        {origin === 'device' && locationError && <p role="status">{locationError}</p>}
        {feedback && <p role="status">{feedback}</p>}
      </section>
      {locked ? <section className="surface">
        <p>Войдите, чтобы подобрать из своих мест.</p>
        <button type="button" onClick={onSignIn}>Войти</button>
      </section> : run && (needsLocation ? (
        <p role="status">Определите геопозицию или выберите Войковскую, чтобы применить радиус.</p>
      ) : !current ? (
        <p role="status">Подбираем места…</p>
      ) : current.error ? (
        <section className="error" role="alert">
          <p>{current.error instanceof RequestError && current.error.status === 401 ? 'Войдите, чтобы продолжить.' : 'Не удалось загрузить подборку.'}</p>
          <button type="button" onClick={() => setAttempt((n) => n + 1)}>Повторить</button>
        </section>
      ) : results && <>
        <section className="recommendation-section" aria-label="Подтверждённые результаты">
          {best && <div><h2>Лучший вариант</h2>{resultCard(best, true)}</div>}
          {alternatives.length > 0 && <div className="recommendation-alternatives">
            <div className="section-heading">
              <h2 ref={confirmedHeading} tabIndex={-1}>Другие варианты <span className="count">{alternatives.length}</span></h2>
              {alternatives.length > pageSize && <button type="button" className="secondary" aria-expanded={showAllAlternatives}
                aria-controls="confirmed-alternatives" onClick={() => setExpandedAlternatives(showAllAlternatives ? null : paginationKey)}>
                {showAllAlternatives ? 'Свернуть' : 'Показать все'}
              </button>}
            </div>
            <div className="surface recommendation-list" id="confirmed-alternatives">
              {(showAllAlternatives ? alternatives : alternatives.slice((confirmedPage - 1) * pageSize, confirmedPage * pageSize)).map((item) => resultCard(item))}
              {!showAllAlternatives && <ResultPager count={alternatives.length} page={confirmedPage} onPage={(page) => changePage('confirmed', page)} />}
            </div>
          </div>}
          {!results.confirmed.length && <div className="surface empty-state"><Icon name="compass" /><p>{results.candidateCount === 0 && settings.source === 'mine'
            ? 'В «Моих местах» пока нет карточек. Откройте каталог или выберите другой источник.'
            : results.incomplete.length ? 'Подтверждённых совпадений пока нет.' : 'Пока не нашли подходящее место. Попробуйте изменить параметры.'}</p></div>}
        </section>
        {!!results.incomplete.length && <details className="surface recommendation-incomplete"
          open={openIncomplete?.query === query ? openIncomplete.open : !results.confirmed.length || attempt === 0 && initialRoute.has(pageParam.incomplete)}
          onToggle={(event) => {
            const open = event.currentTarget.open
            setOpenIncomplete((previous) => previous?.query === query && previous.open === open ? previous : { query, open })
          }}>
          <summary ref={incompleteHeading}>Недостаточно данных <span className="count">{results.incomplete.length}</span></summary>
          <div className="recommendation-incomplete-body">
            <ResultPager count={results.incomplete.length} page={incompletePage} onPage={(page) => changePage('incomplete', page)} />
            <div className="recommendation-list">
              {results.incomplete.slice((incompletePage - 1) * pageSize, incompletePage * pageSize).map((item) => resultCard(item))}
            </div>
          </div>
        </details>}
      </>)}
      {showHero && discovery}
      {showSettings && <SettingsDialog field={showSettings} settings={settings} interests={interests} signedIn={userId !== null}
        close={closeSettings} apply={(next) => { apply(next, run || next.source !== settings.source); closeSettings() }} />}
    </>
  )
}
