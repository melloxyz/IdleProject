import { useEffect, useState } from 'react'
import { Star } from 'lucide-react'
import snapshot from '../content/repository.json'
import { copy, repository } from './site'

const countFormat = new Intl.NumberFormat(document.documentElement.lang)
const compactFormat = new Intl.NumberFormat(document.documentElement.lang, { notation: 'compact' })
const dateFormat = new Intl.DateTimeFormat(document.documentElement.lang, { dateStyle: 'medium', timeZone: 'UTC' })
const snapshotDate = dateFormat.format(new Date(snapshot.checkedOn))

export function RepositoryStars() {
  const [stars, setStars] = useState<number | null>(null)

  useEffect(() => {
    const request = new AbortController()
    void fetch('https://api.github.com/repos/melloxyz/IdleProject', { signal: request.signal })
      .then(response => {
        if (!response.ok) throw new Error('GitHub repository unavailable')
        return response.json()
      })
      .then(data => {
        const count: unknown = data?.stargazers_count
        if (typeof count === 'number' && Number.isSafeInteger(count) && count >= 0) setStars(count)
      })
      .catch(() => { /* Keep the repository link available. */ })
    return () => request.abort()
  }, [])

  const count = stars ?? snapshot.stars
  const displayCount = compactFormat.format(count)
  const checked = stars === null ? `${copy.starsChecked} ${snapshotDate}` : undefined
  const tooltip = `${copy.star} · ${countFormat.format(count)}`
  return (
    <a className="repository-stars" href={repository} aria-description={checked} title={checked ? `${tooltip} · ${checked}` : tooltip}>
      <Star aria-hidden="true" />
      <span className="repository-label">GitHub {displayCount}</span>
      <span className="repository-count">{displayCount}</span>
      <span className="sr-only">{' · '}{copy.star}</span>
    </a>
  )
}
