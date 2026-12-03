# Cooler Inventory v2 — Firebase setup (about 10 minutes)

The new version runs at **https://aivarszaikovskis-ops.github.io/inventory/v2/**.
The old Google Sheets version keeps working at the main address until you switch.

Use a **company Google account** (not a personal one), so the project stays with the company.

## 1. Create the Firebase project

1. Open https://console.firebase.google.com → **Create a project**.
2. Name: `cooler-inventory` → Continue → turn **Google Analytics off** → **Create project**.

## 2. Turn on user name / password sign-in

1. Left menu: **Build → Authentication → Get started**.
2. Tab **Sign-in method** → **Email/Password** → turn on the first switch (**Email/Password**) → **Save**.
   (Users log in with a user name; the app handles the e-mail part internally.)
3. Tab **Settings** → **Authorized domains** → **Add domain** → `aivarszaikovskis-ops.github.io` → **Add**.

## 3. Create the database

1. Left menu: **Build → Firestore Database → Create database**.
2. If asked for an edition, choose **Standard**.
3. Location: a European one, e.g. **eur3 (Europe)** or **europe-north1 (Finland)**. This cannot be changed later.
4. Choose **Start in production mode** → **Create**.
5. Open the **Rules** tab, delete everything there, paste the whole content of `v2/firestore.rules`, click **Publish**.

## 4. Connect the app

1. Click the gear icon → **Project settings** → **General** → section **Your apps** → click the **</>** (Web) icon.
2. App nickname: `inventory` → do **not** tick Firebase Hosting → **Register app**.
3. Copy the `firebaseConfig = { ... }` block that is shown.
4. Either send it to Claude, or put it into `v2/config.js` on GitHub yourself
   (open the file → pencil icon → replace `null` with the `{ ... }` block → **Commit changes**).
   These values are not secret; access is protected by the rules from step 3.

## 5. First administrator — do this right away

1. Open https://aivarszaikovskis-ops.github.io/inventory/v2/ (wait 1–2 minutes after the config change).
2. The page shows **First administrator**. Enter your user name (e.g. `aivars`), name and password.
3. All 12 warehouses are created automatically.

Only the first person to open the page can become the first administrator, so do it as soon as the config is in place.

## 6. Create users

Tab **Users** (Lietotāji):

| Who creates | Can create |
| --- | --- |
| Administrator | everyone: administrators, country managers, warehouse managers, workers |
| Country manager | warehouse managers and workers in their country |
| Warehouse manager | workers in their own warehouse |

The app shows the user name and password once — give them to the person. Users can change their password by tapping their name at the top. A forgotten password: the manager opens **Users → New password**.

Workers open the same link (the QR code is in the menu under your name) and log in.

## 7. Monthly use

1. Warehouse manager: tab **Warehouse** → **Start a new inventory** (tick "use the current list" or upload a new Excel).
2. Workers scan (handheld scanner, phone camera or photo). Works offline too; scans are sent when the connection is back.
3. Manager: reports in the **Warehouse** tab; then **Close inventory**.
4. Country manager / administrator: tab **Overview** shows all warehouses; **Combined report** downloads one Excel for all.

## Free plan

The free Spark plan includes 20,000 database writes and 50,000 reads per day.
Your volume (about 7,000 coolers spread over Friday and Saturday) uses roughly 8,000 writes and 30,000 reads on the busiest day.
Usage can be checked in **Firestore Database → Usage**. If you ever get close to the limit, switch to the Blaze plan and set a budget alert; at this volume it would cost a few cents.
