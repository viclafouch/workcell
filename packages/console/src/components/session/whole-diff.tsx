import { useQuery } from '@tanstack/react-query'
import { getWorkerDiffQueryOpts } from '#/queries/workers.ts'
import { DiffReader } from './diff-reader.tsx'

type WholeDiffProps = {
  threadId: string
}

export const WholeDiff = ({ threadId }: WholeDiffProps) => {
  const diffQuery = useQuery(getWorkerDiffQueryOpts(threadId))

  return (
    <DiffReader
      diffQuery={diffQuery}
      readLabel="Read the whole diff"
      failure="The sandbox did not answer. Read it again once the worker is awake."
      missing="This worker has no sandbox open, so there is no diff to read."
      listLabel="Changed files of the branch"
    />
  )
}
