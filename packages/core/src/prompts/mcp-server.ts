import { TOOL_ERROR_CODES } from '#/orchestrator/tool-errors.ts'

export const MCP_SERVER_INSTRUCTIONS = [
  'This server drives the coding agents of a project: a bot that answers on its code and its work, and workers that each take one task to a merged pull request in a sandbox of their own.',
  'Only an allowed starter of the project starts, messages, answers or stops a worker. Any other caller gets a tool error, and can still ask the bot with chat.',
  `An error of a tool_*_worker tool opens with one of these codes, then says what to do next: ${TOOL_ERROR_CODES.join(', ')}.`,
  'Start with tool_list_workers to see what runs. tool_start_worker starts a worker that runs on its own and outlives this call, up to the budget its result gives: the same task sent again gives back the same worker. A worker that waits for a person shows its waits in tool_list_workers, each with its id: answer one with tool_answer_worker. A worker that sleeps with no wait and no pull request waits for your reply to its lastReply: answer it with tool_message_worker, which also steers a worker. tool_stop_worker stops its running turn.',
  'Follow a worker with tool_list_workers: a finished task shows its outcome there. A client that speaks MCP tasks gets a task from tool_start_worker, which follows the worker to its outcome.',
  'Ask the bot a question on the code or on the work with chat. Leave threadId out of every call: each person has a conversation of their own.'
].join('\n')
