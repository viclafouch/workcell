import { createServer, type Socket } from 'node:net'

export async function openStalledOrigin() {
  const sockets: Socket[] = []
  const server = createServer((socket) => {
    sockets.push(socket)
  })
  await new Promise<null>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve(null)
    })
  })
  const address = server.address()
  const port =
    typeof address === 'object' && address !== null ? address.port : 0

  return {
    origin: { url: `http://127.0.0.1:${port}/stalled.git`, ref: 'dev' },
    isReached: () => {
      return sockets.length > 0
    },
    release: async () => {
      for (const socket of sockets) {
        socket.destroy()
      }

      await new Promise<null>((resolve) => {
        server.close(() => {
          resolve(null)
        })
      })
    }
  }
}
