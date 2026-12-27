# Patches

Each patch changes an installed TanStack package, so its source does not tell the whole story. A patch is a loan: it goes the day the package ships the same seam. The `tanstack-upgrade` skill tries to repay each one on every bump.

| Package | What the patch adds | Why Workcell needs it |
| -- | -- | -- |
| `@tanstack/ai-harness` | An input that lands while a session is released opens the session again | A reply sent as a worker falls asleep is never lost |
| | A message queued behind a turn that stops for an approval runs after the answer, the fix of [TanStack/ai#2592](https://github.com/TanStack/ai/pull/2592) | A message sent just before a worker asks for an approval is never lost |
| | `lazyToolsConfig` on a harness | The model finds the MCP tools by search, and pays for the ones it uses |
| | The time of each message, and the message of an accepted input, in the client view | The console shows when each thing happened, and a message as soon as it is sent |
| `@tanstack/ai-mcp` | A name, a title, annotations and a scope for each built-in tool of `createHarnessMcpServer`, its instructions, its extensions, and one thread per person | A client lists only the tools its person can call, and a worker shows as an MCP task. See [TanStack/ai#2555](https://github.com/TanStack/ai/discussions/2555), [#2563](https://github.com/TanStack/ai/issues/2563) and [#2564](https://github.com/TanStack/ai/discussions/2564) |
| `@tanstack/ai-sandbox` | `onStep`, called as each step of a new sandbox starts | Each step is named, timed and shown |
| | A clone that fails or is stopped throws, with the tail of its output | A stalled clone ends with its cause |
| | A setup command that is stopped throws, with the tail of its output | A step past its time limit ends with its cause |
| | `filter` on a clone | A large repository clones without its old files |
| `@tanstack/ai-skills` | `sources` on the skills plugin | A project serves its skills over MCP, beside the ones in its folders |
