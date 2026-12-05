# Private after-class LINE updates

Teachers publish the daily communication book after class. A connected parent receives
one private LINE message containing the school, class/date, recorded teacher name,
classwork, homework, due date/reminders, and a link to their authorized child page.
The link requires the normal school sign-in. It contains no password or access token.
Drafts never send. Editing an already sent day changes the portal without sending it again.
The worker checks the queue every minute; LINE acceptance is not proof of phone delivery.

## Connect each school's account

1. Use a **LINE Official Account** with Messaging API enabled. A personal LINE account
   or ordinary class group cannot provide these automatic private notifications.
2. Sign in to ClassGrove as the global administrator. Open **My account → LINE daily
   updates**, and select the school. Connect a separate Official Account per school.
3. In LINE Developers, obtain the Messaging API channel's access token and channel
   secret. Enter them only in that secure ClassGrove form, then save. The server validates
   the token using LINE's bot-info API and encrypts both credentials in Supabase Vault.
   They are never returned to the browser or stored in source files/browser storage.
4. Copy the school's webhook URL shown in ClassGrove to the channel's Messaging API
   settings. Select **Verify** and enable **Use webhook**. Do not replace an existing
   production webhook until its owner has checked whether another bot uses that account.
5. Refresh status in ClassGrove, then **Enable automatic updates**. The account's LINE
   message allowance and pricing apply; this feature does not buy or upgrade a plan.

## Connect a parent

Create the parent's private school account and link it to the correct child first.
The parent signs in, selects the child, and opens **Connect LINE updates**. After
agreeing to receive that child's updates, they create a code, add the school's Official
Account, and send the code in a **private chat** to it. The single-use code expires after
15 minutes. A code for another school or another user's child cannot be redeemed there.
Parents can refresh connection status or disconnect at any time. Blocking/unfollowing
the Official Account disables the connection; reconnecting requires a new code.
Students do not get parent opt-in controls. No existing parents are auto-subscribed.

## Teacher workflow

Prepare the classwork/homework as a draft during class. After class, check the date,
homework and teacher display name, select **Publish**, and save the daily entry.
Only linked, opted-in parents for that class are queued. There is no historic backfill
when someone connects later. Long notes are shortened in LINE; the child page has the
complete entry. Admin status shows queued, LINE-accepted and failed message counts.

## Deployment and checks

Apply `supabase/line-notifications.sql` after the existing communication-book migration.
Deploy `supabase/functions/line-notifications` with gateway JWT verification disabled:
the public webhook validates LINE's HMAC signature; configuration verifies the actual
administrator session; dispatch requires a separate, Vault-backed private worker key.
Apply `supabase/line-notifications-cron.sql` after deploying the function. The worker key
is generated inside the database and never needs to be copied into a browser or chat.
The supplied cron URL targets the existing production project; change it for another project.

Retries reuse the same LINE retry UUID and immutable payload. Expired retries stop
within 23 hours, below LINE's 24-hour retry-key window. Revoked links, disconnections,
unpublished entries and paused channels are checked again immediately before sending.
Queued cancellations are final for workers holding older leases. A request already
in flight may finish when a parent disconnects. Operational webhook IDs expire after
7 days; outbox records after 30 days; the daily book itself is retained.

Run `npm test` for database, webhook/signature, deduplication, role/child access,
consent, sign-out race and UI checks. Complete a real test with the administrator's
own linked parent account before inviting families. Do not send test classwork to
real families. To stop sending, pause the school's connection in My account.

Official references: [LINE webhooks](https://developers.line.biz/en/docs/messaging-api/verify-webhook-signature/),
[LINE retries](https://developers.line.biz/en/docs/messaging-api/retrying-api-request/),
[Supabase scheduling](https://supabase.com/docs/guides/functions/schedule-functions).
