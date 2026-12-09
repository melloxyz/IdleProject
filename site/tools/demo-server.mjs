import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'

const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/demo.css', ['demo.css', 'text/css']],
  ['/demo.js', ['demo.js', 'text/javascript']],
])
const port = Number(process.env.IDLEPROJECT_CAPTURE_DEMO_PORT ?? 4217)
assert(Number.isInteger(port) && port > 0 && port <= 65535, 'Use a valid local port')

const server = createServer(async (request, response) => {
  const asset = files.get(request.url?.split('?')[0])
  if (!asset) {
    response.writeHead(404).end()
    return
  }

  const [file, type] = asset
  try {
    const bytes = await readFile(new URL(`../demo/${file}`, import.meta.url))
    response.writeHead(200, {
      'Content-Type': `${type}; charset=utf-8`,
      'Content-Security-Policy': "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'none'; base-uri 'none'",
      'X-Content-Type-Options': 'nosniff',
    }).end(bytes)
  } catch {
    response.writeHead(500).end('Demo file could not be read')
  }
})

server.listen(port, '127.0.0.1', () => console.log(`Fictional demo: http://127.0.0.1:${port}/`))
