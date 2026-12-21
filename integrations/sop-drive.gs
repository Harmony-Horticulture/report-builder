/**
 * =====================================================================
 * Harmony Horticulture: save SOPs from the app into the Google Drive
 * SOP folder, and each sent report (PDF and photos) into that client's
 * folder in the HHC Clients shared drive.
 *
 * Every time an admin saves an SOP in the app, the app sends the new
 * Word file and PDF here. This script:
 *   - moves the old copies of that SOP (Word, PDF or Google Doc with the
 *     same name) into the folder's "Archive" subfolder, adding the date
 *     they were replaced to the name, and
 *   - saves the new Word file and PDF in the SOP folder.
 * It only accepts files from someone signed in to the app as an active
 * admin, so nobody else can write to the folder.
 *
 * Reports: when a report is sent (or someone taps Save to Drive on it),
 * the app sends the PDF and links to its photos. This script finds the
 * client's folder in "1 HHC Clients" by name (or makes one), then saves
 *   [Client] / Reports / [Client - Property - Type - Date].pdf
 *   [Client] / Photos / [Date - Property - Type] / each photo
 * (the property is left out when it's the same as the client)
 * Anyone signed in to the app (not the marketing login) can save reports.
 *
 * Updating an existing install: open the script, paste this whole file
 * over the old one and save, then Deploy > Manage deployments > pencil >
 * Version: New version > Deploy. The Web app URL stays the same.
 *
 * Install once, signed in to Google as an account that can edit the SOP
 * folder (full steps with pictures: docs/SOPS.md):
 *   1. Go to script.google.com and click New project.
 *   2. Delete the sample code and paste this whole file. Click Save.
 *   3. Click Deploy > New deployment. Click the gear next to "Select
 *      type" and choose Web app. Set "Execute as" to Me and "Who has
 *      access" to Anyone. Click Deploy and allow the permissions.
 *   4. Copy the Web app URL. In the app, open SOPs > Google Drive setup,
 *      paste it and click Save.
 * =====================================================================
 */

// The Google Drive SOP folder (the long code at the end of its address)
var SOP_FOLDER_ID = "12Q-lMck_aNmYqiWwUcgyfMgF17ieZNge";
// "1 HHC Clients" in the HHC Clients shared drive: one folder per client
var CLIENTS_FOLDER_ID = "1b2EJ9eOzh9LFx8V05tpIsp4NZgHAMSw1";
// The app's database (same values as js/config.js; both are safe to share)
var SUPABASE_URL = "https://toqirqxhlisnvggxshxz.supabase.co";
var SUPABASE_KEY = "sb_publishable_npyRIEu3nfnKbHHGcfc_Gg_5J3a7HSh";

var WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** The app sends each saved SOP here. */
function doPost(e) {
  try {
    var req = JSON.parse(e.postData.contents);
    if (req.action === "report") return reply_(saveReport_(req, checkUser_(req.token)));
    if (req.action === "report_ping") { checkUser_(req.token); return reply_({ ok: true, folder: DriveApp.getFolderById(CLIENTS_FOLDER_ID).getName() }); }
    var who = checkAdmin_(req.token);
    if (req.ping) return reply_({ ok: true, folder: DriveApp.getFolderById(SOP_FOLDER_ID).getName(), who: who });
    var base = cleanName_(req.base);
    if (!base) throw new Error("The SOP has no name.");

    var folder = DriveApp.getFolderById(SOP_FOLDER_ID);
    var archive = archiveFolder_(folder);
    var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");
    var names = [base];
    if (req.oldBase && cleanName_(req.oldBase) !== base) names.push(cleanName_(req.oldBase));

    // Move the old copies into Archive
    var files = folder.getFiles();
    var moved = 0;
    while (files.hasNext()) {
      var f = files.next();
      var name = f.getName();
      var m = name.match(/^(.*?)(\.(docx|pdf))?$/i);
      if (names.indexOf(m[1]) === -1) continue;
      f.setName(m[1] + " (replaced " + stamp + ")" + (m[2] || ""));
      f.moveTo(archive);
      moved++;
    }

    // Save the new ones
    var docx = folder.createFile(Utilities.newBlob(Utilities.base64Decode(req.docx), WORD, base + ".docx"));
    var pdf = folder.createFile(Utilities.newBlob(Utilities.base64Decode(req.pdf), "application/pdf", base + ".pdf"));
    docx.setDescription("Saved from the Harmony Horticulture app by " + who);
    pdf.setDescription("Saved from the Harmony Horticulture app by " + who);
    return reply_({ ok: true, docx_url: docx.getUrl(), pdf_url: pdf.getUrl(), archived: moved });
  } catch (err) {
    return reply_({ ok: false, error: String(err && err.message || err) });
  }
}

