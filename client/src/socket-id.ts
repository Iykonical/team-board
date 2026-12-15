// The open socket's id, sent with API requests as X-Socket-Id so the server
// doesn't echo our own changes back to this tab. Set by RealtimeProvider.
let current: string | undefined;

export const getSocketId = () => current;
export const setSocketId = (id: string | undefined) => {
  current = id;
};
