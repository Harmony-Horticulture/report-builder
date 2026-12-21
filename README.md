# Harmony Horticulture Report Builder

A web app for writing branded client reports on a phone or computer: pick a report type, fill in the header, add notes, observations with photos, and Priority 1 / Priority 2 / Future priorities, then download a Word file or PDF, or email the client a link. Built from the Report tab of the App User Stories (version 3, November 2026).

**Try it now:** until Supabase is connected, the app runs in **demo mode** with sample reports kept in your own browser. **Setting it up:** follow [docs/SETUP.md](docs/SETUP.md).

This app is separate from the Time Tracker (its own code and its own web address). It uses the same tools (Supabase, GitHub Pages and the Google Workspace mailbox for email), and if both apps use the same Supabase project, one login works in both.

## What it does

**Consultants and admins**
- Sign in with their own account. Invite-only: no one can sign up without an invitation (RC-01, RC-02)
- Fill in a profile with name, title and credentials the first time they sign in. It becomes the signature on every report (RC-04)
- See a **Dashboard** of their reports, newest first, with Draft / Review / Sent status and filters for client, status, type and dates. Admins see everyone's and can filter by consultant (RC-03, RC-29)
- Start a **New Assessment** in two steps. **Step 1, Observations:** the client, the site visit times and one list of items. Each item has up to 6 photos with one note (wide view, close-up, shown as a tidy cluster), what you saw or the task, notes or recommendation, priority, assigned to, due date, **Plan for** (a month, for things coming up later), approval and a **Done** tick box. **Step 2, Who gets what:** the kind of report for the client, the visit summary (**✨ Write it for me** drafts it from the items), **What to include** (At a glance, Next steps, Coming up, Completed items), who else gets a copy, and an optional closing note (RC-05, RC-06, RC-07)
- **Next Steps write themselves** from the items: Waiting on your decision, Priority 1 to 5, Future / ongoing, then **Coming up: February 2027** and so on for items planned for later months. Completed items are left out
- **Executive Summary** (built in, for an owner or property manager): the visit summary, At a glance, **Who's Doing What** (one short list per person: the landscaper's list, Stephanie's list...) with a **View photos** link on each line instead of full photos, Next Steps and the items awaiting approval
- **✨ Write it for me** uses AI when an admin has AI turned on in Settings (the `polish-report` function, which may only use what's in the items). Otherwise the app writes a plain draft itself. Either way it's a draft to change
- **Choose the kind of report at the end:** on Review, pick Monthly Property Care Report, Site Visit Photo Report or Punch List (or any type added in Settings). The same items fill in whichever one you pick: they become Observations and a Priorities table, Site Photos and Next Steps, or the punch list table. Items marked Done show as Complete and are left out of Priorities. Switch any time before sending
- **A different kind of report for each person:** on Who gets this report, each person can get the client's kind of report or another one (**As a**), with the whole report or only their items. For example, the client gets the Monthly Property Care Report and Stephanie gets a Punch List of just her items. Reports started before this change keep their own layout
- Fill in the header: client search (existing clients only), property, HOA or community, contact person and email, consultant (themselves) and date (today, changeable). Contact details are copied from that client's last report (RC-09)
- Add notes with **bold** and bullets, observations each with an optional photo (camera or library) and a recommendation, photos with a short note, and priorities in three tiers. Everything can be reordered (RC-10 to RC-13)
- **Punch List** (large estates): one compact row per task with photo, notes, priority, assigned to, status and approval, grouped by inspection date. Tap a row to edit it, tap the status to change it. "Bring over open items from last punch list" copies everything not yet complete from the client's last punch list, photos included. Word and PDF show a compact table per inspection date (about 7 pages for 50 items)
- **Assigned to** on every observation, photo and punch list item: who will do it (a teammate like Stephanie, or "Landscaper"). Shown on the report, Word and PDF
- **Priority** on every observation and photo, the same levels as the punch list (Priority 1 Immediate through Future / ongoing). Shown as a colored label on the report and in each recipient's copy, and as a "Priority:" line in Word and PDF
- **Site visit times:** starting a report records the arrival time; **I'm leaving the property** records the departure. Both show rounded to the nearest quarter hour (and can be corrected), and **Log this visit in the Time Tracker** makes one time entry for the visit (service and description filled in). The times can be shown on the report or left off
- **Who gets this report:** besides the client, add anyone else with their email. Each gets the whole report, or **only the items assigned to them** (Stephanie gets her line items, the landscaper gets his). The list carries over to the client's next report. The review screen can show and download each person's copy, and **Send** emails everyone ticked, each with their own link
- **Nobody with items gets missed:** assigning an item to someone doesn't send it to them on its own. When someone has items assigned (or is on Who gets this report) but has no email or mobile, the **Send** window lists them at the top under **Not getting this report**, with a box for their email or mobile and an **Add** button. Added people are ticked and saved on the report, so the client's next reports go to them too. If anyone with items is still left out, Send Report warns once before sending. After sending, **Report ready** lists who it was emailed to (with each address) and a **Not sent to** line, and a sent report shows the same **Not sent to** note above its send history until they've been sent it
- **Text it:** anyone on Who gets this report (and the client) can have a mobile number. After Send, each of them gets a **Text** button that opens Messages on your phone with a short note and their link typed in (no attachment, so it always goes through). Texts are added to the send history when you tap Text. **Copy link** and **Share link** work for everyone
- Dictate into any text box with the microphone button. An admin word list fixes plant names and terms (RC-17, RC-18)
- Photos are shrunk to 1600 pixels so files stay small enough to email (RC-14)
- Drafts save automatically a second after typing stops and when leaving the screen (RC-15)
- Works on a phone without zooming (RC-16)
- **Preview** the report as the client will see it, with **Edit / Word / PDF / Send** buttons (RC-20)
- Download an editable **Word** file and a **PDF**, named "Client - Report Type - Date". Both use the official logo, the four brand colors, Montserrat, all-caps titles, an Earth Brown priorities table and a footer with page numbers. Photos keep their proportions and are never split across pages (RC-21, RC-22, RC-23)
- **Send** the report from the app: the client gets a branded email ("Property Report · property name") greeting them by name, with the personal message and a "View your report" button. Replies go to the consultant (RC-26)
- **Polish Copy** (only when an admin turns it on): tidies grammar and tone, shows every change next to the original, and lets you keep or undo each one. It is told never to change facts, and any suggestion that changes a number is dropped automatically (RC-19)

**Clients**
- Open the link from the email to read the branded report on any phone or computer, and download or print the PDF. The link has a long random code, so changing it can't reach anyone else's report (RC-27)
- **Client portal** (`portal.html`): clients an admin has given a login sign in with an emailed link (no password) and see every report sent to them, newest first, with the PDFs. One person can have several properties. See "Client portal" below

**Admins**
- Invite people and set their role and access (Team)
- Turn AI polish on or off, keep the dictation word list, and add or change report types and their sections without a developer (Settings, RC-08)
- Sent reports are locked. Editing one makes a new version that has to be sent again, a PDF of every sent version is kept, and the send history shows who sent which version to whom and when (RC-25, RC-28)

## Client portal: clients log in to see their reports

**`portal.html`** is where clients sign in and see every report we've sent them: `https://harmony-horticulture.github.io/report-builder/portal.html`.

- **Giving a client a login:** Admin > **Client logins**. Pick the client, type the person's name and email, **Send invitation**. They get a branded email with a **See your reports** button that signs them in (no password). Add the same email to more than one client for someone who owns several properties. **Send link again** and the **Access** tick box are on the same page. Clients can also ask for a fresh link on the portal's sign-in page.
- **What they see:** every *sent* report for their clients, newest first, opened in the branded layout with **Download PDF** and **Print**. Never drafts, other clients, or the copies sent to team members and the landscaper. Reports whose links were turned off drop out of the portal too. Opening one shows under **Report links** on the review screen as "the client portal".
- **Owner approval:** on any item, tap **Approval required** and pick **Who approves** (the client's portal logins, or the contact person). In the portal the owner gets **Approve** / **Decline** (with an optional note) on that item, and a **Waiting for your approval** list at the top with everything still open across all their reports. The consultant who wrote the report gets an email with each answer, and the review screen shows an **Owner approval** card.
- **Items awaiting approval** is listed at the bottom of every report (screen, Word and PDF) until the owner answers. Unanswered and unfinished items keep coming forward: picking the client on a new report offers to bring over the open items from the last one, and an answer follows the item from month to month. Team members and the landscaper see "Waiting for approval from …" or the answer on their own copies, but only the owner can approve.
- **How it's kept private:** clients have no team profile, so none of the team apps or data open for them. The database only hands them their own clients' sent reports (`supabase/14_client_portal.sql`).
- **Setting it up:** run `supabase/14_client_portal.sql` once in Supabase > SQL Editor, deploy the `client-portal` Edge Function with **Verify JWT off** (it uses the same `GMAIL_APP_PASSWORD` secret as report emails), and redeploy `open-report`. Try it without signing in: `portal.html?demo`.

## Punch list: priority, due date, sorting and Done

- **Priority and due date are separate.** Priorities are just Priority 1 to 5 and Future / ongoing, with no timing words. When something has to happen is the item's own **Due date**.
- **Sort by:** Date seen (grouped by inspection date) or **Priority** (Priority 1 first, each sorted by due date). The choice is saved with the report, and the report, Word and PDF follow it.
- **Done:** every item has a **Done** tick. Ticking it fills in **Completed by** (your name) and **Completed on** (today), both editable, and the report shows "Completed by … on …".

## Home page: all apps in one place

**`home.html`** is one home page for every Harmony app: `https://harmony-horticulture.github.io/report-builder/home.html`. Sign in once (same login as everything else) and it shows a tile for each app the person's role can use:

- **Everyone** (consultants, technicians, admins): Time Tracker, Reports, SOPs
- **Admins only** (Office): Harmony Leads board, Leads list, Dashboard, Flower and garden planner, and People and access
- **Admins only** (Finances and financial reports): Finances, Cash forecast, Statement check and Time reports. Folded away (tap to show) for anyone who turned money off on their dashboard
- **View as consultant** (admins): shows the home page exactly as a consultant sees it, until **Back to my admin view**. Remembered on that device

Tapping the Harmony logo in any app (Time Tracker, Reports, SOPs, Leads, Dashboard, Statement check, Flower and garden planner, Harmony Leads) comes back here, and every menu has an **All apps** link. Hiding a tile is only for tidiness: each app and the database security rules still check the role. On a phone, open the page and Share > Add to Home Screen to get a **Harmony** icon. Try it without signing in: `home.html?demo` (admin view) or `home.html?demo=consultant`.

## Dashboard and Finances: work and money on separate pages

The **Dashboard** (`dashboard.html`, admins) is the work: **Items due this week** and **Waiting on the owner** (from each client's latest report), reports not sent, leads to call, hours to approve, the week, the pipeline and recent activity. The money has its own **Finances** page (`dashboard.html#finances`): cash flow, today's cash to-dos, money in and out by month, billable dollars, Ready for QuickBooks, and links to the Cash forecast, Statement check, Time reports, Receipts and Mileage.

**My dashboard** (bottom of the dashboard) is each person's own setting:
- **Show money on my dashboard:** on, the cash flow and billable dollars also show on the dashboard (as before). Off, the dashboard is just the work and the money stays on Finances, one tap away. Kasey starts with it off.
- **When I open the apps, start on:** This dashboard, All apps or Reports (the consultant view). Used the first time the apps are opened in a visit (a bookmark or the phone icon), not when moving between apps. Left alone, the apps open as they always have.

This is a preference, not a lock: every admin can still open Finances. **Setting it up:** run `supabase/17_my_dashboard.sql` once in Supabase > SQL Editor (it also turns money off for Kasey). Try it without signing in: `dashboard.html?demo=kasey` and `home.html?demo=kasey`.

## Client programs: each client's recurring services and who's due

**Client programs** (`programs.html`, admins, on the home page under Office) keeps what each client gets from us all year: site visits, punch list walks, flower maintenance, EZ-FLO refills, tree pruning, holiday lights. Each service has who does it (a teammate, Landscaper or a vendor), how often (weekly to once a year, or one time), the months it runs, hours a visit (with a different number for June to September if needed), the rate, billable or not, and notes. Stop a service when it ends and it stays on the client's page.

- **Who's due** (`programs.html#due`): every service overdue, due this week or next week, worked out from how often it runs and the last visit logged in the Time Tracker. A visit counts when the assigned person logs time at that client (any visit counts when nobody on the team is assigned). Filter by person. The dashboard has a **Visits due** tile too.
- **Clients** (`programs.html#clients`): every client with services, who does them, what they come to this month at our rates and the next due date.
- **One client** (`programs.html#client=ID`): each service as a card, and the year month by month at our rates. This feeds the Annual Program Review.

- **Annual reviews** (`programs.html#reviews`): the March-to-February Annual Program Review for each client. Last year by budget category (budget from the client's services, actual from QuickBooks when you load a Sales by Customer Detail export, otherwise from logged time at our rates plus materials and billable receipts), other vendors the client paid, next year's budget with a reason for each change, and check-in notes. Save it, mark it ready or sent, and **Download Word** for a branded Annual Program Overview to send by March 1.

**Setting it up:** run `supabase/18_service_schedule.sql` and then `supabase/19_annual_reviews.sql` once in Supabase > SQL Editor. It also adds the starting list from the Ongoing Services by Month sheet (Bert, Binkowski, Musil and Stickles); Kristen's oversight rows come in with nobody assigned. Try it without signing in: `programs.html?demo`.

## Vendor estimates and redo projects

- **Billing on every item:** each punch list or report item can be **Billable**, **No charge** or **Recommendation only**. It shows on the item and in the report the client gets.
- **Vendor estimate:** admins can type a vendor under **Vendor estimate** on an item. Once the report saves, the item shows up on the **Vendor estimates** board (`programs.html#estimates`) under Needed.
- **The board** has one column per step: Needed, Asked, Received, With consultant, With client, Approved and Scheduled. A finished estimate moves to Done, Client declined or Not needed. Each card keeps the date of every step, the amount, billing, the consultant, the scheduled date, notes and the estimate file (PDF or photo).
- **Flags:** a card turns pink when it sits too long at a step: 3 days at Needed, Received or With consultant, 7 days at Asked, With client or Approved, or a scheduled date that has passed. Those cards also show on the dashboard as **Estimates stuck**. Each client's page in Client programs lists that client's estimates. Estimates can also be added by hand with **+ Add an estimate**.
- **Redo projects** (`programs.html#projects`): a redo project is a report whose kind is **Redo Project** (for example the Casa Feliz front entry). You start it in Reports like any report and pick Redo Project on the next step. The page shows each project's progress, timing, who's on it, how many items are billable, and its vendor estimates.

**Setting it up:** run `supabase/20_estimates_and_redo.sql` once in Supabase > SQL Editor. It adds the estimates table, the private estimate-files folder, the Redo Project report kind and the rule that puts report items on the board.

## Sales and yearly reminders

**Sales and reminders** (`programs.html#sales`, admins) keeps the work that comes back every year and the services each client doesn't have yet.

- **Yearly reminders:** each reminder has a month, a service and an optional vendor. The starting list is tree pruning bids in March and winter pruning in November (Heartwood Tree Care), the summer flower change in March, the fall flower change in September, and holiday decor in October. This month's and next month's reminders list every client who had that work in the last 15 months (with the date, amount and vendor) or gets it as a service.
- **Acting on a reminder:** **Get a bid** puts a card on the vendor estimates board, and **Not this year** marks the client skipped. Other clients can be offered the work from **Offer it to another client**. The dashboard shows **This month's reminders**.
- **Opportunities:** a table of every client we work with against the services we offer: flowers, herb or vegetable garden, tree pruning, EZ-FLO nutrition, plant health, irrigation check and holiday decor. A ✓ means the client has it now or had it in the last 15 months. Tap an open box to mark it Offered, Booked or Not a fit. Each client's page lists what they **Could also use**.

**Setting it up:** run `supabase/21_sales_reminders.sql` once in Supabase > SQL Editor.

## Private and marketing photos

- **NDA tick:** each client in Reports > Clients has an **NDA** tick. All of an NDA client's photos are NDA.
- **Photo use:** each report item with photos has a **Photo use** setting:
  - **Harmony:** fine for marketing. This is the default.
  - **NDA:** never shared.
  - **Personal:** admins only.
- **Photo library** (`photos.html`, on the home page): every report photo, which admins can filter by use, client or caption.
- **Marketing role** (for Erin): invite them with the role **Marketing (photo library only)**. A marketing login opens straight into the Photo library and sees only Harmony photos. The database rules shut it out of reports, time, clients, leads and everything else, and it can open only the Harmony photo files.

**Setting it up:** run `supabase/22_photo_privacy.sql` once in Supabase > SQL Editor. It adds the NDA tick, the marketing role and the library. It also fills the library from every report so far. Try it without signing in: `photos.html?demo` (admin) or `photos.html?demo=marketing`.

## To-do list

`todos.html`: a shared to-do list for the whole team (not the marketing login). Add a to-do, **tag** the teammate who should do it, give it a due date and, if it fits, a client and a link. Set **Kind** to *Proposal to review* for a drafted proposal waiting on an OK; those collect under **Proposals to review**.

- Views: **For me**, **I asked for**, **Proposals to review** and **Everyone**. Done to-dos from the last 30 days fold away at the bottom.
- The person tagged gets an email right away. Each weekday at 7 AM Arizona time, everyone with open to-dos gets one reminder email listing what's overdue, due today or tomorrow, or has no date.
- Anyone can add; the person tagged, the person who added it and admins can change or tick it done.
- Admins see **My to-dos** at the top of the dashboard. Sample: `todos.html?demo` (or `?demo=kasey`).
- **Draft a proposal email:** type a short note (for example `Alexandro; Inspect 2 large pine trees with brown patches; Robbie; $350/ site visit; $150 per hour`) and tap **Fill in from the note**. The app fills in our "Next Steps for Your Landscaping and Plant Assessment" email with the same wording and bolding, changing only the name, service, fees, consultant and estimate (`js/proposal-email.js`). It goes on the list as a **Proposal to review**, tagged to Kasey. She opens it, checks it, taps **Copy email**, then **Open Gmail** and pastes. Attach the fee schedule and services menu PDFs. Needs `supabase/24_proposal_emails.sql`.
- **Waiting on you:** the home page shows a strip and a count on the To-do list tile (and on the phone's app icon) for open to-dos tagged to you.
- **Phone notifications:** tap **Turn on notifications** on the home page, once per phone or computer (on iPhone, add Harmony to the home screen first). Being tagged then pops up a notification as well as the email. Needs `supabase/25_push_notifications.sql` and the `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` secrets on todo-reminders (the public key is also in `js/config.js`).
- Setup (once): run `supabase/23_todos.sql`, then deploy `supabase/functions/todo-reminders` with **Verify JWT off** (it uses the same `GMAIL_USER` and `GMAIL_APP_PASSWORD` secrets as the other email functions).

## Reports in each client's Google Drive folder

When a report is sent, the app also saves it to the **1 HHC Clients** folder in the HHC Clients shared drive, inside the client's own folder. The folder is matched by name, and a new one is made if there isn't one:

- `[Client] / Reports / Client - Property - Type - Date.pdf`
- `[Client] / Photos / Date - Property - Type /` with every photo from the report

The property is left out of the names when it's the same as the client. The review page also has **Save to Drive**, for older reports or to save again after an edit, and **Open Drive folder**. Saving uses the same Google Apps Script Web app as SOPs (`integrations/sop-drive.gs`). After this change, paste the new script over the old one, then choose Deploy > Manage deployments > edit > New version.

**Drive folder link on each client:** each client has a **Drive folder** link on Reports > Clients and on their Client programs page, and a report's **Open Drive folder** falls back to it. It fills in the first time one of the client's reports saves to Drive; admins can also tap **+ Drive link** (or **Edit**) and paste the folder's address. Needs `supabase/27_client_drive_folder.sql`, which also fills in the link from reports already saved.

## Leads

The **Leads** page (`leads.html`, linked from the menu for admins) keeps every new lead in one place: calls, texts and emails added with **+ Add a lead**, plus the website contact form and the New Client Intake form, which arrive on their own and match to existing leads by email or phone. Each lead moves through stages (New, Contacted, Waiting on intake form, Intake received, Site visit scheduled, Proposal sent, Won, Lost) and shows the full intake answers, notes and history. Every field has a Copy button, **Copy for QuickBooks** copies the customer details in one go, and **Export to Excel** downloads a branded spreadsheet. Slack gets a message for each new lead or intake form. **Setting it up:** [docs/LEADS.md](docs/LEADS.md).

## Harmony Leads (the pipeline board)

**Harmony Leads** (`leads-app/`, admins only) is a small app of its own for Krista and Kasey to work leads from, on a computer or as an app on their phones. It uses the same login and the same leads as the Leads page, so nothing is entered twice. The columns follow how we work:

| Column | What it means | What the app does |
|---|---|---|
| **New** | The lead is in. **Called** shows once someone has called. | First call logged marks it Called |
| **Intake form** | Intake form sent, or back | Next step "Check the intake form came back" |
| **Inspection booked** | Follow-up email sent with the inspection date | Asks for the date and adds them to the client list (Time Tracker and reports) so the inspection time can be logged |
| **Quoted** | Inspection report and QuickBooks estimate sent | QuickBooks needs the customer first: shows **Copy for QuickBooks**, then the next steps run Add to QuickBooks > Send the report and estimate > Follow up on the estimate |
| **Won** | They approved the estimate | Next step "Turn the estimate into an invoice in QuickBooks" until **Invoice made** |
| **Lost** | It didn't go ahead | Asks why |

- **Today:** overdue next steps first, then anything due today, with a count of open leads that have no due date.
- **Older leads:** anything that came in more than 6 months ago with nothing scheduled leaves the board and sits under **Older leads** (nothing is deleted). Give one a next step with a date and it comes back.
- **Next step and due date** on every lead. **Done, clear it** records the step, and finishing a QuickBooks step sets up the next one.
- **Call log:** one tap for the outcome plus an optional note, and the next step is filled in from the outcome. Each card shows the last call, so no one calls the same person twice.
- **Emails to each other:** when Krista adds a lead or moves one to another column, Kasey gets an email, and the other way round (from the Leads page too). The person who made the change doesn't get one. Leads the hourly check adds already come with their own alert. Function: `supabase/functions/lead-alert` (uses the same Gmail secret as report emails).
- Drag cards on a computer; on a phone open the lead and tap **Move to**. **Full details** opens the lead on the Leads page for intake answers and photos.
- **On a phone:** open the app's address, then Share > Add to Home Screen (iPhone) or Install (Android). It opens full screen as **Leads**.

**Setting it up:** run `supabase/12_leads_pipeline.sql` and `supabase/13_leads_process.sql` once in Supabase > SQL Editor, and deploy the `lead-alert` function. The app is at `https://harmony-horticulture.github.io/report-builder/leads-app/`. Try it without signing in: `leads-app/?demo`.

## Statement check

The **Statement check** page (`statements.html`, admins only, in the admin menus) checks a vendor's statement against QuickBooks before you pay. Add the statement (the PDF the vendor sends, or Excel/CSV) and a QuickBooks export for that vendor (Vendor Balance Detail or the vendor's transaction list work best; Transaction List by Vendor, Unpaid Bills and A/P Aging Detail work too). It lists every invoice that's missing from QuickBooks, entered twice, a different amount, entered under a different number, or paid on one side but still open on the other; QuickBooks bills the vendor doesn't list; statement payments not in QuickBooks; and bill payments QuickBooks hasn't applied to a bill. **Check or fix the lines it read** shows what was read from the PDF so anything misread can be corrected. **Download Excel** gives a branded workbook (Summary, To check, Payments, Every invoice). Nothing is saved, and QuickBooks isn't changed. Matching logic: `js/statement-match.js`. Try it without signing in: `statements.html?demo`.

**From email.** Every weekday morning a scheduled Claude task reads new vendor statements and invoices sent to accounting@ (including ones Kasey forwards), checks each against QuickBooks with `tools/vendor_check.js` (using the A/P Aging Detail the dashboard already loads, plus the daily **HH Vendor Transactions** report: Transaction List by Vendor, Last year to today, emailed as Excel; client and bank transactions in it are skipped), saves the result in `vendor_docs` (`supabase/10_vendor_docs.sql`) and emails accounting@ a summary only when something needs a look. Results show at the top of the Statement check page, with **Details** and **Mark done**.

## Flower and garden planner

The **Flower and garden planner** page (`flowers.html`, admins only) replaces the estimates and tally spreadsheets for seasonal flowers, herbs and vegetables. Plants on a job are split into **Flowers** and **Herbs and vegetables** (each plant has a Kind: Flower, Herb or Vegetable, guessed from its name until set), and the plant list and order list are split the same way. Each season has one job per client: a **property map** (the aerial view of the address with a numbered pin, sun, size and photos for each bed and pot, carried over to the client's next season), plants (flats are worked out from plants needed, or typed), beds and pots for soil, labor and materials. Plants, labor and materials are short lists with one line per item (what it is, how many, our cost, client price), so nothing scrolls sideways; tap a line to open its fields, grouped as The plant, How many, Cost and After the job. It prices everything with the same rules as the old workbook (tax, the Armstrong surcharge, markup by category, Multiply or Divide) and lists the QuickBooks estimate lines to copy. The **Order list** adds up every plant and material across clients for ordering. **Rates and markups** holds tax, surcharge, markups, crew hourly costs and QuickBooks items. **Start a new season** copies a past season; Fall 2026 can be brought in from the old spreadsheets. Database: `supabase/09_flower_planner.sql`, and `supabase/16_flower_photos.sql` for bed and pot photos. The aerial map uses Esri imagery and address search (ArcGIS Location Platform, free tier): an admin pastes the key once under **Map setup** on any job. Try it without signing in: `flowers.html?demo`.

## SOPs

The **SOPs** page (`sops.html`, in the menu for everyone, and in the Time Tracker menu too) is the library of standard operating procedures, grouped by category, with a search box that also finds words inside them.

- Each SOP is shown in the app in the same branded layout as the SOP Template, and anyone can **Download PDF**. Admins can also download the editable **Word** file.
- Admins tap **Edit** to change any part: the details table, sections, text, bullet lists, step tables, troubleshooting tables and highlight boxes. Put `**two stars**` around words to make them bold. Section numbers and step numbers keep themselves in order.
- **Save** asks what changed, then sets the revised date to today and records who saved it, raises the version (1.1 to 1.2) and adds a row to the Revision History with Kasey as approver. The old version is kept under Past versions.
- With Google Drive set up (**Set up Google Drive** on the SOPs page, using `integrations/sop-drive.gs`), every save also puts the new Word file and PDF in the Drive SOP folder and moves the old copies into its Archive folder.
- **+ Add an SOP** starts a new one from the template, or uploads a PDF made somewhere else.

**Setting it up:** run `supabase/07_sops.sql` and then `supabase/08_sop_editing.sql` once in Supabase > SQL Editor.

## How it's built

- Plain HTML, CSS and JavaScript with no build step. GitHub Pages serves the files as they are.
- [Supabase](https://supabase.com) for sign-in, the database and photo storage. Security rules in the database make sure consultants only see their own reports and admins see everyone's.
- Supabase Edge Functions: `send-report` emails clients from the Google Workspace mailbox (Gmail SMTP), `polish-report` calls Claude for AI polish, and `open-report` checks a client's link (and access code, if the client has one) before handing out a one-hour pass to the locked report files.
- Private report links: shared copies live in the private `shared-reports` bucket (`supabase/11_report_access.sql`). An optional 6-digit access code per client is set on the Send screen. **Turn off links** on a report stops every link for it, and the report shows when each link was opened. `privacy.html` explains this to clients and is linked from every report, email and text.
- Word files are made with [docx](https://github.com/dolanmiu/docx) and PDFs with [jsPDF](https://github.com/parallax/jsPDF), both saved in `vendor/`. Montserrat is saved in `fonts/` so PDFs use the brand font.

| File | What's in it |
|---|---|
| `index.html` | The app |
| `view.html` | The page clients open from their email |
| `portal.html`, `js/portal.js`, `css/portal.css` | The client portal: clients sign in and see every report sent to them, and approve items |
| `supabase/14_client_portal.sql`, `supabase/functions/client-portal` | Client logins, owner approvals, and the sign-in link and approval emails |
| `privacy.html` | "How we keep your reports private", linked from every report, email and text |
| `css/app.css`, `css/report.css` | Brand colors, fonts and layout; the report's look |
| `js/config.js` | Your Supabase address and key (the only file you need to edit) |
| `js/app.js` | The screens |
| `js/store.js` | Talks to the database (or to demo data in the browser) |
| `js/render.js` | The on-screen report |
| `js/exports.js` | Word and PDF files |
| `supabase/00_shared_login_and_clients.sql` | Sign-in and client tables. Only if this app has its own Supabase project |
| `supabase/01_reports.sql` | Report tables, security rules, photo storage and the two starting report types |
| `supabase/functions/` | The email and AI polish helpers, and `leads-inbox` for incoming leads |
| `leads.html`, `js/leads.js`, `css/leads.css` | The Leads page |
| `sops.html`, `js/sops.js`, `css/sops.css` | The SOPs page and editor. `js/sop-doc.js` draws an SOP on screen and makes its PDF and Word files. `vendor/pdfjs/` shows the PDFs on screen ([PDF.js](https://mozilla.github.io/pdf.js/)) |
| `supabase/07_sops.sql`, `08_sop_editing.sql` | SOP tables, who-can-see rules, private file storage and SOP editing |
| `integrations/sop-drive.gs` | The small Google script that saves SOPs into the Drive SOP folder |
| `supabase/02_leads.sql` | Lead tables and security rules |
| `integrations/google-form-intake.gs` | Sends each intake form answer to the Leads page |
| `leads-app/` | Harmony Leads, the pipeline board (its own phone app: `index.html`, `app.js`, `app.css`, `manifest.webmanifest`, `sw.js`) |
| `supabase/12_leads_pipeline.sql`, `13_leads_process.sql` | Next step due dates, the call log and adding a lead to the client list |
| `supabase/functions/lead-alert` | Emails the other admin when a lead is added or moved |

## Still open

- **The third report template:** your demo showed three, and we only know two. Send an example and an admin can add it under Settings, or I can add it.
- **AI polish:** built but switched off until you confirm you're happy using it.
- **Admin approval before sending** (RC-24): not built, because the prototype lets consultants send directly. Easy to add if you want it.
- **Log time for this visit** (RC-30): not built yet. It would open the Time Tracker with the client and date filled in.
