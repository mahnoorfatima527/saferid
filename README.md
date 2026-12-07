# SafeRide site (website + MySQL server)

```
index.html signup.html about.html       login, sign up, about
student.html driver.html admin.html     dashboards (one per role)
css/  js/  assets/                      the website (js/api.js talks to the server)
server/                                 Node.js server + MySQL (server.js, saferide_schema.sql)
```

## Run it (first time)
1. Install **Node.js (LTS)** and **MySQL**.
2. In MySQL Workbench open `server/saferide_schema.sql` and run it (creates the `saferide` database and tables). If you ran an older version, first run `DROP DATABASE saferide;`.
3. In a terminal: `cd server`, then `npm install`.
4. Copy `.env.example` to `.env` and fill in your MySQL password and a long random `JWT_SECRET`.
5. Make the first admin: `node create-admin.js office YourStrongPassword "Transport Office"`.
6. `npm start`, then open **http://localhost:3000** (do not double-click the html files).

## How it works
- **Sign up** saves a request. The admin's **Requests** tab shows it.
- **Approve and send login** creates the account with a unique username (first name + 4 digits) and a random 10-character password. Only a bcrypt hash is saved in MySQL; the password is shown once to the admin, who sends it with the WhatsApp / SMS / Email buttons.
- **Sign in** gives a token valid for 12 hours. Every dashboard checks it, and the server checks the role on every request.
- **Live GPS**: the driver's phone sends its position about every 4 seconds; the bus row is updated and one position is saved to `gps_locations` every 30 seconds. Students and admin see it live. The admin's **Bus records** tab lists the saved positions.
- **Alerts** (SOS, over-speed, password reset requests) and **complaints** are saved in MySQL and shown to the admin.
- A forgotten password: the office issues a new request/login (the server cannot show old passwords).

## Sending the login automatically
When the admin approves a request, the server sends the username and password to the person's registered email and phone, and writes each attempt to the `notifications` table (the password itself is never logged). Fill in the SMTP lines in `server/.env` for email (Gmail app password, free) and the TWILIO lines for SMS and WhatsApp (paid). Anything not set up is skipped, and the admin's box still has the WhatsApp, SMS, Email and Copy buttons. After updating, run `npm install` again in the `server` folder.

## Google Maps
Create a key (Google Cloud console > enable **Maps JavaScript API** > Credentials), restrict it to your website address, and paste it into `js/gmap-config.js`. Without a key the built-in sketch map is used. Live GPS in phones needs HTTPS when the site is published.

## Not done yet
Saving ETA estimates in MySQL (the table exists but is not filled), and moving a student's route change into `student_route_changes`.