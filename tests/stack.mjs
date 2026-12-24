// Starts or stops a throwaway Supabase for the tests.
//
//   node tests/stack.mjs start   fresh database, every migration applied
//   node tests/stack.mjs stop    removes the containers and their data
//
// It works from a copy of supabase/ with its own project id and ports (553xx instead of 543xx), so it
// can run beside a development stack and never touches that one or a linked hosted project.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const work = path.join(root, 'node_modules', '.cache', 'chroniccare-test')
const envFile = path.join(work, 'env.json')

function supabase(args, { quiet = false } = {}) {
  const r = spawnSync('supabase', [...args, '--workdir', work], { encoding: 'utf8', cwd: work })
  if (r.error) throw new Error(`Could not run the Supabase CLI: ${r.error.message}`)
  if (r.status !== 0 && !quiet) {
    console.error((r.stdout + r.stderr).split('\n').slice(-40).join('\n'))
    throw new Error(`supabase ${args[0]} failed (exit ${r.status}). Is Docker running?`)
  }
  return r.stdout
}

function prepare() {
  const target = path.join(work, 'supabase')
  mkdirSync(target, { recursive: true })
  rmSync(path.join(target, 'migrations'), { recursive: true, force: true })
  cpSync(path.join(root, 'supabase', 'migrations'), path.join(target, 'migrations'), { recursive: true })
  const config = readFileSync(path.join(root, 'supabase', 'config.toml'), 'utf8')
    .replace(/^project_id = .*$/m, 'project_id = "chroniccare-test"')
    .replace(/^((?:shadow_)?port = )543(\d\d)$/gm, '$1553$2')
  if (!config.includes('project_id = "chroniccare-test"') || !config.includes('port = 55321')) {
    throw new Error('supabase/config.toml has changed: the test copy could not be isolated')
  }
  writeFileSync(path.join(target, 'config.toml'), config)
}

function stop() {
  rmSync(envFile, { force: true })
  if (existsSync(path.join(work, 'supabase', 'config.toml'))) supabase(['stop', '--no-backup'], { quiet: true })
}

function start() {
  prepare()
  stop() // leftovers of an interrupted run
  supabase(['start', '-x', 'studio,storage-api,imgproxy,realtime,edge-runtime,logflare,vector,postgres-meta,mailpit,supavisor'])
  const values = Object.fromEntries(
    [...supabase(['status', '-o', 'env']).matchAll(/^(\w+)="?([^"\r\n]*)"?/gm)].map((m) => [m[1], m[2]])
  )
  const env = {
    url: values.API_URL,
    anonKey: values.ANON_KEY ?? values.PUBLISHABLE_KEY,
    serviceKey: values.SERVICE_ROLE_KEY ?? values.SECRET_KEY,
  }
  if (!env.url || !env.anonKey || !env.serviceKey) throw new Error('supabase status did not return the URL and keys')
  writeFileSync(envFile, JSON.stringify(env))
  console.log(`Test database ready at ${env.url}`)
}

const command = process.argv[2]
if (command === 'start') start()
else if (command === 'stop') stop()
else {
  console.error('Usage: node tests/stack.mjs start|stop')
  process.exit(1)
}
