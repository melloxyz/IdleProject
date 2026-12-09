import { useEffect, useState } from 'react'
import { Maximize2, Minus, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import manifest from '../screenshots.json'
import { base, copy, isPortuguese } from './site'

export type ScreenshotId = keyof typeof manifest
type Capture = {
  path: string
  version: string
  width: number
  height: number
  alt: { en: string; 'pt-BR': string }
}
const images: Record<ScreenshotId, Capture> = manifest
const mobileCapture = window.matchMedia('(max-width: 599px)')

function alt(capture: Capture) {
  return capture.alt[isPortuguese ? 'pt-BR' : 'en']
}

function CaptureImage({ capture, eager = false, priority, description = alt(capture) }: { capture: Capture; eager?: boolean; priority?: 'high'; description?: string }) {
  return <img className="capture-image" data-dialog-capture={capture === images['extension-center'] || undefined} src={base + capture.path} width={capture.width} height={capture.height} alt={description} loading={eager ? 'eager' : 'lazy'} fetchPriority={priority} decoding="async" />
}

function Viewer({ capture, label }: { capture: Capture; label: string }) {
  const [zoom, setZoom] = useState(1)
  return (
    <Dialog onOpenChange={open => { if (!open) setZoom(1) }}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm"><Maximize2 data-icon="inline-start" aria-hidden="true" />{label}</Button>
      </DialogTrigger>
      <DialogContent className="capture-dialog" showCloseButton={false}>
        <div className="capture-toolbar">
          <div>
            <DialogTitle>{label}</DialogTitle>
            <DialogDescription>{copy.captureVersion} {capture.version}</DialogDescription>
          </div>
          <div className="capture-tools">
            <Button type="button" size="icon" variant="outline" aria-label={copy.zoomOut} disabled={zoom <= 1} onClick={() => setZoom(value => value - 0.5)}><Minus aria-hidden="true" /></Button>
            <Button type="button" size="icon" variant="outline" aria-label={copy.zoomIn} disabled={zoom >= 2.5} onClick={() => setZoom(value => value + 0.5)}><Plus aria-hidden="true" /></Button>
            <DialogClose asChild>
              <Button type="button" size="icon" variant="ghost" aria-label={copy.close}><X aria-hidden="true" /></Button>
            </DialogClose>
          </div>
        </div>
        <div className="capture-scroll" tabIndex={0} aria-label={alt(capture)}>
          <div style={{ width: `${zoom * 100}%` }}><CaptureImage capture={capture} eager /></div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function HeroScreenshot() {
  const dual = images['workspace-dual']
  const detail = images['session-detail']
  const [narrow, setNarrow] = useState(mobileCapture.matches)
  useEffect(() => {
    const update = () => setNarrow(mobileCapture.matches)
    mobileCapture.addEventListener('change', update)
    return () => mobileCapture.removeEventListener('change', update)
  }, [])

  return (
    <figure className="hero-capture">
      <div className="product-image" data-ui>
        <picture>
          <source media={mobileCapture.media} srcSet={base + detail.path} width={detail.width} height={detail.height} />
          <CaptureImage capture={dual} description={alt(narrow ? detail : dual)} eager priority="high" />
        </picture>
      </div>
      <figcaption>
        <span>{copy.fictional} <span className="figure-version">· {copy.captureVersion} {narrow ? detail.version : dual.version}</span></span>
        <Viewer capture={dual} label={copy.overview} />
      </figcaption>
    </figure>
  )
}

export function Screenshot({ id, summary }: { id: ScreenshotId; summary?: string }) {
  const capture = images[id]
  return (
    <figure className="article-capture" data-capture={id}>
      <div className="product-image" data-ui><CaptureImage capture={capture} /></div>
      <figcaption>
        <span>{summary ?? (id === 'extension-center' ? copy.captureVersion : copy.fictional + ' · ' + copy.captureVersion)}{!summary && ' ' + capture.version}</span>
        <Viewer capture={capture} label={copy.openImage} />
      </figcaption>
    </figure>
  )
}
