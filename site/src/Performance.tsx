import { ArrowUpRight } from 'lucide-react'
import results from '../content/performance.json'
import { copy, isPortuguese } from './site'

const locale = document.documentElement.lang
const cpu = new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 })
const ram = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 })
const measuredOn = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(results.date))
const largest = Math.max(...results.rows.map(row => row.workingSetMiB))

export function Performance() {
  const labels = copy.performance
  const evidence = results.evidence + (isPortuguese ? '.pt-BR' : '') + '.md'

  return (
    <section className="performance" aria-labelledby="performance-title">
      <div className="section-intro">
        <h2 id="performance-title">{labels.title}</h2>
        <p>{labels.summary}</p>
        <div className="performance-links">
          <a className="text-link" href={evidence}>{labels.method}<ArrowUpRight aria-hidden="true" /></a>
          <a className="text-link" href={results.run}>{labels.run}<ArrowUpRight aria-hidden="true" /></a>
        </div>
      </div>
      <figure className="benchmark">
        <figcaption id="benchmark-caption">
          <strong>{labels.caption}</strong>
          <span>Windows Server 2025 · <time dateTime={results.date}>{measuredOn}</time></span>
        </figcaption>
        <table aria-labelledby="benchmark-caption" aria-describedby="benchmark-note">
          <thead>
            <tr><th scope="col">{labels.sessions}</th><th scope="col">CPU</th><th scope="col">{labels.memory}</th></tr>
          </thead>
          <tbody>
            {results.rows.map(row => (
              <tr key={row.count}>
                <th scope="row">{row.count}</th>
                <td>{cpu.format(row.cpu / 100)}</td>
                <td>
                  <div className="benchmark-memory">
                    <span>{ram.format(row.workingSetMiB)} MiB</span>
                    <span aria-hidden="true" className="benchmark-track"><span style={{ width: `${row.workingSetMiB / largest * 100}%` }} /></span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p id="benchmark-note">{labels.note}</p>
      </figure>
    </section>
  )
}
