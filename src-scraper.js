// src/scraper.js — Amazon.ca Product Scraper
// Scrapes product title, price, image, and features from any amazon.ca URL
// Uses axios for HTTP requests + cheerio for HTML parsing
// No API key or approval required

const axios = require("axios");
const cheerio = require("cheerio");

// ─── Rotating User Agents (avoids blocks) ────────────────────
const USER_AGENTS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:124.0) Gecko/20100101 Firefox/124.0",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15",
];

function randomAgent() {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

// ─── Main Scraper ─────────────────────────────────────────────
async function scrapeProduct(url) {
  // Normalize URL — ensure it points to amazon.ca
  const cleanUrl = normalizeAmazonUrl(url);
  console.log(`🔍 Scraping: ${cleanUrl}`);

  try {
    const html = await fetchPage(cleanUrl);
    const $ = cheerio.load(html);

    const product = {
      title: extractTitle($),
      price: extractPrice($),
      originalPrice: extractOriginalPrice($),
      discount: null,
      rating: extractRating($),
      reviewCount: extractReviewCount($),
      features: extractFeatures($),
      imageUrl: extractImage($),
      affiliateUrl: cleanUrl,
      asin: extractAsin(cleanUrl),
    };

    // Calculate discount if both prices found
    if (product.price && product.originalPrice) {
      const current = parseFloat(product.price.replace(/[^0-9.]/g, ""));
      const original = parseFloat(product.originalPrice.replace(/[^0-9.]/g, ""));
      if (original > current) {
        product.discount = Math.round(((original - current) / original) * 100) + "% off";
      }
    }

    console.log(`✅ Scraped: "${product.title?.slice(0, 50)}..." @ ${product.price}`);
    return product;

  } catch (err) {
    console.error(`❌ Scrape failed for ${cleanUrl}:`, err.message);
    throw err;
  }
}

// ─── Fetch Page with Retry ────────────────────────────────────
async function fetchPage(url, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const response = await axios.get(url, {
        headers: {
          "User-Agent": randomAgent(),
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
          "Accept-Language": "en-CA,en;q=0.9",
          "Accept-Encoding": "gzip, deflate, br",
          "Cache-Control": "no-cache",
          "Pragma": "no-cache",
          "Sec-Fetch-Dest": "document",
          "Sec-Fetch-Mode": "navigate",
          "Upgrade-Insecure-Requests": "1",
        },
        timeout: 15000,
        maxRedirects: 5,
      });

      // Check if Amazon returned a CAPTCHA page
      if (response.data.includes("Enter the characters you see below")) {
        throw new Error("Amazon CAPTCHA detected — try again later");
      }

      return response.data;

    } catch (err) {
      if (attempt === retries) throw err;
      const wait = attempt * 3000; // 3s, 6s, 9s
      console.warn(`⚠ Attempt ${attempt} failed. Retrying in ${wait / 1000}s...`);
      await sleep(wait);
    }
  }
}

// ─── Extractors ───────────────────────────────────────────────
function extractTitle($) {
  return (
    $("#productTitle").text().trim() ||
    $("h1.a-size-large").text().trim() ||
    $('span[id="productTitle"]').text().trim() ||
    null
  );
}

function extractPrice($) {
  const selectors = [
    ".a-price .a-offscreen",
    "#priceblock_ourprice",
    "#priceblock_dealprice",
    ".a-price-whole",
    'span[data-a-color="price"] .a-offscreen',
    "#apex_offerDisplay_desktop .a-offscreen",
  ];

  for (const sel of selectors) {
    const text = $(sel).first().text().trim();
    if (text && text.includes("$")) return text;
  }
  return null;
}

function extractOriginalPrice($) {
  const selectors = [
    ".a-text-price .a-offscreen",
    "#priceblock_saleprice",
    ".a-price.a-text-price .a-offscreen",
    'span[data-a-strike="true"] .a-offscreen',
  ];

  for (const sel of selectors) {
    const text = $(sel).first().text().trim();
    if (text && text.includes("$")) return text;
  }
  return null;
}

function extractRating($) {
  const text = $("span.a-icon-alt").first().text().trim();
  const match = text.match(/(\d+\.?\d*)\s+out of/);
  return match ? match[1] : null;
}

function extractReviewCount($) {
  const text = $("#acrCustomerReviewText").first().text().trim();
  const match = text.match(/([\d,]+)/);
  return match ? match[1] : null;
}

function extractFeatures($) {
  const features = [];
  $("#feature-bullets ul li span.a-list-item").each((i, el) => {
    const text = $(el).text().trim();
    if (text && text.length > 5 && !text.includes("Make sure")) {
      features.push(text);
    }
  });
  return features.slice(0, 5);
}

function extractImage($) {
  // Try JSON data first (most reliable)
  const scripts = $("script").toArray();
  for (const script of scripts) {
    const content = $(script).html() || "";
    const match = content.match(/"hiRes":"(https:\/\/m\.media-amazon\.com\/images\/[^"]+)"/);
    if (match) return match[1];
  }

  // Fallback to img tag
  return (
    $("#landingImage").attr("src") ||
    $("#imgBlkFront").attr("src") ||
    $("img#main-image").attr("src") ||
    null
  );
}

function extractAsin(url) {
  const match = url.match(/\/dp\/([A-Z0-9]{10})/);
  return match ? match[1] : null;
}

// ─── URL Normalizer ───────────────────────────────────────────
function normalizeAmazonUrl(url) {
  try {
    const u = new URL(url);
    // Ensure it's amazon.ca
    u.hostname = "www.amazon.ca";
    // Strip tracking params but keep tag
    const tag = u.searchParams.get("tag");
    const asin = extractAsin(url);

    if (asin) {
      return `https://www.amazon.ca/dp/${asin}${tag ? `?tag=${tag}` : ""}`;
    }
    return u.toString();
  } catch {
    return url;
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// ─── Batch Scrape ─────────────────────────────────────────────
async function scrapeProducts(urls, delayMs = 4000) {
  const results = [];
  for (const url of urls) {
    try {
      const product = await scrapeProduct(url);
      results.push({ success: true, product });
    } catch (err) {
      results.push({ success: false, url, error: err.message });
    }
    // Wait between requests to avoid rate limiting
    if (urls.indexOf(url) < urls.length - 1) {
      await sleep(delayMs);
    }
  }
  return results;
}

module.exports = { scrapeProduct, scrapeProducts, normalizeAmazonUrl };
