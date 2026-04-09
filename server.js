// server.js — Affiliate Auto Server (Google Sheets Edition)
// Flow: Google Sheet → Scrape amazon.ca → AI Caption → Post to Facebook
// Schedule: 9 AM, 1 PM, 6 PM daily (Ontario time)

require("dotenv").config();
const path = require("path");
const cron = require("node-cron");
const express = require("express");

const { getUnpostedProducts, updateProductData, markAsPosted, markAsFailed, appendProduct } = require("./src/sheets");
const { scrapeProduct } = require("./src/scraper");
const { postToPage, postToGroup } = require("./src/facebook");
const { generateCaption, getNextStyle } = require("./src/captionGenerator");

const app = express();
app.use(express.json());

// ─── Serve Mobile Web App ─────────────────────────────────────
// Open http://YOUR-IP:3000 on your phone to use the link form
app.use(express.static(path.join(__dirname, "public")));

const PRODUCTS_PER_RUN = parseInt(process.env.PRODUCTS_PER_RUN || "2");
const POST_TO_PAGE = !!process.env.FB_PAGE_ID;
const POST_TO_GROUP = !!process.env.FB_GROUP_ID;

// ─── Core Automation Flow ─────────────────────────────────────
async function runAutomation() {
  console.log(`\n[${new Date().toISOString()}] 🚀 Starting automation run...`);

  try {
    const products = await getUnpostedProducts(PRODUCTS_PER_RUN);

    if (products.length === 0) {
      console.log("📭 No unposted products in sheet. Add more amazon.ca links to continue.");
      return;
    }

    console.log(`📋 Found ${products.length} unposted product(s) in sheet`);

    for (const item of products) {
      console.log(`\n🔗 Processing: ${item.affiliateUrl}`);

      try {
        const product = await scrapeProduct(item.affiliateUrl);
        await updateProductData(item.rowIndex, product);

        const style = process.env.CAPTION_STYLE || getNextStyle();
        const caption = await generateCaption(product, style);
        console.log(`✨ Caption ready (${caption.length} chars)`);

        let postedNote = "";

        if (POST_TO_PAGE) {
          const result = await postToPage(caption, product.imageUrl);
          console.log(`📘 Posted to Page: ${result.id}`);
          postedNote += `Page:${result.id} `;
        }

        if (POST_TO_PAGE && POST_TO_GROUP) {
          console.log("⏳ Waiting 2 min before Group post...");
          await sleep(120000);
        }

        if (POST_TO_GROUP) {
          const result = await postToGroup(caption, product.imageUrl);
          console.log(`👥 Posted to Group: ${result.id}`);
          postedNote += `Group:${result.id}`;
        }

        await markAsPosted(item.rowIndex, postedNote.trim());

        if (products.indexOf(item) < products.length - 1) {
          console.log("⏳ Waiting 5 min before next product...");
          await sleep(300000);
        }

      } catch (err) {
        console.error(`❌ Failed for ${item.affiliateUrl}:`, err.message);
        await markAsFailed(item.rowIndex, err.message);
      }
    }

    console.log(`\n✅ Run complete.`);

  } catch (err) {
    console.error("❌ Automation run failed:", err.message);
  }
}

// ─── Cron Schedule ────────────────────────────────────────────
const schedule = process.env.POST_SCHEDULE || "0 9,13,18 * * *";
cron.schedule(schedule, runAutomation, { timezone: "America/Toronto" });
console.log(`⏰ Cron scheduled: "${schedule}"`);

// ─── Mobile App: Preview product before adding ─────────────────
// Called when user taps "Preview Product" on the phone form
app.post("/preview", async (req, res) => {
  const { url } = req.body;
  if (!url) return res.status(400).json({ error: "URL required" });

  try {
    const product = await scrapeProduct(url);
    res.json(product);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Mobile App: Add link to Google Sheet queue ────────────────
// Called when user taps "Add to Queue" on the phone form
app.post("/add", async (req, res) => {
  const { url, style = "engaging" } = req.body;
  if (!url) return res.status(400).json({ error: "URL required" });

  try {
    await appendProduct(url, `style:${style}`);
    console.log(`➕ Added via mobile form: ${url}`);
    res.json({ success: true, message: "Added to queue" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Status & Manual Trigger ──────────────────────────────────
app.post("/run", async (req, res) => {
  res.json({ message: "Automation triggered" });
  runAutomation();
});

app.get("/status", (req, res) => {
  res.json({
    schedule,
    productsPerRun: PRODUCTS_PER_RUN,
    targets: { page: POST_TO_PAGE, group: POST_TO_GROUP },
    sheetId: process.env.GOOGLE_SHEET_ID,
    time: new Date().toLocaleString("en-CA", { timeZone: "America/Toronto" }),
  });
});

// ─── Start ────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n🤖 Affiliate Auto (Sheets Edition) running on port ${PORT}`);
  console.log(`   📱 Mobile form:     http://YOUR-IP:${PORT}`);
  console.log(`   Manual trigger: POST http://localhost:${PORT}/run`);
  console.log(`   Status:         GET  http://localhost:${PORT}/status\n`);
});

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
