import { createSocket } from 'node:dgram'
import { readFileSync } from 'node:fs'
import { createServer, type Socket } from 'node:net'
import { connect } from 'node:tls'

const [, configPath = '', dnsPort, httpsPort] = process.argv

const DNS_HEADER_BYTES = 12
const DNS_QUESTION_TAIL_BYTES = 5
const DNS_TYPE_OFFSET_FROM_QUESTION_END = 4
const DNS_ANSWER_BYTES = 16
const DNS_NO_ERROR_FLAGS = 33_152
const DNS_NO_SUCH_NAME_FLAGS = 33_155
const DNS_NAME_POINTER_TO_QUESTION = 49_164
const DNS_TYPE_A = 1
const DNS_CLASS_IN = 1
const DNS_TTL_SECONDS = 60
const IPV4_BYTES = 4
const DNS_ANSWER_COUNT_OFFSET = 6
const DNS_QUESTION_COUNT_OFFSET = 4
const DNS_FLAGS_OFFSET = 2
const ANSWER_TYPE_OFFSET = 2
const ANSWER_CLASS_OFFSET = 4
const ANSWER_TTL_OFFSET = 6
const ANSWER_LENGTH_OFFSET = 10
const ANSWER_ADDRESS_OFFSET = 12

type RelayConfig = {
  sandboxAddress: string
  hosts: readonly string[]
  proxyHost: string
  proxyPort: number
  serverName: string
  authority: string
  certificate: string
  privateKey: string
}

const TEXT_FIELDS = [
  'sandboxAddress',
  'proxyHost',
  'serverName',
  'authority',
  'certificate',
  'privateKey'
] as const satisfies (keyof RelayConfig)[]

function matchesText(value: unknown) {
  return typeof value === 'string'
}

function matchIsRelayConfig(value: unknown): value is RelayConfig {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  const fields = new Map<string, unknown>(Object.entries(value))
  const hosts = fields.get('hosts')

  return (
    TEXT_FIELDS.every((name) => {
      return matchesText(fields.get(name))
    }) &&
    typeof fields.get('proxyPort') === 'number' &&
    Array.isArray(hosts) &&
    hosts.every(matchesText)
  )
}

function readConfig() {
  const parsed: unknown = JSON.parse(readFileSync(configPath, 'utf8'))

  if (!matchIsRelayConfig(parsed)) {
    throw new Error(`The relay config at ${configPath} is incomplete.`)
  }

  return parsed
}

function readQuestion(query: Buffer) {
  const labels: string[] = []
  let offset = DNS_HEADER_BYTES

  while (offset < query.length && query[offset] !== 0) {
    const labelEnd = offset + 1 + (query[offset] ?? 0)
    labels.push(query.toString('latin1', offset + 1, labelEnd))
    offset = labelEnd
  }

  return { name: labels.join('.'), end: offset + DNS_QUESTION_TAIL_BYTES }
}

function matchesAHost(name: string, hosts: readonly string[]) {
  return hosts.some((hostname) => {
    return new URLPattern({ hostname }).test({ hostname: name })
  })
}

function addressRecord(address: string) {
  const record = Buffer.alloc(DNS_ANSWER_BYTES)
  record.writeUInt16BE(DNS_NAME_POINTER_TO_QUESTION, 0)
  record.writeUInt16BE(DNS_TYPE_A, ANSWER_TYPE_OFFSET)
  record.writeUInt16BE(DNS_CLASS_IN, ANSWER_CLASS_OFFSET)
  record.writeUInt32BE(DNS_TTL_SECONDS, ANSWER_TTL_OFFSET)
  record.writeUInt16BE(IPV4_BYTES, ANSWER_LENGTH_OFFSET)
  for (const [index, part] of address.split('.').entries()) {
    record.writeUInt8(Number(part), ANSWER_ADDRESS_OFFSET + index)
  }

  return record
}

function answerQuery(
  query: Buffer,
  { sandboxAddress, hosts }: Pick<RelayConfig, 'sandboxAddress' | 'hosts'>
) {
  const { name, end } = readQuestion(query)

  if (end > query.length || end < DNS_TYPE_OFFSET_FROM_QUESTION_END) {
    return null
  }

  const isKnown = matchesAHost(name, hosts)
  const hasAddress =
    isKnown &&
    query.readUInt16BE(end - DNS_TYPE_OFFSET_FROM_QUESTION_END) === DNS_TYPE_A
  const header = Buffer.alloc(DNS_HEADER_BYTES)
  query.copy(header, 0, 0, DNS_FLAGS_OFFSET)
  header.writeUInt16BE(
    isKnown ? DNS_NO_ERROR_FLAGS : DNS_NO_SUCH_NAME_FLAGS,
    DNS_FLAGS_OFFSET
  )
  header.writeUInt16BE(1, DNS_QUESTION_COUNT_OFFSET)
  header.writeUInt16BE(hasAddress ? 1 : 0, DNS_ANSWER_COUNT_OFFSET)
  const question = query.subarray(DNS_HEADER_BYTES, end)

  return Buffer.concat(
    hasAddress
      ? [header, question, addressRecord(sandboxAddress)]
      : [header, question]
  )
}

function readConfigOrNull() {
  try {
    return readConfig()
  } catch {
    return null
  }
}

function relayToProxy(socket: Socket) {
  const config = readConfigOrNull()

  if (config === null) {
    socket.destroy()

    return
  }

  const proxy = connect({
    host: config.proxyHost,
    port: config.proxyPort,
    servername: config.serverName,
    ca: config.authority,
    cert: config.certificate,
    key: config.privateKey
  })
  proxy.on('error', () => {
    socket.destroy()
  })
  socket.on('error', () => {
    proxy.destroy()
  })
  socket.pipe(proxy).pipe(socket)
}

const dns = createSocket('udp4')
dns.on('message', (query, sender) => {
  const config = readConfigOrNull()

  if (config === null || query.length < DNS_HEADER_BYTES) {
    return
  }

  const answer = answerQuery(query, config)

  if (answer !== null) {
    dns.send(answer, sender.port, sender.address)
  }
})
dns.bind(Number(dnsPort))
createServer(relayToProxy).listen(Number(httpsPort))
