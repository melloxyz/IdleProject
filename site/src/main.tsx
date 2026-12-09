import { createRoot } from 'react-dom/client'
import { useEffect, type ReactNode } from 'react'
import { ArrowUpRight } from 'lucide-react'
import '@fontsource-variable/inter'
import './styles.css'
import { Header } from './Header'
import { copy, docs, home, repository } from './site'

function Layout({ children, footerAction }: { children: ReactNode; footerAction?: ReactNode }) {
  useEffect(() => {
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView()
  }, [])

  return (
    <>
      <Header />
      {children}
      <footer className="site-footer">
        <div className="site-shell footer-inner">
          <div><a href={home} className="footer-brand">IdleProject</a><p>{copy.independent}</p></div>
          <div className="footer-links">
            <a href={docs}>{copy.documentation}</a>
            {footerAction ?? <a href={repository}>GitHub<ArrowUpRight aria-hidden="true" /></a>}
          </div>
        </div>
      </footer>
    </>
  )
}

export function renderSite(page: ReactNode, footerAction?: ReactNode) {
  createRoot(document.getElementById('root')!).render(<Layout footerAction={footerAction}>{page}</Layout>)
}
