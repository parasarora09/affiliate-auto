// src/sheets.js — Google Sheets Integration
// Reads amazon.ca affiliate links from your sheet, marks them posted when done
// Uses Google Sheets API v4 with a Service Account (no OAuth popup needed)
//
// Expected Sheet columns (Row 1 = headers):
// A: Affiliate URL   B: Title (auto-filled)   C: Price (auto-filled)
// D: Image URL (auto-filled)   E: Status   F: Posted At   G: Notes

const { google } = require("googleapis");

// ─── Auth via Service Account ─────────────────────────────────
function getAuthClient() {
  const credentials = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
  return new google.auth.GoogleAuth({
    credentials,
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });
}

// ─── Get Unposted Products ────────────────────────────────────
async function getUnpostedProducts(limit = 5) {
  const auth = await getAuthClient();
  const sheets = google.sheets({ version: "v4", auth });
  const spreadsheetId = process.env.GOOGLE_SHEET_ID;

  const response = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "Sheet1!A2:G200", // skip header row
  });

  const rows = response.data.values || [];
  const unposted = [];

  for (let i = 0; i < rows.length; i++) {
    const [affiliateUrl, title, price, imageUrl, status] = rows[i];

    // Skip if no URL or already posted
    if (!affiliateUrl || status?.toLowerCase() === "posted") continue;

    unposted.push({
      rowIndex: i + 2, // +2 because data starts at row 2 (1-indexed)
      affiliateUrl: affiliateUrl.trim(),
      title: title || null,
      price: price || null,
      imageUrl: imageUrl || null,
    });

    if (unposted.length >= limit) break;
  }

  return unposted;
}

// ─── Update Row After Scraping ────────────────────────────────
// Writes back title, price, image to the sheet row
async function updateProductData(rowIndex, { title, price, imageUrl }) {
  const auth = await getAuthClient();
  const sheets = google.sheets({ version: "v4", auth });

  await sheets.spreadsheets.values.update({
    spreadsheetId: process.env.GOOGLE_SHEET_ID,
    range: `Sheet1!B${rowIndex}:D${rowIndex}`,
    valueInputOption: "RAW",
    requestBody: {
      values: [[title || "", price || "", imageUrl || ""]],
    },
  });
}

// ─── Mark Row as Posted ───────────────────────────────────────
async function markAsPosted(rowIndex, note = "") {
  const auth = await getAuthClient();
  const sheets = google.sheets({ version: "v4", auth });

  const postedAt = new Date().toLocaleString("en-CA", {
    timeZone: "America/Toronto",
  });

  await sheets.spreadsheets.values.update({
    spreadsheetId: process.env.GOOGLE_SHEET_ID,
    range: `Sheet1!E${rowIndex}:G${rowIndex}`,
    valueInputOption: "RAW",
    requestBody: {
      values: [["Posted", postedAt, note]],
    },
  });

  console.log(`📝 Sheet row ${rowIndex} marked as Posted`);
}

// ─── Mark Row as Failed ───────────────────────────────────────
async function markAsFailed(rowIndex, reason = "") {
  const auth = await getAuthClient();
  const sheets = google.sheets({ version: "v4", auth });

  await sheets.spreadsheets.values.update({
    spreadsheetId: process.env.GOOGLE_SHEET_ID,
    range: `Sheet1!E${rowIndex}:G${rowIndex}`,
    valueInputOption: "RAW",
    requestBody: {
      values: [["Failed", new Date().toISOString(), reason]],
    },
  });
}

// ─── Add New Link to Sheet ────────────────────────────────────
// Useful if you want to add links programmatically
async function appendProduct(affiliateUrl, notes = "") {
  const auth = await getAuthClient();
  const sheets = google.sheets({ version: "v4", auth });

  await sheets.spreadsheets.values.append({
    spreadsheetId: process.env.GOOGLE_SHEET_ID,
    range: "Sheet1!A:G",
    valueInputOption: "RAW",
    requestBody: {
      values: [[affiliateUrl, "", "", "", "Pending", "", notes]],
    },
  });
}

module.exports = {
  getUnpostedProducts,
  updateProductData,
  markAsPosted,
  markAsFailed,
  appendProduct,
};
