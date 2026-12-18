# Start OvenSlot on Windows

Install Node.js 22.16 or newer. Extract this ZIP into an ordinary folder and open PowerShell in the extracted OvenSlot-WhatsApp folder. The supplied .env is already configured. Install the dependencies once with `npm.cmd install`.

Before processing live conversations, create the DynamoDB conversation table described in README.md and authenticate through an IAM role or the standard AWS credential provider chain.

Start the local server:

    npm.cmd start

To run the local sample booking demo, open a second PowerShell and run:

    npm.cmd run demo

For real WhatsApp replies, start the included tunnel in a separate PowerShell:

    .\.local\ngrok.exe http http://127.0.0.1:3200 --config=.local/ngrok.yml --inspect=false

Start only one instance of the tunnel for this ngrok account. If you are switching from another installation of OvenSlot, stop its server and tunnel first. Keep both processes running to receive WhatsApp messages. The package starts with OvenSlot welcome replies enabled and live bookings closed.

To verify the API and see the current webhook:

    npm.cmd run whatsapp:check
    npm.cmd run whatsapp:local-status

If the Meta callback ever needs to be configured again, use the address in .local/public-url.txt followed by /webhook/whatsapp, or use the new public address assigned to the tunnel. Follow the account-level webhook instructions in README.md.

This archive contains live Meta and ngrok credentials. Keep the ZIP, .env, and .local/ngrok.yml private. OvenSlot creates an empty database on first start.
