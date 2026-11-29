import type { Place } from './api'

export const rubles = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 0 })

export function priceLabel(price: Place['priceRub']) {
  if (price === null) return 'Стоимость не указана'
  return price === 0 ? 'Бесплатно' : rubles.format(price)
}

export function placeName(place: Place) {
  if (place.name) return place.name
  try { return new URL(place.url).hostname.replace(/^www\./, '') } catch { return place.url }
}

export function PlacePhoto({ place, detailed = false }: { place: Place; detailed?: boolean }) {
  const photo = place.photo
  if (!photo) return null
  const image = <img className="place-photo" src={photo.url} alt="" loading={detailed ? 'eager' : 'lazy'} decoding="async" />
  return detailed ? (
    <figure className="place-photo-detail">
      {image}
      <figcaption><a href={photo.sourceUrl}>{photo.author} / Wikimedia Commons</a> · <a href={photo.licenseUrl}>{photo.license}</a></figcaption>
    </figure>
  ) : image
}

const qualityNumber = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })

export function PlaceQuality({ place }: { place: Place }) {
  const rating = place.qualityRating
  if (!rating) return null
  return <p>Качество услуг: <strong>{qualityNumber.format(rating.score)} из 100</strong> · <a href={rating.sourceUrl}>Отчёт НОК {rating.year}</a></p>
}
