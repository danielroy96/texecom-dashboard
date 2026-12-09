// What Nitro and h3 auto-import on the server, enough for the route table and body parsing.
Object.assign(globalThis, {
  createError: (o: { statusCode: number, statusMessage: string }) => Object.assign(new Error(o.statusMessage), o),
})
