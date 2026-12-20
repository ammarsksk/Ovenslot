<div align="center">

<img src="docs/images/banner.png" alt="OvenSlot: Never promise the same cake twice." width="100%">

<br>

**A WhatsApp ordering assistant and baking-queue planner for home bakers.**
Customers order in a chat. The baker gets a plan that fits the oven.

<br>

![WhatsApp](https://img.shields.io/badge/WhatsApp-Cloud%20API-25D366?style=for-the-badge&logo=whatsapp&logoColor=white)
![AWS](https://img.shields.io/badge/AWS-Serverless-FF9900?style=for-the-badge&logo=amazonwebservices&logoColor=white)
![DynamoDB](https://img.shields.io/badge/Amazon-DynamoDB-4053D6?style=for-the-badge&logo=amazondynamodb&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A5%2022.16-5FA04E?style=for-the-badge&logo=nodedotjs&logoColor=white)
![AWS Bharat Builds](https://img.shields.io/badge/AWS%20Bharat%20Builds-Winter%20Hacks-232F3E?style=for-the-badge)

[Why](#-why-ovenslot) ·
[See it](#-see-it-in-action) ·
[Features](#-features) ·
[Baking queue](#-the-baking-queue) ·
[Architecture](#-architecture-on-aws) ·
[Run it](#-run-it) ·
[Deploy](#-deploy-to-aws) ·
[Docs](#-more-docs)

</div>

<!-- Add your demo video here once it is on YouTube:
<p align="center"><a href="YOUR_YOUTUBE_LINK"><b>▶ Watch the 3-minute demo</b></a></p>
-->

---

## 🎄 Why OvenSlot

Every December, home bakers run their Christmas on WhatsApp. Orders arrive by chat, by call and through family. But an oven only has so many hours. Say yes once too often, and someone's plum cake isn't ready.

**OvenSlot checks the kitchen before it says yes.**

- **No app to install.** Customers just use WhatsApp.
- **Honest answers.** A full day shows as *Booked out*, and the customer can join a waitlist instead of getting a false yes.
- **A plan for the baker.** Every order gets a start and ready estimate, and the queue reorders itself when that avoids a late order.

---

## 🎬 See it in action

<div align="center">
<img src="docs/images/demo.gif" alt="Customer ordering on WhatsApp: pick a day, see Booked out, join a waitlist, share a location" width="720">
</div>

### The customer's side: WhatsApp

<img src="docs/images/whatsapp-flow.jpg" alt="WhatsApp flow: pick a day, join a waitlist, share location, my orders" width="100%">

### The baker's side: dashboard

<table>
<tr>
<td width="50%"><img src="docs/images/dashboard-queue.jpg" alt="Baking queue with start and ready times and the Optimized order tag"></td>
<td width="50%"><img src="docs/images/dashboard-days.jpg" alt="Calendar showing the daily order limit for each day"></td>
</tr>
<tr>
<td align="center"><sub><b>Baking queue</b>: start and ready time for every order</sub></td>
<td align="center"><sub><b>Days</b>: one daily limit shared by every way of ordering</sub></td>
</tr>
</table>

---

## ✨ Features

<table>
<tr>
<th width="33%">💬 For customers</th>
<th width="33%">🧁 For bakers</th>
<th width="33%">🛡️ Under the hood</th>
</tr>
<tr valign="top">
<td>

- Book a pickup in a few taps
- Build a basket of several products
- **Standard** or **Priority** booking
- Pick a day, and full days show as **Booked out**
- **Join a waitlist** instead of a false yes
- **Use my location**: confirm a street address, and the raw location is never saved
- **My orders**: check status, change, cancel, or turn pickup updates off
- Pay at pickup, with a ready message before travelling

</td>
<td>

- Live **baking queue** with start and ready times
- **Optimized order** tag when the queue is reshuffled to avoid a late order
- **Runs late** flag when no sequence can fit the day
- One tap each for **Start baking**, **Mark ready** and **Mark collected**, with an automatic WhatsApp update
- **Days** calendar with a daily order limit
- **Kitchen** settings: menu, ovens, hours, priority fee
- **Requests**: support tickets and the waitlist
- Add **phone orders** from the same daily pool
- Cognito sign-in, pixel-art winter theme

</td>
<td>

- Every booking, from WhatsApp or the dashboard, goes through **one versioned DynamoDB transaction** that rechecks capacity at the last moment
- Two customers, one last place: **exactly one gets it**
- Retries are safe and never book twice
- **SQS FIFO** keeps replies in order
- **EventBridge** schedules notifications every minute
- Signed Meta webhooks with deduplication by message ID
- Approved templates for updates outside WhatsApp's 24-hour window

</td>
</tr>
</table>

---

## 🔥 The baking queue

Each day has a single order limit, shared by phone, WhatsApp, standard, priority and waitlist confirmations. Within a day, OvenSlot plans the bake:

1. **Work already in the oven stays first.**
2. **Orders with a promised time** keep their deadlines.
3. **Priority orders** go ahead of standard ones.
4. OvenSlot then **tests alternative sequences**. If a reshuffle reduces late orders, it uses it and tags those orders **Optimized order**. Otherwise the confirmation order wins.
5. **Runs late** shows only if even the best sequence still finishes past closing or a promised time.

Estimates use the quantity, units per load, bake time, oven turnaround, cooling and packing. Cooling and packing can overlap the next bake. They are advice for the baker and never create time choices for customers.

<img src="docs/images/queue-optimizer.jpg" alt="Same two orders, two sequences: as confirmed the plum cake is ready at 11:25, too late; optimized, both orders are ready on time" width="100%">

---

## 🧱 Architecture on AWS

OvenSlot is fully serverless, so it scales with the Christmas rush and the baker never manages a server.

<img src="docs/images/architecture.jpg" alt="Architecture: WhatsApp and the dashboard call API Gateway and Lambda, which read and write DynamoDB; SQS FIFO orders the replies; EventBridge triggers scheduled updates" width="100%">

| Service | What it does here |
|---|---|
| **Amazon API Gateway** (HTTP API) | Receives WhatsApp webhooks and serves the dashboard API |
| **AWS Lambda** (3 functions) | API and booking logic, inbox processing, notification delivery |
| **Amazon DynamoDB** | Orders, days, capacity and conversation state, written through versioned transactions |
| **Amazon SQS FIFO** (2 queues) | Keeps WhatsApp replies and updates in order |
| **Amazon EventBridge** | Scheduled worker, every minute, for pickup and status updates |
| **Amazon Cognito** | Baker sign-in (hosted UI, authorization code with PKCE, **Bakers** group) |
| **Amazon Location Service** | Turns a shared WhatsApp location into a street address |
| **AWS Secrets Manager** | Holds the WhatsApp Cloud API credentials |
| **Amazon CloudWatch Logs** | Logs for every function |
| **AWS SAM** | The whole backend is one `template.yaml` |

### Why bookings can't collide

A quote lasts ten minutes and holds no capacity. On confirmation, a single versioned DynamoDB transaction rechecks the date, capacity, menu and fee. Moving an order either reserves the new day and releases the old one together, or leaves the original in place. Cancelling before baking releases the place.

---

## 🚀 Run it

You need **Node.js 22.16 or newer**.

```bash
npm ci
npm test
npm run dashboard:preview
```

Open the local dashboard URL that the preview prints. The preview runs on your machine only and resets its sample data every time you restart it.

---

## 🚢 Deploy to AWS

The backend and dashboard are deployed from `template.yaml` with the AWS SAM CLI. You also need a Meta WhatsApp Business app.

1. **Create a secret** in AWS Secrets Manager (same region) with these JSON keys: `phoneId`, `wabaId`, `appSecret`, `verifyToken`, `token`, `graphVersion`. An optional `testSenders` array limits incoming messages during a pilot. Keep secret values out of Git, the template and shell history.
2. **Deploy**:

   ```bash
   sam validate --lint --region ap-south-1
   sam build
   sam deploy --region ap-south-1 --stack-name ovenslot --resolve-s3 \
     --capabilities CAPABILITY_IAM \
     --parameter-overrides MetaSecretArn=YOUR_SECRET_ARN WhatsAppLive=false
   ```
3. **Open the dashboard** using `DashboardUrl` from the stack outputs. Deploy again with `DashboardCallback=THE_DASHBOARD_URL`, then sign in with a Cognito user in the **Bakers** group.
4. **Go live**: when the dashboard, health endpoint and webhook checks pass, redeploy with `WhatsAppLive=true`, then connect the verified callback to your WhatsApp account:

   ```bash
   npm run whatsapp:aws-cutover -- https://YOUR_API.execute-api.ap-south-1.amazonaws.com/webhook/whatsapp --apply
   ```

Full details, including notification templates, are in [AWS-OVENSLOT.md](AWS-OVENSLOT.md).

---

## 🗂️ Project layout

```text
template.yaml        AWS SAM template: API, Lambdas, DynamoDB, SQS, EventBridge, Cognito
src/aws/             Booking service, baking-queue planner (days.js), WhatsApp customer flow,
                     baker API, Amazon Location geocoding, notification worker
dashboard/           Baker dashboard (static site, Cognito sign-in)
scripts/             Dashboard preview, WhatsApp cutover and checks, demo
test/                Automated tests (node --test)
docs/                README images and the original local connector guide
```

---

## 📚 More docs

| | |
|---|---|
| [AWS-OVENSLOT.md](AWS-OVENSLOT.md) | The dashboard, customer flow, queue rules and AWS deployment in detail |
| [BOOKING-API.md](BOOKING-API.md) | Contract for the shared booking API |
| [HACKATHON-DEMO.md](HACKATHON-DEMO.md) | Demo walkthrough |
| [docs/LOCAL-CONNECTOR.md](docs/LOCAL-CONNECTOR.md) | The original local WhatsApp connector and sample booking service |

---

## 📝 Good to know

- Payment is **pay at pickup**. OvenSlot does not take payments.
- Start and ready times are **estimates for the baker**. Adjust daily limits to match real kitchen workload.
- A waitlist request never guarantees a place.

<div align="center">

<br>

Built for **AWS Bharat Builds · Winter Hacks** 🎅

*Customers order on WhatsApp. Bakers get a plan that fits the oven. OvenSlot never promises the same cake twice.*

</div>
