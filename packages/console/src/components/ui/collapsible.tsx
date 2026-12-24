import { Collapsible as CollapsiblePrimitive } from '@base-ui/react/collapsible'

type CollapsibleProps = CollapsiblePrimitive.Root.Props

const Collapsible = ({ ...props }: CollapsibleProps) => {
  return <CollapsiblePrimitive.Root data-slot="collapsible" {...props} />
}

type CollapsibleTriggerProps = CollapsiblePrimitive.Trigger.Props

const CollapsibleTrigger = ({ ...props }: CollapsibleTriggerProps) => {
  return (
    <CollapsiblePrimitive.Trigger data-slot="collapsible-trigger" {...props} />
  )
}

type CollapsibleContentProps = CollapsiblePrimitive.Panel.Props

const CollapsibleContent = ({ ...props }: CollapsibleContentProps) => {
  return (
    <CollapsiblePrimitive.Panel data-slot="collapsible-content" {...props} />
  )
}

export { Collapsible, CollapsibleTrigger, CollapsibleContent }
