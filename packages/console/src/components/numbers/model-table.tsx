import {
  createColumnHelper,
  tableFeatures,
  useTable
} from '@tanstack/react-table'
import type { WorkerView } from '@workcell/core'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '#/components/ui/table.tsx'
import { formatUsd } from '#/lib/money.ts'
import { byModel, formatRatio, modelName } from '#/lib/numbers.ts'

type ModelRow = ReturnType<typeof byModel>[number]

const features = tableFeatures({})

const helper = createColumnHelper<typeof features, ModelRow>()

const columns = helper.columns([
  helper.accessor('model', {
    header: 'Model',
    cell: ({ getValue }) => {
      const model = getValue()

      return (
        <span className="font-medium wrap-anywhere">
          {model === undefined ? 'Not recorded' : modelName(model)}
        </span>
      )
    }
  }),
  helper.accessor('tasks', {
    header: 'Tasks',
    cell: ({ getValue }) => {
      return <span className="tabular-nums">{getValue()}</span>
    }
  }),
  helper.accessor('costPerTask', {
    header: 'Per task',
    cell: ({ getValue }) => {
      return <span className="tabular-nums">{formatUsd(getValue() ?? 0)}</span>
    }
  }),
  helper.accessor('interventionsPerTask', {
    header: 'Interventions',
    cell: ({ getValue }) => {
      return (
        <span className="tabular-nums">{formatRatio(getValue() ?? 0)}</span>
      )
    }
  })
])

type ModelTableProps = {
  tasks: readonly WorkerView[]
}

export const ModelTable = ({ tasks }: ModelTableProps) => {
  const table = useTable({ features, columns, data: byModel(tasks) })

  return (
    <Table className="table-fixed">
      <TableHeader>
        {table.getHeaderGroups().map((group) => {
          return (
            <TableRow key={group.id}>
              {group.headers.map((header) => {
                return (
                  <TableHead key={header.id}>
                    {header.isPlaceholder ? null : (
                      <table.FlexRender header={header} />
                    )}
                  </TableHead>
                )
              })}
            </TableRow>
          )
        })}
      </TableHeader>
      <TableBody>
        {table.getRowModel().rows.map((row) => {
          return (
            <TableRow key={row.id}>
              {row.getAllCells().map((cell) => {
                return (
                  <TableCell key={cell.id} className="whitespace-normal">
                    <table.FlexRender cell={cell} />
                  </TableCell>
                )
              })}
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}
