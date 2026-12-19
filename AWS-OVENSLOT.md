# OvenSlot on AWS

Customers order and manage pickups in WhatsApp. The baker uses the website to manage products, oven capacity, bookings, delays, and support. Both read the same DynamoDB records. API Gateway and Lambda serve the dashboard and process webhooks, a FIFO SQS queue orders the WhatsApp replies, and EventBridge schedules notification delivery. Cognito controls dashboard access. Secrets Manager holds the existing Meta credentials. WhatsApp Cloud API delivers messages.

## Open the dashboard

Get the **DashboardUrl** from the OvenSlot CloudFormation stack outputs. Sign in with a Cognito user in the **Bakers** group. On the laptop, the provisioned demo login is in the ignored **.local/baker-login.txt** file when present.

1. **Orders** opens on active pickups for the selected date. Search by name, phone number, reference or item. Choose **Manage** to see the customer's name, phone and address, correct their details, or advance the order. Use **Closed** for completed, cancelled and missed pickups. Open **Details** on a cancelled order to record a refund arranged separately.
2. **Batches** shows the oven schedule for that date. Add a batch to publish capacity, including any spaces reserved for priority. Edit future unbooked batches or preview a delay and the affected pickups. Finished and closed batches are collapsed.
3. **Kitchen** contains the menu, bookings, ovens and hours, bakery pickup location, and priority fees. Set the bakery address here. Customer addresses belong to individual orders. Choose a date to close it or remove its date button to reopen it. Times are in IST and prices in INR.
4. **Requests** shows open support tickets and the waitlist. The dashboard refreshes every five seconds while visible with no dialog open. The internal audit trail stays in DynamoDB.

## Customer flow

Send an opening message such as “Hi” to display the main menu. Choose **Book a pickup**, select items and quantities, and choose **Standard pickup**, **Priority pickup**, or **Earliest pickup**. Select a pickup, then type your name and address in two separate messages when asked. You can change either on the review screen before confirming. These details are for the baker and do not turn pickup into delivery. Waitlist openings also require review and confirmation. **Earliest pickup** compares both booking types and displays the totals. **My orders** shows order status and the actions available for each booking. Use **Pickup updates** to opt in or out. **Get help** lets you choose a topic for the baker dashboard.

Priority customers can use protected capacity in a batch when it is still available, and the configured surcharge is shown before confirmation. Any unused protected space opens to standard customers at the configured release time. A confirmed booking keeps its units. Booking and cancellation update capacity atomically. Prices are quoted in INR and customers pay on pickup.

## Local preview and tests

    npm ci
    npm test
    npm run dashboard:preview

Open the local dashboard URL printed by the preview command. The loopback-only preview resets its sample data when restarted. The existing **npm start** command still starts the older local Meta connector. The AWS worker and baker dashboard are deployed from **template.yaml**.

## Deploy or update AWS

Use the authorized AWS CLI profile and a new or existing Secrets Manager entry in the same region. The secret is JSON with **phoneId**, **wabaId**, **appSecret**, **verifyToken**, **token**, and **graphVersion**. An optional **testSenders** array restricts incoming WhatsApp messages in a pilot. Update the secret through Secrets Manager, then redeploy to refresh Lambda environments. Keep secret values out of the template, Git, and shell history.

    sam validate --lint --profile ovenslot --region ap-south-1
    sam build
    sam deploy --profile ovenslot --region ap-south-1 --stack-name ovenslot --resolve-s3 --capabilities CAPABILITY_IAM --no-confirm-changeset --no-fail-on-empty-changeset --parameter-overrides MetaSecretArn=YOUR_SECRET_ARN WhatsAppLive=false

For a first deployment, get **DashboardUrl** from the stack outputs. Deploy again with **DashboardCallback=THE_DASHBOARD_URL** and the existing parameters. When the dashboard, AWS health endpoint, and webhook checks pass, redeploy with **WhatsAppLive=true**, then attach the verified HTTPS callback to the WhatsApp account. The command below verifies the phone and account ownership, confirms the AWS challenge and signed event, updates the existing phone- or account-level callback, and reads it back.

    npm run whatsapp:aws-cutover -- https://YOUR_API.execute-api.ap-south-1.amazonaws.com/webhook/whatsapp --apply

The AWS dashboard uses Cognito hosted sign-in, an OAuth authorization code with PKCE, and the **Bakers** group. Use Cognito to grant access to another user. The local preview is separate from the public sign-in flow.

## Notifications outside the WhatsApp conversation window

Within 24 hours of the customer's last message, eligible updates can send as ordinary WhatsApp messages. Outside the window, Meta requires approved templates. Every allowed baker status transition queues a WhatsApp update for opted-in customers. Ready events queue immediately, including before the scheduled pickup. The AWS worker finds the corresponding approved English utility template on the Meta account. When approval is pending, it retries the queued update. Default template names use **ovenslot_** followed by the kind and **_v2** for status, ready, ready_early, reminder, delay_help, cancelled, refund and help. Delay and waitlist use **_v1**. Kinds are **ready**, **reminder**, **delay**, **delay_help**, **waitlist**, **cancelled**, and **help**. You can also override names and languages through the **templates** map in the Meta secret. Each template body accepts two positional parameters. The first is the order reference and the second is event details. Each template uses quick replies in the same order as the in-chat choices. Delivery issues are counted on the dashboard.
