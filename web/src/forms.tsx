import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { RequestError, request } from './api'
import type { Place, User } from './api'
import { placeName, PlacePhoto } from './place-content'
import { Icon } from './icons'

const messages: Record<string, string> = {
  invalid_credentials: 'Проверьте имя пользователя или email и пароль.',
  sign_in_required: 'Войдите снова, чтобы продолжить.',
  too_many_attempts: 'Слишком много попыток. Подождите минуту и повторите.',
  invalid_username: 'От 3 до 24 символов: русские или латинские буквы, цифры и подчёркивание.',
  invalid_email: 'Введите корректный email.',
  invalid_password: 'Не менее 8 символов, хотя бы одна цифра, заглавная и строчная буквы.',
  already_used: 'Это значение уже используется.',
  invalid_url: 'Введите полную ссылку, начинающуюся с http:// или https://.',
  invalid_text: 'Проверьте длину и содержимое поля.',
  name_or_url_required: 'Укажите название или оставьте ссылку на место.',
  invalid_number: 'Введите целое число в допустимом диапазоне.',
  invalid_coordinates: 'Укажите широту и долготу вместе или оставьте оба поля пустыми.',
  invalid_duration: 'Рекомендуемое время должно быть не меньше минимального.',
  idempotency_conflict: 'Данные изменились. Проверьте коллекцию и попробуйте ещё раз.',
  visit_deleted: 'Этот визит уже удалён. Закройте панель и обновите карточку.',
}

export function errorMessage(error: unknown, fallback = 'Не удалось выполнить действие. Попробуйте ещё раз.') {
  return error instanceof RequestError ? messages[error.code] ?? fallback : fallback
}

function useForm() {
  const active = useRef(false)
  const retryFocus = useRef<HTMLElement | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)

  useLayoutEffect(() => {
    if (busy) return
    const target = retryFocus.current
    retryFocus.current = null
    if (target?.isConnected && document.activeElement === document.body) target.focus()
  }, [busy, error])

  async function submit(event: FormEvent<HTMLFormElement>, send: (data: FormData) => Promise<void>) {
    event.preventDefault()
    if (active.current) return
    active.current = true
    const focused = document.activeElement
    const focusedControl = focused instanceof HTMLElement && event.currentTarget.contains(focused) ? focused : null
    const data = new FormData(event.currentTarget)
    setBusy(true)
    setError(null)
    try {
      await send(data)
    } catch (err) {
      retryFocus.current = focusedControl
      setError(err)
    } finally {
      setBusy(false)
      active.current = false
    }
  }

  return { busy, error, submit }
}

type Form = ReturnType<typeof useForm>

function fieldProps(error: unknown, name: string) {
  const invalid = error instanceof RequestError && !!error.fields[name]
  return { 'aria-invalid': invalid || undefined, 'aria-describedby': invalid ? 'error-' + name : undefined }
}

function Field({ label, name, error, children }: { label: string; name: string; error: unknown; children: ReactNode }) {
  const code = error instanceof RequestError ? error.fields[name] : undefined
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {code && <span className="field-error" role="alert" id={'error-' + name}>{messages[code] ?? 'Проверьте поле.'}</span>}
    </label>
  )
}

function Feedback({ form }: { form: Form }) {
  if (!form.error || form.error instanceof RequestError && Object.keys(form.error.fields).length > 0) return null
  return <p className="error" role="alert">{errorMessage(form.error)}</p>
}

export function Dialog({ title, children, close, className, onEscape }: {
  title: string; children: ReactNode; close: () => void; className?: string; onEscape?: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialog.current
    node?.showModal()
    return () => node?.close()
  }, [])
  function dismiss(action: () => void) {
    if (!dialog.current?.querySelector('form[aria-busy="true"]')) action()
  }
  useEffect(() => { dialog.current?.querySelector('h2')?.focus() }, [title])
  return (
    <dialog className={className} ref={dialog} aria-labelledby="panel-title"
      onCancel={(event) => { event.preventDefault(); dismiss(onEscape ?? close) }}
      onKeyDown={(event) => {
        if (onEscape && event.key === 'Escape') {
          event.preventDefault()
          if (!event.repeat) dismiss(onEscape)
        }
      }}>
      <header className="dialog-header">
        <h2 id="panel-title" tabIndex={-1}>{title}</h2>
        <button type="button" className="secondary icon-button" onClick={() => dismiss(close)} aria-label="Закрыть"><Icon name="close" /></button>
      </header>
      {children}
    </dialog>
  )
}

