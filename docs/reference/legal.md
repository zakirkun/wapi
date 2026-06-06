# Legal & terms

WAPI uses unofficial WhatsApp Web automation. This page exists so you can make an informed decision before deploying. None of this is legal advice — talk to a lawyer for your jurisdiction.

## What WAPI is, technically

WAPI runs Chromium and injects [`@wppconnect-team/wa-js`](https://github.com/wppconnect-team/wa-js) into a real WhatsApp Web session. Every send and every received event flows through that browser instance the same way it would for a human user. There is no Meta API key, no Business API account, no whitelist.

This is the same approach used by every other open-source WhatsApp library: Baileys, whatsapp-web.js, wppconnect. WAPI is a thin REST/anti-ban layer on top.

## What that means

- **WhatsApp does not endorse this.** Their Terms of Service forbid "unauthorized" automated access. Using WAPI is technically a ToS violation.
- **WhatsApp can ban your numbers at any time.** No appeals, no warnings, no recovery. Anti-ban (caps, warmup, mimicry, guards) reduces but does not eliminate this risk. Treat every number as expendable.
- **Reports from recipients are the most common ban trigger.** A handful of "Report spam" taps will flag a number regardless of how careful your sending is.
- **Bulk messaging without consent is the second-most common trigger.** WhatsApp's terms require recipient opt-in. WAPI ships an opt-out enforcement layer, but consent has to come from your side first.

## What WhatsApp's Business API offers instead

If your use case is commercial messaging at scale, the [WhatsApp Business Platform (Cloud API)](https://business.whatsapp.com/) is the supported path. You get:

- Approved templates (not subject to ban risk).
- High throughput (no per-number caps).
- Verified sender display names.
- Provider partners that handle scale, monitoring, deliverability.

The trade-offs are: vendor lock-in, per-message pricing, template review process, and you don't own the data layer.

WAPI exists for cases where the official API isn't a fit:

- Self-hosted, fully owned data plane.
- Single-number personal/SMB automation (CRM bots, support flow).
- Personal projects, internal tools, research.
- Markets where the official API isn't available or is impractical.

## Our position

WAPI is offered as-is for self-hosted use. We do not run the WhatsApp Web sessions for you, do not see your messages, and do not collect telemetry. The only thing we ship is open-source code.

We will not help you:

- Mass-enroll fake or stolen numbers.
- Harvest contacts from groups you don't operate.
- Build phishing or impersonation tooling.
- Bypass legitimate user blocks (the "Block" feature on WhatsApp).

These uses violate WhatsApp's terms, the [computer fraud laws](https://en.wikipedia.org/wiki/Computer_Fraud_and_Abuse_Act) of most jurisdictions, and most data protection regulations (GDPR, LGPD, CCPA, etc.). Do not deploy WAPI for them.

## Recipient privacy

You are responsible for the data you store. WAPI's defaults:

- Inbound media saved to disk under `MEDIA_DIR`.
- Inbound text saved to Postgres `Message.body`.
- Phone numbers (JIDs) saved as the contact key everywhere.

If you operate WAPI for clients in regulated jurisdictions:

- Disclose that messages, media, and metadata are processed by your server.
- Implement retention limits — purge old messages, rotate media on a schedule.
- Honor data subject requests — `DELETE /v1/sessions/:id` cascades all data; build narrower deletion endpoints for individual JIDs if your regulator requires it.
- Encrypt at rest. Postgres can do TDE; `MEDIA_DIR` should sit on an encrypted volume.

## Marketing / outbound use

If you're using WAPI for marketing or transactional outbound:

- Get explicit opt-in. Document it.
- Honor opt-outs immediately. WAPI's opt-out keyword auto-add is the floor, not the ceiling.
- Never message someone who hasn't interacted with your number recently.
- Never message phone numbers you scraped or bought.
- Personalize. Identical messages to a list is the surest path to a ban (and arguably the surest path to an angry recipient).

The [GSMA RCS Sender Guidelines](https://www.gsma.com/solutions-and-impact/technologies/messaging/) and [TCPA in the US](https://www.fcc.gov/general/telemarketing-and-robocalls) are useful baselines even though they predate WhatsApp.

## License

The WAPI source code is provided under the license in the repository's `LICENSE` file. Contributions welcome under the same license.

WAPI redistributes:
- [`@wppconnect-team/wppconnect`](https://github.com/wppconnect-team/wppconnect) — Apache-2.0
- [`@wppconnect-team/wa-js`](https://github.com/wppconnect-team/wa-js) — Apache-2.0
- [Hono](https://hono.dev/) — MIT
- [Prisma](https://prisma.io/) — Apache-2.0
- [BullMQ](https://docs.bullmq.io/) — MIT
- [sharp](https://sharp.pixelplumbing.com/) — Apache-2.0
- [pino](https://getpino.io/) — MIT
- [zod](https://zod.dev/) — MIT

This list isn't exhaustive — see `package.json` and `pnpm-lock.yaml`.

## Disclaimer

WAPI is provided **without warranty of any kind, express or implied**. The maintainers are not liable for:

- WhatsApp account bans, suspensions, or restrictions.
- Loss of data due to ban-state pauses or session deletion.
- Regulatory penalties resulting from your use of WAPI to message recipients.
- Any consequence of unauthorized or non-consensual messaging.

You agree to use WAPI only in compliance with applicable laws and the terms of services you depend on.

## Where to next

- [Operations / Deployment](../operations/deployment.md) — run WAPI in your own environment.
- [Anti-ban guide](../guides/anti-ban.md) — minimise (not eliminate) ban risk.
- [Opt-outs guide](../guides/opt-outs.md) — keep your sending honest.
