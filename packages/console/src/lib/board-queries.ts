import {
  and,
  caseWhen,
  coalesce,
  count,
  eq,
  inArray,
  isUndefined,
  not,
  sum,
  type Collection,
  type InitialQueryBuilder
} from '@tanstack/react-db'
import type { WorkerView } from '@workcell/core'
import { phasesOfTone } from '#/constants/worker-status.ts'

const FAILED_FIRST = 0

const WAITING_SECOND = 1

const RUNNING_THIRD = 2

const RESTING_LAST = 3

export const workersInProgressQuery = <Row extends WorkerView>(
  workers: Collection<Row, string>
) => {
  return (builder: InitialQueryBuilder) => {
    return builder
      .from({ worker: workers })
      .where(({ worker }) => {
        return not(eq(worker.phase, 'finished'))
      })
      .orderBy(({ worker }) => {
        return caseWhen(
          and(
            eq(worker.phase, 'idle'),
            not(isUndefined(worker.sandboxFailure))
          ),
          FAILED_FIRST,
          inArray(worker.phase, phasesOfTone('waiting')),
          WAITING_SECOND,
          inArray(worker.phase, phasesOfTone('running')),
          RUNNING_THIRD,
          RESTING_LAST
        )
      })
      .orderBy(({ worker }) => {
        return worker.startedAt
      }, 'desc')
      .select(({ worker }) => {
        return {
          threadId: worker.threadId,
          name: worker.name,
          topic: worker.topic,
          phase: worker.phase,
          outcome: worker.outcome,
          pullRequest: worker.pullRequest,
          sandboxFailure: worker.sandboxFailure
        }
      })
  }
}

export const doneThreadIdsQuery = <Row extends WorkerView>(
  workers: Collection<Row, string>,
  limit?: number
) => {
  return (builder: InitialQueryBuilder) => {
    const latestFirst = builder
      .from({ worker: workers })
      .where(({ worker }) => {
        return eq(worker.phase, 'finished')
      })
      .orderBy(({ worker }) => {
        return coalesce(worker.outcome?.changedAt, worker.startedAt)
      }, 'desc')

    return (
      limit === undefined ? latestFirst : latestFirst.limit(limit)
    ).select(({ worker }) => {
      return { threadId: worker.threadId }
    })
  }
}

export const doneTotalsQuery = <Row extends WorkerView>(
  workers: Collection<Row, string>
) => {
  return (builder: InitialQueryBuilder) => {
    return builder
      .from({ worker: workers })
      .where(({ worker }) => {
        return eq(worker.phase, 'finished')
      })
      .select(({ worker }) => {
        return {
          count: count(worker.threadId),
          spentUsd: sum(worker.spentUsd)
        }
      })
      .findOne()
  }
}