export function AuthForm({ onSuccess }: { onSuccess: (user: User) => void }) {
  const [register, setRegister] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const form = useForm()
  const text = (data: FormData, field: string) => String(data.get(field) ?? '')
  return (
    <form className="auth-form" aria-busy={form.busy} onSubmit={(event) => void form.submit(event, async (data) => {
      const password = text(data, 'password')
      const body = register
        ? { username: text(data, 'username'), email: text(data, 'email'), password }
        : { identifier: text(data, 'identifier'), password }
      onSuccess(await request<User>(register ? '/auth/register' : '/auth/login', { method: 'POST', body }))
    })}>
      <p className="muted">{register ? 'Создайте аккаунт, чтобы собирать свои места.' : 'Войдите, чтобы продолжить с того же места.'}</p>
      {register ? (
        <>
          <Field name="username" label="Имя пользователя" error={form.error}>
            <span className="password-hint">{messages.invalid_username}</span>
            <input key="username" name="username" autoComplete="username" required {...fieldProps(form.error, 'username')} />
          </Field>
          <Field name="email" label="Email" error={form.error}>
            <input name="email" type="email" autoComplete="email" required {...fieldProps(form.error, 'email')} />
          </Field>
        </>
      ) : (
        <Field name="identifier" label="Имя пользователя или email" error={form.error}>
          <input key="identifier" name="identifier" autoComplete="username" required />
        </Field>
      )}
      <Field name="password" label="Пароль" error={form.error}>
        {register && <span className="password-hint">{messages.invalid_password}</span>}
        <input name="password" type={showPassword ? 'text' : 'password'} required
          autoComplete={register ? 'new-password' : 'current-password'} {...fieldProps(form.error, 'password')} />
      </Field>
      <label className="check"><input type="checkbox" checked={showPassword} onChange={(event) => setShowPassword(event.target.checked)} /> Показать пароль</label>
      <Feedback form={form} />
      <div className="auth-actions">
        <button disabled={form.busy}>{register ? 'Создать аккаунт' : 'Войти'}</button>
        <button type="button" className="text-button" disabled={form.busy} onClick={() => setRegister(!register)}>
          {register ? 'У меня есть аккаунт' : 'Зарегистрироваться'}
        </button>
      </div>
    </form>
  )
}

function useRequestKey() {
  const attempt = useRef<{ body: string; key: string } | null>(null)
  return (body: object) => {
    const serialized = JSON.stringify(body)
    if (attempt.current?.body !== serialized) {
      const key = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('')
      attempt.current = { body: serialized, key }
    }
    return attempt.current.key
  }
}

function CategoryField({ current = '', form }: { current?: string; form: Form }) {
  const [categories, setCategories] = useState<string[]>([])
  const [selected, setSelected] = useState(current)
  const [custom, setCustom] = useState('')
  const [adding, setAdding] = useState(false)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const customInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const controller = new AbortController()
    void request<{ items: string[] }>('/me/place-categories', { signal: controller.signal })
      .then(({ items }) => {
        setCategories(items)
        setStatus('ready')
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('error')
      })
    return () => controller.abort()
  }, [])
  useEffect(() => { if (adding) customInput.current?.focus() }, [adding])
  const options = current && !categories.includes(current) ? [current, ...categories] : categories
  const trimmed = custom.trim()
  const matching = options.find((category) => category.toLowerCase() === trimmed.toLowerCase())
  return (
    <div>
      <input type="hidden" name="category" value={adding ? matching ?? trimmed : selected} />
      <Field name="category" label={adding ? 'Название новой категории' : 'Категория (необязательно)'} error={form.error}>
        {adding ? (
          <input ref={customInput} maxLength={80} value={custom} onChange={(event) => setCustom(event.target.value)}
            {...fieldProps(form.error, 'category')} />
        ) : (
          <select value={selected} onChange={(event) => setSelected(event.target.value)} {...fieldProps(form.error, 'category')}>
            <option value="">Без категории</option>
            {options.map((option) => <option key={option}>{option}</option>)}
          </select>
        )}
      </Field>
      {status === 'loading' && <p role="status">Загружаем категории…</p>}
      {status === 'error' && <p role="status">Не удалось загрузить категории. Можно указать свою.</p>}
      {adding && matching && <p role="status">Будет использована категория «{matching}».</p>}
      <button type="button" className="secondary" disabled={form.busy} onClick={() => setAdding(!adding)}>
        {adding ? 'Выбрать из списка' : 'Добавить свою категорию'}
      </button>
    </div>
  )
}

