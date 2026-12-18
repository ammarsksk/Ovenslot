# OvenSlot hackathon demo

This walkthrough demonstrates the working WhatsApp customer experience and the capacity protection behind it. Never show `.env`, access tokens, customer phone numbers or ngrok credentials in a recording.

## Before the demo

1. Confirm the DynamoDB table `OvenSlotConversations` is active in `ap-south-1`.
2. Start OvenSlot with `npm.cmd start`.
3. Start the HTTPS tunnel and keep both terminals open.
4. Run `npm.cmd run whatsapp:check` and confirm the active callback is the current tunnel.
5. Run `npm.cmd test` and keep the passing test summary ready for the technical evidence section.
6. In `.env`, keep `WHATSAPP_SEND_ENABLED=true`, `WHATSAPP_CONNECTION_ONLY=false`, `ALLOW_LIVE_DEMO=true`, and restrict `WHATSAPP_TEST_SENDERS` to consenting demo phones.

## Customer demonstration

Send `MENU` from an allowed tester phone. The customer should be able to complete the flow without typing anything else:

1. Tap **Order plum cake**.
2. Open **Choose quantity** and select **1 cake**.
3. Tap **Tomorrow, 1 PM**.
4. Choose the offered pickup slot.
5. Review the item and pickup time, then tap **Confirm order**.
6. Tap **View my orders**, choose the order, and show the **Change order** and **Cancel order** controls.

Explain that an offered slot is advisory until confirmation. The backend checks capacity again before creating the order, so two customers cannot both claim the final mould.

## Technical evidence

The automated suite demonstrates:

- signed Meta webhook verification and retry deduplication;
- native WhatsApp button and list payload handling;
- a full order completed through interactive IDs;
- exactly two successes when ten workers compete for two units;
- rejected changes leaving the original reservation unchanged;
- cancellation releasing capacity; and
- DynamoDB conversation history with bounded retention and TTL.

## Honest scope statement

The current live demo uses the local transactional SQLite booking service and DynamoDB for conversation state. The shared production booking API, baker dashboard, delay-repair engine and proactive waitlist offers remain the next implementation phase. Do not present those future components as already deployed.
