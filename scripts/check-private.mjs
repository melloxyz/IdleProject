import { execFileSync } from 'node:child_process'
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const privatePath = (p) => /(^|\/)(AGENTS\.md|\.agents|\.claude)(\/|$)/i.test(p)
const tracked = git('ls-files').split(/\r?\n/).filter(privatePath)
const history = git('log', '--all', '--format=', '--name-only').split(/\r?\n/).filter(privatePath)
if (tracked.length || history.length) {
  console.error('Private agent files present in tracked tree or reachable history')
  process.exit(1)
}
console.log('Private agent context excluded from tracked files and reachable history')
