# Finpulse

Expense approvals for small teams. Employees submit claims, a manager approves them, then a finance manager gives the final approval.

## How people get in

1. **A company registers** on the home page (`/`) with its name, the admin's name, team size, work email and password. Team size (1-5, 6-10, 11-50, 51-200 or 200+ people) is only information about the company: the free plan and any future pricing count active users, not this answer. Companies that chose the older 1-10 option keep it, and the server still accepts it. That person becomes the **company admin** and is signed in straight away. The admin has their own Admin portal and is not part of the approval chain, so the finance manager does not have to be the admin. In a small team the founder usually checks and pays every claim: ticking **I also approve and pay claims** at sign-up makes them the finance manager as well as the admin. Claims from employees with no manager then come straight to them, and the Admin portal shows a shorter small-team checklist until a manager is added.
2. **The admin adds the team** from the Team page:
   - One person at a time with the **Add a person** form on the Team page: name, job title, work email, role (employee, manager, finance manager or admin) and a password the admin types in, or an email invite.
   - The admin can change anyone's role later from the dropdown next to their name. The admin cannot change their own role, so the company never loses its admin.
   - **Make admin** gives someone else admin rights as well. A finance manager or manager who is made admin keeps their own job and also gets the team tools. A company can have several admins, and any admin can take the rights away from another admin or remove them, but nobody can change their own admin rights or remove themselves. So the company always keeps at least one admin.
   - The admin resets other people's passwords without knowing the old one. For their own password they use **Change password**, which asks for the current password first. So someone who finds the admin signed in cannot lock the admin out.
3. **Everyone signs in at `/sign-in`** with their work email and password. The account's role decides where they land: employees in the Employee portal, managers in the Manager portal, finance managers in the Finance portal, admins in the Admin portal.

## How a claim is approved

| Step | Who | Status after it |
| --- | --- | --- |
| Submit the claim | Employee | `pending` (Pending) |
| First check | Manager | `manager_approved` (With finance), or `rejected` with a note |
| Final check | Finance manager | `approved`, or `rejected` with a note |

Managers, finance managers and admins send their own claims too, from **My expenses** in their side menu. Nobody can approve their own claim:

- A manager's claim goes to the other managers, then finance. If they are the only manager, it goes straight to finance.
- A finance manager's claim goes to a manager first. If there is no other finance person, the manager's approval is final.
- An admin's claim goes to every manager, then finance, like an employee with no manager.

The finance manager sees the manager's note next to each claim. The employee sees every status change and the note of whoever rejected the claim.

### Manager teams

A company can have several managers. On the Team page the admin picks who each employee **reports to**.

- A manager sees and reviews claims only from their own team.
- Employees with no manager yet are visible to every manager, so no claim gets stuck.
- The finance manager sees claims from every team.
- If a manager is given another role, their team has no manager until the admin picks a new one.

## Features

**For employees**
- Submit a claim with a receipt (PDF, PNG or JPG, up to 3 MB), or take a photo of the bill with the phone camera.
- **Receipt scan** starts by itself when any receipt is attached (PDF, PNG or JPG, by file picker, drag and drop or the camera) and fills the title, amount, date, GSTIN and GST in fields that are still empty (the date only if it is still today). Photos are read in the browser with Tesseract.js. PDFs are read with PDF.js 3.11.174 (loaded from jsDelivr with an integrity hash): the text inside a digital PDF is used directly from its first five pages and its last page, and a scanned PDF's first page is drawn and read like a photo. **Fill from receipt** reads it again. A newer file or a reset form cancels a scan that is still running.
- GST bills: add the GST amount and the seller's GSTIN.
- Mileage: pick Mileage, type the kilometres, and Finpulse works out the amount at the company rate.
- Other currencies: pay in US dollars, euros, pounds and more. Finpulse changes it to rupees at the rate on the expense date (from frankfurter.dev).
- Save drafts, and withdraw a pending claim to edit it before a manager looks at it.
- See the history of every claim: who did what, and when.
- A warning if the claim looks like a duplicate (same amount and date, or the same receipt file).

**For managers and finance**
- Flags on claims that look like duplicates or are above the company limit for their category.
- Approve several claims at once.
- A manager who is away can hand their approvals to another manager.
- Team budgets: see this month's approved spend against the budget.
- Finance marks approved claims as **Paid**, with the payment date.
- All claims: search, filter by category, dates and amount, and download CSV, Tally XML or a Zoho Books journal CSV.

