# OvenSlot on AWS

Customers order and manage pickups in WhatsApp. The baker uses the website to manage products, daily limits, the baking queue, and support. Both read the same DynamoDB records. API Gateway and Lambda serve the dashboard and process webhooks, a FIFO SQS queue orders the WhatsApp replies, and EventBridge schedules notification delivery. Cognito controls dashboard access. Secrets Manager holds the existing Meta credentials. WhatsApp Cloud API delivers messages.

## Open the dashboard

Get the **DashboardUrl** from the OvenSlot CloudFormation stack outputs. Sign in with a Cognito user in the **Bakers** group. On the laptop, the provisioned demo login is in the ignored **.local/baker-login.txt** file when present.

1. **Days** lets you select a date and set the maximum number of orders for that day. A basket of several products counts as one order. Only published days can be booked. Set the limit to the current count to stop new orders or zero to unpublish an empty day. A kitchen closure or global pause overrides the daily limit. New bookings stop at the earlier of kitchen close and pickup close, less the minimum notice.
2. **Orders** shows the work in progress, followed by the numbered baking queue. Start with #1. **Manage** shows the customer's details and the next action. Choose **Start baking**, **Mark ready** when packed, then **Mark collected** at handover. Use **Closed** to look up completed, cancelled and missed pickups. Open a cancelled order to record a refund arranged separately. For a phone order, record WhatsApp permission only if the customer agreed.
3. **Kitchen** contains the menu, bookings, ovens and hours, bakery pickup location, and priority fees. Set the bakery address here. Customer addresses belong to individual orders. Choose a date to close it or remove its date button to reopen it. Times are in IST and prices in INR.
4. **Requests** shows open support tickets and the waitlist. The dashboard refreshes every five seconds while visible with no dialog open. The internal audit trail stays in DynamoDB.

## Customer flow

Send any opening message. Select **Book a pickup**, build a basket, choose Standard or Priority and select a day. Full dates appear as **Booked out** with no booking button. A waitlist request is separate and never guarantees a place. Add your name and address, review the price and select **Confirm & notify**. Pay at pickup and wait for the ready message before travelling. Use **My orders** to check status, change items or date before baking, cancel, or turn off pickup updates.

### How the queue works

Each date has a single order limit shared by phone, WhatsApp, standard, priority and waitlist confirmations. A quote lasts ten minutes and holds no capacity. Confirmation rechecks the date, capacity, menu and fee in a versioned DynamoDB transaction. A move either reserves the destination and releases the original together or leaves the original in place. Cancelling before baking releases one place. Baking, ready, collected, missed and cancelled after starting continue to count.

Work already baking stays first. Existing timed commitments keep their original deadlines. Pending daily orders follow, priority before standard. Within each group, OvenSlot tests alternate sequences and uses a reshuffled sequence when it reduces the number or severity of late orders; otherwise confirmation order wins. Changing days or priority joins the new queue at the end of that group. The baker can override the suggested sequence. Orders refresh every five seconds while the tab is visible with no dialog open.

Start and finish estimates are for the baker. Each order uses one oven selected by earliest availability. The plan includes the product quantity, units per load, bake time, turnaround, cooling and packing. Cooling and packing can overlap the next bake. **Optimized order** marks work moved from the normal confirmation sequence to reduce lateness. **Runs late** remains only when the best sequence found is still projected past closing or an existing promised time. Adjust limits to match real kitchen workload. Estimates are advisory and never create customer time choices.

On upgrade, set each day's limit under **Days**. The first limit counts existing orders. Old oven schedules no longer publish availability. Old unconfirmed quotes must be reselected.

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

Within 24 hours of the customer's last message, eligible updates can send as ordinary WhatsApp messages. Outside the window, Meta requires approved templates. Every allowed baker status transition queues a WhatsApp update for opted-in customers. Mark ready queues a notice immediately. The scheduled worker runs every minute. The AWS worker finds the corresponding approved English utility template on the Meta account. When approval is pending, it retries the queued update. Default template names use **ovenslot_** followed by the kind and **_v2** for status, ready, ready_early, reminder, delay_help, cancelled, refund and help. Delay and waitlist use **_v1**. You can also override names and languages through the **templates** map in the Meta secret. Each template body accepts two positional parameters. The first is the order reference and the second is event details. Each template uses quick replies in the same order as the in-chat choices. Delivery issues are counted on the dashboard.
