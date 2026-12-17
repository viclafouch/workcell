type ChatMarkdownProps = {
  text: string
}

export const ChatMarkdown = ({ text }: ChatMarkdownProps) => {
  return (
    <p dir="auto" className="typeset typeset-chat whitespace-pre-wrap">
      {text}
    </p>
  )
}
