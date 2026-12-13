// The Notte client. Sessions are opened in lib/kin/browser.ts.
import { NotteClient } from "notte-sdk";
import { config } from "./config";

let client: NotteClient | undefined;
export function notte(): NotteClient {
  if (!config.notte.apiKey) throw new Error("Set NOTTE_API_KEY (https://console.notte.cc/apikeys).");
  return (client ??= new NotteClient({ apiKey: config.notte.apiKey }));
}
