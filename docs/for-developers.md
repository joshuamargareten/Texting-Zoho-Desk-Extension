# Notes for developers

Two-way SMS and pictures (MMS) in Zoho Desk tickets, through a custom channel. Works with ChatServ and with SkySwitch (through the Teklink API). A text opens a ticket, a reply on the ticket sends a text, and texts sent from other apps show on the same ticket.

## How it works

```
Customer's text -> provider's webhook -> connector -> Desk ticket
Agent's reply in Desk -> connector -> Desk (fills in the hidden key) -> provider -> customer
```

- **`extension/`** holds the screens: the Texts tab on a ticket, the Text Inbox, the panel on a contact and the settings. It is uploaded to Zoho Sigma.
- **`connector/`** is one Zoho Catalyst function (Advanced I/O, Node 24). It keeps no texts and no keys. It works in Desk with the approval the extension already has.
- **`functions/`** holds the texting rules, written in Zoho's Deluge: tickets, STOP, START, HELP, opt-in, automatic replies, footers. The connector runs them.
- **`customer/setup.html`** becomes one page that makes both upload files for a customer and explains every step.

The settings, the log and the conversation records are kept in the extension's own storage in Desk. One record there holds 4,000 characters, so each channel, template and business hours set has its own.

## Build

You need Node 18 or newer and Zoho's checker: `npm install -g zoho-extension-toolkit`.

```
node build.js own <your Catalyst function address>
```

The first run makes `private.json` with a new secret and asks you to add your `connection`. Take the values from the JSON tab of a Zoho Desk connection in Sigma:

```json
{
  "secret": "made for you",
  "connection": { "connectionLinkName": "textingfordesk", "connectionName": "Zoho Desk", "serviceName": "zoho_desk", "userAccess": false, "isUserDefinedService": false, "sharedBy": "your organization number" },
  "name": "the exact name of your extension in Sigma"
}
```

Then it makes `dist/connector.zip` for Catalyst and `dist/extension.zip` for Sigma. Always update both, the connector first.

**Never commit or share `private.json` or anything in `dist` except the setup page.** The secret in them signs every request to Desk.

## The setup page

```
node build.js customer
```

This makes `dist/Texting-for-Desk-setup.html`, the file that is attached to each release. It holds no secret of yours: the page makes a new one on the customer's computer. They need their own Sigma workspace and Catalyst project. The [setup steps](../README.md) explain it with pictures.

To release a version: run all tests, then `gh release create v<number> dist/Texting-for-Desk-setup.html`.

## Test

```
node test/test.js         the rules, with a pretend Desk and ChatServ
node test/connector.js    the built connector over HTTP (run "build.js own" first)
node test/background.js   opening the Texts tab by itself
node test/channel.js      finding our own channel, also when the app is renamed in Desk
node test/screens.js      a company's own Desk address, and names from the provider's app
node test/pack.js         the customer's files (run "build.js customer" first)
node test/preview.js      the screens with made-up data, on http://localhost:5055/inbox.html
```

## Add a texting provider

1. `extension/app/common.js`: add it to `PROVIDERS`, with its address, the name of its key and a harmless request that tests the key.
2. `functions/chatserv_reply.deluge`: how a text is sent, and what its refusals mean.
3. `functions/chatserv_incoming.deluge`: how its webhook looks.
4. `extension/plugin-manifest.json`: add its address to `whiteListedDomains`.

## Good to know

- The Desk connection needs its list of permissions (`scope`) in `plugin-manifest.json`. Without it, Desk leaves the connection out without an error. `pack.js` adds it.
- When the connection is missing, Desk answers 200 with a sentence instead of an error.
- SkySwitch looks after opt-in and opt-out itself, so the rules and screens do nothing about it there.
- SkySwitch's portal takes webhook addresses of up to 255 characters, so keep the Catalyst project name short.
- SkySwitch says "sent" and "delivered", but never "failed". A text without confirmation after 15 minutes is shown as "Sent, not confirmed".
- Every few minutes an open Desk page asks the connector to compare SkySwitch's list with the log and add texts that never arrived. ChatServ's API does not allow this.

## Libraries

`extension/app/lib` holds [lamejs](https://github.com/zhuker/lamejs) (LGPL-3.0) for voice notes and [mediabunny](https://github.com/Vanilagy/mediabunny) (MPL-2.0) for videos, with their licenses.
