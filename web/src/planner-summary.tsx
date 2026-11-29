import type { PlanSummary, PlanTotal, PlanValues } from './api'
import { priceLabel, rubles } from './place-content'

export function StopValues({ stop }: { stop: PlanValues }) {
  return <ul className="planner-metrics">
    <li>{priceLabel(stop.priceRub)}</li>
    <li>{stop.minMinutes === null ? 'Минимальное время не указано' : `Минимум ${stop.minMinutes} мин`}</li>
    <li>{stop.recommendedMinutes === null ? 'Рекомендуемое время не указано' : `Рекомендуется ${stop.recommendedMinutes} мин`}</li>
  </ul>
}

function totalText(total: PlanTotal, count: number, format: (value: number) => string, label: string, unknown: string) {
  if (total.missing === count) return unknown
  if (total.missing > 0) return `${label} ${format(total.known)} · без данных: ${total.missing} из ${count}`
  return format(total.known)
}

export function OverBudget({ summary }: { summary: PlanSummary }) {
  return <>
    {summary.price.over > 0 && <p className="planner-warning">{summary.price.missing > 0 ? 'Известные затраты уже выше бюджета на ' : 'Бюджет превышен на '}{rubles.format(summary.price.over)}.</p>}
    {summary.minimum.over > 0 && <p className="planner-warning">{summary.minimum.missing > 0 ? 'Известный минимум уже выше лимита на ' : 'Для посещений нужно ещё не менее '}{summary.minimum.over} мин.</p>}
  </>
}

export function PlanTotals({ summary, count, budget, minutes, onReplace, current, title = 'Итог плана' }: {
  summary: PlanSummary; count: number; budget: number | null; minutes: number | null
  onReplace?: () => void; current?: boolean; title?: string
}) {
  const formatMinutes = (value: number) => `${value} мин`
  return <section className="surface planner-totals">
    <h2>{title}</h2>
    {current && <p className="muted">По текущим данным карточек</p>}
    {count === 0 ? <p>Итог появится после добавления места.</p> : <>
      <dl>
        <div><dt>Затраты на посещения</dt><dd>{totalText(summary.price, count, (v) => rubles.format(v), 'Известно', 'Стоимость пока неизвестна')}
          {budget !== null && !summary.price.missing && <> из {rubles.format(budget)}</>}</dd></div>
        <div><dt>Минимум</dt><dd>{totalText(summary.minimum, count, formatMinutes, 'Известно', 'Минимальное время пока неизвестно')}
          {minutes !== null && !summary.minimum.missing && <> из {minutes} мин доступных</>}</dd></div>
        <div><dt>Рекомендуется</dt><dd>{totalText(summary.recommended, count, formatMinutes, 'Известно', 'Рекомендуемое время пока неизвестно')}</dd></div>
      </dl>
      {summary.price.missing > 0 && summary.price.over === 0 && <p className="muted">Общий бюджет требует проверки.</p>}
      {summary.minimum.missing > 0 && summary.minimum.over === 0 && <p className="muted">Проверьте минимальное время посещений.</p>}
      <OverBudget summary={summary} />
      {summary.recommended.over > 0 && !summary.minimum.missing && !summary.minimum.over &&
        <p className="planner-warning">Для {summary.recommended.missing > 0 ? 'известного ' : ''}рекомендуемого времени нужно ещё {summary.recommended.over} мин.</p>}
      {onReplace && (summary.price.over > 0 || summary.minimum.over > 0) &&
        <button type="button" className="secondary" onClick={onReplace}>Выбрать остановку для замены</button>}
    </>}
    <p className="planner-road">В расчёте только посещения. Время и стоимость дороги проверьте отдельно.</p>
  </section>
}
