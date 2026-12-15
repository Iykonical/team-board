// Throw this from any route or middleware; the error handler turns it
// into a JSON response with the given status code.
export class HttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
