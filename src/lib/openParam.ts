const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * The record id in a ?open=<id> deep link, or null when absent or not a UUID. The page still loads the
 * record under the user's RLS, so a valid-looking id for something they can't see just shows "not found".
 */
export function parseOpenId(raw: string | null): string | null {
  return raw !== null && UUID.test(raw) ? raw : null
}

/** A copy of the params with ?open= set (or removed for null). Every other parameter is kept. */
export function withOpenId(prev: URLSearchParams, id: string | null): URLSearchParams {
  const next = new URLSearchParams(prev)
  if (id) next.set("open", id)
  else next.delete("open")
  return next
}
