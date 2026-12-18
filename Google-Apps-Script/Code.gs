
/*
  SMART PARKING MANAGEMENT SYSTEM
  ESP32 + GOOGLE SHEETS + GMAIL + RFID REGISTRATION

  SCRIPT PROPERTIES:
    SPREADSHEET_ID = your Google Spreadsheet ID
    API_TOKEN      = same token used by ESP32

  SHEETS:
    Registered Users
    Pending Registrations
    Transactions

  DEPLOYMENT:
    Execute as: Me
    Who has access: Anyone

  BILLING:
    Demo: 20 seconds = 1 billed hour.
    Real: 3600 seconds = 1 billed hour.
*/

// ============================================
// 1. CONFIGURATION
// ============================================

const USERS_SHEET = "Registered Users";
const PENDING_SHEET = "Pending Registrations";
const TRANSACTIONS_SHEET = "Transactions";

const USER_HEADERS = [
  "RFID UID",
  "Full Name",
  "Plate Number",
  "Email",
  "Vehicle Type",
  "Registration Date",
  "Account Status"
];

const PENDING_HEADERS = [
  "Registration Token",
  "Full Name",
  "Email",
  "Plate Number",
  "Vehicle Type",
  "Registration Status",
  "Registration Date",
  "Assigned RFID UID"
];

const TRANSACTION_HEADERS = [
  "Transaction ID",
  "RFID UID",
  "Plate Number",
  "Email",
  "Entry Time",
  "Exit Time",
  "Actual Duration (Seconds)",
  "Billed Hours",
  "Parking Fee (PHP)",
  "Transaction Status",
  "Receipt Status"
];

const RATE_PER_HOUR = 20;

// Demo: 60 seconds = 1 billed hour.
// Real: 3600 seconds = 1 billed hour.
// Must match the ESP32 sketch.
const SECONDS_PER_BILLED_HOUR = 20;

const REGISTRATION_EXPIRY_MINUTES = 15;

// ============================================
// 2. GENERAL UTILITIES
// ============================================

function getSpreadsheet_() {

  const id = PropertiesService
    .getScriptProperties()
    .getProperty("SPREADSHEET_ID");

  if (!id) {
    throw new Error("SPREADSHEET_ID is not configured.");
  }

  return SpreadsheetApp.openById(id);
}

function normalizeUID_(uid) {

  return String(uid || "")
    .replace(/[^a-fA-F0-9]/g, "")
    .toUpperCase();
}

function jsonResponse_(data) {

  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

function escapeHTML_(value) {

  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isRegistrationExpired_(createdDate) {

  const created = new Date(createdDate).getTime();

  if (!Number.isFinite(created)) {
    return true;
  }

  return (
    Date.now() - created >
    REGISTRATION_EXPIRY_MINUTES * 60 * 1000
  );
}

// ============================================
// 3. INITIALIZE AND MIGRATE SHEETS
// ============================================

function initializeSheets() {

  const ss = getSpreadsheet_();

  initializeUsersSheet_(ss);
  initializePendingSheet_(ss);
  initializeTransactionsSheet_(ss);

  return "All Smart Parking sheets initialized successfully.";
}

// ============================================
// INITIALIZE REGISTERED USERS
// Automatically migrates the old 3-column format.
// ============================================

function initializeUsersSheet_(ss) {

  let sheet = ss.getSheetByName(USERS_SHEET);

  if (!sheet) {
    sheet = ss.insertSheet(USERS_SHEET);
  }

  if (sheet.getLastRow() === 0) {

    sheet.getRange(
      1, 1, 1, USER_HEADERS.length
    ).setValues([USER_HEADERS]);

    sheet.getRange("A:A").setNumberFormat("@");

    return;
  }

  const oldHeaders = sheet
    .getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1))
    .getDisplayValues()[0];

  const headerText = oldHeaders
    .map(value => String(value).trim().toLowerCase());

  const alreadyNewFormat =
    headerText[0] === "rfid uid" &&
    headerText[1] === "full name" &&
    headerText[2] === "plate number" &&
    headerText[3] === "email";

  if (alreadyNewFormat) {

    sheet.getRange(
      1, 1, 1, USER_HEADERS.length
    ).setValues([USER_HEADERS]);

    sheet.getRange("A:A").setNumberFormat("@");

    return;
  }

  // Migrate the original format:
  // RFID UID | Plate Number | Email

  const oldFormat =
    headerText[0] === "rfid uid" &&
    headerText[1] === "plate number" &&
    headerText[2] === "email";

  if (!oldFormat) {

    throw new Error(
      "Registered Users has an unrecognized column layout. " +
      "Back up the sheet and verify its headers before continuing."
    );
  }

  const oldRows = sheet.getLastRow() >= 2
    ? sheet.getRange(
        2, 1, sheet.getLastRow() - 1, 3
      ).getDisplayValues()
    : [];

  const migratedRows = [];

  oldRows.forEach(row => {

    const uid = normalizeUID_(row[0]);
    const plate = String(row[1] || "").trim().toUpperCase();
    const email = String(row[2] || "").trim();

    if (!uid) return;

    migratedRows.push([
      uid,
      "Existing User",
      plate,
      email,
      "Not Specified",
      new Date(),
      "ACTIVE"
    ]);
  });

  sheet.clearContents();

  sheet.getRange(
    1, 1, 1, USER_HEADERS.length
  ).setValues([USER_HEADERS]);

  if (migratedRows.length > 0) {

    sheet.getRange(
      2, 1, migratedRows.length, USER_HEADERS.length
    ).setValues(migratedRows);
  }

  sheet.getRange("A:A").setNumberFormat("@");
}

