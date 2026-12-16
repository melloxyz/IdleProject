// Verification-only instrumentation. Match exactly once or fail the build.
export function instrumentFunction(source, name, marker) {
  const pattern = new RegExp('^function '+name+'\\([^\\n]*\\) \\{\\s*$', 'gm')
  const matches = [...source.matchAll(pattern)]
  if (matches.length !== 1) throw Error('Expected exactly one function: '+name)
  return source.replace(pattern, line => line.trimEnd()+'\n  globalThis.__idleProfile.'+marker+'++\n')
}

export function instrumentRenderer(source, file, variant) {
  if (!['before','after'].includes(variant)) throw Error('Unknown profile variant')
  if (file === 'Sidebar.tsx') {
    source = instrumentFunction(source,'AccountRow','rows')
    if (variant === 'after') source = instrumentFunction(source,'AccountMetricLabels','accountLabels')
  } else if (file === 'StatusBar.tsx') {
    // The exported function still matches the exact declaration after stripping export temporarily.
    const marker = 'export function StatusBar() {'
    if (source.split(marker).length !== 2) throw Error('StatusBar signature changed')
    source = source.replace(marker,marker+'\n  globalThis.__idleProfile.footer++')
    if (variant === 'after') source = instrumentFunction(source,'AggregateMetricLabels','aggregateLabels')
  } else if (file === 'App.tsx') {
    const args = ['metrics','document.hidden ? null : metrics']
    const markers = args.map(arg => 'const offMetrics = window.idleproject.onMetrics((metrics) => useAppStore.getState().setMetrics('+arg+'))')
    const matches = markers.flatMap((marker,index)=>Array(source.split(marker).length-1).fill(index))
    if(matches.length!==1)throw Error('Metrics listener changed')
    const index=matches[0]
    source=source.replace(markers[index],'const offMetrics = window.idleproject.onMetrics((metrics) => { useAppStore.getState().setMetrics('+args[index]+'); if(metrics!==null) globalThis.__idleProfile.received++ })')
    source = 'globalThis.__idleProfile = {rows:0,footer:0,accountLabels:0,aggregateLabels:0,received:0};\n'+source
  } else throw Error('Unexpected profile source')
  return source
}
