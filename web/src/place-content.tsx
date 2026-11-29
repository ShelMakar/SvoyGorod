import type { ReactNode } from 'react'
import type { Place } from './api'
import { demoReviews, publishedPrices } from './catalog-reference'
import { Icon } from './icons'

export const rubles = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 0 })

export function priceLabel(price: Place['priceRub']) {
  if (price === null) return 'Стоимость не указана'
  return price === 0 ? 'Бесплатно' : rubles.format(price)
}

export function placeName(place: Place) {
  if (place.name) return place.name
  try { return new URL(place.url).hostname.replace(/^www\./, '') } catch { return place.url }
}

export function ExternalLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return <a className={className} href={href} target="_blank" rel="noopener noreferrer">{children}</a>
}

export function PlacePrice({ place, compact = false }: { place: Place; compact?: boolean }) {
  const { priceRub, category } = place
  const averageCheck = category === 'Еда' ? 'Средний чек: ' : ''
  if (priceRub !== null) return <>{priceRub > 0 && averageCheck}{priceLabel(priceRub)}</>
  if (place.owned) return priceLabel(priceRub)

  const published = publishedPrices.get(place.name)
  if (published) return <>Справочно: {published.label}{!compact && <> · <ExternalLink href={published.url}>Официальный сайт</ExternalLink></>}</>

  const estimate = place.demoPriceRub
  if (estimate == null) return priceLabel(priceRub)
  return <>Демо: {estimate === 0 ? 'бесплатное посещение' : <>{category === 'Еда' ? 'средний чек' : 'билет'} ≈ {rubles.format(estimate)}</>}</>
}

const ratingNumber = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })
const reviewCount = new Intl.NumberFormat('ru-RU')

export function formatUserRating(rating: number) {
  return `${ratingNumber.format(rating)} из 5`
}

export function PlaceRating({ place, showEmpty = false }: { place: Place; showEmpty?: boolean }) {
  if (place.owned) return null
  if (place.publicRating !== null) {
    return <p className="rating-line public-rating"><Icon name="star" filled /><span>Общий рейтинг: <strong>{formatUserRating(place.publicRating)}</strong> · Оценок: {reviewCount.format(place.ratingCount)}</span></p>
  }

  const demo = demoReviews(place)
  if (!demo) return showEmpty ? <p className="public-rating">Пока нет оценок</p> : null
  return <p className="rating-line demo-rating"><Icon name="star" filled /><span>Демо: <strong>{formatUserRating(demo.rating)}</strong> · отзывов {reviewCount.format(demo.count)}</span></p>
}

export function PlacePhoto({ place, detailed = false, placeholder = false }: { place: Place; detailed?: boolean; placeholder?: boolean }) {
  const photo = place.photo
  if (!photo) return placeholder ? <div className="place-photo photo-placeholder" aria-hidden="true">
    <Icon name={place.category === 'Еда' ? 'coffee' : place.category === 'Культура' ? 'culture' : place.url ? 'link' : 'pin'} />
  </div> : null
  const image = <img className="place-photo" src={photo.url} alt="" loading={detailed ? 'eager' : 'lazy'} decoding="async" />
  return detailed ? (
    <figure className="place-photo-detail">
      {image}
      <figcaption><ExternalLink href={photo.sourceUrl}>{photo.author} / Wikimedia Commons</ExternalLink> · <ExternalLink href={photo.licenseUrl}>{photo.license}</ExternalLink></figcaption>
    </figure>
  ) : image
}