// ============================================
// INITIALIZE PENDING REGISTRATIONS
// ============================================

function initializePendingSheet_(ss) {

  let sheet = ss.getSheetByName(PENDING_SHEET);

  if (!sheet) {
    sheet = ss.insertSheet(PENDING_SHEET);
  }

  if (sheet.getLastRow() === 0) {

    sheet.getRange(
      1, 1, 1, PENDING_HEADERS.length
    ).setValues([PENDING_HEADERS]);
  }

  sheet.getRange("A:A").setNumberFormat("@");
  sheet.getRange("H:H").setNumberFormat("@");
}

// ============================================
// INITIALIZE TRANSACTIONS
// ============================================

function initializeTransactionsSheet_(ss) {

  let sheet = ss.getSheetByName(TRANSACTIONS_SHEET);

  if (!sheet) {
    sheet = ss.insertSheet(TRANSACTIONS_SHEET);
  }

  if (sheet.getLastRow() === 0) {

    sheet.getRange(
      1, 1, 1, TRANSACTION_HEADERS.length
    ).setValues([TRANSACTION_HEADERS]);
  }

  sheet.getRange("A:B").setNumberFormat("@");
  sheet.getRange("E:F").setNumberFormat("@");
}

// ============================================
// AUTHORIZE GMAIL
// Run once manually.
// ============================================

function authorizeMail() {

  return "Remaining email quota: " +
    MailApp.getRemainingDailyQuota();
}

// ============================================
// 4. WEB APP ROUTES
// ============================================

function doGet(e) {

  // API health check.
  if (e && e.parameter && e.parameter.api === "1") {

    return jsonResponse_({
      ok: true,
      message: "Smart Parking API is running."
    });
  }

  // Registration webpage.
  return HtmlService
    .createHtmlOutputFromFile("Registration")
    .setTitle("Smart Parking Registration")
    .addMetaTag(
      "viewport",
      "width=device-width, initial-scale=1"
    );
}

// ============================================
// 5. ESP32 API
// ============================================

function doPost(e) {

  try {

    if (!e || !e.postData || !e.postData.contents) {

      return jsonResponse_({
        ok: false,
        error: "Empty request body."
      });
    }

    const data = JSON.parse(e.postData.contents);

    const expectedToken = PropertiesService
      .getScriptProperties()
      .getProperty("API_TOKEN");

    if (!expectedToken || data.token !== expectedToken) {

      return jsonResponse_({
        ok: false,
        error: "Unauthorized."
      });
    }

    // GET ACTIVE REGISTERED USERS.
    if (data.action === "getUsers") {

      return jsonResponse_(getRegisteredUsers_());
    }

    // GET NEXT READY REGISTRATION.
    if (data.action === "getPendingRegistration") {

      const pending = getPendingRegistration_();

      return jsonResponse_({
        ok: true,
        pending: pending !== null,
        token: pending ? pending.token : ""
      });
    }

    // ASSIGN RFID TO PENDING USER.
    if (data.action === "assignRFID") {

      return jsonResponse_(
        assignRFIDToRegistration_(
          String(data.registrationToken || ""),
          String(data.uid || "")
        )
      );
    }

    // NORMAL VEHICLE ENTRY.
    if (data.action === "entry") {

      return jsonResponse_(processEntry_(data));
    }

    // VEHICLE EXIT AND BILLING.
    if (data.action === "transaction") {

      return jsonResponse_(saveTransaction_(data));
    }

    return jsonResponse_({
      ok: false,
      error: "Unknown action."
    });

  } catch (error) {

    console.error(error);

    return jsonResponse_({
      ok: false,
      error: String(error.message || error)
    });
  }
}

// ============================================
// 6. REGISTRATION WEBSITE FUNCTIONS
// Called through google.script.run.
// ============================================

// ============================================
// CREATE PENDING REGISTRATION
// ============================================


function createPendingRegistration(data) {

  const name = String(data.fullName || "").trim();
  const email = String(data.email || "").trim();
  const plate = String(data.plateNumber || "").trim().toUpperCase();
  const vehicle = String(data.vehicleType || "").trim();

  if (!name || !email || !plate || !vehicle) {
    return {
      ok: false,
      error: "Please complete all registration fields."
    };
  }

  if (
    name.length > 100 ||
    email.length > 150 ||
    plate.length > 20
  ) {
    return {
      ok: false,
      error: "One or more fields exceed the allowed length."
    };
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return {
      ok: false,
      error: "Please enter a valid email address."
    };
  }

  const allowedVehicles = [
    "Motorcycle",
    "Car",
    "Van",
    "SUV",
    "Other"
  ];

  if (!allowedVehicles.includes(vehicle)) {
    return {
      ok: false,
      error: "Invalid vehicle type."
    };
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);

  try {

    const ss = getSpreadsheet_();

    const users = ss.getSheetByName(USERS_SHEET);
    const pending = ss.getSheetByName(PENDING_SHEET);

    if (!users || !pending) {
      throw new Error(
        "Registration sheets are missing. Run initializeSheets() first."
      );
    }

    // Check existing active plate numbers.
    if (users.getLastRow() >= 2) {

      const registered = users.getRange(
        2, 1, users.getLastRow() - 1, 7
      ).getDisplayValues();

      const duplicate = registered.some(row => {

        return (
          String(row[6]).trim().toUpperCase() === "ACTIVE" &&
          String(row[2]).trim().toUpperCase() === plate
        );

      });

      if (duplicate) {
        return {
          ok: false,
          error: "This vehicle plate is already registered."
        };
      }
    }

    // Expire old registrations and check pending plates.
    if (pending.getLastRow() >= 2) {

      const pendingRows = pending.getRange(
        2, 1, pending.getLastRow() - 1, 8
      ).getValues();

      for (let i = 0; i < pendingRows.length; i++) {

        const row = pendingRows[i];

        if (
          row[5] === "PENDING" ||
          row[5] === "READY"
        ) {

          if (isRegistrationExpired_(row[6])) {

            pending.getRange(i + 2, 6)
              .setValue("EXPIRED");

            continue;
          }

          if (
            String(row[3]).trim().toUpperCase() === plate
          ) {
            return {
              ok: false,
              error: "This plate number already has a pending registration."
            };
          }
        }
      }
    }

    const token = Utilities.getUuid();

    pending.appendRow([
      token,
      name,
      email,
      plate,
      vehicle,
      "PENDING",
      new Date(),
      ""
    ]);

    return {
      ok: true,
      token: token,
      message: "Registration details saved successfully."
    };

  } finally {
    lock.releaseLock();
  }
}


