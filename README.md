# THE WALK — Food Street Management System (Localhost FYP)

React + TypeScript + Vite frontend, Django REST Framework backend, SQLite database. No paid hosting/domain required.

## Requirements
- Python 3.11+
- Node.js 20+
- Internet is needed only for the first `npm install` / `pip install`.

## 1) Start backend
Open Terminal / PowerShell:
```bash
cd backend
python -m venv venv
```
Activate environment:
- Windows PowerShell: `venv\Scripts\Activate.ps1`
- Windows CMD: `venv\Scripts\activate.bat`
- macOS/Linux: `source venv/bin/activate`

Then:
```bash
pip install -r requirements.txt
python manage.py migrate
python manage.py seed_demo
python manage.py seed_test_data   # optional: more restaurants, a month of orders, reviews
python manage.py runserver
```
`seed_test_data` is safe to run again (nothing is duplicated); `seed_test_data --clear` removes its orders and reviews.
Backend API: http://127.0.0.1:8000/api/

> **Updating an existing copy?** Always run `python manage.py migrate` after pulling new code.
> Back up `backend/db.sqlite3` first — migration `0005` (restaurant accounts) can't be undone.

## 2) Start frontend
Open a second terminal:
```bash
cd frontend
npm install
npm run dev
```
Open http://localhost:5173. The Vite dev server forwards `/api` and `/media` to Django, so there's
nothing else to configure.

### Use it from a phone (same Wi-Fi)
```bash
npm run dev:lan
```
Vite prints a `Network:` address such as `http://192.168.1.5:5173` — open that on the phone.
Django can stay on 127.0.0.1; the phone only talks to Vite.

## Running it again (after the first setup)
Everything is already installed, so only two commands are needed, each in its own terminal:

**Terminal 1 — backend**
```bash
cd backend
source venv/bin/activate        # Windows: venv\Scripts\Activate.ps1
python manage.py runserver
```
**Terminal 2 — frontend**
```bash
cd frontend
npm run dev                     # or: npm run dev:lan  (to open it from a phone)
```
Open http://localhost:5173. Press `Ctrl + C` in each terminal to stop.

- Your data (restaurants, menus, orders, quick filters) is kept in `backend/db.sqlite3`,
  so there's no need to run the seed commands again.
- Pulled new code from GitHub? Run `python manage.py migrate` once before `runserver`.

## Demo login accounts
- Admin: `admin` / `admin123`
- Holihens: `holihens` / `holihens123`
- Pizza Melts: `pizzamelts` / `pizzamelts123`
- The Grill: `thegrill` / `thegrill123`
- Biryani House: `biryanihouse` / `biryanihouse123` (added by `seed_test_data`)
- Sweet Tooth: `sweettooth` / `sweettooth123` (added by `seed_test_data`; starts closed for orders)

These are for localhost demos only. New passwords must pass Django's password rules
(8+ characters, not too common, not all numbers, not too similar to the username).

## Configuration (optional)
Nothing needs configuring for local use. To change settings, copy the example files:
- `backend/.env.example` → `backend/.env` — debug mode, secret key, allowed hosts, upload size limit, rate limits.
- `frontend/.env.example` → `frontend/.env` — where the dev server finds Django.

## Tests
```bash
cd backend
python manage.py test core
```
Covers login and data isolation between restaurants, password rules, the order workflow,
private order tracking, upload checks, rate limits, menu editing, open/closed and sold-out rules,
notes, requesting and paying the bill, the admin sales report, customer reviews, drinks and quick filters (58 tests). Uses a temporary database, never `db.sqlite3`.

