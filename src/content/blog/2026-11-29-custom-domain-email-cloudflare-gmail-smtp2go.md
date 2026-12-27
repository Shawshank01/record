---
title: "Custom Domain Email with Cloudflare and SMTP2GO"
description: "Forward custom domain email to Gmail with Cloudflare, and send through SMTP2GO from Apple Mail or Thunderbird."
pubDate: 2026-11-29
tags:
  - Cloudflare
  - Domain Names
  - Email
  - Gmail
  - SMTP2GO
---

You can send and receive email on your own domain using a personal Gmail inbox with the free tiers of Cloudflare Email Routing and SMTP2GO. For personal use, you only need to pay to register and renew the domain. This guide covers Apple Mail and Thunderbird, with SPF, DKIM and DMARC for outbound authentication. Other clients can use the same setup if they can connect to Gmail over IMAP and assign a separate SMTP server to a custom sender address.

## How the Architecture Works

- **Cloudflare Email Routing** forwards incoming messages to Gmail for free. It supports up to [200 routing rules per domain](https://developers.cloudflare.com/email-service/platform/limits/#email-routing) and a catch-all rule.
- **Gmail** stores your forwarded messages and makes them available to your mail client over IMAP.
- **SMTP2GO** relays outgoing messages from your verified domain. Its [free plan](https://support.smtp2go.com/hc/en-gb/articles/223087947-Free-Plan) allows 1,000 emails per month and delivers up to 200 per day.
- **Your mail client** reads the Gmail inbox and sends through SMTP2GO with your custom address in the `From` header.

## Prerequisites

- A registered domain name with access to your registrar's nameserver settings.
- A free Cloudflare account to manage your domain's DNS and Email Routing.
- A personal Gmail account.
- Apple Mail on macOS/iOS or Thunderbird on your desktop.

## Step 1: Move DNS to Cloudflare

Cloudflare Email Routing requires Cloudflare DNS. If your domain already uses Cloudflare DNS, skip to Step 2. Otherwise, add your domain to Cloudflare before changing its nameservers.

1. Log in to your Cloudflare dashboard, click **Add domain**, select **Connect a domain**, enter your domain and choose the **Free** plan.
2. Review the records Cloudflare imports and copy any missing DNS records your existing services still need, such as txt records. Note the two `Cloudflare nameservers` assigned to your domain, you will need them later.
3. If **DNSSEC Records** is enabled, remove the old `DS` record at your registrar and [wait for its TTL to expire](https://developers.cloudflare.com/dns/dnssec/#migrate-to-cloudflare-with-dnssec-active) before switching nameservers. A cached `DS` record can make your domain fail to resolve after the switch.
4. Replace the current nameservers at your registrar with the two `Cloudflare nameservers`.
5. Wait for the Cloudflare zone to show **Active**. [Some registrars take up to 24 hours](https://developers.cloudflare.com/dns/zone-setups/full-setup/troubleshooting/) to publish the change. Generally speaking, though, it only takes a few minutes. If you previously used DNSSEC, you can re-enable it using Cloudflare's new `DS` record after the old nameserver records have expired from cache. If you haven't got one yet, you can create the record in Cloudflare later.

## Step 2: Set Up Cloudflare Email Routing

Once your domain is active on Cloudflare, set up inbound mail forwarding before registering for SMTP2GO—SMTP2GO blocks sign-ups from free consumer domains like `@gmail.com` and requires a working custom domain address for account activation.

1. In the Cloudflare dashboard, go to **Compute → Email Service → Email Routing → Destination Addresses**. Add your Gmail address and verify it using the link Cloudflare sends.
2. If the domain uses another inbound mail provider, keep the old mailbox open during the cutover. Remove that provider's apex `MX` records in **DNS → Records**, then enable Email Routing and create rules for all addresses you want to keep receiving at. [Cloudflare's migration guidance](https://developers.cloudflare.com/email-service/configuration/domains/#move-to-email-routing-from-another-provider)
3. In **Email Routing**, choose your domain. Cloudflare adds the routing `MX` records and the SPF and DKIM records it needs. If you already have an SPF record at the root, follow [Cloudflare's guidance on merging SPF records](https://developers.cloudflare.com/email-service/configuration/domains/).
4. Under **Routing Rules**, enable the **Catch-all** rule, or select **Create routing rule**, enter the prefix you want, select your domain, choose **Send to an email**, and select your verified Gmail address. The **Catch-all** rule handles addresses with no explicit match. [Cloudflare's routing guide](https://developers.cloudflare.com/email-service/get-started/route-emails/)

> [!TIP]
> Send a test message to `<prefix>@yourdomain.com` from a different email account, such as an iCloud or Outlook address. Some providers suppress messages that appear to come from the destination account itself.

## Step 3: Set Up Outbound SMTP2GO

1. Sign up for the free plan at [SMTP2GO](https://www.smtp2go.com/) using `<prefix>@yourdomain.com` and click the activation link forwarded to your Gmail inbox.
2. In the SMTP2GO dashboard, go to **Sending → Verified Senders → Sender domains** and add `yourdomain.com`.
3. Add the three `CNAME` records SMTP2GO provides in Cloudflare under **DNS → Records**, each set to **DNS only**. One delegates the return-path subdomain for SPF, one enables DKIM signing for your domain, and one is for link tracking. Click **Verify** in SMTP2GO. [SMTP2GO's Cloudflare DNS guide](https://support.smtp2go.com/hc/en-gb/articles/360022578154-DNS-Setup-for-Cloudflare)
4. Go to **Sending → SMTP Users**, click **Add SMTP user**, and set a username and password for your mail client. [SMTP2GO's SMTP user guide](https://support.smtp2go.com/hc/en-gb/articles/13645646122777-SMTP-User-Authentication)
5. Use `mail.smtp2go.com` (or `mail-eu.smtp2go.com` for the European endpoint) on port `2525` for STARTTLS. TLS is also available on ports `8025`, `587`, `80` or `25`. SSL is available on ports `465`, `8465` and `443`. [SMTP2GO's SMTP settings](https://support.smtp2go.com/hc/en-gb/articles/223087627-SMTP-Settings)

## Step 4: Publish a DMARC Record

DMARC passes when either SPF or DKIM passes and the authenticated domain aligns with the domain in the visible `From` address. Your `_dmarc` record tells receiving servers how you want them to handle messages that fail this check. [DMARC specification](https://datatracker.ietf.org/doc/html/rfc9989)

1. In Cloudflare, open **Email → DMARC Management** for `yourdomain.com` and click **Enable DMARC Management**. If no `_dmarc` record exists yet, Cloudflare will prompt you to **Add** one automatically using a `p=none` monitoring policy and Cloudflare's `rua` reporting address; if one already exists, Cloudflare appends its address to your existing `rua` tag. [Cloudflare's DMARC Management guide](https://developers.cloudflare.com/dmarc-management/enable/)
2. If you prefer to manage DNS manually without DMARC Management, add a single `TXT` record named `_dmarc` under **DNS → Records** starting with a monitoring policy while you test (optionally adding a `rua` tag for aggregate reports).

   ```text
   v=DMARC1; p=none
   ```

3. After testing in Step 6, check that every legitimate sender using your domain passes DMARC before tightening the policy. If you move to `p=quarantine` or `p=reject`, keep your reporting address. These policies request quarantine or rejection from receiving servers, which can apply their own local policy.

## Step 5: Configure Your Mail Client

Follow the instructions for your client. [Apple Mail](#apple-mail-on-macos) · [Thunderbird](#thunderbird)

### Apple Mail on macOS

Use Mail's built-in Google sign-in for your Gmail inbox and set SMTP2GO as the default outgoing server for that account. You don't need a Google app password.

#### 1. Add Gmail to Apple Mail

If you already receive Gmail in Mail, skip to step 2.

##### Sign in with Google (recommended)

1. Open **Mail → Add Account…** and choose **Google**.
2. Follow Google's sign-in prompts and grant macOS access to Gmail.
3. Make sure **Mail** is selected, then click **Done**. Continue to step 2 to add your alias.

##### Manual IMAP setup (older Macs only)

Use this method only if your version of Mail doesn't support Google's modern sign-in. Enable 2-Step Verification and [create a Google app password](https://support.google.com/accounts/answer/185833). App passwords are unavailable with Advanced Protection and may be unavailable on accounts that use only security keys for 2-Step Verification.

1. Open **Mail → Settings** (`⌘,`), select the **Accounts** tab, and click **+** at the bottom left.
2. Choose **Other Mail Account…** and click **Continue**.

   ![jxl hint](/2026-11-29/mail-app-0.jxl)

3. Enter your name, your Gmail address (`you@gmail.com`), and your Google app password, then click **Sign In**.

   ![jxl hint](/2026-11-29/mail-app-1.jxl)

4. If Mail asks for server details, select **IMAP** and enter `imap.gmail.com` for incoming mail (port `993` with TLS if prompted). Use your full Gmail address and app password. If an outgoing server is required to finish setup, enter `smtp.gmail.com` (port `587` with STARTTLS if prompted) and switch to SMTP2GO before sending from the alias. [Gmail server settings](https://developers.google.com/workspace/gmail/imap/imap-smtp#server_addresses_and_ports)

#### 2. Add Custom Domain Alias

1. Open **Mail → Settings → Accounts**, select your Gmail account in the sidebar and open the **Account Information** tab.
2. Click the **Email Address** dropdown menu and select **Edit Email Addresses…**.
3. Click **+**, enter your display name and `<prefix>@yourdomain.com`, and click **OK**. [Apple's alias guide](https://support.apple.com/en-asia/guide/mail/mlhlp1205/mac)
4. To make the alias the default for new messages, go to **Mail → Settings → Composing → Send new messages from** and select `<prefix>@yourdomain.com`. [Apple's composing settings guide](https://support.apple.com/en-al/guide/mail/cpmlprefcomp/mac)

#### 3. Set SMTP2GO as the Default Outgoing Server

1. In **Mail → Settings → Accounts**, select your Gmail account and open **Server Settings**.
2. Open the **Outgoing Mail Account** dropdown (or **Account** under **Outgoing Mail Server (SMTP)**) and choose **Edit SMTP Server List…**.
3. Click **+** to add a new outgoing server using the following settings.

   - **Description:** `SMTP2GO`
   - **User Name:** Your SMTP2GO SMTP username
   - **Password:** Your SMTP2GO SMTP password
   - **Host Name:** `mail.smtp2go.com` (or `mail-eu.smtp2go.com`)
   - **Automatically manage connection settings:** Unchecked
   - **Port:** `2525` with **Use TLS/SSL** checked
   - **Authentication:** `Password`

4. Click **OK**, then select **SMTP2GO** from the same dropdown to make it the default outgoing server for this Gmail account. Click **Save** if prompted. [Apple's server settings guide](https://support.apple.com/en-ie/guide/mail/cpmlprefacctadv/mac)

   ![jxl hint](/2026-11-29/mail-app-2.jxl)

### Thunderbird

#### 1. Connect Your Gmail Inbox

If Gmail is already set up in Thunderbird over IMAP, continue to the next section. Otherwise, open **☰ → Add Account → Email**, enter your Gmail address and select **Continue**. Complete Google's sign-in and grant Thunderbird access to Gmail. Thunderbird uses OAuth 2.0 for this sign-in. Choose **IMAP** if asked. [Mozilla's Gmail setup guide](https://support.mozilla.org/en-US/kb/thunderbird-and-gmail)

#### 2. Add SMTP2GO as an Outgoing Server

Open **☰ → Account Settings → Outgoing Server** at the bottom of the sidebar. Click **Edit outgoing server…** and enter the following settings. [SMTP2GO's Thunderbird guide](https://www.smtp2go.com/setupguide/thunderbird/)

- **Description**: `SMTP2GO`
- **Server Name**: `mail.smtp2go.com` or `mail-eu.smtp2go.com` for the European endpoint
- **Port**: `2525`
- **Connection security**: **STARTTLS**
- **Authentication method**: **Encrypted password**
- **User Name**: The SMTP2GO username you created in Step 3

Click **OK**. Thunderbird asks for the SMTP2GO password the first time you send through this server.

#### 3. Assign SMTP2GO to Your Custom Address

1. In **Account Settings**, select the Gmail account in the sidebar, then click **Manage Identities… → Add**.
2. Enter your display name and set **Email Address** to `<prefix>@yourdomain.com`. On the right of **Outgoing Server:**, select **SMTP2GO** and click **OK**. This identity uses the Gmail inbox for incoming mail and SMTP2GO for outgoing mail. [Mozilla's guide to identities](https://support.mozilla.org/en-US/kb/using-identities)

   ![jxl hint](/2026-11-29/thunderbird-0.jxl)

3. When writing or replying, select `<prefix>@yourdomain.com` from the **From** menu. To make it the default identity for this account, select it in **Manage Identities…** and click **Set Default**.

## Step 6: Verify End-to-End Delivery

Send a test message from `<prefix>@yourdomain.com` to an external inbox. Open the message source in the receiving inbox and check its `Authentication-Results` for `spf=pass`, `dkim=pass` and `dmarc=pass`. Check that the DKIM signing domain matches your domain and that the SPF-authenticated envelope sender uses your SMTP2GO return-path subdomain. Reply from the external inbox and confirm the reply arrives in your mail client via Gmail.

> [!IMPORTANT]
> Check the **From** address on replies as well as new messages.
