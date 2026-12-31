# Knowledge base: Texting for Zoho Desk

- [For agents](#for-agents)
- [For administrators](#for-administrators)
- [Something does not work](#something-does-not-work)
- [Before you rely on it](#before-you-rely-on-it)
- [Privacy and security](#privacy-and-security)

To install it, follow the [setup steps](../README.md).

## For agents

### Where do I find texts?

- **On the ticket:** open a text ticket. The **Texts** tab shows the whole conversation, also from the person's earlier tickets.
- **In the Text Inbox:** click **Text Inbox** at the top of Desk. If you do not see it, look under **More**. It lists all conversations with a search field and filters, such as *Unread* and *Waiting for our reply*.
- **On a contact:** the **Texts** panel on the contact's page.

![The Text Inbox](pictures/text-inbox.png)

### How do I answer?

Type at the bottom and click **Send**. Below your text you see what happened to it:

| You see | It means |
|---|---|
| Sending | The text is on its way. |
| A check mark | Your phone provider accepted the text. |
| Delivered | The text reached the phone. SkySwitch only. It can take a few minutes to show. |
| Sent, not confirmed | SkySwitch only. After 15 minutes there was still no proof that it arrived. The number may be wrong, or the person may have opted out. |
| Not sent | The text did not go out. The reason is shown. Click **Try again** when it is solved. |

### How do I text someone first?

Click **New text** in the Text Inbox and enter a name or a phone number. You can also start from the contact's page.

### Can I send pictures, voice notes and videos?

Yes, on SkySwitch numbers. Use the buttons beside the text field to attach a file, take a picture, or record a voice note or video.

- One file for each text, up to 600 KB. Larger photos are made smaller by themselves.
- Voice notes can be up to 90 seconds, videos up to 20 seconds.
- Send them from the Texts tab or the Text Inbox. Desk's own Reply box cannot send files as a text.

ChatServ numbers can receive pictures but cannot send them.

### How do I turn on an automatic reply?

In the Text Inbox, use the switch **Automatic reply**. Choose the number, the message and until when. This comes before any schedule your administrator made.

### What are templates?

Ready-made texts. Click the page icon beside the text field and pick one. `{name}`, `{number}` and `{agent}` are filled in for you.

## For administrators

The settings are in Desk under **Setup > Marketplace > Installed Extensions > SMS for Desk > Preference**. Only Desk administrators can change them.

![The channel list](pictures/settings-channels.png)

| Tab | What you do there |
|---|---|
| Channels | Add phone numbers and choose how each one works. |
| Accounts | Save the key of your texting provider. |
| Business hours | Make sets of open hours, or copy them from Desk. If you change them in Desk later, copy them again. |
| Templates | Write ready-made texts for all agents. |
| General | Test mode, typing indicator, dictation and more. |
| Log | See what happened to every text in the last 14 days. |

### Settings of a channel

- **Communication Modes:** receive and send, or only receive. On SkySwitch you also allow pictures here.
- **Tickets:** what happens when someone texts after their ticket was closed. Open a new ticket, reopen the old one for some hours, or always reopen it.
- **Automatic reply:** always, outside business hours, or during business hours. You also choose how long to wait before the same person gets it again.
- **Footer:** add a line such as "Reply STOP to opt out." to the first text, to automatic texts or to every text.

### Who takes care of STOP and START?

- **SkySwitch** does it itself. These texts do not come to Desk, and Desk cannot show who opted out. A text to someone who opted out is not delivered.
- **ChatServ:** Desk does it. After STOP, agents cannot text that person until they text START. You can also ask for permission before the first text, and set an answer to HELP.

### Reading the log

![The log](pictures/settings-log.png)

| Result | What it means |
|---|---|
| Added to Desk | A text came in and is on a ticket. |
| Sent outside Desk, added to Desk | Someone texted from ConnectUC or the ChatServ app. |
| Added late | The text did not arrive the normal way. The check that runs every few minutes found it. SkySwitch only, and only while someone has Desk open. |
| Not added: test mode… | Test mode is on and this number is not on the list. |
| Not added: this number is not in the settings | A text came for a phone number that has no channel. |
| Not sent: … | The text was refused. The reason follows. |
| Problem: … | Something went wrong in between. |

## Something does not work

| What happens | What to do |
|---|---|
| **I do not see the Texts tab or the Text Inbox** | Refresh Desk. Then check in the extension's **General Settings** that your department and profile may use it. |
| **"The connection to Desk was approved for a different organization"**, or **"Desk did not confirm this installation (422)"** | Open the extension's **Connections** tab. Point at **Zoho Desk**, click **Revoke**, then **Connect**, and choose the Desk you are in. A sandbox is a different organization. |
| **"An admin must choose the channel in the extension settings"** | Open the settings, **General**, **Channel in Desk**, and choose the channel of the extension. |
| **"Could not get the address"** | If the extension was just updated, refresh Desk (F5) first. Open the extension's **Connections** tab and connect **Zoho Desk**. Check that you uploaded connector.zip and extension.zip from the same setup page. |
| **Texts from customers do not arrive** | 1. Look in the **Log**. 2. Is test mode still on? 3. Is the webhook address saved at your provider, for this number? On SkySwitch it must be under **INBOUND**. |
| **Desk has contacts with the names of our agents** | That is how Desk shows who sent a text: one contact for each agent who texts. Do not delete or merge them. A text typed in Desk's own Reply box shows the name of whoever set up the connection. |
| **Texts sent from ConnectUC do not show** | On SkySwitch, add the webhook address under **OUTBOUND** too. If the person has no open ticket, switch on **Open a ticket when we text someone** in the channel's **Tickets** section. |
| **"SkySwitch did not accept the saved key"** | Enter the key again under **Accounts**. Use the one that starts with `tk_live_`. |
| **"The SkySwitch key is not allowed to send texts"** or **"This phone number is not allowed to send texts"** | Ask Teklink to enable texting for your account and number. |
| **"SkySwitch is receiving too many texts right now"** | SkySwitch takes one text a second. Wait a minute and try again. |
| **SkySwitch says the address is too long** | It takes up to 255 characters. Make a new Catalyst project with a shorter name, and paste its new Invocation URL into the setup page. Download and upload both files again. |
| **"Pictures can only be sent from the Texts tab or the Text Inbox"** | Someone used Desk's own Reply box. Send the picture from the Texts tab. |
| **A voice note or video does not play in Desk** | An internet filter on your computer may block it. It can still arrive on the phone. |
| **It stopped after an update** | Check the **Connections** tab. If **Zoho Desk** is not green, connect it again. Then make sure both files were updated, in Catalyst and in Sigma. |

Still stuck? Write down the time, the phone number and what the **Log** says, and send that to the person who gave you this extension. Do not send your setup code, API key or webhook address.

## Before you rely on it

### Development and Production in Catalyst

After the setup, the connector runs in Catalyst's **Development** environment. That is fine for trying it out, but Zoho does not promise that it is always up. For daily use, move it to **Production**:

1. In Catalyst, click **Deploy to Production** and follow the steps.
2. Copy the function's new Invocation URL. It has no `development` in it.
3. Paste it into the setup page, with your saved setup code, and download extension.zip again.
4. Upload it in Sigma, publish it, and update it in Desk.
5. In each channel, click **Show and copy** and replace the old webhook address at your provider.

### What does it cost?

You may have to pay for:

- **Zoho Catalyst:** it has a monthly free part that is enough for thousands of texts. If you use more, there is a minimum charge per month. See [Zoho's prices](https://catalyst.zoho.com/pricing.html).
- **Your texting provider:** ask them about their prices.

## Privacy and security

- Texts are kept in your Zoho Desk, on the tickets. The connector keeps no texts and no keys.
- Your API key is saved hidden in Zoho Desk. Nobody can read it back, not even you.
- The log keeps the first 80 characters of each text for 14 days, in your Zoho Desk.
- Your **setup code** ties your two files together. Whoever has it could act as your extension. Keep it, connector.zip and extension.zip private.
- The **webhook address** lets texts into your Desk. Treat it like a password.
- Dictation, if you switch it on, uses Google Chrome, which sends the spoken words to Google.
