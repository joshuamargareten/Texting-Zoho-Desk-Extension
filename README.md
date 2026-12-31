# Texting for Zoho Desk

Send and receive text messages and pictures inside Zoho Desk. A customer's text opens a ticket. Your answer on the ticket is sent as a text.

![The Text Inbox in Zoho Desk, with a list of conversations and an open chat](docs/pictures/text-inbox.png)

It works with phone numbers on **SkySwitch** and **ChatServ**, and everything runs in your own Zoho account.

- **Set it up:** follow the steps below, from top to bottom. Plan about an hour.
- **Use it, or something does not work:** see the [knowledge base](docs/knowledge-base.md).
- **Change the code:** see the [notes for developers](docs/for-developers.md).

## Before you start

You need:

- [ ] An **administrator** login for Zoho Desk.
- [ ] For SkySwitch: a **Teklink API key** that starts with `tk_live_` (ask Teklink for it), and access to the **SkySwitch Phone Numbers portal**.
- [ ] For ChatServ: an **API token** and the long **channel ID**.
- [ ] Google Chrome or Microsoft Edge, on a computer.

Do you have a Zoho Desk sandbox? Set it up there first.

> **Keep these private:** your setup code, your API key and your webhook address. Never post them on GitHub or send them by text or chat.

## Step 1. Open the setup page

