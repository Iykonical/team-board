import { createServer } from "node:http";
import { createApp } from "./app.ts";
import { prisma } from "./db.ts";
import { env } from "./env.ts";
import { attachRealtime, closeRealtime } from "./realtime.ts";

// Express handles HTTP; Socket.io shares the same server and port for WebSockets.
const server = createServer(createApp());
attachRealtime(server);

server.listen(env.PORT, () => {
  console.log(`API listening on http://localhost:${env.PORT}`);
});

// Finish in-flight requests and close sockets and database connections on shutdown.
async function shutdown() {
  await closeRealtime();
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