// ============================================
// MARK REGISTRATION READY
// ============================================

function markRegistrationReady(token) {

  token = String(token || "").trim();

  if (!token) {

    return {
      ok: false,
      error: "Invalid registration session."
    };
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);

  try {

    const sheet = getSpreadsheet_()
      .getSheetByName(PENDING_SHEET);

    if (!sheet || sheet.getLastRow() < 2) {

      return {
        ok: false,
        error: "Registration not found."
      };
    }

    const rows = sheet.getRange(
      2, 1, sheet.getLastRow() - 1, 8
    ).getValues();

    for (let i = 0; i < rows.length; i++) {

      const row = rows[i];

      if (row[0] !== token) continue;

      if (row[5] !== "PENDING") {

        return {
          ok: false,
          error: "Registration is no longer pending."
        };
      }

      if (isRegistrationExpired_(row[6])) {

        sheet.getRange(i + 2, 6).setValue("EXPIRED");

        return {
          ok: false,
          error: "Registration expired. Please register again."
        };
      }

      sheet.getRange(i + 2, 6).setValue("READY");

      return {
        ok: true,
        message: "Registration is ready for RFID scanning."
      };
    }

    return {
      ok: false,
      error: "Registration not found."
    };

  } finally {

    lock.releaseLock();
  }
}

// ============================================
// GET REGISTRATION STATUS
// ============================================

function getRegistrationStatus(token) {

  token = String(token || "").trim();

  const sheet = getSpreadsheet_()
    .getSheetByName(PENDING_SHEET);

  if (!sheet || sheet.getLastRow() < 2) {

    return {
      ok: false,
      error: "Registration not found."
    };
  }

  const rows = sheet.getRange(
    2, 1, sheet.getLastRow() - 1, 8
  ).getValues();

  for (let i = 0; i < rows.length; i++) {

    const row = rows[i];

    if (row[0] !== token) continue;

    if (
      row[5] === "PENDING" ||
      row[5] === "READY"
    ) {

      if (isRegistrationExpired_(row[6])) {

        sheet.getRange(i + 2, 6).setValue("EXPIRED");

        return {
          ok: true,
          status: "EXPIRED",
          uid: ""
        };
      }
    }

    return {
      ok: true,
      status: String(row[5]),
      uid: String(row[7] || "")
    };
  }

  return {
    ok: false,
    error: "Registration not found."
  };
}

// ============================================
// 7. GET NEXT READY REGISTRATION FOR ESP32
// ============================================

function getPendingRegistration_() {

  const sheet = getSpreadsheet_()
    .getSheetByName(PENDING_SHEET);

  if (!sheet || sheet.getLastRow() < 2) {
    return null;
  }

  const rows = sheet.getRange(
    2, 1, sheet.getLastRow() - 1, 8
  ).getValues();

  for (let i = 0; i < rows.length; i++) {

    const row = rows[i];

    if (row[5] !== "READY") continue;

    if (isRegistrationExpired_(row[6])) {

      sheet.getRange(i + 2, 6).setValue("EXPIRED");

      continue;
    }

    return {
      token: String(row[0])
    };
  }

  return null;
}

// ============================================
// 8. ASSIGN RFID UID TO REGISTRATION
// ============================================

