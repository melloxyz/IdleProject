import { ArrowRight, ArrowUpRight, Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Downloads } from './Downloads'
import { Performance } from './Performance'
import { HeroScreenshot, Screenshot } from './Screenshots'
import { StarProject } from './StarProject'
import { contribution, copy, docs, download, repository } from './site'

export function Home() {
  return (
    <main id="main" tabIndex={-1} className="site-shell">
      <section className="hero" aria-labelledby="home-title">
        <div className="hero-intro">
          <h1 id="home-title">{copy.title}</h1>
          <div className="hero-action">
            <p>{copy.intro}</p>
            <div className="hero-links">
              <Button asChild size="lg">
                <a href={download}><Download data-icon="inline-start" aria-hidden="true" />{copy.download}</a>
              </Button>
              <a className="text-link" href={docs}>{copy.guide}<ArrowRight aria-hidden="true" /></a>
            </div>
          </div>
        </div>
        <HeroScreenshot />
      </section>
      <section className="story" aria-labelledby="story-title">
        <div className="section-intro">
          <h2 id="story-title">{copy.storyTitle}</h2>
        </div>
        <ol className="story-steps">
          {copy.story.map(([title, description]) => (
            <li key={title}><h3>{title}</h3><p>{description}</p></li>
          ))}
        </ol>
        <div className="story-capture"><Screenshot id="tab-switch" /></div>
      </section>
      <Performance />
      <Downloads />
      <section id="community" className="support-project" aria-labelledby="support-title">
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
    </main>
  )
}
