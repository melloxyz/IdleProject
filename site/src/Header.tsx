import { useEffect, useState } from 'react'
import { Download, Globe2, Monitor, Moon, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { RepositoryStars } from './RepositoryStars'
import { alternate, base, community, copy, docs, download, home, isDocs, isPortuguese } from './site'

const themeKey = 'idleproject-site-theme'
const systemDark = window.matchMedia('(prefers-color-scheme: dark)')
type Theme = keyof typeof copy.themes

function loadTheme(): Theme {
  try {
    const value = localStorage.getItem(themeKey)
    return value === 'light' || value === 'dark' ? value : 'system'
  } catch {
    return 'system'
  }
}

function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && systemDark.matches))
}
applyTheme(loadTheme())

export function Header() {
  const [theme, setTheme] = useState(loadTheme)
  const icons = { system: Monitor, light: Sun, dark: Moon }
  const ThemeIcon = icons[theme]

  useEffect(() => {
    applyTheme(theme)
    const update = () => applyTheme(theme)
    systemDark.addEventListener('change', update)
    try { localStorage.setItem(themeKey, theme) } catch { /* Theme works for this visit. */ }
    return () => systemDark.removeEventListener('change', update)
  }, [theme])

  return (
    <header className="site-header">
      <a href="#main" className="skip-link">{copy.skip}</a>
      <div className="site-shell header-inner">
        <a className="wordmark" href={home}>
          <img src={base + 'media/idleproject.png'} alt="" width="28" height="28" />
          IdleProject
        </a>
        <nav className="primary-nav" aria-label={copy.navigation}>
          <div className="nav-links">
            <a className="nav-docs" href={docs} aria-current={isDocs ? 'page' : undefined}>{copy.documentation}</a>
            <a href={community}>{copy.community}</a>
          </div>
        </nav>
        <div className="header-actions">
          <RepositoryStars />
          <div className="nav-tools">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button className="language-control" variant="ghost" size="sm" aria-label={`${copy.language}: ${copy.currentLanguage}`}>
                  <Globe2 data-icon="inline-start" aria-hidden="true" />
                  {copy.currentLanguage}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem asChild disabled={!isPortuguese}>
                  <a href={isPortuguese ? alternate : undefined} lang="en" hrefLang="en">English</a>
                </DropdownMenuItem>
                <DropdownMenuItem asChild disabled={isPortuguese}>
                  <a href={!isPortuguese ? alternate : undefined} lang="pt-BR" hrefLang="pt-BR">Português (Brasil)</a>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={`${copy.theme}: ${copy.themes[theme]}`}>
                  <ThemeIcon aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuRadioGroup value={theme} onValueChange={value => setTheme(value as Theme)}>
                  {(Object.keys(copy.themes) as Theme[]).map(value => (
                    <DropdownMenuRadioItem key={value} value={value}>{copy.themes[value]}</DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <Button className="nav-download" asChild>
            <a href={download}><Download data-icon="inline-start" aria-hidden="true" />{copy.download}</a>
          </Button>
        </div>
      </div>
    </header>
  )
}
