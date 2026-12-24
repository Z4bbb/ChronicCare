// Every check, on a fresh test database that is removed afterwards: npm run test:all
import { spawn } from 'node:child_process'

const run = (script) =>
  new Promise((resolve) => {
    const started = Date.now()
    let output = ''
    const child = spawn(`npm run --silent ${script}`, { shell: true })
    child.stdout.on('data', (d) => (output += d))
    child.stderr.on('data', (d) => (output += d))
    child.on('close', (code) => {
      console.log(`\n${code === 0 ? 'PASS' : 'FAIL'}  ${script}  (${Math.round((Date.now() - started) / 1000)} s)\n${output.trim()}`)
      resolve(code === 0)
    })
  })

const results = await Promise.all([run('lint'), run('typecheck'), run('test'), run('test:stack')])
if (results[3]) results.push(await run('test:db'), await run('test:e2e')) // in turn: they share the database
results.push(await run('test:stack:stop'))

const passed = results.every(Boolean)
console.log(passed ? '\nEverything passed.' : '\nSomething failed, see above.')
process.exit(passed ? 0 : 1)
