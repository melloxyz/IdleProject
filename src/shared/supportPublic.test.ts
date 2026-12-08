import { describe, expect, it } from 'vitest'
import { buildSupportReport, REPORT_LIMITS, serializeSupportReport } from './supportBundle'
import { emptySupportDraft } from './support'
import { publicIssueDestination, serializePublicReport, validatePublicHandoffRequest, validatePublicReviewRequest } from './supportPublic'
const id='12345678-1234-4234-8234-123456789abc'
const report=()=>buildSupportReport({draft:{...emptySupportDraft('bug'),summary:'Falha ao carregar',description:'Tela em branco',expected:'Abrir jogo',steps:'Abrir uma aba'},selection:{}})
describe('F4 public report contract',()=>{
  it('routes only known categories to exact official fixed form URLs',()=>{
    for(const [kind,name] of [['bug','bug-report.yml'],['suggestion','feature-request.yml'],['other','other-feedback.yml']]){
      expect(publicIssueDestination(kind)).toBe('https://github.com/melloxyz/IdleProject/issues/new?template='+name)
    }
    for(const bad of ['constructor','__proto__','bug&body=secret','https://example.invalid',null,{}])expect(publicIssueDestination(bad)).toBeNull()
  })
  it('separates public preparation from local export and rejects injected destination or format',()=>{
    const local={draft:{...emptySupportDraft('bug'),summary:'Title',description:'Detail'},selection:{}}
    const valid=validatePublicReviewRequest({...local,purpose:'public'})
    expect(valid?.purpose).toBe('public')
    expect(valid?.selection).toEqual({metadata:false,events:false,context:false,extensions:false})
    for(const bad of [local,{...local,purpose:'local'},{...local,purpose:'public',format:'json'},{...local,purpose:'public',url:'https://evil.invalid'},{...local,purpose:'public',selection:{events:'true'}}])
      expect(validatePublicReviewRequest(bad)).toBeNull()
  })
  it('requires explicit public consent and rejects extra caller-controlled values',()=>{
    expect(validatePublicHandoffRequest({id,acknowledged:true})).toEqual({id,acknowledged:true})
    for(const bad of [{id},{id,acknowledged:false},{id,acknowledged:'true'},{id,acknowledged:true,url:'https://example.invalid'},{id,acknowledged:true,content:'private'},{id:id+'\n',acknowledged:true}])expect(validatePublicHandoffRequest(bad)).toBeNull()
  })
  it('serializes only validated selected context and keeps deterministic UTF8 content',()=>{
    const r=report()!
    const md=serializePublicReport(r)!
    expect(md).toContain('Falha ao carregar')
    expect(md).toContain('Tela em branco')
    expect(md).not.toContain('## Metadata')
    expect(md).not.toContain('## Diagnostics')
    expect(md).toBe(serializePublicReport(r))
    expect(new TextEncoder().encode(md).length).toBeLessThanOrEqual(REPORT_LIMITS.bytes)
    expect(serializePublicReport({...r,hidden:'private'})).toBeNull()
    expect(serializePublicReport({...r,description:'token=secret123'})).toBeNull()
  })
  it('uses indented literal blocks so user text cannot break Markdown structure',()=>{
    const hostile='~~~\n```\n## Injected\n![img](//evil.invalid/x)\n<details>\n@someone #123\n\tmore'
    const r=buildSupportReport({draft:{...emptySupportDraft('bug'),summary:'@someone #123',description:hostile},selection:{}})!
    const md=serializePublicReport(r)!
    expect(md).toContain('    ~~~\n    ```\n    ## Injected')
    expect(md).toContain('    ![img](//evil.invalid/x)')
    expect(md).toContain('    @someone #123')
    expect(md).not.toMatch(/^## Injected$/m)
    expect(md).not.toMatch(/^@someone/m)
    expect(md).not.toMatch(/^<details>/m)
  })
  it('normalizes CRLF and Unicode line separators before delimiting',()=>{
    const r=buildSupportReport({draft:{...emptySupportDraft('other'),summary:'Title',description:'a\r\nb\rc\u2028d\u2029e'},selection:{}})!
    expect(serializePublicReport(r)).toContain('    a\n    b\n    c\n    d\n    e')
  })
  it('includes selected canonical context, with no original private fields',()=>{
    const r=buildSupportReport({
      draft:{...emptySupportDraft('bug'),summary:'Falha',description:'token=privateValue'},
      selection:{metadata:true,extensions:true,events:true},
      metadata:{version:'0.4.28',platform:'win32',arch:'x64',username:'privateUser'},
      extensions:[{id:'idleproject.hello',version:'1.0.0'}],
      events:[JSON.stringify({at:'2026-12-07T10:00:00.000Z',event:'game-load-failed',code:-105,accountId:'privateAccount'})]
    },new Date('2026-12-07T10:30:00.000Z'))!
    const md=serializePublicReport(r)!
    expect(md).toContain('## Metadata')
    expect(md).toContain('0.4.28')
    expect(md).toContain('## Diagnostics')
    expect(md).toContain('GAME-001')
    expect(md).toContain('idleproject.hello')
    expect(md).toContain('[redacted credential]')
    expect(md).not.toContain('private')
    expect(md).toContain('## Automatic redactions\n\n    1')
  })
  it('rejects Markdown that exceeds the final byte cap without truncation',()=>{
    const r=report()!
    const large={...r,description:'界\n'.repeat(4000),expected:'界\n'.repeat(4000),steps:'界\n'.repeat(4000)}
    expect(serializeSupportReport(large,'json')).not.toBeNull()
    expect(serializePublicReport(large)).toBeNull()
  })
})