## Features
- Separate login for admin and restaurant accounts; each restaurant only sees its own menu and orders
- Admin creates/removes restaurants, sets sponsored/ranking, manages tables, sees all orders
- Customers pick a table, browse menus, order from several restaurants at once, and track progress live
- Live order feed for restaurants (updates every 10 s, chime + badge for new orders)
- Order status workflow enforced by the server: New → (Waiter) → Confirmed → Preparing → Ready → Served; cancel only before Preparing
- Restaurants can edit menu items (name, price, category, description); past orders keep the price they were placed at
- "Open / Closed" switch per restaurant: closed restaurants stay visible but can't receive orders
- Items can be marked **sold out** (shown, but can't be ordered) or hidden from the menu; a one-tap "Quick stock" strip sits next to the orders
- Customers can add a note to each item ("no onions") and to the whole order ("nut allergy"); restaurants see them highlighted on the order
- Customer menus refresh every 30 s, so sold-out items and closed restaurants show up without reloading
- Menus grouped by category with a search box and a ⭐ Featured section; the home page has a dish/restaurant search and a "Featured dishes" strip
- **Drinks** are their own type of item: a separate "Drinks & extras" section in each menu, an "Add a drink?" suggestion in the cart once food is added, and a separate "Your drinks" panel (with a quick add form) for restaurants
- Home page: animated headline ("Your table. Your burgers 🍔 / biryani 🍛 / drinks 🥤 …" — tap the word to see those dishes), drifting food emojis, and quick-filter food chips under the search bar
- **Quick filters (admin):** the admin adds, edits, reorders and removes those chips (name, emoji, matching words, or "all drinks"). A dish shows under a chip when its name or category contains one of the words; chips with no dishes stay hidden. Restaurants get the chip names as category suggestions and see which chip a new dish will appear under
- Sponsored restaurants get their own row and are no longer repeated in the main list
- **Request the bill:** the customer sees one running bill across all restaurants they ordered from and can ask for it; staff get a chime and a "Bills requested" panel grouped by table, then mark it paid (admin settles the whole table, a restaurant its own share). Paid orders can't be cancelled
- **Customer reviews:** once an order is served, the customer can rate it (1–5 stars, optional comment, name, photo and stars per dish). Only the person holding the order's tracking code can review it, once, so every review is a "Verified order". Ratings show on restaurant cards, menus and dishes; each menu has a Reviews section with a star breakdown (tap a bar to filter), sorting and "Load more". Restaurants reply publicly; the admin can hide abusive reviews (they stop counting)
- **Sales reports** for the admin (last 7 / 30 / 90 days or all time): revenue, orders, average order, collected vs still to collect, cancellations; charts of revenue by day, busy hours, revenue by restaurant and best-selling dishes, each with a hover tooltip and a "Show table" view. Calculated in the database (`GET /api/reports/sales/?days=7`), grouped in local time
- Animations with anime.js v4 (all switched off by the OS "reduce motion" setting):
  - customers: headline word-by-word, rows that appear as you scroll to them (`onScroll`), dishes flying into the cart, totals that count up, menu search that glides dishes into place, a self-drawing ✓ when the bill is paid (`createDrawable`), animated order tracking
  - staff: new orders and bill requests drop in with a glow, a PAID stamp then the bill folds away (`createTimeline`), report bars that grow and totals that count up, Quick-stock chips that flip, login form shakes on a wrong password, messages slide in and success messages hide themselves
  - each component keeps its animations in one anime.js scope (`createScope`, see `useAnimeScope` in `lib/motion.ts`), so they are all cleaned up together
- Image uploads limited to JPEG/PNG/WebP/GIF up to 5 MB; per-IP rate limits on login, ordering and tracking
- Mobile-responsive UI

## Project layout
```
backend/
  config/settings.py      settings (reads backend/.env)
  core/models.py          Restaurant, Table, MenuItem, Order, OrderItem
  core/views.py           API endpoints and permission rules
  core/reports.py         admin sales report endpoint
  core/reviews.py         customer reviews: writing, listing, replies, hiding, ratings
  core/throttles.py       rate limits
  core/tests.py           automated tests
frontend/src/
  App.tsx                 sign-in state, messages, data loading, which screen to show
  views/                  CustomerView, LoginView, AdminView, RestaurantView
  components/             Header, OrdersPanel, BillsPanel, BillBox, ReportsPanel, Charts, TrackCard, MenuModal, ...
  hooks/                  useLiveOrders (staff order feed), useOrderTracking (customer tracking)
  lib/                    api client, types, constants, small helpers, motion.ts (anime.js helpers)
```

## Deploy to PythonAnywhere (free)
The whole site runs as one Django app at `https://YOURNAME.pythonanywhere.com`: Django serves the
API, the built React app and uploaded images. SQLite and images live on PythonAnywhere's disk, so
data survives restarts. Below, replace `YOURNAME` with your PythonAnywhere username.

**1. Build the frontend on your computer** (the free plan has no up-to-date Node.js):
```bash
cd frontend
npm install
npm run build
zip -r dist.zip dist
```
Sign up at https://www.pythonanywhere.com (Beginner account), open **Files**, and upload
`frontend/dist.zip` to `/home/YOURNAME/`.

**2. Get the code and install it**: open **Consoles → Bash**:
```bash
git clone https://github.com/mubashir1255/the-walk-fyp.git
cd the-walk-fyp
unzip ~/dist.zip -d frontend
mkvirtualenv --python=python3.11 thewalk     # 3.11 or newer
pip install -r backend/requirements.txt
```
(If the GitHub repo is private, clone with a personal access token as the password.)

**3. Configure**: still in the console:
```bash
cd ~/the-walk-fyp/backend
cat > .env <<EOT
DJANGO_DEBUG=0
DJANGO_SECRET_KEY=$(python -c "import secrets; print(secrets.token_urlsafe(50))")
DJANGO_ALLOWED_HOSTS=YOURNAME.pythonanywhere.com
CSRF_TRUSTED_ORIGINS=https://YOURNAME.pythonanywhere.com
EOT
python manage.py migrate
python manage.py seed_demo            # plus seed_test_data if you want sample orders
python manage.py collectstatic --noinput
python manage.py changepassword admin # do this for every demo account you keep
```

**4. Create the web app**: **Web → Add a new web app → Manual configuration**, same Python version. Then on the Web tab:
- **Virtualenv:** `/home/YOURNAME/.virtualenvs/thewalk`
- **Source code:** `/home/YOURNAME/the-walk-fyp/backend`
- **WSGI configuration file**: click it, delete everything, and paste:
  ```python
  import os, sys
  sys.path.insert(0, "/home/YOURNAME/the-walk-fyp/backend")
  os.environ["DJANGO_SETTINGS_MODULE"] = "config.settings"
  from django.core.wsgi import get_wsgi_application
  application = get_wsgi_application()
  ```
- **Static files** (optional but faster):

  | URL | Directory |
  |---|---|
  | `/static/` | `/home/YOURNAME/the-walk-fyp/backend/staticfiles` |
  | `/media/` | `/home/YOURNAME/the-walk-fyp/backend/media` |
  | `/assets/` | `/home/YOURNAME/the-walk-fyp/frontend/dist/assets` |
- **Force HTTPS:** on.

Press **Reload** and open `https://YOURNAME.pythonanywhere.com`. If something fails, check the
**error log** link on the Web tab.

**Free plan notes:** log in and click **"Run until 3 months from today"** on the Web tab before it
expires, or the site is switched off. Disk space is 512 MB, so keep uploaded images reasonable.

**Updating the live site** after you change code:
```bash
# on your computer: build again and upload the new dist.zip to /home/YOURNAME/
cd ~/the-walk-fyp && git pull
rm -rf frontend/dist && unzip ~/dist.zip -d frontend
workon thewalk
cd backend && pip install -r requirements.txt && python manage.py migrate && python manage.py collectstatic --noinput
```
Then press **Reload** on the Web tab. Download `backend/db.sqlite3` from **Files** now and then as a backup.

## Important notes
This is a university project development build, not a security-audited production system.
Do not expose Django's development server (`runserver`) to the public internet; use the deployment steps above.