export function AddForm({ onSuccess }: { onSuccess: (place: Place) => void }) {
  const form = useForm()
  const keyFor = useRequestKey()
  return (
    <form aria-busy={form.busy} onSubmit={(event) => void form.submit(event, async (data) => {
      const body = {
        mode: 'link',
        url: String(data.get('url')).trim(),
        name: String(data.get('name')).trim(),
        category: String(data.get('category')),
        note: String(data.get('note')),
      }
      onSuccess(await request<Place>('/me/places', { method: 'POST', body, key: keyFor(body) }))
    })}>
      <Field name="url" label="Ссылка" error={form.error}>
        <input name="url" type="url" placeholder="https://www.instagram.com/reel/…" required maxLength={2048} {...fieldProps(form.error, 'url')} />
      </Field>
      <Field name="name" label="Название (необязательно)" error={form.error}>
        <input name="name" maxLength={200} {...fieldProps(form.error, 'name')} />
      </Field>
      <CategoryField form={form} />
      <Field name="note" label="Заметка к месту (необязательно)" error={form.error}>
        <textarea name="note" maxLength={3000} {...fieldProps(form.error, 'note')} />
      </Field>
      <Feedback form={form} />
      <button disabled={form.busy}>{form.busy ? 'Сохраняем…' : 'Сохранить место'}</button>
    </form>
  )
}

export function VisitForm({ place, onSuccess, close }: { place: Place; onSuccess: () => void; close: () => void }) {
  const form = useForm()
  const keyFor = useRequestKey()
  const visit = place.visit
  const [rating, setRating] = useState(visit?.rating ?? null)
  const [favorite, setFavorite] = useState<boolean>()
  const isFavorite = favorite ?? place.favorite
  const path = '/me/collection/' + place.id + '/visits'

  return (
    <form aria-busy={form.busy} onSubmit={(event) => void form.submit(event, async (data) => {
      const body = { rating, note: String(data.get('note')) }
      if (visit) {
        await request<Place>(path + '/' + visit.id, { method: 'PATCH', body })
      } else {
        const creation = { ...body, favorite }
        await request<Place>(path, { method: 'POST', body: creation, key: keyFor(creation) })
      }
      onSuccess()
    })}>
      <div className="visit-place"><PlacePhoto place={place} placeholder /><span>{placeName(place)}</span></div>
      <fieldset>
        <legend>Личная оценка (необязательно)</legend>
        <div className="stars">
          {[1, 2, 3, 4, 5].map((value) => (
            <button key={value} className="secondary" type="button" aria-label={'Оценка ' + value}
              aria-pressed={rating === value} disabled={form.busy} onClick={() => setRating(value)}>
              <Icon name="star" filled={rating !== null && value <= rating} />
            </button>
          ))}
        </div>
        <button className="secondary" type="button" aria-pressed={rating === null} disabled={form.busy} onClick={() => setRating(null)}>Без оценки</button>
        {form.error instanceof RequestError && form.error.fields.rating && <p className="field-error" role="alert">Выберите оценку от 1 до 5.</p>}
      </fieldset>
      <Field name="note" label="Заметка визита (необязательно)" error={form.error}>
        <textarea name="note" defaultValue={visit?.note} maxLength={3000} readOnly={form.busy} {...fieldProps(form.error, 'note')} />
      </Field>
      {!visit && <button className="secondary favorite" type="button" aria-label="Любимое в этом визите"
        aria-pressed={isFavorite} disabled={form.busy} onClick={() => setFavorite(!isFavorite)}>
        <Icon name="heart" filled={isFavorite} /> {isFavorite ? 'В любимых' : 'Добавить в любимые'}
      </button>}
      <Feedback form={form} />
      <div className="actions">
        <button disabled={form.busy}>{visit ? 'Сохранить визит' : 'Отметить посещение'}</button>
        <button type="button" className="secondary" disabled={form.busy} onClick={close}>Отмена</button>
      </div>
    </form>
  )
}

