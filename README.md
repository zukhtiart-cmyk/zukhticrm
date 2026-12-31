# Zukhti Home CRM

Team workspace for Zukhti Home, a turnkey interior design company. It covers leads, projects and stages, BOQ and quotes, payments, orders, and an AI voice update desk for the site team.

Built with Next.js 15, Postgres (Drizzle ORM) and Tailwind. It's designed to run on Vercel.

## What's in this version (Phases 1–5)

| Area | What it does |
| --- | --- |
| **Login & roles** | Owner, Admin, Designer, Site supervisor, Procurement, Accounts. Each role sees only what it needs. Non-admin staff see only their own office's projects. |
| **Team & offices** | Add people, reset passwords, disable access. Set currency and tax per office (Mumbai GST 18%, Dubai VAT 5%, China). |
| **Today** | Follow-ups due, active projects, payments due, visits this week, latest site updates. |
| **Leads** | Pipeline board from New to Won. Log calls and meetings, set the next follow-up, open WhatsApp in one tap. *Convert to client* creates the project with 8 standard stages and a payment schedule. |
| **Projects** | Stage tracker with % progress, site update timeline with photos, client contact, site visits, project details. |
| **BOQ & quotes** | Room-by-room BOQ from the rate library or custom items. Shows internal cost and margin. Creates versioned client quotes (print or save as PDF) with tax and payment schedule. |
| **Payments** | Milestones linked to stages; amounts follow the BOQ total. Mark invoiced or paid, with reference. Shows received vs outstanding. |
| **Orders** | Track items from ordered → in production → shipped → customs → delivered, with ETA. |
| **Procurement** (Phase 4) | Vendor list (China, India, UAE) with currency and lead time. Raise numbered purchase orders (`PO-2026-0001`) from BOQ lines in the vendor's currency, print them, and track shipment, container number and port. |
| **Exchange rates** (Phase 4) | Set on the Rates page. Each PO keeps the rate from the day it was raised. |
| **True margin** (Phase 4) | The BOQ margin switches from estimated cost to actual PO cost, converted to the project currency, as lines get ordered. |
| **Owner dashboard** (Phase 4) | Contract value, collected, due now, average margin, open leads, late orders, per-office figures, projects needing attention and the evening site summary. Totals are in INR-equivalent. |
| **Site expenses** (Phase 5) | Supervisors, designers and procurement log cash spent on site with a photo of the bill (Voice Desk → Expenses). Owner, admin and accounts approve or reject, then mark reimbursed. Nobody but the owner approves their own expense. |
| **Contractors** (Phase 5) | Carpenters, painters, electricians… with rates and payment details. Numbered, printable work orders (`WO-2026-0001`) per project and stage. Running bills (RA1, RA2…) can't exceed the work order; accounts approves and marks them paid with a UTR. |
| **Payments to contractors & labour** | Owner and accounts only (Voice Desk → Payments, or *Payments out* in the CRM). Record every payout — advance, wages, or payment of an approved bill — with mode (UPI, bank, cash, cheque), reference and receipt, against a project. Each contractor or labourer has an account showing approved bills, payments and the running balance (due to them, or advance with them). Optional WhatsApp confirmation to the person. Admins can approve bills but not pay them; other roles never see payment amounts. |
| **Site costs** (Phase 5) | Project tab comparing the BOQ cost budget with what's committed (purchase orders + contractor work orders + approved expenses). Flags overruns and spending ahead of progress on the dashboard. |
| **Snags & handover** (Phase 5) | Room-by-room snag list with before/after photos: supervisors mark fixed, designers or admins verify. Warranties and care instructions per project. *Mark handed over* is blocked while snags are open (unless overridden) and can WhatsApp the client their handover pack. Clients see the pack in the portal and report new snags there. A maintenance (AMC) reminder goes to the client on WhatsApp after 6 or 12 months. |
| **AI helpers** (Phase 4) | *Draft BOQ with AI* from a brief or floor plan (image/PDF), using your rate library; you tick the lines to keep. *Draft a follow-up* on each lead, sent on WhatsApp or opened in your own WhatsApp. An evening site summary at 7 pm IST for owners and admins. |
| **Rate library** | Standard cost and sell rates per item. |
| **Voice desk** | See below. |
| **Designs** | Upload renders or PDF drawings per room. Uploading the same room and title again saves a new version. Keep a design as an internal draft or share it for client approval, and see the client's decision and comments. |
| **Invoices** | Issue numbered invoices from payment milestones, numbered per office and year, e.g. `MUM-2026-0007`. Each invoice is printable and shows the taxable value and GST or VAT separately. |
| **Client portal** | See below. |