1. Download the **[setup page](https://github.com/joshuamargareten/Texting-Zoho-Desk-Extension/releases/latest/download/Texting-for-Desk-setup.html)**.
2. Open the downloaded file with a double click. It opens in your browser. It works on your computer only and sends nothing anywhere.
3. Under **Your setup code**, click **Copy the code** and save it in your password manager. You need it again for every update.

Leave this page open. You will come back to it in steps 2, 3 and 4.

## Step 2. Make a connection in Zoho Sigma

Sigma is where Zoho keeps extensions.

1. Open [sigma.zoho.com](https://sigma.zoho.com) and sign in with your Zoho login. If it asks for a workspace, create one with your company's name.
2. On the left, click **Connections**.
3. At the top, choose the service **Zoho Desk** and your organization.
4. On the left, click **Default Services**. Find **Zoho Desk** in the list and click it.
5. Click **Create Connection** and fill in the form:

   ![The connection form with the name filled in and the switch off](docs/pictures/zoho-connection.png)

   - **Connection Name:** `Texting for Desk`. The link name fills in by itself.
   - **Use Credentials Of Login User:** switch it **off**. The switch turns grey. The word next to it still says "Yes", and that is fine.
   - **Choose Scopes:** tick these nine. The magnifying glass on the right helps you find them.

     `Desk.tickets.ALL`, `Desk.contacts.READ`, `Desk.contacts.UPDATE`, `Desk.search.READ`, `Desk.settings.READ`, `Desk.basic.READ`, `Desk.basic.CREATE`, `Desk.extensions.ALL`, `Desk.automations.READ`

6. Click **Create And Connect**. A window opens:
   1. Choose your Zoho Desk organization and click **Submit**.
   2. Tick the box and click **Accept**.
   3. If Zoho asks you to verify that it is you, do that. Then click **Connect** in Sigma and accept once more.
7. The connection must now say **Connected**, with a green dot.
8. On the same page, under **Sample Code**, click **JSON**. Copy the whole text.
9. Paste it into the setup page, in the box **JSON sample of the connection**. It must say **Good**.

## Step 3. Put the connector in Zoho Catalyst

Catalyst runs the small program that passes texts between your phone company and Desk.

1. On the setup page, click **Download connector.zip**. Do not unzip it.
2. Open [catalyst.zoho.com](https://catalyst.zoho.com), sign in with the same Zoho login and open the console.
3. Create a new project.

   ![The Create Project window](docs/pictures/zoho-project.png)

   Use a **short** name such as `texting`. You cannot change it later, and a long name makes the address too long for SkySwitch.
4. In the project, open **Serverless**, then **Functions**, and click **Create Function**.
5. Click the tab **Editor** at the top of the window:

   ![The Create Function window on the Editor tab](docs/pictures/zoho-function.png)

   - **Function Type:** `Advanced I/O`
   - **Function Name:** `chatserv_connector` (exactly like this, also when you use SkySwitch)
   - **Stack:** `Node 24`
   - **Bundle:** choose the file **connector.zip**
6. Click **Create**.
7. Click the new function in the list and copy its **Invocation URL**.
8. Paste it into the setup page, in the box **Invocation URL**. It must say **Good**.

## Step 4. Upload the extension to Sigma

1. On the setup page, click **Download extension.zip**. Do not unzip it.
2. In [Sigma](https://sigma.zoho.com), click **Extensions** on the left, then **New Extension**.

   ![The New Extension form with Zoho Desk selected](docs/pictures/zoho-extension.png)

   - **Name:** `SMS for Desk`, the same name as on the setup page. You can rename it in Desk later.
   - **Description:** anything, for example `Text messages in Zoho Desk`.
   - **Service:** click the green chair, the second icon. Hold your mouse on an icon to see its name. It must be **Zoho Desk**.
   - **Upload source file as zip:** choose the file **extension.zip**. If you do not see this field, switch on **Upload Existing File**.
3. Tick the terms and click **Create**.
4. Click **Publish**. If it asks, choose **Private**. Leave **Enable for Multi-DCs** on **No**, and click **Publish** again.

## Step 5. Install it in Zoho Desk

1. On the extension's page in Sigma, copy the **Install URL** and open it.
2. Choose your Zoho Desk, and the departments and profiles that may use texting. Accept the terms and click **Install**.
3. In Desk, click the gear (**Setup**), then **Marketplace**, then **Installed Extensions**, and open **SMS for Desk**.
4. Click the tab **Connections**. Point at the **Zoho Desk** box and click **Connect**. Choose **the Desk you are installing in**, tick the box and click **Accept**. If you also have a sandbox, look closely: it is in the same list. With the wrong one the box turns green, but nothing works.

   **Do not skip this.** Without it, no text is sent or received.

## Step 6. Add your phone number

Stay in the extension and click the tab **Preference**.

1. **Test mode first.** Click **General**, then **Test mode**. Enter your own cell number and click **Save**. Now nobody else is texted by mistake.

   ![Test mode in the settings](docs/pictures/settings-test-mode.png)

2. **Your account.** Click **Accounts**, then **Add Account**. Choose your provider, enter a name and the key, and click **Save**. Then click **Test Connection**. It must say that the key was accepted.

   ![A new SkySwitch account in the settings](docs/pictures/settings-account.png)

3. **Your number.** Click **Channels**, then **Add Channel**. Click your account, enter a name and the phone number, and click **Save**.
4. **The webhook address.** In the same channel, open **Connection** and click **Show and copy**.

   ![The Connection section with the button Show and copy](docs/pictures/settings-connection.png)

   - **SkySwitch:** open the SMS Routing of your number in the Phone Numbers portal. Add the address as a URL in **two** places: under **Send Copies of INBOUND Messages To** and under **Send Copies of OUTBOUND Messages To**. Save.
   - **ChatServ:** add it as the number's **Message Activity Webhook**: POST, JSON, all messages.

## Step 7. Try it

1. Text your number from your cell. A new ticket opens in Desk.
2. Open the ticket, go to the tab **Texts** and answer. The text arrives on your cell.
3. Send a picture in both directions.
4. All good? Go back to **General > Test mode**, clear your number and click **Save**. Now it works for everyone.

Refresh Desk once if you do not see the new screens. If something does not arrive, open the tab **Log** in the settings. It says what happened to each text. Then look at [Something does not work](docs/knowledge-base.md#something-does-not-work).

## After the setup

- **Add a second administrator in Catalyst** (gear > Collaborators > Add or Assign), so texting does not depend on one person.
- **Read [Before you rely on it](docs/knowledge-base.md#before-you-rely-on-it)** about Catalyst's Production environment and cost.

## Update to a new version

1. Download the [newest setup page](https://github.com/joshuamargareten/Texting-Zoho-Desk-Extension/releases/latest/download/Texting-for-Desk-setup.html) and open it.
2. Replace the setup code with **the one you saved**. Enter the same JSON sample, Invocation URL and name as before.
3. Download both files.
4. **Catalyst first:** open the function, click the three dots, then **Update**. Choose connector.zip and save.
5. **Then Sigma:** open the extension and click the pencil. Choose extension.zip, tick the terms and click **Update**. Then click **Publish**.
6. **Then Desk:** open the extension under Installed Extensions, click **Update** and accept. Refresh Desk.

## License

You may use, copy and change this code under the [MIT License](LICENSE). It comes without any warranty. The two libraries in `extension/app/lib` have their own licenses: lamejs (LGPL-3.0) and mediabunny (MPL-2.0).
