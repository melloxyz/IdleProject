// DI3: sandboxed own-shell notes and explicit reviewed exchange. No persistence service.
import {createNotes,limits,readSession,serializeSession,markdownSession,compactMarkdownSession} from './annotations.mjs'
const element=(tag,text,cls)=>{const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e}
function button(text,action){const b=element('button',text);b.type='button';b.addEventListener('click',action);return b}
export function createNotesPanel(host,{capture,changed}){
  const model=createNotes(),live=new Map()
  const panel=element('section',null,'di3-panel');panel.hidden=true;panel.setAttribute('aria-label','Inspector annotations')
  const header=element('div',null,'di3-header'),title=element('strong','Notes'),close=button('Close',()=>setOpen(false))
  header.append(title,close)
  const body=element('div',null,'di3-body'),status=element('p',null,'di3-status');status.setAttribute('role','status')
  panel.append(header,body,status);host.append(panel)
  let open=false,screen='list',selection=[],draft=null,review=null,imported=null,confirmAction=null,revision=0,importTicket=0
  let picker,add,group
  function tell(message){status.textContent=message}
  function row(...children){const el=element('div',null,'di3-row');el.append(...children);return el}
  function notice(text){body.append(element('p',text,'di3-hint'))}
  function invalidate(){revision++;review=null;imported=null;importTicket++;confirmAction=null}
  function sync(){title.textContent='Notes ('+model.session().notes.length+')';changed()}
  function render(){panel.classList.toggle('di3-editor-open',screen==='editor'||screen==='confirm'&&!!draft);if(screen==='editor'||screen==='confirm'&&!!draft){panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Annotation editor')}else{panel.removeAttribute('role');panel.setAttribute('aria-label','Inspector annotations')}if(screen==='list')list();else if(screen==='editor')editor();else if(screen==='review')reviewScreen();else if(screen==='import')importScreen();else if(screen==='confirm')confirmation();sync()}
  function setOpen(value){open=value;panel.hidden=!value;if(value)render();else changed()}
  function updateSelection(items){
    selection=items
    if(!open||screen!=='list'||!picker)return
    const selectedValue=picker.value
    const labels=items.map((item,i)=>({value:String(i),text:(i+1)+'. '+(item.kind==='region'?'Area':String(item.value.localName??'element').slice(0,32))}))
    const signature=JSON.stringify(labels)
    if(picker.dataset.signature!==signature){
      picker.dataset.signature=signature
      picker.replaceChildren(...labels.map(({value,text})=>{const o=element('option',text);o.value=value;return o}))
      if(labels.some(x=>x.value===selectedValue))picker.value=selectedValue
      else if(labels.length)picker.value=labels.at(-1).value
    }
    add.disabled=!items.length
    group.disabled=items.length<2||items.length>limits.targets
    picker.disabled=!items.length
  }
  function begin(items){
    if(draft){tell('Finish or cancel the current note first.');setOpen(true);return false}
    try{
      const targets=items.map(capture)
      if(!targets.length||targets.length>limits.targets||targets.some(t=>!t))throw Error()
      draft={id:null,title:'',note:'',items:[...items],targets}
      open=true;panel.hidden=false;screen='editor';render();body.querySelector('textarea')?.focus();return true
    }catch{tell('Select an eligible application element or area.');return false}
  }
  function beginEdit(note){
    draft={id:note.id,title:note.title,note:note.note,items:[],targets:note.targets}
    screen='editor';render();body.querySelector('textarea')?.focus()
  }
  function finish(){draft=null;screen='list';render()}
  function saveNote(){
    if(!draft)return
    try{
      if(draft.id)model.edit(draft.id,{title:draft.title,note:draft.note})
      else{
        const targets=draft.targets
        const n=model.add({title:draft.title,note:draft.note,targets})
        // Preserve capture-time metadata even if the target disappears before the note is saved.
        // Only retain a live reference if the original target is still eligible.
        live.set(n.id,draft.items.flatMap((item,i)=>{
          try{if(!item.value||!capture(item))return []}catch{return []}
          return [item.kind==='element'?{kind:'element',ref:new WeakRef(item.value),snapshot:targets[i]}:{kind:'region',value:item.value,snapshot:targets[i]}]
        }))
      }
      invalidate();tell('Note saved. Save a session file before closing the app.');finish()
    }catch{tell('Cannot save: check selection, text and session limits.')}
  }
  function ask(message,action,back='list'){
    confirmAction={message,action,back};screen='confirm';render()
  }
  function confirmation(){
    body.replaceChildren();notice(confirmAction.message)
    body.append(row(button('Confirm',()=>{const action=confirmAction.action;confirmAction=null;action()}),button('Cancel',()=>{const back=confirmAction.back;confirmAction=null;screen=back;render()})))
  }
  function cancelDraft(){
    if(!draft)return
    if(!draft.id&&!draft.title&&!draft.note){finish();return}
    ask('Discard this unsaved note edit?',()=>{tell('Edit discarded.');finish()},'editor')
  }
  function editor(){
    body.replaceChildren();notice('Captured target snapshots: '+draft.targets.length+'. No game content is collected.')
    for(const t of draft.targets){const d=t.source?.descriptor;notice(d?d.anchor+' ('+t.source.provenance+')':t.kind==='region'?'Area geometry':(t.tag??'Element')+' · source unknown')}
    const name=element('input');name.type='text';name.maxLength=limits.title;name.value=draft.title;name.setAttribute('aria-label','Note title');name.placeholder='Title (optional)'
    const note=element('textarea');note.maxLength=limits.note;note.value=draft.note;note.rows=4;note.setAttribute('aria-label','Requested change');note.placeholder='Describe the requested change'
    const counter=element('p',note.value.length+' / '+limits.note,'di3-hint')
    name.addEventListener('input',()=>{draft.title=name.value})
    const privacy=element('p',null,'di3-hint')
    const warn=()=>{privacy.textContent=/https?:\/\/|(?:password|senha|token|cookie|authorization|secret)\s*[:=]/i.test(draft.title+' '+draft.note)?'Potential private information detected. Review and redact before sharing.':''}
    name.addEventListener('input',warn)
    note.addEventListener('input',()=>{draft.note=note.value;counter.textContent=note.value.length+' / '+limits.note;warn()})
    warn()
    body.append(name,note,counter,privacy)
    notice('Do not include credentials, account details or private URLs in your note.')
    body.append(row(button('Save note',saveNote),button('Cancel edit',cancelDraft)))
  }
  function list(){
    body.replaceChildren();picker=element('select');picker.setAttribute('aria-label','Annotation target')
    add=button('Add note',()=>{const item=selection[Number(picker.value)];if(item)begin([item])})
    group=button('Group selected',()=>begin(selection))
    body.append(row(picker,add,group));updateSelection(selection)
    const session=model.session()
    if(!session.notes.length)notice('Select an app element or area to create a note.')
    for(const n of session.notes){
      const card=element('article',null,'di3-note');card.dataset.noteId=n.id
      const heading=element('strong','#'+n.number+' '+(n.title||'Untitled note'))
      const state=element('span','Historical snapshot','di3-note-state')
      state.dataset.noteState=n.id
      card.append(heading,state)
      const sources=n.targets.map(t=>t.source?.descriptor?.anchor??(t.kind==='region'?'Area geometry':'Source unknown'))
      card.append(element('p',sources.join('\n'),'di3-hint'),element('p',n.note,'di3-note-text'))
      card.append(row(button('Edit',()=>beginEdit(n)),button('Delete',()=>{model.remove(n.id);invalidate();render()})))
      body.append(card)
    }
    const undo=button('Undo',()=>{if(model.undo()){invalidate();render()}});undo.disabled=!model.canUndo()
    const clear=button('Clear notes',()=>ask('Delete all notes in this session? Undo is available.',()=>{model.clear();invalidate();screen='list';render()}))
    clear.disabled=!session.notes.length
    const reviewBtn=button('Review export',()=>{screen='review';review=null;render()});reviewBtn.disabled=!session.notes.length
    const fresh=button('New session',()=>ask('Start a new session? Unsaved notes and undo history will be discarded.',()=>{model.replace(createNotes().session());live.clear();invalidate();screen='list';render()}))
    body.append(row(undo,clear),row(reviewBtn,button('Open session',()=>{screen='import';imported=null;render()}),fresh))
    notice('Notes are kept in memory. Save JSON to reopen them in a later launch.')

  }
  function reviewScreen(){
    body.replaceChildren()
    notice('Review the complete payload before copying or saving. Your own text may contain private information.')
    const format=element('select');format.setAttribute('aria-label','Export format')
    for(const [value,label] of [['compact','Markdown (compact)'],['markdown','Markdown (detailed)'],['json','JSON (session)']]){const o=element('option',label);o.value=value;format.append(o)}
    const preview=element('textarea');preview.readOnly=true;preview.rows=8;preview.setAttribute('aria-label','Reviewed export')
    const generate=()=>{
      const kind=format.value
      review={kind,revision,text:kind==='json'?serializeSession(model.session()):kind==='compact'?compactMarkdownSession(model.session()):markdownSession(model.session())}
      preview.value=review.text;tell('Review the exact content below.')
    }
    if(review&&review.revision===revision)format.value=review.kind
    format.addEventListener('change',generate);generate()
    const valid=()=>review&&review.revision===revision&&preview.value===review.text
    const copy=button('Copy reviewed',async()=>{
      if(!valid())return
      try{if(!navigator.clipboard?.writeText)throw Error();await navigator.clipboard.writeText(review.text);tell('Reviewed content copied.')}
      catch{preview.focus();preview.select();tell('Clipboard unavailable. Use Ctrl+C to copy the selected preview.')}
    })
    const save=button('Save reviewed file',()=>{
      if(!valid())return
      try{
        const url=URL.createObjectURL(new Blob([review.text],{type:review.kind==='json'?'application/json':'text/markdown'}))
        const a=element('a');a.href=url;a.download='idleproject-ui-review.'+(review.kind==='json'?'json':'md')
        panel.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)
        tell('Download requested. Verify the file was saved; otherwise copy the preview manually.')
      }catch{preview.focus();preview.select();tell('Save unavailable. Copy the preview to a local text file.')}
    })
    body.append(format,preview,row(copy,save),button('Back to notes',()=>{review=null;screen='list';render()}))
  }
  function importScreen(){
    body.replaceChildren()
    notice('Choose a saved JSON file. Imported targets are historical and will not be attached automatically.')
    const file=element('input');file.type='file';file.accept='.json,application/json';file.setAttribute('aria-label','Open session JSON')
    const preview=element('textarea');preview.readOnly=true;preview.rows=7;preview.setAttribute('aria-label','Imported session preview')
    const apply=button('Replace session',()=>{
      if(!imported)return
      const value=imported
      ask('Replace current notes and undo history with this reviewed file?',()=>{model.replace(value);live.clear();invalidate();screen='list';tell('Session opened as historical snapshots.');render()},'import')
    });apply.disabled=!imported
    if(imported)preview.value=serializeSession(imported)
    file.addEventListener('change',async()=>{
      const ticket=++importTicket
      imported=null;apply.disabled=true;preview.value=''
      try{
        const chosen=file.files?.[0]
        if(!chosen||chosen.size>limits.bytes)throw Error()
        const result=readSession(new Uint8Array(await chosen.arrayBuffer()))
        if(ticket!==importTicket||screen!=='import')return
        imported=result;preview.value=serializeSession(result);apply.disabled=false;tell('Review imported contents before replacing your session.')
      }catch{if(ticket===importTicket)tell('Invalid, unsupported or oversized session file.')}
    })
    body.append(file,preview,apply,button('Back to notes',()=>{imported=null;importTicket++;screen='list';render()}))
  }
  function escape(closeList=false){
    if(!open||screen==='list'&&!closeList)return false
    if(screen==='confirm'){const back=confirmAction.back;confirmAction=null;screen=back;render()}
    else if(screen==='editor')cancelDraft()
    else if(screen!=='list'){screen='list';importTicket++;review=null;imported=null;render()}
    else setOpen(false)
    return true
  }
  panel.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();escape(true)}})
  return {
    setOpen,isOpen:()=>open,begin,escape,updateSelection,
    canAutoOpen:()=>!draft&&screen==='list',
    isEditing:()=>open&&!!draft,
    focusEditor:()=>{if(open&&screen==='editor')body.querySelector('textarea')?.focus({preventScroll:true})},
    count:()=>model.session().notes.length,
    invalidateRegions(){for(const items of live.values())for(const item of items)if(item.kind==='region')item.value=null;if(draft)draft.items=draft.items.map(item=>item.kind==='region'?{...item,value:null}:item)},
    pins(resolve){
      const result=[]
      const validIds=new Set(model.session().notes.map(n=>n.id))
      // Removed notes may be undone, but never retain unbounded live references.
      for(const id of live.keys())if(!validIds.has(id))live.delete(id)
      for(const n of model.session().notes){
        const items=live.get(n.id)??[]
        for(const item of items){
          const value=item.kind==='element'?item.ref?.deref():item.value
          if(!value)continue
          const b=resolve(item.kind,value,item.snapshot)
          if(!b){if(item.kind==='element')item.ref=null;else item.value=null;continue}
          result.push({number:n.number,rect:b,id:n.id})
        }
        const state=body.querySelector('[data-note-state="'+n.id+'"]')
        if(state){const count=result.filter(p=>p.id===n.id).length;const text=count?count+'/'+n.targets.length+' live target(s) · captured snapshot':'Historical snapshot';if(state.textContent!==text)state.textContent=text}
      }
      return result
    }
  }
}
