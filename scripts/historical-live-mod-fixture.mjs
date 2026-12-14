// Synthetic HTTPS fixture for the guarded historical native UI pilot.
// No external network requests, credentials, or game data.
import { createServer } from 'node:https'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes, createHash } from 'node:crypto'

const [mode, root] = process.argv.slice(2)
const origin = 'https://127.0.0.1:44333'
const allowed = new Set(['old-A', 'old-B', 'next-A', 'next-B'])
const panel = Buffer.from(JSON.stringify({ title: 'AS4 live panel receipt', text: 'Synthetic capability visible' }))
if (mode === 'package') {
  const manifest = Buffer.from(JSON.stringify({
    schemaVersion: 1, id: 'example.as4-probe', version: '1.0.0',
    engine: '>=0.4.0 <1.0.0', name: { en: 'AS4 synthetic panel' },
    description: { en: 'Static diagnostic only' },
    scope: { kind: 'game', origins: [origin] }, permissions: ['panel.render'],
    files: [{ path: 'panel.json', size: panel.length, sha256: createHash('sha256').update(panel).digest('hex') }]
  }))
  writeFileSync(join(root, 'synthetic.idleext'), JSON.stringify({ format: 1, entries: [
    { path: 'manifest.json', base64: manifest.toString('base64') },
    { path: 'panel.json', base64: panel.toString('base64') }
  ] }), { flag: 'wx' })
} else if (mode === 'serve') {
  const phase = () => existsSync(join(root, 'phase.txt')) ? readFileSync(join(root, 'phase.txt'), 'utf8').trim() : ''
  const markers = Object.fromEntries(['A', 'B'].map(id => [id, randomBytes(24).toString('hex')]))
  let pending = null
const recordMacTrace = (kind) => {
  if (process.platform !== 'darwin') return
  const name = phase()
  if (allowed.has(name)) writeFileSync(join(root, name + '-' + kind), '')
}
  const server = createServer({
    key: readFileSync(join(root, 'leaf.key')),
    cert: readFileSync(join(root, 'leaf.pem')),
    minVersion: 'TLSv1.2'
  }, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    if (req.headers.host !== '127.0.0.1:44333') { res.writeHead(400).end(); return }
    const current = phase()
    if (!allowed.has(current)) { res.writeHead(404).end(); return }
    if (req.method === 'GET' && req.url === '/') {
    recordMacTrace('http')
      const id = current.at(-1), old = current.startsWith('old-')
      const cookie = req.headers.cookie || ''
      const cookies = cookie.split(';').map(x => x.trim()).filter(x => x.startsWith('as4live='))
      const correct = old ? cookies.length === 0 : cookies.length === 1 && cookies[0] === 'as4live=' + markers[id]
      const nonce = randomBytes(24).toString('hex')
      pending = { current, nonce, correct }
      if (old) res.setHeader('Set-Cookie', 'as4live=' + markers[id] + '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=3600')
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'nonce-" + nonce + "'; connect-src 'self'")
      res.end('<!doctype html><title>AS4 HTTPS fixture</title><p>Synthetic game</p><script nonce="' + nonce + '">fetch("/receipt",{method:"POST",body:JSON.stringify({nonce:"' + nonce + '",secure:window.isSecureContext&&location.origin==="' + origin + '"})})</script>')
      return
    }
    if (req.method === 'POST' && req.url === '/receipt') {
      let data = '', oversized = false
      req.on('data', chunk => { if (data.length + chunk.length > 1024) oversized = true; else data += chunk })
      req.on('end', () => {
        try {
          const value = JSON.parse(data)
          if (oversized || !pending || pending.current !== current || phase() !== current || value.nonce !== pending.nonce) throw Error('stale receipt')
          const result = { phase: current, secure: value.secure === true, isolatedCookie: pending.correct, ok: value.secure === true && pending.correct }
          pending = null
          writeFileSync(join(root, current + '.json'), JSON.stringify(result), { flag: 'wx' })
          res.writeHead(204).end()
        } catch { res.writeHead(400).end() }
      })
      return
    }
    res.writeHead(404).end()
  })
  server.on('secureConnection', () => recordMacTrace('tls-ok'))
server.on('tlsClientError', (error) => {
    recordMacTrace('tls-error')
    const code = error.code
    if (process.platform === 'darwin' && typeof code === 'string' && /^(?:ERR_SSL_[A-Z0-9_]{1,80}|ECONNRESET)$/.test(code)) {
      writeFileSync(join(root, 'tls-error-code.txt'), code)
    }
  })
server.on('error', () => { process.exitCode = 1 })
  server.listen(44333, '127.0.0.1', () => writeFileSync(join(root, 'ready.txt'), 'ready', { flag: 'wx' }))
  const timer = setInterval(() => {
    if (existsSync(join(root, 'stop.txt'))) {
      clearInterval(timer)
      server.close(() => process.exit(0))
      server.closeAllConnections()
    }
  }, 250)
} else throw Error('Expected package or serve mode')
