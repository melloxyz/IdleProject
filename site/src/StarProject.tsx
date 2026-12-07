import { Star } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { copy, repository } from './site'

export function StarProject() {
  return (
    <Button variant="outline" size="sm" asChild>
      <a href={repository}><Star data-icon="inline-start" aria-hidden="true" />{copy.star}</a>
    </Button>
  )
}
