import type { Request } from "express";

// The socket id of the browser tab that sent this request, if it sent one.
// Used to skip echoing a change back to the tab that made it.
export function originSocket(req: Request): string | undefined {
  const id = req.get("x-socket-id");
  return id && id.length <= 64 ? id : undefined;
}
