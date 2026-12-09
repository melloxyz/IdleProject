import { ArrowUpRight, Download, Github, Plus } from 'lucide-react'
import { Tabs } from 'radix-ui'
import { Button } from '@/components/ui/button'
import { Downloads } from './Downloads'
import { HeroScreenshot, Screenshot, type ScreenshotId } from './Screenshots'
import { StarProject } from './StarProject'
import { contribution, copy, docs, download, repository } from './site'

const demoScreens = ['overview', 'workspace-dual', 'tab-switch', 'extension-center'] as const satisfies readonly ScreenshotId[]
const sdk = `${repository}/blob/main/docs/extensions/SDK.md`

export function Home() {
  return (
    <main id="main" tabIndex={-1} className="site-shell home-page">
      <section className="hero" aria-labelledby="home-title">
        <div className="hero-intro">
          <h1 id="home-title"><span>{copy.title[0]}</span>{' '}<span>{copy.title[1]}</span></h1>
          <p>{copy.intro}</p>
          <div className="hero-links">
            <Button asChild size="lg">
              <a href={download}><Download data-icon="inline-start" aria-hidden="true" />{copy.download}</a>
            </Button>
            <div className="hero-secondary">
              <a className="text-link" href={docs}>{copy.guide}</a>
              <a className="text-link" href={repository}><Github aria-hidden="true" />GitHub</a>
            </div>
          </div>
        </div>
        <HeroScreenshot />
      </section>

      <section id="app" className="home-section showcase" aria-labelledby="showcase-title">
        <h2 id="showcase-title">{copy.showcase}</h2>
        <Tabs.Root defaultValue={demoScreens[0]}>
          <Tabs.List className="showcase-tabs" aria-labelledby="showcase-title">
            {demoScreens.map((id, index) => (
              <Tabs.Trigger key={id} value={id}>{copy.scenarios[index][0]}</Tabs.Trigger>
            ))}
          </Tabs.List>
          {demoScreens.map((id, index) => (
            <Tabs.Content key={id} value={id} className="showcase-panel">
              <Screenshot id={id} summary={copy.scenarios[index][1]} />
            </Tabs.Content>
          ))}
        </Tabs.Root>
      </section>

      <section className="home-section feature sessions" aria-labelledby="sessions-title">
        <div className="feature-copy">
          <h2 id="sessions-title">{copy.sessionsTitle}</h2>
          <p>{copy.sessionsDetail}</p>
          <a className="text-link" href={docs + '#first-session'}>{copy.firstSession}<ArrowUpRight aria-hidden="true" /></a>
        </div>
        <Screenshot id="session-detail" />
      </section>

      <section className="home-section feature extensions" aria-labelledby="extensions-title">
        <div className="feature-copy">
          <h2 id="extensions-title">{copy.extensionsTitle}</h2>
          <p>{copy.extensionsDetail}</p>
          <a className="text-link" href={sdk}>{copy.sdk}<ArrowUpRight aria-hidden="true" /></a>
        </div>
        <Screenshot id="extension-center" />
      </section>

      <section id="community" className="home-section support-project" aria-labelledby="support-title">
        <div>
          <h2 id="support-title">{copy.support}</h2>
          <p>{copy.supportDetail}</p>
        </div>
        <div className="support-actions">
          <StarProject />
          <a href={contribution}>{copy.contribute}<ArrowUpRight aria-hidden="true" /></a>
          <a href={repository + '/issues'}>{copy.issues}<ArrowUpRight aria-hidden="true" /></a>
        </div>
      </section>

      <section id="faq" className="home-section questions" aria-labelledby="questions-title">
        <h2 id="questions-title">{copy.questions}</h2>
        <div className="faq-list">
          {copy.faq.map(([question, answer], index) => (
            <details key={question} name="download-faq" open={index === 0}>
              <summary>{question}<Plus aria-hidden="true" /></summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </section>

      <Downloads />
    </main>
  )
}
