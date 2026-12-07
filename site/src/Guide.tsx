import { ArrowRight } from 'lucide-react'
import { copy, docs, download, isPortuguese } from './site'
import GettingStarted from '../content/en/getting-started.mdx'
import Comecar from '../content/pt-br/getting-started.mdx'

export function Guide() {
  const Content = isPortuguese ? Comecar : GettingStarted

  return (
    <main id="main" tabIndex={-1} className="site-shell guide-layout">
      <aside className="guide-aside">
        <nav aria-label={copy.documentation}>
          <span className="guide-category">{copy.documentation}</span>
          <a href={docs} aria-current="page" className="guide-current">{copy.guide}</a>
        </nav>
        <nav className="guide-outline" aria-label={copy.inGuide}>
          <span className="guide-category">{copy.inGuide}</span>
          {copy.sections.map(([id, title]) => <a href={`#${id}`} key={id}>{title}</a>)}
        </nav>
        <a href={download} className="text-link guide-download">{copy.download}<ArrowRight aria-hidden="true" /></a>
      </aside>
      <article className="guide-article">
        <Content />
      </article>
    </main>
  )
}