### Zuki — one place to tell the CRM anything

A floating Zuki button sits on every CRM and Voice Desk page. Tap it and say (or type) what happened; Zuki works out what it is and files it in the right place, asking for anything missing:

- **“Paid 5,000 cash to Ramesh for Shah residence”** → payment on Ramesh's account (owner and accounts only). If it matches an approved bill, it pays that bill.
- **“Mahesh ko 800 wages diye, GPay”** → wages on the helper's account.
- **“Bought cement for 8,400 at Mehta site”** → site expense, waiting for approval.
- **“Scratch on the kitchen shutter at Shah”** → snag; Zuki asks for a photo.
- **“Carpentry 80% done at Shah, client paid 2 lakh”** → opens the project update review with it filled in.
- **“New lead …” / “Add contractor …”** → opens the lead / contractor form and keeps asking until it's complete.

One sentence can hold several items (with AI on). Nothing is saved until you tap **Confirm & save**; each item is checked against your role and office exactly like the normal screens.

**Ask Zuki questions.** “What's Ramesh's balance?”, “Who hasn't paid?”, “What's waiting for approval?”, “Which sites had no update today?”, “Open snags at Shah?”, “Follow-ups due?”, “Late orders?” — answered from live data, only showing what your role may see.

**Snap a photo.** Tap the camera next to the text box:

- shop bill → site expense with the bill attached
- contractor bill → running bill against the right work order
- measurement sheet → opens the AI BOQ draft with the measurements filled in
- a defect on site → snag with the photo

Photo reading needs the Anthropic key.

**Talking with Zuki.** Zuki opens with a greeting by name and the two or three things that need you today (sites with no update, approvals waiting, leads to follow up, open snags — only what your role sees). Then it's a conversation:

- It asks for anything missing, then reads the item back — “₹5,000 by cash to Ramesh Carpentry Works for Shah residence. Shall I save it?” — and **“haan, save kar do” / “yes” saves it**, “no / rehne do” cancels. Nothing is saved without that yes (or a tap on Confirm).
- It remembers the last few lines, so “same for Mehta” or “change it to 6,000” work.
- **Conversation mode** (the speech-bubble button in Zuki's header): after Zuki asks something it listens again by itself and closes the mic when you pause. On iPhone the browser doesn't allow that, so tap Zuki to answer.
- Tap Zuki while it's talking to interrupt it.
- Zuki smiles after a save and looks worried when something goes wrong.

**3D Zuki.** In the panel and on the Voice Desk, Zuki is a real 3D character: it looks at your finger or mouse, blinks, moves its mouth while it talks, raises an arm and shows sound rings while listening, looks up with thinking dots, cheers after a save and frowns when something fails. Tap it to talk (it boings); drag sideways to spin it. It loads only when Zuki is on screen, pauses when hidden, and falls back to the flat drawing on phones without 3D or with “reduce motion” on. The floating Zuki button follows you with its eyes and, once a session, pops up the most useful nudge for today.

**Zuki desk device.** A small screen on a desk or site table — the Waveshare ESP32-S3-Touch-AMOLED-2.16 board (get the version with the battery; add a small 8 Ω speaker if one isn't included). Zuki appears as a 2D animated character (idle, listening, thinking, talking, happy, worried, dozing). Tap Zuki or press the side button and talk; it stops listening when you pause, reads things back, and saves on “haan / yes” — the same conversation as WhatsApp, as the person the device is paired to.

1. **Install**: Team → Zuki desk devices → *Install Zuki on a new board* (Chrome or Edge on a computer, USB-C cable). It asks for the Wi-Fi at the end.
2. **Pair**: Team → Zuki desk devices → *Add device* for a team member; type the 6-digit code on the board's keypad (codes last 30 minutes).
3. **Voice**: the board needs `ELEVENLABS_API_KEY` (hears and speaks with one key) or `OPENAI_API_KEY` with credit (and `ZUKI_VOICE=openai` for its voice). Without it, it shows text only.

The Team page shows each device's battery and when it was last online, and can re-pair, clear the conversation, or remove it. Hold the side button 8 s to make the board forget Wi-Fi and pairing. Firmware source is in `firmware/zuki` (Arduino, ESP32 core 3.2); GitHub Actions compiles it on every change and publishes it to `public/zuki-device` for the install page. `firmware/tools/preview.cpp` renders Zuki's moods on a PC with the same drawing code.

**Interactive pipeline.** On Leads, drag a card to another stage (long-press on a phone) — it saves straight away and is noted on the lead's history. Stat cards and project cards lean toward the mouse with a soft light; project cards show a stage trail with the current stage glowing.

**Daily calls.** Three times a day Zuki phones each team member on WhatsApp, asks about their projects (quietest first) and what is pending for their role, updates the CRM and says what it changed. Set it up on the *Daily calls* page (owner and admin), which lists the steps and what is still missing.

- **Who is asked what**: people who manage projects are asked about those; everyone else about the live projects in their office. Pending items (late orders, approvals, client payments, snags, leads, visits) follow the role.
- **Missed calls** become a WhatsApp message with the same questions; a reply updates the CRM. WhatsApp withdraws permission after four missed calls in a row, so Zuki slows down after two and stops after three until an admin presses *Start calling again*.
- **What is saved when**: progress, orders, visits, problems and snags are saved straight away; a correction (“no, 70%”) replaces the figure. If something essential is unclear Zuki asks first. Payments, expenses and bills still need a spoken yes; if the call ends before that, nothing is saved, Zuki asks for a YES on WhatsApp and the page shows what is waiting.
- **Desk device** (firmware 0.3+): asks the same questions out loud if the call was missed or couldn't be made.
- **Parts**: `src/lib/checkins.ts` (schedule, results), `checkin-agenda.ts` (questions), `caller.ts` (ElevenLabs), `/api/checkins/turn` (used during the call), `/api/cron/checkins/*` (one daily run per possible hour, so it works on every Vercel plan; on the free plan a call can come up to an hour late).
- **Needs**: `ELEVENLABS_API_KEY`, `CRON_SECRET`, `AUTH_SECRET`, `APP_URL`, a WhatsApp number with calling allowed, and an approved call permission template.

**Natural voice (optional).** By default Zuki uses the phone's best built-in voice. For a much more human voice, add one of these in Vercel → Settings → Environment Variables and redeploy:

- `ELEVENLABS_API_KEY` (from elevenlabs.io), and optionally `ELEVENLABS_VOICE_ID` to pick a voice from their Voice Library (an Indian-English voice works well for Hinglish) and `ELEVENLABS_MODEL` (default `eleven_multilingual_v2`).
- or `ZUKI_VOICE=openai` with an `OPENAI_API_KEY` that has credit (optional `ZUKI_OPENAI_VOICE`, default `coral`).

If the voice service fails, Zuki falls back to the phone's voice automatically.

**Zuki on WhatsApp (staff).** Anyone whose WhatsApp number is saved on the Team page can message the business WhatsApp number and talk to Zuki the same way — text, photos, and voice notes (voice notes need `OPENAI_API_KEY` with credit; otherwise type, or use the phone keyboard's mic). Zuki replies with what it understood; reply **YES** to save or **NO** to cancel. Project updates saved from WhatsApp are internal — send the client message from the desk. New leads, contractors and measurement sheets get a link to finish in the app.

### Voice Desk (`/desk`)

The Voice Desk is a separate, phone-friendly app with its own sign-in page at **`/desk/login`**. Save it to your phone's home screen.

- **Site supervisors, procurement and accounts** use only the Voice Desk. If they open the CRM, they're sent to the desk.
- **Owner, admin and designers** keep the full CRM and can open the desk from it.
- **New lead / New contractor by voice** (owner and admin): switch the desk to *New lead* or *New contractor* and just talk. The assistant fills the form, then asks out loud for each detail that's missing (name, phone, city, property type, budget, source, follow-up date, office, notes — or trade, rates and UPI/bank details for contractors) until everything is filled. Hands-free mode listens again after each question. It warns if the phone number already belongs to a lead, client or contractor. Works without AI too (fills field by field from your answers).
- **No signal on site?** Record as usual: the update and photos are kept on the phone and listed as *Saved on this phone*. Tap **Send now** when back online. Open the desk once with signal so it also opens offline.
- **Nearest site:** tap *Nearest site* to pick the project you're standing at (within 1 km). The first time at a site, tap *Save my current location as the site*.
- **Procurement** tab (procurement, owner, admin): vendors, purchase orders and shipments.
- **Expenses**, **Contractors** and **Snags** tabs (Phase 5), shown to the roles that use them. Accounts sees everything waiting for approval at the top.
- Each role is shown what it records and a snapshot of the project before speaking:

| Role | Records | Sees before speaking |
| --- | --- | --- |
| Site supervisor | Stage progress, work done, issues, photos | Stage list with % |
| Designer | Design approvals and changes, visits and meetings | Stage list with % |
| Procurement | Orders and deliveries, with dates (all offices) | Orders with status and ETA |
| Accounts | Payments received against milestones | Payment schedule and what's paid |
| Owner / admin | Everything | Everything |

How an update works:
1. Pick the project and tap the mic. Speak in English, Hindi, Hinglish or Arabic, or type.
2. Add photos with the camera or from the gallery. They're shrunk on the phone before upload.
3. The AI turns the update into structured changes, using only the speaker's role permissions.
4. A review card shows exactly what will be saved. Edit or remove anything, and answer any clarifying question.
5. **Send-to-client toggle**: the AI drafts a friendly client message in the client's language. You choose the photos and can edit the text. It's on by default for site, design and admin, and off for procurement and accounts.
6. Confirm. The project updates, and the desk shows **My recent updates**.

Without AI keys, the desk runs in **basic mode**: typed updates work, and stage percentages are picked up from keywords.

### Client portal (`/portal/…`)

Each client gets a private link with no password. Turn it on from **Project → Overview → Client portal**, then copy it or send it on WhatsApp. **New link** replaces the old one, and **Turn off** disables it.

On the portal, the client sees:
- overall progress, stages and expected handover
- upcoming visits
- site updates and the photos that were shared with them
- designs, which they can **approve** or **request changes** on
- the payment schedule, with paid and next-due amounts
- quotes, which they can accept, and invoices to download

The portal never shows costs, margins, vendor names, internal notes, issues or draft designs. Updates sent from the voice desk include the portal link when the portal is on. Design responses show up on the team's **Today** page.

### WhatsApp assistant (Phase 3)

When a client messages your WhatsApp Business number, the app finds them by phone number and answers from their live project data. It covers:
- **Status:** stage, % complete, latest update, next stage, handover date
- **Photos:** latest site photos (client-visible ones only)
- **Payments:** paid so far and next payment due
- **Designs:** designs waiting for their approval
- **Deliveries:** furniture and fittings status, with dates
- **Visits:** next scheduled visit

How it behaves:
- **Several projects:** a client with more than one active project is asked which one, and can say "change project" any time.
- **Asking for a person:** "talk", "manager", complaints, delays, discounts or refunds hand the chat to the team. The client is told their project manager will reply, and the assistant pauses for that client until someone clicks **Resume assistant**.
- **Unknown numbers:** they become a new **WhatsApp lead**, get a welcome message, and are flagged for sales.
- **Media:** voice notes are transcribed if the OpenAI key is set. Photos and documents are flagged for a person.
- **Privacy:** replies only use client-safe facts. They never include vendors, costs, margins, internal notes or other clients.
- **Two modes** (Team → WhatsApp assistant): **Approve before sending** (default; drafts wait in the inbox) or **Reply automatically**.
- **Without an Anthropic key:** replies use built-in rules (status, photos, payments, designs, deliveries, visits). With the key, replies are written by AI in the client's language (English, Hindi, Hinglish or Arabic), still only from the same facts.

**WhatsApp inbox** (`/inbox`, for owner, admin and designers):
- Lists all chats, with **Needs attention** first.
- Approve or edit drafts, reply yourself, and pause or resume the assistant.
- The Today page and the menu show how many chats need you.

**Proactive messages:**
- **Voice Desk updates:** updates sent to clients go out on WhatsApp and appear in the inbox.
- **Weekly summary:** sent every **Saturday 10:00 IST**, one per active project. It can be turned off in Team settings.

**WhatsApp's 24-hour rule:** you can message a client freely only within 24 hours of their last message. Outside that window, the app uses your approved **template** if one is set up; otherwise the message is marked "queued" in the inbox.

#### Connecting WhatsApp (one time, about 30–60 minutes)

1. Go to **business.facebook.com**, create or select your Business, and verify it if asked.
2. Go to **developers.facebook.com → My Apps → Create app → Business**. Add the **WhatsApp** product.
3. In **WhatsApp → API Setup**:
   - Add your business phone number. It must not already be used in the WhatsApp app; a new number or a migrated one works.
   - Copy the **Phone number ID** into the Vercel variable `WHATSAPP_PHONE_NUMBER_ID`.
4. Create a **permanent access token**:
   - Go to Business settings → Users → **System users**. Add a system user as Admin.
   - Click **Generate token** for your app, with the permissions `whatsapp_business_messaging` and `whatsapp_business_management`.
   - Put the token in `WHATSAPP_TOKEN`.
5. In the Meta app, open **App settings → Basic** and copy the **App secret** into `WHATSAPP_APP_SECRET`.
6. Make up any long random text and put it in `WHATSAPP_VERIFY_TOKEN`. Redeploy on Vercel.
7. In **WhatsApp → Configuration → Webhook**, click **Edit**:
   - Callback URL: `https://YOUR-SITE/api/whatsapp/webhook`
   - Verify token: the same text as `WHATSAPP_VERIFY_TOKEN`
   - Click **Verify and save**, then **subscribe to `messages`**.
8. Create a message template in **WhatsApp Manager → Message templates**. Choose category **Utility** and give it a name such as `project_update`, with the body:
   > Hello {{1}}, here is an update from Zukhti Home: {{2}}

   Once it's approved, set `WHATSAPP_TEMPLATE_NAME=project_update` and `WHATSAPP_TEMPLATE_LANG=en`.
9. Add `CRON_SECRET` (any long random text) for the Saturday client summaries and the 7 pm owner summary, and `APP_URL` (your live address). For the owner summary, add your WhatsApp number under **Team**.
10. Redeploy. In the CRM, open **Team → WhatsApp assistant**: the checklist should show all ticks.
11. Test it: message your business number from a phone saved on a client (it needs a project). Then open **WhatsApp** in the CRM to see the draft.

## Floor plan → 3D home (Designs tab)

Each project's **Designs** tab has a **Floor plan → 3D home** panel. No outside 3D service: Claude traces the plan, you check it, and the CRM builds the home in 3D in the browser.

1. **Read plan.** Upload the floor plan (JPG, PNG, WebP or PDF — the first PDF page is used) and pick an interior style. Claude traces every wall (full, half, glass partition, balcony railing), each door, archway, sliding door and window, the room names, the scale from a labelled dimension, and **every piece of furniture drawn on the plan** (bed, wardrobe, dressing table, sofa, TV unit, dining table, kitchen platform with sink/hob/fridge, washing machine, WC, basin, shower…) with its position, size and which way it faces. Takes about 30–90 seconds.
2. **Check plan.** Your plan shows behind Claude's tracing. The CRM first lines the walls up with the dark wall lines in the picture (and measures their thickness). Then fix anything wrong:
   - **Select** a wall → change it to full / half / glass / railing, **Remove wall (make it open)** for open areas, split it, or type its length and thickness. Drag a wall or its end dots to move them.
   - **Wall** draws new walls (clicks snap to wall ends and stay straight). **Door / Window / Archway / Sliding** add openings by clicking on a wall; drag them along the wall; tick **Main entrance** on the front door.
   - **Room** marks a room's floor; name it and set its type (the type decides the furniture).
   - **Furniture** — select a piece to turn it, resize it, change its type, duplicate or remove it; drag to move. The thick edge with the arrow is its front. Add missing pieces with the Furniture tool. Rooms with no furniture get furnished automatically.
   - **Scale** — click both ends of a dimension you know and type it (12'6", 3.8 m, 3800).
   - Undo / redo, zoom, pan, and a slider to fade the plan picture.
3. **Save & build 3D.** The 3D viewer opens:
   - **Dollhouse** — spin and zoom around the whole home; cut or full-height walls. Tap a room name to walk into it.
   - **Walk through** — first person. Computer: drag to look, W A S D or arrow keys. Phone: joystick + drag.
   - Change the style live and **Save the look** while it's a draft.
4. **Share with client** as usual; they can walk through it in the portal. **Edit plan** is always available: editing a design that's already with the client saves a new draft version.

Uses `ANTHROPIC_API_KEY` (already set for Zuki). Optional: `ANTHROPIC_PLAN_MODEL` to choose the Claude model for plan reading. It's a concept 3D model, not a photoreal render. Furniture drawn on the plan is built where it's drawn (pushed flat against the wall behind it); rooms with nothing drawn are furnished automatically against real walls. Service shafts stay empty.

## Design Studio: themes, moods, room styling (Designs tab → Open in studio)

Every 3D home opens in the **Design Studio** — the 3D view with a side panel:

- **Theme** — 13 ready themes (Modern, Luxury, Contemporary Indian, Japandi, Minimalist, Scandinavian, Neo-classical, Art Deco, Mid-century, Boho, Traditional, Industrial, Coastal). A theme sets the floors, wall colours, feature wall (fluted, slats, moulding, stone, marble, wallpaper or paint), wood, fabrics, metal, bed and sofa shapes, legs, ceiling (plain, cove, tray, rafters), ceiling lights (pendant, globes, chandelier, linear, rattan) and curtains.
  - **Make a theme from Pinterest pictures**: add 1–8 pictures of the look you want; Claude works out the materials, colours and furniture style and saves it as your own theme, available on every project.
- **Mood** — Bright morning, Golden hour, Cozy evening (curtains drawn, lamps on), Night luxe, Moody. Changes the sun, sky, lamps and cove lights.
- **Rooms** — style one room on top of the theme. Drop Pinterest pictures for the room (bed, flooring, wall, colours): each is read and applied. A close-up of a pattern can be used as that room's wallpaper. Or set the floor, wall paint, feature wall, colours and shapes by hand. Each side of a wall takes the paint of the room it faces.
- **Shots** — frame a view (walk-through or dollhouse) and save it. Saved shots are the views for photo-real renders (Phase B).
- **Save design** saves the look and a fresh picture for the design card. A design already with the client is saved as a new draft version.
- **+ Make another option** copies the home as "Option B", "Option C"… to style differently. **Compare 3D options side by side** on the Designs tab shows them together; share the ones you like for the client to approve. In the portal the client can also try other themes and moods (without saving).

## Photo-real pictures, videos and walk-throughs (MeltFlex)

From the Design Studio's **Shots** tab → **✨ Make photo-real pictures** (or **✨ Photo-real** on the Designs tab):

1. Each saved view shows an **instruction written from the design** — room, theme, materials and colours (in designer colour names), the room's Pinterest notes, and the mood's lighting — starting with "Turn this 3D draft into a photorealistic interior photograph. Keep the exact geometry…". Edit it if you like.
2. Pick **Lite / Standard / Pro** detail and **1–3 variations** → **✨ Make photo-real**. Pictures arrive in about 20–60 seconds. Click one to compare it with the 3D view (drag the slider).
3. On a picture: **🎬 Video** (4 s or 8 s camera move, a few minutes) or **🧭 Walk-through** (an explorable 3D space with a link, about a minute).
4. **☆ Show client** on the best pictures, videos and walk-throughs; once the design is shared they appear in the client's portal under the design.

Credits (MeltFlex): picture 10 (lite 8, pro 15) each, video 100 (4 s) / 150 (8 s), walk-through 30. Failed jobs are refunded by MeltFlex.

Setup: `MELTFLEX_API_KEY` (from meltflexai.com/settings, plan with API access) in Vercel → Settings → Environment Variables, then redeploy. Long jobs run in the background; the page checks back every few seconds.

## Set up and deploy on Vercel

1. **Import the repo** in Vercel (New Project → this repo). Framework: Next.js.
2. **Database:** in the Vercel project → Storage → add **Neon Postgres** and connect it to the project. It sets the database variables automatically. No extra connection string is needed.
3. **Photo storage:** Storage → add **Blob** and connect it to the project. Its settings are added automatically.
4. **Environment variables** (Settings → Environment Variables), see `.env.example`:
   - `AUTH_SECRET`: a long random string (`openssl rand -base64 32`)
   - `OPENAI_API_KEY`: speech-to-text for voice notes
   - `ANTHROPIC_API_KEY`: understanding updates, client messages, AI BOQ drafts, lead follow-ups and the daily summary (`ANTHROPIC_MODEL` defaults to `claude-sonnet-5-5`). Without it, follow-ups use templates and the summary is a plain list.
   - `CRON_SECRET`: protects the scheduled jobs (weekly client summary; the daily job sends the owner summary and clients' maintenance reminders)
   - `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`: optional for now; client updates are saved as *queued* until these are set
   - `APP_URL`: optional, your live address (e.g. `https://crm.zukhtihome.com`) used in portal links; otherwise taken from the request
5. **Deploy.** Database tables are created automatically on each deploy (`vercel-build` runs the migrations).
6. **Create the owner login:** open your live site. On a fresh install it goes to a one-time **setup** page. Enter your `AUTH_SECRET` value as the setup code, then your name, email and password. The three offices are created and you're signed in. The setup page stops working once this first account exists. Add your team under **Team**.

   (Alternative from a terminal: `npm run create-owner -- email "Name" "password"` with `DATABASE_URL` in `.env`.)

## Run locally

```bash
npm install
cp .env.example .env        # fill in DATABASE_URL, DIRECT_URL, AUTH_SECRET
npm run db:migrate
npm run db:seed             # demo data: owner@zukhti.com / zukhti123 (also admin@, designer@, site@, procurement@, accounts@, dubai@)
npm run dev
```

Don't run `db:seed` on the live database, because the demo logins share a known password.

## Notes

- **WhatsApp:** free-form messages only reach clients who have messaged your business number in the last 24 hours. Outside that window, the app uses your approved template (see Phase 3 setup).
- **Voice notes, photos and design files** are stored in Vercel Blob with unguessable links. Anyone with the link can open the file.
- **Portal links** work like a private link: anyone who has the link can see that client's projects. Use **New link** if one is shared by mistake.
- **Schema changes:** edit `src/db/schema.ts`, run `npm run db:generate`, and commit the new file in `drizzle/`.

## Ideas for later

- Tally / Zoho Books export of invoices and payments
- Vendor portal for China suppliers to update production and shipping themselves