function assignRFIDToRegistration_(token, uid) {

  token = String(token || "").trim();
  uid = normalizeUID_(uid);

  if (!token || !/^[A-F0-9]{8}$/.test(uid)) {

    return {
      ok: false,
      error: "Invalid registration token or RFID UID."
    };
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);

  try {

    const ss = getSpreadsheet_();

    const pending = ss.getSheetByName(PENDING_SHEET);
    const users = ss.getSheetByName(USERS_SHEET);

    if (!pending || !users) {

      throw new Error(
        "Registration sheets are not initialized."
      );
    }

    // Reject RFID cards already assigned.
    if (users.getLastRow() >= 2) {

      const registered = users.getRange(
        2, 1, users.getLastRow() - 1, 7
      ).getDisplayValues();

      const duplicateUID = registered.some(row => {

        return normalizeUID_(row[0]) === uid;
      });

      if (duplicateUID) {

        return {
          ok: false,
          error: "This RFID card is already registered."
        };
      }
    }

    if (pending.getLastRow() < 2) {

      return {
        ok: false,
        error: "No pending registration was found."
      };
    }

    const rows = pending.getRange(
      2, 1, pending.getLastRow() - 1, 8
    ).getValues();

    for (let i = 0; i < rows.length; i++) {

      const row = rows[i];

      if (row[0] !== token) continue;

      if (row[5] !== "READY") {

        return {
          ok: false,
          error: "Registration is no longer ready."
        };
      }

      if (isRegistrationExpired_(row[6])) {

        pending.getRange(i + 2, 6).setValue("EXPIRED");

        return {
          ok: false,
          error: "Registration expired."
        };
      }

      // Verify plate was not registered by another request.
      const plate = String(row[3]).trim().toUpperCase();

      if (users.getLastRow() >= 2) {

        const existingUsers = users.getRange(
          2, 1, users.getLastRow() - 1, 7
        ).getDisplayValues();

        const duplicatePlate = existingUsers.some(existing => {

          return (
            existing[6] === "ACTIVE" &&
            String(existing[2]).trim().toUpperCase() === plate
          );
        });

        if (duplicatePlate) {

          return {
            ok: false,
            error: "This plate number is already registered."
          };
        }
      }

      // Add the new registered user.
      users.appendRow([
        uid,
        row[1],
        row[3],
        row[2],
        row[4],
        new Date(),
        "ACTIVE"
      ]);

      // Mark pending registration as assigned.
      pending.getRange(i + 2, 6, 1, 3)
        .setValues([[
          "ASSIGNED",
          row[6],
          uid
        ]]);

      return {
        ok: true,
        uid: uid,
        message: "RFID successfully assigned."
      };
    }

    return {
      ok: false,
      error: "Pending registration not found."
    };

  } finally {

    lock.releaseLock();
  }
}

// ============================================
// 9. REGISTERED USERS
// ============================================

function getRegisteredUsers_() {

  const sheet = getSpreadsheet_()
    .getSheetByName(USERS_SHEET);

  if (!sheet || sheet.getLastRow() < 2) {

    return {
      ok: true,
      action: "getUsers",
      users: []
    };
  }

  const rows = sheet.getRange(
    2, 1, sheet.getLastRow() - 1, 7
  ).getDisplayValues();

  const users = [];

  rows.forEach(row => {

    const uid = normalizeUID_(row[0]);
    const plate = String(row[2] || "").trim();
    const status = String(row[6] || "").trim();

    if (uid && plate && status === "ACTIVE") {

      users.push({
        uid: uid,
        plate: plate
      });
    }
  });

  return {
    ok: true,
    action: "getUsers",
    users: users
  };
}

// ============================================
// FIND REGISTERED USER
// ============================================

function findRegisteredUser_(uid) {

  const sheet = getSpreadsheet_()
    .getSheetByName(USERS_SHEET);

  if (!sheet || sheet.getLastRow() < 2) {
    return null;
  }

  uid = normalizeUID_(uid);

  const rows = sheet.getRange(
    2, 1, sheet.getLastRow() - 1, 7
  ).getDisplayValues();

  for (let i = 0; i < rows.length; i++) {

    const row = rows[i];

    if (
      normalizeUID_(row[0]) === uid &&
      String(row[6]).trim() === "ACTIVE"
    ) {

      return {
        uid: uid,
        name: row[1],
        plate: row[2],
        email: row[3],
        vehicleType: row[4]
      };
    }
  }

  return null;
}

// ============================================
// 10. VEHICLE ENTRY AND WELCOME EMAIL
// ============================================

function processEntry_(data) {

  const uid = normalizeUID_(data.uid);
  const entryTime = String(data.entryTime || "").trim();

  if (!uid || !entryTime) {

    return {
      ok: false,
      error: "RFID UID and entry time are required."
    };
  }

  const user = findRegisteredUser_(uid);

  if (!user) {

    return {
      ok: false,
      error: "RFID UID is not registered."
    };
  }

  if (!user.email) {

    return {
      ok: true,
      emailStatus: "NO EMAIL ON FILE",
      message: "Vehicle entry accepted. No registered email address."
    };
  }

  const emailStatus = sendWelcomeEmail_(user, entryTime);

  return {
    ok: true,
    emailStatus: emailStatus,
    plate: user.plate,
    message: "Vehicle entry accepted. Welcome email processing completed."
  };
}

// ============================================
// 11. WELCOME EMAIL
// ============================================