**For the admin**
- The Free plan card, on the Admin portal and the Team page, shows how many people were active this month. An active user is anyone who sends or decides a claim. The free plan covers 5. Above 5, the card says what the planned paid price would be (₹49 per active user a month), but nobody is blocked or charged: there is no billing yet, and Finpulse is free for every team during pilots. `GET /api/company/plan` returns the numbers.
- The Admin portal shows the whole company: a setup checklist for a new company, money waiting with managers, with finance and to be paid, what was paid this month, the claims waiting the longest and who they are waiting on, team budgets and the latest activity.
- The admin sees every claim on All claims and Reports, but cannot approve, reject or pay. Managers and finance make those decisions.
- Invite people by email, so they set their own password.
- Set the mileage rate, a limit for each category, and a monthly budget for each manager's team.
- See an activity log of who changed what.

**Live updates**
- Open pages update by themselves, with no refresh. Every 20 seconds, and as soon as you come back to the tab or app, the page asks `GET /api/changes` for a short code that changes whenever a claim or the activity log changes. Only when it changes does the page load its data again.
- New items get a short green highlight, the bell count goes up and a small message says what happened. The page keeps your place, an open claim and anything you are typing.
- Checks pause while the tab or app is in the background.

**Accounts**
- Forgot password: a reset link by email, valid for 1 hour.
- Sign-up limits: one network can create at most 5 companies a day, and 30 sign-up tries in 10 minutes.
- `GET /api/health` answers `{"ok":true}` to the outside world. Only a request made on the server itself (no proxy in between) also gets the database kind and company count.
- Unknown pages get a Finpulse "Page not found" page, and unknown API routes a JSON `Not found.`, instead of the framework's default message.
- Strong passwords: at least 8 characters, and not a common password, a keyboard or number run, one repeated character, or one that contains the person's name, email or company name. A hint under each new password field says weak, okay or strong as you type. The same rules (`code/public/js/password-rules.js`) run in the page and on the server for sign-up, invite and reset links, adding a person, an admin reset and Change password. Passwords set before these rules keep working.
- Two-step sign-in with an authenticator app, from the Account page.
- Emails when a claim needs someone, is decided or is paid.

**Mobile and look**
- Works on phones, and can be installed from the browser as an app (Android and desktop: Install app on the Account page; iPhone: Share, then Add to Home Screen).
- Dark mode, or follow the device setting.

## Settings on the server

| Setting | What it does |
| --- | --- |
| `SESSION_SECRET` | Signs the sign-in cookie. Use a long random value. |
| `DATABASE_URL` (or `POSTGRES_URL`) | Use a PostgreSQL database, for example Neon. This is the setting for the live site. |
| `DATABASE_POOL_SIZE` | Connections each server copy keeps open to Postgres. Default 5. |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Use a Turso database when no Postgres address is set. Without any of these, Finpulse uses `data/finpulse.db`. |
| `RESEND_API_KEY` | Sends emails through Resend. Without it, emails are not sent: they are kept and shown to the admin on the Team page. |
| `EMAIL_FROM` | The sender, for example `Finpulse <hello@yourdomain.com>`. |
| `APP_URL` | The site address used in email links, for example `https://finpulse-liart.vercel.app`. |
| `NODE_ENV` | Set to `production` on your own server. The sign-in cookie is then sent over HTTPS only. Vercel does this by itself. |
| `PORT`, `HOST` | Where Finpulse listens. Default `3000` on every address. On a server behind Caddy or Nginx, use `HOST=127.0.0.1` so only the web server can reach it. |

## Moving the live site to PostgreSQL

Finpulse picks its database from the settings: Postgres when `DATABASE_URL` is set, otherwise Turso, otherwise the local file. The tables are created on the first start.

