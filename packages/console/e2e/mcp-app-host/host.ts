import {
  AppBridge,
  PostMessageTransport
} from '@modelcontextprotocol/ext-apps/app-bridge'
import type { OpenPanelParams } from './host-window.ts'

window.toolCalls = []
window.openedLinks = []

window.openPanel = async ({
  html,
  result,
  answers,
  theme
}: OpenPanelParams) => {
  const frame = document.createElement('iframe')
  frame.title = 'Console'
  frame.sandbox.add('allow-scripts')
  document.body.append(frame)

  if (frame.contentWindow === null) {
    throw new Error('The frame of the panel has no window.')
  }

  const bridge = new AppBridge(
    null,
    { name: 'test-host', version: '1.0.0' },
    { openLinks: {}, serverTools: {} },
    { hostContext: { theme } }
  )
  bridge.oncalltool = async ({ name, arguments: input }) => {
    window.toolCalls.push({ name, arguments: input })
    const answer = answers[name]

    if (answer === undefined) {
      throw new Error(`The test host has no answer for ${name}.`)
    }

    return answer
  }
  bridge.onopenlink = async ({ url }) => {
    window.openedLinks.push(url)

    return {}
  }
  bridge.addEventListener('initialized', () => {
    void bridge.sendToolResult(result)
  })
  await bridge.connect(
    new PostMessageTransport(frame.contentWindow, frame.contentWindow)
  )
  frame.src = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
}