function sendWelcomeEmail_(user, entryTime) {

  try {

    if (MailApp.getRemainingDailyQuota() < 1) {
      return "QUOTA EXCEEDED";
    }

    const plate = escapeHTML_(user.plate);
    const uid = escapeHTML_(user.uid);
    const safeEntryTime = escapeHTML_(entryTime);
    const year = new Date().getFullYear();

    const body =
      "TAPPARK\n" +
      "PARKING ENTRY CONFIRMATION\n\n" +
      "Welcome to TapPark!\n" +
      "Your vehicle has successfully entered the parking facility.\n\n" +
      "VEHICLE DETAILS\n" +
      "Vehicle Plate: " + user.plate + "\n" +
      "RFID UID: " + user.uid + "\n" +
      "Entry Time: " + entryTime + "\n\n" +
      "Please keep your registered RFID card with you for the exit process.\n\n" +
      "Thank you for choosing TapPark!";

    const htmlBody = `
      <div style="
        margin:0;
        padding:35px 15px;
        background:#080f1e;
        font-family:Arial,Helvetica,sans-serif;
        color:#e8eef9;
      ">

        <div style="
          max-width:620px;
          margin:0 auto;
          background:#101c32;
          border:1px solid #233957;
          border-radius:18px;
          overflow:hidden;
        ">

          <!-- HEADER -->

          <div style="
            padding:35px 25px;
            text-align:center;
            background:linear-gradient(135deg,#10294a,#075985,#087fbd);
          ">

            <div style="
              display:inline-block;
              padding:7px 14px;
              border:1px solid rgba(255,255,255,0.3);
              border-radius:30px;
              color:#c8edff;
              font-size:11px;
              letter-spacing:3px;
              font-weight:bold;
            ">
              SMART PARKING TECHNOLOGY
            </div>

            <h1 style="
              margin:22px 0 5px;
              color:#ffffff;
              font-size:38px;
              letter-spacing:2px;
            ">
              Tap<span style="color:#67d5ff;">Park</span>
            </h1>

            <p style="
              margin:0;
              color:#d5eaff;
              font-size:13px;
              letter-spacing:1px;
            ">
              YOUR PARKING, SIMPLIFIED.
            </p>

            <div style="
              margin:28px auto 0;
              width:65px;
              height:3px;
              background:#67d5ff;
              border-radius:5px;
            "></div>

            <h2 style="
              margin:22px 0 8px;
              color:#ffffff;
              font-size:23px;
            ">
              Welcome Aboard!
            </h2>

            <p style="
              margin:0;
              color:#d0e4f5;
              font-size:13px;
              line-height:1.7;
            ">
              Your parking entry has been successfully recorded.
            </p>

          </div>

          <!-- CONTENT -->

          <div style="padding:30px 25px;">

            <div style="
              padding:17px;
              background:#102b28;
              border:1px solid #17664e;
              border-radius:12px;
              text-align:center;
            ">

              <div style="
                color:#6ee7b7;
                font-size:12px;
                font-weight:bold;
                letter-spacing:2px;
              ">
                ✓ ENTRY SUCCESSFUL
              </div>

              <p style="
                margin:8px 0 0;
                color:#b9e9d6;
                font-size:12px;
              ">
                Your vehicle is now registered inside the facility.
              </p>

            </div>

            <h3 style="
              margin:30px 0 15px;
              color:#ffffff;
              font-size:16px;
              letter-spacing:1px;
            ">
              VEHICLE INFORMATION
            </h3>

            <!-- VEHICLE CARD -->

            <div style="
              background:#172941;
              border:1px solid #2a4261;
              border-radius:13px;
              padding:20px;
            ">

              <div style="
                color:#8ba9ca;
                font-size:11px;
                letter-spacing:2px;
                margin-bottom:8px;
              ">
                REGISTERED VEHICLE
              </div>

              <div style="
                color:#ffffff;
                font-size:25px;
                font-weight:bold;
                letter-spacing:2px;
                margin-bottom:20px;
              ">
                ${plate}
              </div>

              <div style="
                border-top:1px solid #30455f;
                padding-top:14px;
              ">

                <table style="
                  width:100%;
                  border-collapse:collapse;
                  font-size:13px;
                ">

                  <tr>
                    <td style="padding:9px 0;color:#8ba9ca;">
                      RFID UID
                    </td>
                    <td style="
                      padding:9px 0;
                      color:#ffffff;
                      text-align:right;
                      font-weight:bold;
                    ">
                      ${uid}
                    </td>
                  </tr>

                  <tr>
                    <td style="padding:9px 0;color:#8ba9ca;">
                      Entry Time
                    </td>
                    <td style="
                      padding:9px 0;
                      color:#ffffff;
                      text-align:right;
                    ">
                      ${safeEntryTime}
                    </td>
                  </tr>

                </table>

              </div>

            </div>

            <!-- REMINDER -->

            <div style="
              margin-top:25px;
              padding:18px;
              background:#14243a;
              border-left:3px solid #38bdf8;
              border-radius:7px;
            ">

              <p style="
                margin:0 0 7px;
                color:#7dd3fc;
                font-size:13px;
                font-weight:bold;
              ">
                PARKING REMINDER
              </p>

              <p style="
                margin:0;
                color:#c0d0e2;
                font-size:12px;
                line-height:1.8;
              ">
                Keep your registered RFID card with you.
                You will need it to complete your parking exit
                and billing transaction.
              </p>

            </div>

            <p style="
              margin:28px 0 0;
              color:#b0c1d5;
              font-size:13px;
              line-height:1.8;
              text-align:center;
            ">
              Thank you for choosing <strong style="color:#67d5ff;">TapPark</strong>.
              We hope you enjoy a smooth and convenient parking experience!
            </p>

          </div>

          <!-- FOOTER -->

          <div style="
            padding:22px;
            background:#0b1628;
            border-top:1px solid #233957;
            text-align:center;
          ">

            <div style="
              color:#67d5ff;
              font-size:17px;
              font-weight:bold;
              letter-spacing:2px;
            ">
              TapPark
            </div>

            <p style="
              margin:8px 0;
              color:#8195af;
              font-size:11px;
            ">
              Automated RFID Parking Management and Billing System
            </p>

            <p style="
              margin:15px 0 0;
              color:#64748b;
              font-size:10px;
            ">
              This is an automatically generated email.
              Please do not reply.
            </p>

            <p style="
              margin:12px 0 0;
              color:#52647c;
              font-size:10px;
            ">
              © ${year} TapPark. All rights reserved.
            </p>

          </div>

        </div>

      </div>
    `;

    MailApp.sendEmail({
      to: user.email,
      subject: "TapPark | Welcome and Parking Entry Confirmation",
      body: body,
      htmlBody: htmlBody
    });

    return "SENT";

  } catch (error) {

    console.error("Welcome email error: " + error);

    return "FAILED: " +
      String(error.message || error).substring(0, 120);
  }
}

