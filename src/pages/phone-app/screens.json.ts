// Every screen of the phone in "On the road" (OnTheRoad.astro), drawn at build time from the
// sample shop. The island (src/islands/phone-app.ts) fetches this when the section comes near.
import { phonePayload } from '../../lib/phone-app/render';

export function GET() {
  return new Response(JSON.stringify(phonePayload()), { headers: { 'Content-Type': 'application/json' } });
}
