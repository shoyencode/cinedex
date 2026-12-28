/** A request we turn down, with a short word the interface turns into a sentence. It never quotes the request. */
export class Refused extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}