// ============================================
// 12. SAVE EXIT TRANSACTION
// ============================================

function saveTransaction_(data) {

  const transactionId = String(data.transactionId || "").trim();
  const uid = normalizeUID_(data.uid);

  if (!transactionId || !uid) {

    return {
      ok: false,
      error: "Transaction ID and RFID UID are required."
    };
  }

  const entryTime = String(data.entryTime || "").trim();
  const exitTime = String(data.exitTime || "").trim();

  if (!entryTime || !exitTime) {

    return {
      ok: false,
      error: "Entry time and exit time are required."
    };
  }

  const actualSeconds = Number(data.actualSeconds);
  const billedHours = Number(data.billedHours);
  const fee = Number(data.fee);
  const status = String(data.status || "").trim();

  if (
    !Number.isSafeInteger(actualSeconds) ||
    actualSeconds < 0 ||
    !Number.isSafeInteger(billedHours) ||
    billedHours < 1 ||
    !Number.isFinite(fee) ||
    fee < 0
  ) {

    return {
      ok: false,
      error: "Invalid duration, billed hours, or fee."
    };
  }

  if (status !== "PAID") {

    return {
      ok: false,
      error: "Invalid transaction status."
    };
  }

  // Verify billing independently.
  const expectedHours = Math.max(
    1,
    Math.ceil(actualSeconds / SECONDS_PER_BILLED_HOUR)
  );

  const expectedFee = expectedHours * RATE_PER_HOUR;

  if (
    billedHours !== expectedHours ||
    Math.abs(fee - expectedFee) > 0.001
  ) {

    return {
      ok: false,
      error: "Transaction fee does not match the billing rules."
    };
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);

  let rowNumber;
  let user;

  try {

    const sheet = getSpreadsheet_()
      .getSheetByName(TRANSACTIONS_SHEET);

    if (!sheet) {
      throw new Error("Transactions sheet does not exist.");
    }

    // Prevent duplicate transactions.
    if (sheet.getLastRow() >= 2) {

      const existing = sheet
        .getRange(2, 1, sheet.getLastRow() - 1, 1)
        .createTextFinder(transactionId)
        .matchEntireCell(true)
        .findNext();

      if (existing) {

        return {
          ok: true,
          duplicate: true,
          transactionId: transactionId,
          receiptStatus: sheet
            .getRange(existing.getRow(), 11)
            .getDisplayValue(),
          message: "Transaction already recorded."
        };
      }
    }

    user = findRegisteredUser_(uid);

    if (!user) {

      return {
        ok: false,
        error: "RFID UID is not registered."
      };
    }

    sheet.appendRow([
      transactionId,
      uid,
      user.plate,
      user.email,
      entryTime,
      exitTime,
      actualSeconds,
      billedHours,
      fee,
      status,
      user.email ? "PENDING" : "NO EMAIL ON FILE"
    ]);

    rowNumber = sheet.getLastRow();

  } finally {

    lock.releaseLock();
  }

  const receiptStatus = user.email
    ? sendReceipt_(rowNumber, user, {
        transactionId: transactionId,
        uid: uid,
        entryTime: entryTime,
        exitTime: exitTime,
        actualSeconds: actualSeconds,
        billedHours: billedHours,
        fee: fee,
        status: status
      })
    : "NO EMAIL ON FILE";

  return {
    ok: true,
    duplicate: false,
    transactionId: transactionId,
    receiptStatus: receiptStatus,
    message: "Transaction recorded."
  };
}

// ============================================
// 13. EMAIL RECEIPT
// ============================================

