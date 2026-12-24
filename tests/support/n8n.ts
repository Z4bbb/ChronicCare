import { readFileSync } from 'node:fs'
import path from 'node:path'
import { testEnv } from './client'

/**
 * A small stand-in for n8n: it reads a workflow file, follows its connections and runs its Code nodes,
 * expressions and conditions. Supabase, DeepSeek and Discord are replaced by the caller. It supports only
 * the node types these workflows use and stops on anything else, so a new kind of node cannot go untested.
 */
type Json = Record<string, unknown>
interface Item { json: Json }
interface Node { name: string; type: string; executeOnce?: boolean; parameters: Json }
interface Workflow { nodes: Node[]; connections: Record<string, { main?: ({ node: string }[] | null)[] }> }

export const loadWorkflow = (file: string): Workflow =>
  JSON.parse(readFileSync(path.resolve(import.meta.dirname, '../../workflows', file), 'utf8')) as Workflow

export interface Services {
  /** The rows of a Supabase table. */
  table: (name: string) => Json[]
  /** DeepSeek's answer to a prompt. */
  ai: (prompt: string) => string
}

export interface Run {
  prompt: string
  requests: { node: string; content: string }[]
  output: (node: string) => Item[]
  /** How often each database node queried Supabase. */
  queries: Record<string, number>
}

const evaluate = (code: string, scope: Json): unknown => new Function(...Object.keys(scope), `return (${code})`)(...Object.values(scope))

/** "={{ code }}" or "=text {{ code }} text", as n8n reads them. */
function expression(value: unknown, scope: Json): unknown {
  if (typeof value !== 'string' || !value.startsWith('=')) return value
  const body = value.slice(1).trim()
  if (body.startsWith('{{') && body.endsWith('}}')) return evaluate(body.slice(2, -2).trim(), scope)
  return body.replace(/\{\{([\s\S]*?)\}\}/g, (_, code: string) => String(evaluate(code, scope)))
}

export function runWorkflow(workflow: Workflow, trigger: string, services: Services): Run {
  const outputs = new Map<string, Item[]>()
  const run: Run = { prompt: '', requests: [], queries: {}, output: (n) => outputs.get(n) ?? [] }

  const execute = (node: Node, input: Item[]): Item[][] => {
    const each = node.executeOnce ? input.slice(0, 1) : input
    const p = node.parameters
    switch (node.type) {
      case 'n8n-nodes-base.scheduleTrigger':
        return [[{ json: {} }]]
      case 'n8n-nodes-base.supabase': // queries once per incoming item, like the real node
        run.queries[node.name] = each.length
        return [each.flatMap(() => services.table(p.tableId as string).map((json) => ({ json })))]
      case 'n8n-nodes-base.code': {
        const $input = { all: () => input, first: () => input[0] }
        const $ = (name: string) => ({ all: () => run.output(name), first: () => run.output(name)[0] })
        return [new Function('$input', '$', p.jsCode as string)($input, $) as Item[]]
      }
      case '@n8n/n8n-nodes-langchain.chainLlm':
        run.prompt = String(expression(p.text, { $json: input[0].json }))
        return [[{ json: { text: services.ai(run.prompt) } }]]
      case 'n8n-nodes-base.if': {
        const { conditions } = p.conditions as { conditions: { leftValue: string; rightValue: number; operator: { operation: string } }[] }
        if (conditions.length !== 1 || conditions[0].operator.operation !== 'gt') throw new Error('Unsupported condition')
        const yes = (expression(conditions[0].leftValue, { $json: input[0].json }) as number) > conditions[0].rightValue
        return yes ? [input, []] : [[], input]
      }
      case 'n8n-nodes-base.httpRequest': {
        const scope = { $json: input[0].json }
        const fields = (p.bodyParameters as { parameters: { name: string; value: string }[] } | undefined)?.parameters
        const body = p.jsonBody ? expression(p.jsonBody, scope) : Object.fromEntries(fields!.map((f) => [f.name, expression(f.value, scope)]))
        run.requests.push({ node: node.name, content: String((body as Json).content) })
        return [[]]
      }
      default:
        throw new Error(`No stand-in for ${node.type} (${node.name})`)
    }
  }

  const visit = (name: string, input: Item[]) => {
    const node = workflow.nodes.find((n) => n.name === name)
    if (!node) throw new Error(`Connection to a missing node: ${name}`)
    const branches = execute(node, input)
    outputs.set(name, branches[0])
    branches.forEach((items, i) => {
      if (items.length > 0) for (const next of workflow.connections[name]?.main?.[i] ?? []) visit(next.node, items)
    })
  }
  visit(trigger, [])
  return run
}

/** Sends a workflow's real HTTP requests to the test database instead of the hosted project. */
export async function runWorkflowRequest(file: string): Promise<Response[]> {
  const { url, serviceKey } = testEnv()
  const workflow = loadWorkflow(file)
  const targets = (workflow.connections['Schedule Trigger'].main?.[0] ?? []).map((c) => workflow.nodes.find((n) => n.name === c.node)!)
  return Promise.all(
    targets.map((n) => {
      const p = n.parameters as unknown as { url: string; method: string; jsonBody: string; headerParameters: { parameters: { name: string; value: string }[] } }
      return fetch(p.url.replace('https://YOUR-PROJECT.supabase.co', url), {
        method: p.method,
        body: p.jsonBody,
        headers: p.headerParameters.parameters.map((h): [string, string] => [h.name, h.value.replace('YOUR-SERVICE-ROLE-KEY', serviceKey)]),
      })
    })
  )
}
