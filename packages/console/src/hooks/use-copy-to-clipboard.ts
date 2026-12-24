import React from 'react'

export const useCopyToClipboard = (feedbackMs: number) => {
  const [hasCopied, setHasCopied] = React.useState(false)

  React.useEffect(() => {
    if (!hasCopied) {
      return
    }

    const timeout = setTimeout(() => {
      setHasCopied(false)
    }, feedbackMs)

    return () => {
      clearTimeout(timeout)
    }
  }, [hasCopied, feedbackMs])

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      return
    }

    setHasCopied(true)
  }

  return { hasCopied, copy }
}
