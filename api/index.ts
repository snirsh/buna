import { createApplication, configuration } from "../server/index.ts";
import type { IncomingMessage, ServerResponse } from "node:http";

let application: ReturnType<typeof createApplication> | undefined;
export default async function handler(
  request: IncomingMessage,
  response: ServerResponse,
) {
  try {
    application ??= createApplication(configuration());
    const app = await application;
    await app.handler(request, response);
  } catch {
    application = undefined;
    if (response.headersSent) {
      response.end();
      return;
    }
    response.writeHead(503, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    response.end(
      JSON.stringify({
        error:
          "Bună could not connect to its database. Please try again shortly.",
      }),
    );
  }
}