function sendReceipt_(rowNumber, user, transaction) {

  updateReceiptStatus_(rowNumber, "SENDING");

  try {

    if (MailApp.getRemainingDailyQuota() < 1) {

      updateReceiptStatus_(rowNumber, "QUOTA EXCEEDED");

      return "QUOTA EXCEEDED";
    }

    const safe = {
      transactionId: escapeHTML_(transaction.transactionId),
      uid: escapeHTML_(transaction.uid),
      plate: escapeHTML_(user.plate),
      entryTime: escapeHTML_(transaction.entryTime),
      exitTime: escapeHTML_(transaction.exitTime),
      actualSeconds: escapeHTML_(transaction.actualSeconds),
      billedHours: escapeHTML_(transaction.billedHours),
      fee: Number(transaction.fee).toFixed(2),
      status: escapeHTML_(transaction.status)
    };

    const year = new Date().getFullYear();

    const body =
      "TAPPARK\n" +
      "ELECTRONIC PARKING RECEIPT\n\n" +
      "Thank you for using TapPark!\n\n" +
      "TRANSACTION DETAILS\n" +
      "Transaction ID: " + transaction.transactionId + "\n" +
      "RFID UID: " + transaction.uid + "\n" +
      "Vehicle Plate: " + user.plate + "\n" +
      "Entry Time: " + transaction.entryTime + "\n" +
      "Exit Time: " + transaction.exitTime + "\n" +
      "Actual Duration: " + transaction.actualSeconds + " seconds\n" +
      "Billed Hours: " + transaction.billedHours + "\n\n" +
      "BILLING SUMMARY\n" +
      "Rate: PHP " + RATE_PER_HOUR + " per billed hour\n" +
      "Parking Fee: PHP " + Number(transaction.fee).toFixed(2) + "\n" +
      "Payment Status: " + transaction.status + "\n\n" +
      "Thank you for choosing TapPark!";

    const htmlBody = `
      <div style="
        margin:0;
        padding:35px 15px;
        background:#080f1e;
        font-family:Arial,Helvetica,sans-serif;
        color:#e8eef9;
      ">

        <div style="
          max-width:620px;
          margin:0 auto;
          background:#101c32;
          border:1px solid #233957;
          border-radius:18px;
          overflow:hidden;
        ">

          <!-- HEADER -->

          <div style="
            padding:35px 25px;
            text-align:center;
            background:linear-gradient(135deg,#10294a,#075985,#087fbd);
          ">

            <div style="
              color:#c8edff;
              font-size:11px;
              font-weight:bold;
              letter-spacing:3px;
            ">
              SMART PARKING TECHNOLOGY
            </div>

            <h1 style="
              margin:18px 0 5px;
              color:#ffffff;
              font-size:36px;
              letter-spacing:2px;
            ">
              Tap<span style="color:#67d5ff;">Park</span>
            </h1>

            <p style="
              margin:0;
              color:#d5eaff;
              font-size:13px;
              letter-spacing:1px;
            ">
              ELECTRONIC PARKING RECEIPT
            </p>

          </div>

          <!-- RECEIPT STATUS -->

          <div style="padding:28px 25px 10px;">

            <div style="
              padding:15px;
              text-align:center;
              background:#102b28;
              border:1px solid #17664e;
              border-radius:10px;
            ">

              <div style="
                color:#6ee7b7;
                font-size:13px;
                font-weight:bold;
                letter-spacing:1px;
              ">
                ✓ TRANSACTION SUCCESSFUL
              </div>

              <p style="
                margin:7px 0 0;
                color:#b9e9d6;
                font-size:11px;
              ">
                Your parking transaction has been recorded.
              </p>

            </div>

          </div>

          <!-- TOTAL AMOUNT -->

          <div style="
            margin:20px 25px;
            padding:27px 20px;
            background:linear-gradient(135deg,#17395b,#123c62);
            border:1px solid #28608d;
            border-radius:14px;
            text-align:center;
          ">

            <div style="
              color:#9ccbea;
              font-size:11px;
              letter-spacing:2px;
              font-weight:bold;
            ">
              TOTAL PARKING FEE
            </div>

            <div style="
              margin:13px 0;
              color:#ffffff;
              font-size:36px;
              font-weight:bold;
            ">
              PHP ${safe.fee}
            </div>

            <div style="
              display:inline-block;
              padding:7px 15px;
              background:#14543f;
              border:1px solid #278c69;
              border-radius:30px;
              color:#a7f3d0;
              font-size:11px;
              font-weight:bold;
            ">
              PAYMENT STATUS: ${safe.status}
            </div>

          </div>

          <!-- VEHICLE INFORMATION -->

          <div style="padding:5px 25px 20px;">

            <h3 style="
              color:#ffffff;
              font-size:15px;
              letter-spacing:1px;
              margin:10px 0 15px;
            ">
              VEHICLE INFORMATION
            </h3>

            <div style="
              padding:18px;
              background:#172941;
              border:1px solid #2a4261;
              border-radius:12px;
            ">

              <div style="
                color:#8ba9ca;
                font-size:11px;
                letter-spacing:2px;
              ">
                REGISTERED PLATE
              </div>

              <div style="
                margin-top:8px;
                color:#ffffff;
                font-size:25px;
                font-weight:bold;
                letter-spacing:2px;
              ">
                ${safe.plate}
              </div>

              <div style="
                margin-top:17px;
                padding-top:13px;
                border-top:1px solid #30455f;
              ">

                <table style="
                  width:100%;
                  border-collapse:collapse;
                  font-size:12px;
                ">

                  <tr>
                    <td style="padding:7px 0;color:#8ba9ca;">
                      RFID UID
                    </td>
                    <td style="padding:7px 0;text-align:right;color:#ffffff;">
                      ${safe.uid}
                    </td>
                  </tr>

                </table>

              </div>

            </div>

          </div>

          <!-- TRANSACTION DETAILS -->

          <div style="padding:0 25px 25px;">

            <h3 style="
              color:#ffffff;
              font-size:15px;
              letter-spacing:1px;
              margin:5px 0 15px;
            ">
              TRANSACTION BREAKDOWN
            </h3>

            <div style="
              padding:18px;
              background:#172941;
              border:1px solid #2a4261;
              border-radius:12px;
            ">

              <table style="
                width:100%;
                border-collapse:collapse;
                font-size:12px;
              ">

                <tr>
                  <td style="padding:11px 5px;color:#8ba9ca;">
                    Transaction ID
                  </td>
                  <td style="
                    padding:11px 5px;
                    text-align:right;
                    color:#ffffff;
                    font-weight:bold;
                  ">
                    ${safe.transactionId}
                  </td>
                </tr>

                <tr style="background:#1c3049;">
                  <td style="padding:11px 5px;color:#8ba9ca;">
                    Entry Time
                  </td>
                  <td style="padding:11px 5px;text-align:right;color:#ffffff;">
                    ${safe.entryTime}
                  </td>
                </tr>

                <tr>
                  <td style="padding:11px 5px;color:#8ba9ca;">
                    Exit Time
                  </td>
                  <td style="padding:11px 5px;text-align:right;color:#ffffff;">
                    ${safe.exitTime}
                  </td>
                </tr>

                <tr style="background:#1c3049;">
                  <td style="padding:11px 5px;color:#8ba9ca;">
                    Actual Duration
                  </td>
                  <td style="padding:11px 5px;text-align:right;color:#ffffff;">
                    ${safe.actualSeconds} seconds
                  </td>
                </tr>

                <tr>
                  <td style="padding:11px 5px;color:#8ba9ca;">
                    Billed Hours
                  </td>
                  <td style="
                    padding:11px 5px;
                    text-align:right;
                    color:#ffffff;
                    font-weight:bold;
                  ">
                    ${safe.billedHours}
                  </td>
                </tr>

                <tr style="background:#1c3049;">
                  <td style="padding:11px 5px;color:#8ba9ca;">
                    Rate Per Hour
                  </td>
                  <td style="padding:11px 5px;text-align:right;color:#ffffff;">
                    PHP ${RATE_PER_HOUR}.00
                  </td>
                </tr>

              </table>

            </div>

          </div>

          <!-- FINAL MESSAGE -->

          <div style="
            padding:25px;
            text-align:center;
            background:#0b1628;
            border-top:1px solid #233957;
          ">

            <h3 style="
              margin:0 0 10px;
              color:#67d5ff;
              font-size:17px;
            ">
              Thank You for Parking With Us!
            </h3>

            <p style="
              margin:0;
              color:#9aadc5;
              font-size:12px;
              line-height:1.8;
            ">
              We appreciate your trust in TapPark.
              Have a safe journey and see you again!
            </p>

            <div style="
              margin:20px auto;
              width:55px;
              height:2px;
              background:#2e709f;
            "></div>

            <p style="
              margin:0;
              color:#67d5ff;
              font-size:17px;
              font-weight:bold;
              letter-spacing:2px;
            ">
              TapPark
            </p>

            <p style="
              margin:8px 0;
              color:#647b96;
              font-size:10px;
            ">
              Automated RFID Parking Management and Billing System
            </p>

            <p style="
              margin:15px 0 0;
              color:#52647c;
              font-size:10px;
            ">
              This is an automatically generated electronic receipt.
              Please keep this email for your records.
            </p>

            <p style="
              margin:12px 0 0;
              color:#52647c;
              font-size:10px;
            ">
              © ${year} TapPark. All rights reserved.
            </p>

          </div>

        </div>

      </div>
    `;

    MailApp.sendEmail({
      to: user.email,
      subject: "TapPark | Electronic Parking Receipt",
      body: body,
      htmlBody: htmlBody
    });

    updateReceiptStatus_(rowNumber, "SENT");

    return "SENT";

  } catch (error) {

    updateReceiptStatus_(
      rowNumber,
      "FAILED: " +
      String(error.message || error).substring(0, 120)
    );

    return "FAILED";
  }
}

