import {
  createCollection,
  type Collection,
  type SyncConfig,
  type VirtualRowProps,
  type WithVirtualProps
} from '@tanstack/db'
import { createAtom, type ReadonlyAtom } from '@tanstack/store'

type SyncParams<Row extends object> = Parameters<
  SyncConfig<Row, string>['sync']
>[0]

export type LiveRows<Row extends object> = {
  rows: Pick<
    Collection<Row, string>,
    'subscribeChanges' | 'toArray' | 'toArrayWhenReady' | 'get'
  >
  failure: Pick<ReadonlyAtom<string | null>, 'get' | 'subscribe'>
}

type CreateLiveRowsParams<Row extends object> = {
  id: string
  getKey: (row: Row) => string
}

export type PlainRow<Row extends object> = Omit<
  WithVirtualProps<Row, string>,
  keyof VirtualRowProps
>

export function withoutVirtualProps<Row extends object>({
  $hasPendingWrites: _hasPendingWrites,
  $origin: _origin,
  $key: _key,
  $collectionId: _collectionId,
  ...row
}: WithVirtualProps<Row, string>): PlainRow<Row> {
  return row
}

function messageOf(error: unknown) {
  return Error.isError(error) ? error.message : String(error)
}

export function createLiveRows<Row extends object>({
  id,
  getKey
}: CreateLiveRowsParams<Row>) {
  let writer: SyncParams<Row> | null = null
  const failure = createAtom<string | null>(null)
  const rows = createCollection<Row, string>({
    id,
    getKey,
    startSync: true,
    gcTime: 0,
    sync: {
      rowUpdateMode: 'full',
      sync: (params) => {
        writer = params

        return () => {
          writer = null
        }
      }
    }
  })

  const replace = (next: readonly Row[]) => {
    if (writer === null) {
      return
    }

    writer.begin({ snapshot: true })

    for (const row of next) {
      writer.write({ type: 'insert', value: row })
    }

    void writer.commit()
    writer.markReady()
    failure.set(null)
  }

  const upsert = (row: Row) => {
    if (writer === null) {
      return
    }

    writer.begin()
    writer.write({
      type: rows.has(getKey(row)) ? 'update' : 'insert',
      value: row
    })
    void writer.commit()
  }

  const live: LiveRows<Row> = { rows, failure }

  return {
    live,
    replace,
    upsert,
    fail: (error: unknown) => {
      failure.set(messageOf(error))
    }
  }
}
