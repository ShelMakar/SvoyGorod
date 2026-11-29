import type { Place } from './api'

export const publishedPrices = new Map([
  ['Музей «Экспериментаниум»', {
    label: 'Взрослый билет: 950–1750 ₽',
    url: 'https://www.experimentanium.ru/prices/',
  }],
  ['Третьяковская галерея', {
    label: 'Взрослый билет в основное здание: 700 ₽',
    url: 'https://www.tretyakovgallery.ru/for-visitors/museums/istoricheskoe-zdanie/',
  }],
  ['Государственный музей изобразительных искусств имени А. С. Пушкина', {
    label: 'Полный билет в главное здание: 700 ₽',
    url: 'https://www.pushkinmuseum.art/visitors/tickets/index.php?lang=ru',
  }],
  ['Государственный исторический музей', {
    label: 'Взрослый билет: 700 ₽ для граждан РФ и ЕАЭС, 2000 ₽ для остальных',
    url: 'https://shm.ru/visit/tickets/gim/',
  }],
  ['Музей-заповедник «Царицыно»', {
    label: 'Вход в парк свободный',
    url: 'https://tsaritsyno-museum.ru/fakty/f-a-q/',
  }],
])

const reviewProfiles = new Map([
  ['Еда', { min: 25, variety: 350 }],
  ['Культура', { min: 100, variety: 1800 }],
  ['Прогулки', { min: 60, variety: 1300 }],
])

function placeHash(place: Place) {
  let hash = 0
  for (const char of place.sourceUrl || place.name) {
    hash = (Math.imul(hash, 31) + char.codePointAt(0)!) >>> 0
  }
  return hash
}

export function demoReviews(place: Place) {
  if (place.owned) return null
  const profile = reviewProfiles.get(place.category)
  if (!profile) return null
  const hash = placeHash(place)
  const count = profile.min + hash % profile.variety
  const fiveStarShare = 55 + (hash >>> 16) % 39
  const fiveStars = Math.round(count * fiveStarShare / 100)
  const threeStars = Math.round((count - fiveStars) / 4)
  const fourStars = count - fiveStars - threeStars
  return { count, rating: (5 * fiveStars + 4 * fourStars + 3 * threeStars) / count }
}
