import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import { Button } from '@/components/ui/button'
import { copy } from './site'

hljs.registerLanguage('bash', bash)

export function CodeBlock({ language, file, code }: { language: string; file?: string; code: string }) {
  const [status, setStatus] = useState<'ready' | 'copied' | 'error'>('ready')
  const Icon = status === 'copied' ? Check : Copy
  const highlighted = hljs.getLanguage(language) ? hljs.highlight(code, { language }).value : null

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code)
      setStatus('copied')
    } catch {
      setStatus('error')
    }
  }

  return (
    <div className="code-block">
      <div className="code-bar">
        <span>{file && <strong>{file}</strong>} <span>{language}</span></span>
        <Button variant="ghost" size="sm" onClick={() => void copyCode()}>
          <Icon data-icon="inline-start" aria-hidden="true" />{status === 'copied' ? copy.copied : copy.copy}
        </Button>
      </div>
      <pre tabIndex={0}>{highlighted
        ? <code dangerouslySetInnerHTML={{ __html: highlighted }} />
        : <code>{code}</code>}
      </pre>
      <span role="status" className={status === 'error' ? 'code-status' : 'sr-only'}>
        {status === 'error' ? copy.copyError : status === 'copied' ? copy.copied : ''}
      </span>
    </div>
  )
}
