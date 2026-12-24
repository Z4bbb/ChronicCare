import { readFileSync } from 'node:fs'
import path from 'node:path'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export const PASSWORD = 'local-tests-only'
export const mail = (name: string) => `${name}@example.com`

interface TestEnv {
  url: string
  anonKey: string
  serviceKey: string
}

/** The test database's address and keys. Refuses anything that is not on this computer. */
export function testEnv(): TestEnv {
  const file = path.resolve(import.meta.dirname, '../../node_modules/.cache/chroniccare-test/env.json')
  let env: TestEnv
  try {
    env = JSON.parse(readFileSync(file, 'utf8')) as TestEnv
  } catch {
    throw new Error('The test database is not running. Start it with: npm run test:stack')
  }
  if (new URL(env.url).hostname !== '127.0.0.1') throw new Error(`Refusing to test against ${env.url}: not a local database`)
  return env
}

const options = { auth: { persistSession: false, autoRefreshToken: false } }

export const anonClient = (): SupabaseClient => createClient(testEnv().url, testEnv().anonKey, options)
/** Bypasses row-level security. For preparing and inspecting data, and for acting as n8n. */
export const serviceClient = (): SupabaseClient => createClient(testEnv().url, testEnv().serviceKey, options)

export interface Person {
  id: string
  db: SupabaseClient
}

export async function signIn(name: string): Promise<Person> {
  const db = anonClient()
  const { data, error } = await db.auth.signInWithPassword({ email: mail(name), password: PASSWORD })
  if (error) throw error
  return { id: data.user.id, db }
}

/** The data of a query that must succeed. */
export async function ok<T>(query: PromiseLike<{ data: T; error: { message: string; code?: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await query
  if (error) throw new Error(`${error.code ?? ''} ${error.message}`)
  return data as NonNullable<T>
}

export const hours = (n: number) => new Date(Date.now() + n * 3_600_000).toISOString()
