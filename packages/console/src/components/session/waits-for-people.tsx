import { CircleQuestionMarkIcon, HandIcon } from 'lucide-react'
import type { SessionViewState } from '@tanstack/ai-harness/view'
import { Badge } from '#/components/ui/badge.tsx'
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle
} from '#/components/ui/item.tsx'

type WaitsForPeopleProps = {
  approvals: SessionViewState['approvals']
  questions: SessionViewState['questions']
}

export const WaitsForPeople = ({
  approvals,
  questions
}: WaitsForPeopleProps) => {
  const waits = [
    ...approvals.map(({ id, tool }) => {
      return {
        id,
        Icon: HandIcon,
        title: (
          <>
            Run <code>{tool}</code>?
          </>
        ),
        description:
          'The worker waits for a yes or a no. Answer it in the chat.'
      }
    }),
    ...questions.map(({ id, message }) => {
      return {
        id,
        Icon: CircleQuestionMarkIcon,
        title: message,
        description: 'Answer it in the chat.'
      }
    })
  ]

  if (waits.length === 0) {
    return null
  }

  return (
    <ul aria-label="It waits for a person" className="flex flex-col gap-2">
      {waits.map(({ id, Icon, title, description }) => {
        return (
          <Item
            render={<li />}
            key={id}
            variant="outline"
            size="sm"
            data-status="waiting"
          >
            <ItemMedia variant="icon">
              <Icon />
            </ItemMedia>
            <ItemContent>
              <ItemTitle>{title}</ItemTitle>
              <ItemDescription>{description}</ItemDescription>
            </ItemContent>
            <Badge
              variant="outline"
              data-status="waiting"
              className="status-pill"
            >
              Waits for you
            </Badge>
          </Item>
        )
      })}
    </ul>
  )
}
