# Cooler Inventory v2 — setup (about 3 minutes)

The app is already connected to the same Firebase project as CS BMS (**bcs-adazi**).
Its data is kept in separate collections (`inv_users`, `inv_usernames`, `inv_config`, `inv_warehouses`), so it does not touch CS BMS data, and CS BMS user accounts do not get access to the inventory.

Address: **https://inventory.azdigital.lv/** (old links to `/v2/` redirect here; the previous version 1 is at `/v1/`)

## 1. Publish the combined security rules (one time)

1. Open https://console.firebase.google.com → project **bcs-adazi**.
2. **Build → Firestore Database → Rules**.
3. Delete everything there, paste the whole content of `firestore.rules`, click **Publish**.

This file contains the **CS BMS rules unchanged** plus the inventory rules added at the end.
Important: the `firestore.rules` file in the CS BMS repository does **not** have the inventory part.
If CS BMS rules are updated later, add the block between the two `COOLER INVENTORY` comment lines (end of `firestore.rules`) before publishing — otherwise the inventory stops working.

## 2. First administrator — do this right after step 1

1. Open https://inventory.azdigital.lv/
2. The page shows **First administrator**. Enter a user name (e.g. `aivars`), your name and a password.
3. All 12 warehouses are created automatically.

Only the first person to open the page can become the first administrator, so do it straight away.

## 3. Create users

Tab **Users** (Lietotāji):

| Who creates | Can create |
| --- | --- |
| Administrator | everyone: administrators, country managers, warehouse managers, workers |
| Country manager | warehouse managers and workers in their country |
| Warehouse manager | workers in their own warehouse |

The app shows the user name and password once — give them to the person. Users can change their password by tapping their name at the top. A forgotten password: the manager opens **Users → New password**.

Workers open the same link (the QR code is in the menu under your name) and log in.

## 4. Monthly use

1. Warehouse manager: tab **Warehouse** → **Start a new inventory** (tick "use the current list" or upload a new Excel).
2. Workers scan (handheld scanner, phone camera or photo). Works offline too; scans are sent when the connection is back.
3. Manager: reports in the **Warehouse** tab; then **Close inventory**.
4. Country manager / administrator: tab **Overview** shows all warehouses; **Combined report** downloads one Excel for all.

## Free plan — shared with CS BMS

The free Spark plan gives the whole project 20,000 database writes and 50,000 reads per day, shared by CS BMS and the inventory.
On the busiest inventory day the inventory uses roughly 8,000 writes and 30,000 reads.
Watch **Firestore Database → Usage** during the first inventory Friday. If CS BMS and the inventory together get close to 50,000 reads a day, either switch the project to the Blaze plan with a budget alert (a few cents at this volume) or move the inventory to its own Firebase project (only `config.js` changes).
