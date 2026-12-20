# Local WhatsApp connector (original build)

> This is the original local connector and sample booking service that OvenSlot started with. It is kept here for reference and for running a local instance. For the current AWS system (customer ordering, baker dashboard and deployment) see the [main README](../README.md) and [AWS-OVENSLOT.md](../AWS-OVENSLOT.md).

The AWS dashboard, customer ordering, and deployment instructions are in [AWS-OVENSLOT.md](../AWS-OVENSLOT.md).

OvenSlot helps a home bakery check oven capacity before accepting a pickup. Customers use WhatsApp to choose a product and a pickup time, confirm or change an order, cancel, or join the waitlist. The booking service checks capacity again on confirmation. An unavailable change leaves the original reservation in place.

This repository contains the WhatsApp connector, DynamoDB-backed conversation history, a local sample booking service, a command-line demo, and an adapter for a shared booking API. The bakery dashboard, production AWS booking backend, delay recovery, and proactive waitlist offers are outside the current implementation.

## WhatsApp customer experience

The live bot uses native WhatsApp reply buttons and list messages for the complete customer journey:

- choose plum cake or butter cookies;
- choose a valid quantity from a list;
- select a quick pickup deadline or type another date and time;
- choose only pickup slots that the kitchen can safely fulfil;
- review and confirm before capacity is reserved;
- view, change or cancel an existing order; and
- join a waitlist when no safe slot is available.

Customers can type `MENU` or `ORDERS` at any time. Numeric and text replies remain available as a fallback when interactive controls are unavailable. Interactive messages are sent only as direct replies inside WhatsApp's customer-service window.

## Run the demo

Install Node.js 22.16 or newer, then install the AWS SDK dependencies.

```powershell
npm.cmd install
npm.cmd run demo
npm.cmd test
```

For a judge-ready walkthrough and live verification checklist, see [HACKATHON-DEMO.md](../HACKATHON-DEMO.md).

Start with `OVENSLOT`. Choose `1` for plum cake, enter a quantity, send the displayed date with `13:00`, choose a pickup option, and send `CONFIRM`. Use `ORDERS` to change or cancel a sample order. The demo uses fresh data on each run.

## Connect to WhatsApp

For a fresh installation, copy the example and open the new private configuration file.

```powershell
Copy-Item .env.example .env
```

Fill in the Meta app ID, app secret, access token, WhatsApp Business Account ID, phone number ID, and business phone number from your account. Use a private value for `META_VERIFY_TOKEN`. Set `WHATSAPP_MODE=dedicated` for an OvenSlot-only number. To test live welcome replies with bookings closed, set `WHATSAPP_CONNECTION_ONLY=true` and `WHATSAPP_SEND_ENABLED=true`.

## DynamoDB conversation history

Create a DynamoDB table with a string partition key named `phoneNumber`. The WhatsApp service stores one item per customer containing the current conversation `state`, a bounded `history`, `updatedAt` in epoch milliseconds, and `expiresAt` in epoch seconds. The default table name is `OvenSlotConversations` in `ap-south-1`.

```powershell
aws dynamodb create-table --table-name OvenSlotConversations --attribute-definitions AttributeName=phoneNumber,AttributeType=S --key-schema AttributeName=phoneNumber,KeyType=HASH --billing-mode PAY_PER_REQUEST --region ap-south-1
aws dynamodb update-time-to-live --table-name OvenSlotConversations --time-to-live-specification "Enabled=true,AttributeName=expiresAt" --region ap-south-1
```

Set `AWS_REGION`, `DYNAMODB_CONVERSATION_TABLE`, `CONVERSATION_TTL_DAYS`, and `CONVERSATION_HISTORY_LIMIT` as needed. Use the normal AWS credential provider chain or an attached IAM role; do not place AWS access keys in `.env`. The runtime identity only needs `dynamodb:GetItem` and `dynamodb:PutItem` on this table.

```powershell
npm.cmd start
```

The server listens on `127.0.0.1:3200` by default. To connect Meta to a local instance, expose that port with an HTTPS tunnel. For example, if ngrok is installed and authenticated, run this in a second terminal.

```powershell
ngrok http http://127.0.0.1:3200 --inspect=false
```

In your Meta app, enable WhatsApp’s `messages` webhook subscription and subscribe the app to the WhatsApp Business Account. Set the callback to `https://YOUR-PUBLIC-HOST/webhook/whatsapp` with the token from `.env`. If the app already has a default callback, an account-level override can direct a single-number account to OvenSlot.

```powershell
npm.cmd run whatsapp:route -- set "https://YOUR-PUBLIC-HOST/webhook/whatsapp" --apply --waba
npm.cmd run whatsapp:check
npm.cmd run whatsapp:local-status
```

The checker shows the active Meta callback and prints your WhatsApp entry link. From another phone, send `Hi` or `OVENSLOT` to test the welcome reply. Keep the app and tunnel online for live messages. [Meta webhook setup](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview) · [Meta webhook overrides](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/override)

## Booking modes

- **Connection test.** Enable `WHATSAPP_CONNECTION_ONLY` for a welcome reply with bookings closed.
- **Sample bookings.** Set `WHATSAPP_CONNECTION_ONLY=false`, `WHATSAPP_SEND_ENABLED=true`, and `ALLOW_LIVE_DEMO=true`, then list consenting tester phone numbers or business-scoped user IDs in `WHATSAPP_TEST_SENDERS`.
- **Shared booking service.** Set `BOOKING_API_URL` and `BOOKING_API_TOKEN` to your backend. See the [booking API contract](../BOOKING-API.md).

The sample server stores orders and reservations in SQLite and supports one product type per order. For a hosted instance, run one process and keep `DATA_DIR` on persistent storage. The included Dockerfile exposes port 3200 and uses `/app/data`.

## Optional shared number

Use `WHATSAPP_MODE=shared` and `BIMASATHI_WEBHOOK_URL` if you intentionally want to share a number with the existing BimaSathi connector. Messages prefixed with `OVENSLOT` go to OvenSlot. Other messages pass through to the configured webhook. The receiving service must verify the same Meta app secret. A local Meta-only credential importer is available as `npm.cmd run init:bimasathi -- PATH-TO-PRIVATE-ENV`.

## Webhook behavior

The server verifies Meta signatures against the original request body, queues accepted events, and deduplicates them by WhatsApp message ID. Booking mutations carry that same ID for retry safety. Free-form replies are sent within WhatsApp’s 24-hour service window. Outside that window, proactive messages require approved templates and the relevant opt-in. [Meta service messages](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages)
