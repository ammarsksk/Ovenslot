# Shared booking API contract

Set `BOOKING_API_URL` to the private HTTPS API Gateway endpoint for the OvenSlot booking service and `BOOKING_API_TOKEN` to the matching service credential. Store the token in your host's secret settings. The connector uses `POST` with a bearer authorization header and a JSON body. The dashboard should use its own authenticated entry point to the same booking logic.

Every request has an `action`, an opaque WhatsApp `customerId`, and a `requestId` equal to the incoming WhatsApp message ID. Keep those IDs private. Treat customer identity as opaque, since Meta can send a business-scoped user ID instead of a phone number. Use integer epoch milliseconds for times. Products are `plum-cake` (one 1 kg mould per unit, up to four) and `butter-cookies` (one tray per unit, up to three). These are the initial chat menu limits.

| Action | Additional fields | Successful response |
| --- | --- | --- |
| `options` | `product`, `quantity`, `pickupAt`, optional `orderId` and `orderVersion` for a change | `{"options":[{"id":"opaque-option-id","pickupAt":1924327800000}]}` |
| `confirm` | `product`, `quantity`, `optionId`, `pickupAt` | `{"result":"confirmed","order":{...}}` |
| `orders` | None | `{"orders":[...]}` |
| `change` | `orderId`, `orderVersion`, `product`, `quantity`, `optionId`, `pickupAt` | `{"result":"changed","order":{...}}` |
| `cancel` | `orderId`, `orderVersion` | `{"result":"cancelled","order":{...}}` |
| `waitlist` | `product`, `quantity`, `pickupAt` | `{"result":"waitlisted"}` |

Return at most three pickup options in chronological order, including any feasible later alternatives. Return an empty array when there are no feasible options. An option is advisory. Its ID and associated pickup time must be revalidated on confirmation. For `orders`, return at most five manageable orders owned by the caller. Each order has `id`, `product`, `quantity`, `pickupAt`, `status` and a positive integer `version`.

For expected booking conflicts return HTTP 200 with `{"result":"unavailable"}` for a sold-out or expired option, or `{"result":"stale_order"}` when the order is unavailable to the caller, its version changed or production started. Use `unavailable` for an expired waitlist deadline. Use standard non-2xx responses for access failures and service errors.

Persist the mutation result under the request ID in the same transaction as capacity, order and audit updates. Replay the same result for the same request ID. Verify ownership and the order version for changes and cancellations. For a move between batches, confirm capacity and open state before committing the release and reserve together. For a change within one batch, apply the net quantity difference once. Use schedule and batch conditions so that a delay repair and an order confirmation cannot overwrite each other.
