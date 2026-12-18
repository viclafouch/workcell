import type {
  MCPEventStore,
  MCPEventSubscription
} from '@tanstack/ai-mcp/events'
import type { Database } from './database.ts'

type SubscriptionRow = { record: MCPEventSubscription }

export function createMcpEventStore(database: Database): MCPEventStore {
  return {
    get: async (key) => {
      const [row] = await database.query<SubscriptionRow>(
        'read an MCP event subscription by its key',
        'SELECT record FROM mcp_event_subscriptions WHERE key = $1',
        [key]
      )

      return row?.record
    },
    getById: async (id) => {
      const [row] = await database.query<SubscriptionRow>(
        'read an MCP event subscription by its id',
        'SELECT record FROM mcp_event_subscriptions WHERE id = $1',
        [id]
      )

      return row?.record
    },
    set: async (subscription) => {
      await database.query(
        'write an MCP event subscription',
        `INSERT INTO mcp_event_subscriptions (key, id, record) VALUES ($1, $2, $3)
         ON CONFLICT (key) DO UPDATE SET id = EXCLUDED.id, record = EXCLUDED.record`,
        [subscription.key, subscription.id ?? null, subscription]
      )
    },
    update: async (key, patch) => {
      await database.query(
        'update an MCP event subscription',
        `UPDATE mcp_event_subscriptions
         SET record = record || $2::jsonb, id = coalesce($3, id)
         WHERE key = $1`,
        [key, patch, patch.id ?? null]
      )
    },
    delete: async (key) => {
      await database.query(
        'delete an MCP event subscription',
        'DELETE FROM mcp_event_subscriptions WHERE key = $1',
        [key]
      )
    },
    list: async function* list() {
      const rows = await database.query<SubscriptionRow>(
        'list the MCP event subscriptions',
        'SELECT record FROM mcp_event_subscriptions ORDER BY key'
      )

      for (const { record } of rows) {
        yield record
      }
    }
  }
}
