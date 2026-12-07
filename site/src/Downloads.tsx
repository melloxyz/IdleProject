import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Download, Laptop, PanelsTopLeft, Terminal } from 'lucide-react'
import { copy, docs, latestRelease } from './site'
import { loadPublicRelease, type PublicRelease } from './releases'

const platformIcons = [PanelsTopLeft, Laptop, Terminal]
const numberFormat = new Intl.NumberFormat(document.documentElement.lang, { maximumFractionDigits: 0 })

export function Downloads() {
  const section = useRef<HTMLElement>(null)
  const [nearby, setNearby] = useState(() => !('IntersectionObserver' in window) || location.hash === '#download')
  const [release, setRelease] = useState<PublicRelease | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (nearby || !section.current) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setNearby(true)
    }, { rootMargin: '400px 0px' })
    observer.observe(section.current)
    return () => observer.disconnect()
  }, [nearby])

  useEffect(() => {
    if (!nearby) return
    const request = new AbortController()
    const timer = window.setTimeout(() => {
      request.abort()
      setFailed(true)
    }, 8_000)

    void loadPublicRelease(request.signal)
      .then(setRelease)
      .catch(() => { if (!request.signal.aborted) setFailed(true) })
      .finally(() => window.clearTimeout(timer))

    return () => {
      window.clearTimeout(timer)
      request.abort()
    }
  }, [nearby])

  return (
    <section ref={section} id="download" className="download-section" aria-labelledby="download-title">
      <div className="section-intro">
        <h2 id="download-title">{copy.choose}</h2>
        <p>{copy.chooseDetail}</p>
        {nearby && <p role="status" className="release-status">
          {release
            ? <a href={release.url}>{copy.latest} <span className="version">{release.tag}</span> <ArrowUpRight aria-hidden="true" /></a>
            : failed ? copy.unavailable : copy.loading}
        </p>}
      </div>
      <div className="download-options">
        {copy.packages.map(([name, description, optionLabels], platform) => {
          const Icon = platformIcons[platform]
          const options = release?.packages[platform]
          return (
            <section className="download-platform" key={name} aria-labelledby={`platform-${platform}`}>
              <div className="os-label"><Icon aria-hidden="true" /><h3 id={`platform-${platform}`}>{name}</h3></div>
              <div>
                <p>{description}</p>
                {options?.some(Boolean) &&
                  <ul className="installer-links">
                    {options.map((asset, index) => asset &&
                      <li key={asset.url}>
                        <a href={asset.url}>
                          <Download aria-hidden="true" />
                          {optionLabels[index]}
                          {asset.size && <span>{numberFormat.format(asset.size / 1_000_000)} MB</span>}
                        </a>
                      </li>,
                    )}
                  </ul>}
                {options && !options.some(Boolean) && <p className="package-missing">{copy.missingPackage}</p>}
              </div>
            </section>
          )
        })}
        <div className="download-links">
          <a href={latestRelease}>{copy.releaseLink}<ArrowUpRight aria-hidden="true" /></a>
          <a href={docs}>{copy.installHelp}<ArrowUpRight aria-hidden="true" /></a>
        </div>
      </div>
    </section>
  )
}
