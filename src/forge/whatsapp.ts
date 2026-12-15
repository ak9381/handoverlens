// Forge webtrigger for the holdpoint-whatsapp Worker. Webtriggers are public and unauthenticated by Forge, so every
// call is checked against the shared HMAC secret in WhatsAppDesk.whatsappWebhook before anything is read or written.
// There is no user: it runs with the app's rights, and the crew member is the phone on the work order.
import { webTrigger, type WebTriggerRequest, type WebTriggerResponse } from '@forge/api';
import { WhatsAppDesk } from '../service/whatsapp';
import { KvsStore } from './kvsStore';
import { memoStore } from '../service/memoStore';
import { ForgeJira } from './jira';
import { ForgeConfluence } from './confluence';

export const WHATSAPP_TRIGGER = 'hl-whatsapp';

export const whatsappDesk = (mode: 'user' | 'app') =>
  new WhatsAppDesk({ store: memoStore(new KvsStore()), jira: new ForgeJira(mode), confluence: new ForgeConfluence(mode), webhookUrl: () => webTrigger.getUrl(WHATSAPP_TRIGGER) });

export async function whatsappHook(req: WebTriggerRequest): Promise<WebTriggerResponse> {
  const res = await whatsappDesk('app').whatsappWebhook({ method: req.method, body: req.body, headers: req.headers });
  // Only the status reaches the log: never the body, a phone number or a header.
  console.log(`whatsapp webtrigger: ${res.statusCode}`);
  return res;
}
