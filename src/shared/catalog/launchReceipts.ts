/** In-memory, bounded receipts for one explicit confirmation per app process.
 * Never evict accepted IDs: a delayed retry must not create another account.
 * No URLs, tokens or receipt data are written to disk.
 */
export const validLaunchId=(value:unknown):value is string =>
  typeof value==='string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value)

export class LaunchReceipts {
  private readonly entries=new Map<string,{fingerprint:string;applied:boolean}>()
  constructor(private readonly capacity=8192){}
  run(id:string,request:object,operation:()=>void):'applied'|'replayed' {
    if(!validLaunchId(id)) throw new Error('Invalid confirmation')
    const fingerprint=JSON.stringify(Object.entries(request).sort(([a],[b])=>a<b?-1:a>b?1:0))
    const prior=this.entries.get(id)
    if(prior) {
      if(prior.fingerprint!==fingerprint || !prior.applied) throw new Error('Confirmation already used')
      return 'replayed'
    }
    if(this.entries.size>=this.capacity) throw new Error('Confirmation limit reached; restart IdleProject')
    const receipt={fingerprint,applied:false}
    this.entries.set(id,receipt)
    operation()
    receipt.applied=true
    return 'applied'
  }
}