export function DeleteVisitForm({ place, onSuccess, close }: { place: Place; onSuccess: () => void; close: () => void }) {
  const form = useForm()
  const visit = place.visit
  if (!visit) return null
  return (
    <form aria-busy={form.busy} onSubmit={(event) => void form.submit(event, async () => {
      await request<Place>('/me/collection/' + place.id + '/visits/' + visit.id, { method: 'DELETE' })
      onSuccess()
    })}>
      <p className="visit-place">{placeName(place)}</p>
      <p>Оценка и заметка этого визита будут удалены.</p>
      <Feedback form={form} />
      <div className="actions">
        <button type="button" className="secondary" disabled={form.busy} onClick={close}>Отмена</button>
        <button className="danger" disabled={form.busy}>Удалить визит</button>
      </div>
    </form>
  )
}

export function EditForm({ place, onSuccess }: { place: Place; onSuccess: (place: Place) => void }) {
  const form = useForm()
  const texts = [
    ['name', 'Название (или оставьте ссылку)', place.name, 200],
    ['address', 'Адрес', place.address, 300],
    ['url', 'Ссылка', place.url, 2048],
  ] as const
  const numbers = [
    ['priceRub', 'Стоимость, ₽', place.priceRub, 0],
    ['minMinutes', 'Минимальное время, мин', place.minMinutes, 1],
    ['recommendedMinutes', 'Рекомендуемое время, мин', place.recommendedMinutes, 1],
  ] as const
  return (
    <form aria-busy={form.busy} onSubmit={(event) => void form.submit(event, async (data) => {
      const body: Record<string, string | number | null> = {}
      for (const [field, , original] of texts) {
        const next = String(data.get(field)).trim()
        if (next !== original) body[field] = next
      }
      const category = String(data.get('category'))
      if (category !== place.category) body.category = category
      const description = String(data.get('description')).trim()
      if (description !== place.description) body.description = description
      for (const [field, , original] of numbers) {
        const raw = String(data.get(field))
        const next = raw === '' ? null : Number(raw)
        if (next !== original) body[field] = next
      }

      const coordinate = (field: string) => {
        const raw = String(data.get(field) ?? '')
        return raw === '' ? null : Number(raw)
      }
      const latitude = coordinate('latitude')
      const longitude = coordinate('longitude')
      if (latitude !== place.latitude || longitude !== place.longitude) {
        body.latitude = latitude
        body.longitude = longitude
      }
      onSuccess(Object.keys(body).length === 0 ? place : await request<Place>('/me/places/' + place.id, { method: 'PATCH', body }))
    })}>
      {texts.map(([name, label, value, maxLength]) => (
        <Field key={name} name={name} label={label} error={form.error}>
          <input name={name} defaultValue={value} maxLength={maxLength}
            type={name === 'url' ? 'url' : 'text'} {...fieldProps(form.error, name)} />
        </Field>
      ))}
      <CategoryField current={place.category} form={form} />
      <Field name="description" label="Описание" error={form.error}>
        <textarea name="description" defaultValue={place.description} maxLength={3000} {...fieldProps(form.error, 'description')} />
      </Field>
      {numbers.map(([name, label, value, min]) => (
        <Field key={name} name={name} label={label} error={form.error}>
          <input name={name} type="number" min={min} max={2147483647} defaultValue={value ?? ''} {...fieldProps(form.error, name)} />
        </Field>
      ))}
      <Feedback form={form} />
      <Field name="latitude" label="Широта" error={form.error}>
        <input name="latitude" type="number" step="any" min={-90} max={90} defaultValue={place.latitude ?? ''} {...fieldProps(form.error, 'latitude')} />
      </Field>
      <Field name="longitude" label="Долгота" error={form.error}>
        <input name="longitude" type="number" step="any" min={-180} max={180} defaultValue={place.longitude ?? ''} {...fieldProps(form.error, 'longitude')} />
      </Field>
      <button disabled={form.busy}>{form.busy ? 'Сохраняем…' : 'Сохранить изменения'}</button>
    </form>
  )
}

export function NoteForm({ place, onSuccess }: { place: Place; onSuccess: (place: Place) => void }) {
  const form = useForm()
  return (
    <form aria-busy={form.busy} onSubmit={(event) => void form.submit(event, async (data) => {
      const body = { note: String(data.get('note')) }
      onSuccess(await request<Place>('/me/collection/' + place.id + '/note', { method: 'PUT', body }))
    })}>
      <Field name="note" label="Личная заметка" error={form.error}>
        <textarea name="note" defaultValue={place.note} maxLength={3000} {...fieldProps(form.error, 'note')} />
      </Field>
      <Feedback form={form} />
      <button disabled={form.busy}>{form.busy ? 'Сохраняем…' : 'Сохранить заметку'}</button>
    </form>
  )
}