1. In Vercel, open the project, then **Storage**, **Create Database**, **Neon (Postgres)**, and connect it to the project. Vercel adds `DATABASE_URL`.
2. Copy the current data across once. Run this on a laptop with the Turso settings and the new Postgres address (use Neon's pooled address, the one with `-pooler` in it):

   ```bash
   TURSO_DATABASE_URL=... TURSO_AUTH_TOKEN=... DATABASE_URL=... npm run copy-to-postgres
   ```

   It copies everything in one go, or nothing if something fails, and it refuses to run if the Postgres database already has data.
3. Deploy. Once the live site works on Postgres, remove the two Turso settings from Vercel.

### Why the app copes with more load now

- Receipts live in their own `receipts` table. Lists of claims no longer read every receipt file, only the one someone opens.
- Managers' team filtering, the duplicate check and the Team list each run as one query, not one query per claim or person.
- Indexes on the columns that pages search by: company, manager, person and date, status, receipt fingerprint.
- Postgres handles many people writing at once and keeps a pool of connections ready.

## Tech stack

| Part | Tool |
| --- | --- |
| Pages | HTML, CSS and plain JavaScript |
| Server | Node.js with Express |
| Signed-in sessions | `cookie-session` (a signed cookie) |
| Database | PostgreSQL through `pg` on the live site; SQLite through `@libsql/client` on a laptop (a local file, or Turso) |
| Mobile app | A web app manifest and a service worker (`code/public/sw.js`) |
| Passwords | bcrypt (the `bcryptjs` package), stored only as hashes |
| Active profile | `localStorage` (`finpulse.profile`) |

## Run it

You need Node.js 22.13 or newer.

```bash
npm install
npm run seed
npm start
```

Then open http://localhost:3000. `npm run seed` adds the demo team from the Figma wireframe.

`npm run dev` restarts the server automatically when you change a server file. Sign-ins are kept in a signed cookie, so restarting the server keeps everyone signed in.

The home page shows a picture of the Manager portal from `code/public/assets`. There are four files: `manager-portal.png` (1440 pixels wide), `manager-portal-2880.png` (2880 pixels wide, for high-resolution screens) and an AVIF copy of each, which is about a third of the size. Browsers pick the sharpest file they need and fall back to PNG if they cannot show AVIF. To update the picture, take a new screenshot of the Approvals page at 1440 by 1258 pixels, at normal and double resolution, and make the AVIF copies with `sips -s format avif -s formatOptions 80 picture.png --out picture.avif`.

The For employees and For managers sections show phone screenshots: `phone-employee.png` and `phone-manager.png` (1170 by 2532 pixels), half-size PNG copies ending in `-585` for older browsers, and an AVIF copy of each full-size file. Only make AVIF copies of pictures with an even width: the Mac's AVIF maker turns pictures with an odd width, such as 585, into a dark square.

## Demo accounts

Run `npm run seed` once to add the demo company **Ubhar** and its team from the Figma wireframe. Then sign in at http://localhost:3000/sign-in.

Quickest accounts to try:

- **Company admin (Admin portal):** `utkarsh.sonthalia@ubhar.company` / `finpulse123`
- **Finance manager:** `tanushree.bhowmik@ubhar.company` / `finpulse123`
- **Manager:** `harjot.dhillon@ubhar.company` / `finpulse123`
- **Employee:** `zoya.mir@ubhar.company` / `finpulse123`

| Person | Email | Password | Role | Lands in |
| --- | --- | --- | --- | --- |
| Utkarsh Sonthalia | utkarsh.sonthalia@ubhar.company | finpulse123 | Company admin (Founder) | Admin portal |
| Tanushree Bhowmik | tanushree.bhowmik@ubhar.company | finpulse123 | Finance manager | Finance portal |
| Harjot Dhillon | harjot.dhillon@ubhar.company | finpulse123 | Manager of Siddhesh, Zoya and Rinchen | Manager portal |
| Arnav Kulkarni | arnav.kulkarni@ubhar.company | finpulse123 | Manager of Lalrinpuii and Pranjal | Manager portal |
| Siddhesh Parab | siddhesh.parab@ubhar.company | finpulse123 | Employee (Product designer) | Employee portal |
| Lalrinpuii Ralte | lalrinpuii.ralte@ubhar.company | finpulse123 | Employee | Employee portal |
| Pranjal Bora | pranjal.bora@ubhar.company | finpulse123 | Employee | Employee portal |
| Zoya Mir | zoya.mir@ubhar.company | finpulse123 | Employee | Employee portal |
| Rinchen Bhutia | rinchen.bhutia@ubhar.company | finpulse123 | Employee | Employee portal |

A database seeded before the Admin portal keeps Tanushree as finance manager and admin. Running the seed again adds Utkarsh as a second admin.

These passwords are for the demo only. The database stores them as bcrypt hashes, never as plain text.

## Project structure

All the code is in the `code` folder. The package files and the database sit next to it.

```
code/
  server/
    index.js   Express server, session setup, and the pages in public/
    db.js      Database setup: Postgres, Turso or a local SQLite file, the tables and indexes
    auth.js    Register, sign in, sign out, who is signed in, and the admin's team tools
    claims.js  Expense claims: list, submit, save and finish drafts
    review.js  Manager and finance review: team claims, receipts, approve, reject, approve many, mark paid, delegate, budgets
    company.js Admin settings: mileage rate, category limits, team budgets, activity log, waiting emails
    notify.js  Emails about claims, claim history and duplicate checks
    copy-to-postgres.js  One-time copy of the Turso or local data into Postgres
    tools.js   Shared helpers: claim events, activity log, email, invite and reset links, two-step codes, exchange rates
    seed.js    Demo company Ubhar, its team, six months of claims (June to November 2026) and claims to review
  public/
    html/index.html     Home page: company registration (Figma "Company sign up")
    html/sign-in.html   Sign in for everyone
    html/employee.html  Employee portal: My expenses (Figma "Employee portal")
    html/overview.html  Employee portal: Overview (claims that need attention, latest activity)
    html/reports.html   Employee portal: Reports (month chart, categories, claims table, CSV download)
    html/manager.html   Manager portal: Approvals (review queue, approve or reject with a note)
    html/finance.html   Finance portal: Approvals (claims managers approved, final decision)
    html/company-reports.html Finance portal: Reports (company spend by month, each employee by month)
    html/admin.html     Admin portal: Overview (setup checklist, money waiting, oldest claims, budgets, activity)
    html/all-claims.html Manager, finance and admin: All claims (filter by person and status, CSV download)
    html/team.html      Admins: Team (admin adds and invites people, roles, managers, passwords, rules, budgets, activity)
    html/account.html   Everyone: change password, two-step sign-in, light or dark, install the app
    html/forgot-password.html  Ask for a password reset link
    html/set-password.html     Set a password from an invite or reset link
    html/offline.html   Shown when the installed app has no connection
    html/privacy.html   Privacy: what Finpulse keeps, who sees it, cookies and outside services
    html/terms.html     Terms of use for companies and their people
    html/help.html      Help: answers to common questions for every role
    css/app.css         Phone layout and dark mode for every page
    js/app.js           Installs the service worker, the phone menu, the theme picker and the install button
    js/theme.js         Applies light or dark before the page draws
    js/account.js       Account page
    js/password.js      Forgot and set password pages
    manifest.json       Lets phones install Finpulse as an app
    sw.js               Service worker: keeps the app files for offline use
    css/styles.css      Styles for the home page
    css/employee.css    Styles for the portal pages (employee and manager)
    css/manager.css     Extra styles for the manager and finance pages
    css/sign-in.css     Styles for the sign-in page
    js/register.js      Registration form
    js/sign-in.js       Sign-in form
    js/portal.js        Shared portal code: who is signed in, sign out, notifications, help
    js/helpers.js       Shared helpers for the portal pages: money, dates, badges
    js/employee.js      My expenses: stats, new claim form, drafts and recent claims
    js/overview.js      Overview page
    js/reports.js       Reports page
    js/approvals.js     Approvals page for managers and finance
    js/all-claims.js    All claims page
    js/company-reports.js Finance reports: month bar chart, employee by month table, CSV
    js/team.js          Team page: add people, change roles, make admins, reset passwords, change your own password
    js/admin.js         Admin portal overview
data/finpulse.db  The database file (created on first run, not committed)
package.json      Scripts and packages
```

## API

| Method and address | Who | Purpose |
| --- | --- | --- |
| POST /api/companies | Anyone | Register a company and its admin; signs the admin in |
| POST /api/signin | Anyone | Check email and password; returns the person, whose role picks the portal |
| POST /api/signout | Signed in | Sign out |
| GET /api/me | Signed in | The signed-in person and their company |
| GET /api/team | Company admin | People in the company |
| POST /api/team/people | Company admin | Add an employee or manager with a password the admin chooses |
| POST /api/team/password | Company admin | Reset the password of someone else in the company |
| POST /api/me/password | Signed in | Change your own password; needs your current password |
| POST /api/team/role | Company admin | Change someone's role to employee, manager, finance manager or admin (not their own) |
| POST /api/team/admin | Company admin | Give someone admin rights or take them away (not your own) |
| POST /api/team/manager | Company admin | Pick which manager an employee reports to, or none |
| GET /api/claims | Signed in | Your own claims, newest first |
| POST /api/claims | Signed in | Submit a claim, or save it as a draft |
| POST /api/claims/:id | Signed in | Change or submit one of your drafts |
| GET /api/review/claims | Manager, finance or admin | Submitted claims with who sent them: a manager gets their own team and anyone with no manager, finance and admins get everyone |
| GET /api/review/claims/:id/receipt | Manager, finance or admin | Open the receipt file of a claim |
| POST /api/review/claims/:id | Manager or finance | Approve or reject a claim waiting for you; a rejection needs a note |

## Team

Utkarsh Sonthalia and Ayesha Aftab Shams.