// ============================================
// 14. UPDATE RECEIPT STATUS
// ============================================

function updateReceiptStatus_(rowNumber, status) {

  const lock = LockService.getScriptLock();

  lock.waitLock(10000);

  try {

    getSpreadsheet_()
      .getSheetByName(TRANSACTIONS_SHEET)
      .getRange(rowNumber, 11)
      .setValue(status);

  } finally {

    lock.releaseLock();
  }
}

// ============================================
// 15. MANUAL RECEIPT RECOVERY
// ============================================

function retryPendingReceipts() {

  const lock = LockService.getScriptLock();

  lock.waitLock(10000);

  const pendingRows = [];

  try {

    const sheet = getSpreadsheet_()
      .getSheetByName(TRANSACTIONS_SHEET);

    if (!sheet || sheet.getLastRow() < 2) {
      return "No transactions found.";
    }

    const rows = sheet.getRange(
      2, 1, sheet.getLastRow() - 1, 11
    ).getDisplayValues();

    rows.forEach((row, index) => {

      if (row[10] === "PENDING" && row[3]) {

        pendingRows.push({
          rowNumber: index + 2,
          transactionId: row[0],
          uid: row[1],
          plate: row[2],
          email: row[3],
          entryTime: row[4],
          exitTime: row[5],
          actualSeconds: Number(row[6]),
          billedHours: Number(row[7]),
          fee: Number(row[8]),
          status: row[9]
        });
      }
    });

  } finally {

    lock.releaseLock();
  }

  pendingRows.forEach(item => {

    sendReceipt_(
      item.rowNumber,
      {
        plate: item.plate,
        email: item.email
      },
      item
    );
  });

  return "Pending receipt recovery completed (" +
    pendingRows.length + ").";
}

// ============================================
// 16. TEST FUNCTIONS
// ============================================

function testGetUsers() {

  const token = PropertiesService
    .getScriptProperties()
    .getProperty("API_TOKEN");

  const fake = {
    postData: {
      contents: JSON.stringify({
        token: token,
        action: "getUsers"
      })
    }
  };

  Logger.log(doPost(fake).getContent());
}

function testWelcomeEmail() {

  const token = PropertiesService
    .getScriptProperties()
    .getProperty("API_TOKEN");

  const body = {
    token: token,
    action: "entry",
    uid: "14CA6306",
    entryTime: "2026-12-07 10:00:00"
  };

  const result = doPost({
    postData: {
      contents: JSON.stringify(body)
    }
  });

  Logger.log(result.getContent());
}

function testTransaction() {

  const token = PropertiesService
    .getScriptProperties()
    .getProperty("API_TOKEN");

  const body = {
    token: token,
    action: "transaction",
    transactionId: "TX-TEST-" + Date.now(),
    uid: "14CA6306",
    entryTime: "2026-12-07 10:00:00",
    exitTime: "2026-12-07 10:00:20",
    actualSeconds: 20,
    billedHours: 1,
    fee: 20,
    status: "PAID"
  };

  const result = doPost({
    postData: {
      contents: JSON.stringify(body)
    }
  });

  Logger.log(result.getContent());
}