/** Only active admins of the app can save. Returns their name. */
function checkAdmin_(token) {
  if (!token) throw new Error("Sign in to the app first.");
  var headers = { apikey: SUPABASE_KEY, Authorization: "Bearer " + token };
  var u = UrlFetchApp.fetch(SUPABASE_URL + "/auth/v1/user", { headers: headers, muteHttpExceptions: true });
  if (u.getResponseCode() !== 200) throw new Error("Your sign-in has expired. Reload the app and try again.");
  var id = JSON.parse(u.getContentText()).id;
  var p = UrlFetchApp.fetch(SUPABASE_URL + "/rest/v1/profiles?select=role,active,full_name,email&id=eq." + encodeURIComponent(id), { headers: headers, muteHttpExceptions: true });
  var rows = p.getResponseCode() === 200 ? JSON.parse(p.getContentText()) : [];
  if (!rows.length || rows[0].role !== "admin" || !rows[0].active) throw new Error("Only admins can save SOPs to Google Drive.");
  return rows[0].full_name || rows[0].email;
}

/** Anyone active on the team (not the marketing login). Returns their name. */
function checkUser_(token) {
  if (!token) throw new Error("Sign in to the app first.");
  var headers = { apikey: SUPABASE_KEY, Authorization: "Bearer " + token };
  var u = UrlFetchApp.fetch(SUPABASE_URL + "/auth/v1/user", { headers: headers, muteHttpExceptions: true });
  if (u.getResponseCode() !== 200) throw new Error("Your sign-in has expired. Reload the app and try again.");
  var id = JSON.parse(u.getContentText()).id;
  var p = UrlFetchApp.fetch(SUPABASE_URL + "/rest/v1/profiles?select=role,active,full_name,email&id=eq." + encodeURIComponent(id), { headers: headers, muteHttpExceptions: true });
  var rows = p.getResponseCode() === 200 ? JSON.parse(p.getContentText()) : [];
  if (!rows.length || !rows[0].active || rows[0].role === "marketing") throw new Error("This login can't save reports to Google Drive.");
  return rows[0].full_name || rows[0].email;
}

/** Save one report's PDF and photos into the client's folder. */
function saveReport_(req, who) {
  var client = cleanName_(req.client) || "No client";
  var root = DriveApp.getFolderById(CLIENTS_FOLDER_ID);
  var folder = clientFolder_(root, client);
  var reports = subFolder_(folder, "Reports");
  var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");
  var base = cleanName_(req.base) || (client + " report " + stamp);

  // The PDF: an older copy with the same name is kept, renamed
  var old = reports.getFilesByName(base + ".pdf");
  while (old.hasNext()) old.next().setName(base + " (replaced " + stamp + ").pdf");
  var pdf = reports.createFile(Utilities.newBlob(Utilities.base64Decode(req.pdf), "application/pdf", base + ".pdf"));
  pdf.setDescription("Saved from the Harmony Horticulture app by " + who);

  // Photos: one folder per report; photos already there are skipped
  var saved = 0, skipped = 0, failed = 0;
  var list = req.photos || [];
  if (list.length) {
    var photos = subFolder_(subFolder_(folder, "Photos"), cleanName_(req.photo_folder) || base);
    for (var i = 0; i < list.length; i++) {
      var name = cleanName_(list[i].name) || ("Photo " + (i + 1) + ".jpg");
      if (photos.getFilesByName(name).hasNext()) { skipped++; continue; }
      try {
        var res = UrlFetchApp.fetch(list[i].url, { muteHttpExceptions: true });
        if (res.getResponseCode() !== 200) { failed++; continue; }
        photos.createFile(res.getBlob().setName(name));
        saved++;
      } catch (err) { failed++; }
    }
  }
  return { ok: true, folder_url: folder.getUrl(), folder_name: folder.getName(), pdf_url: pdf.getUrl(), photos_saved: saved, photos_skipped: skipped, photos_failed: failed };
}

/** The client's folder: same name ignoring case and punctuation, else a new one. */
function clientFolder_(root, client) {
  var want = norm_(client);
  var it = root.getFolders(), loose = null;
  while (it.hasNext()) {
    var f = it.next(), n = norm_(f.getName());
    if (n === want) return f;
    if (!loose && want.length > 4 && (n.indexOf(want) === 0 || want.indexOf(n) === 0) && n.length > 4) loose = f;
  }
  return loose || root.createFolder(client);
}
function norm_(s) { return String(s || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, ""); }
function subFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function archiveFolder_(folder) {
  var it = folder.getFoldersByName("Archive");
  return it.hasNext() ? it.next() : folder.createFolder("Archive");
}

function cleanName_(s) {
  return String(s || "").replace(/[\\\/:*?"<>|]+/g, "").trim();
}

function reply_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** Run this once from the editor to check the folder can be reached. */
function checkFolder() {
  Logger.log("SOP folder: " + DriveApp.getFolderById(SOP_FOLDER_ID).getName());
  Logger.log("Clients folder: " + DriveApp.getFolderById(CLIENTS_FOLDER_ID).getName());
}
