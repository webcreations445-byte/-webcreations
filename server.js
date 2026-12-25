const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { timingSafeEqual } = require("node:crypto");

const root = __dirname;
const host = process.env.HOST || "127.0.0.1";
const port = Number(process.env.PORT || 3000);
const password = process.env.ANALYTICS_ADMIN_PASSWORD || "";
const dataFile = process.env.ACTIVITY_DATA_FILE || path.join(root, "data", "activity.json");
const maximumBodySize = 2048;
const eventTypes = new Set(["page_view", "nav_click", "cta_click", "contact_click", "review_submit"]);
const publicFiles = new Set([
  "/index.html",
  "/reviews.html",
  "/privacy.html",
  "/404.html",
  "/analytics.html",
  "/robots.txt",
  "/sitemap.xml",
  "/css/style.css",
  "/css/analytics.css",
  "/js/script.js",
  "/js/analytics.js",
  "/js/dashboard.js",
  "/assets/images/web-creations-logo.png",
  "/assets/images/favicon.svg",
  "/assets/projects/web-creations.svg",
  "/assets/projects/wellmind.svg",
  "/assets/projects/education-demo.svg",
  "/assets/projects/ecommerce.svg"
]);

const localHosts = new Set(["127.0.0.1", "::1", "localhost"]);
if (!localHosts.has(host) && password.length < 16) {
  throw new Error("Set ANALYTICS_ADMIN_PASSWORD to at least 16 characters before binding to a network host.");
}
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535.");
}

function send(response, status, contentType, body) {
  response.writeHead(status, {
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Cache-Control": "no-store"
  });
  response.end(body);
}

function sendJson(response, status, data) {
  send(response, status, "application/json; charset=utf-8", JSON.stringify(data));
}

function isAuthorized(request) {
  if (!password) return true;
  const expected = Buffer.from(`Basic ${Buffer.from(`admin:${password}`).toString("base64")}`);
  const actual = Buffer.from(request.headers.authorization || "");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function requireAuthorization(request, response) {
  if (isAuthorized(request)) return true;
  response.writeHead(401, {
    "WWW-Authenticate": 'Basic realm="Web Creations analytics", charset="UTF-8"',
    "Cache-Control": "no-store"
  });
  response.end("Authentication required.");
  return false;
}

function readActivity() {
  if (!fs.existsSync(dataFile)) return [];
  const parsed = JSON.parse(fs.readFileSync(dataFile, "utf8"));
  if (!Array.isArray(parsed)) throw new Error("Activity data must be a JSON array.");
  return parsed;
}

function writeActivity(rows) {
  fs.mkdirSync(path.dirname(dataFile), { recursive: true });
  const temporaryFile = `${dataFile}.${process.pid}.tmp`;
  fs.writeFileSync(temporaryFile, JSON.stringify(rows), "utf8");
  fs.renameSync(temporaryFile, dataFile);
}

function pageName(value) {
  if (value === "/" || value === "/index.html") return "/";
  if (value === "/reviews.html") return "/reviews";
  return "/other";
}

function createReport(rows) {
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const recent = rows.filter((row) => row.date >= cutoff);
  const sum = (types) => recent
    .filter((row) => types.has(row.event))
    .reduce((total, row) => total + row.count, 0);
  const daily = new Map();
  const pages = new Map();

  recent.forEach((row) => {
    const day = daily.get(row.date) || { date: row.date, pageViews: 0, clicks: 0, reviewsSubmitted: 0 };
    const page = pages.get(row.page) || { page: row.page, pageViews: 0, clicks: 0, reviewsSubmitted: 0 };
    const field = row.event === "page_view"
      ? "pageViews"
      : row.event === "review_submit"
        ? "reviewsSubmitted"
        : "clicks";
    day[field] += row.count;
    page[field] += row.count;
    daily.set(row.date, day);
    pages.set(row.page, page);
  });

  return {
    generatedAt: new Date().toISOString(),
    totals: {
      pageViews: sum(new Set(["page_view"])),
      clicks: sum(new Set(["nav_click", "cta_click", "contact_click"])),
      reviewsSubmitted: sum(new Set(["review_submit"]))
    },
    daily: [...daily.values()].sort((first, second) => second.date.localeCompare(first.date)),
    pages: [...pages.values()].sort((first, second) => second.pageViews - first.pageViews)
  };
}

function serveStatic(request, response, pathname) {
  const requested = pathname === "/" ? "/index.html" : pathname === "/dashboard" || pathname === "/dashboard/"
    ? "/analytics.html"
    : pathname;
  if (!publicFiles.has(requested)) {
    const notFound = path.join(root, "404.html");
    send(response, 404, "text/html; charset=utf-8", fs.readFileSync(notFound));
    return;
  }

  if (requested === "/analytics.html" && !requireAuthorization(request, response)) return;
  const filePath = path.join(root, requested.slice(1));
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    send(response, 404, "text/plain; charset=utf-8", "Not found.");
    return;
  }

  const extension = path.extname(filePath).toLowerCase();
  const types = {
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".txt": "text/plain; charset=utf-8",
    ".xml": "application/xml; charset=utf-8"
  };
  send(response, 200, types[extension] || "application/octet-stream", fs.readFileSync(filePath));
}

const server = http.createServer((request, response) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, `http://${host}:${port}`).pathname);
  } catch (error) {
    send(response, 400, "text/plain; charset=utf-8", "Invalid request URL.");
    return;
  }

  if (request.method === "POST" && pathname === "/api/events") {
    const declaredLength = Number(request.headers["content-length"] || 0);
    if (declaredLength > maximumBodySize) {
      sendJson(response, 413, { error: "Event payload is too large." });
      return;
    }

    let body = "";
    let tooLarge = false;
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      body += chunk;
      if (Buffer.byteLength(body, "utf8") > maximumBodySize) tooLarge = true;
    });
    request.on("end", () => {
      if (tooLarge) {
        sendJson(response, 413, { error: "Event payload is too large." });
        return;
      }
      try {
        const event = JSON.parse(body);
        if (!event || typeof event !== "object" || !eventTypes.has(event.type)) {
          sendJson(response, 400, { error: "Unsupported activity event." });
          return;
        }
        const date = new Date().toISOString().slice(0, 10);
        const page = pageName(event.page);
        const rows = readActivity();
        const existing = rows.find((row) => row.date === date && row.page === page && row.event === event.type);
        if (existing) {
          existing.count += 1;
        } else {
          rows.push({ date, page, event: event.type, count: 1 });
        }
        const cutoff = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        writeActivity(rows.filter((row) => row.date >= cutoff));
        send(response, 204, "text/plain; charset=utf-8", "");
      } catch (error) {
        console.error("Could not store anonymous activity:", error.message);
        sendJson(response, 500, { error: "Activity could not be stored." });
      }
    });
    return;
  }

  if (request.method === "GET" && pathname === "/api/analytics") {
    if (!requireAuthorization(request, response)) return;
    try {
      sendJson(response, 200, createReport(readActivity()));
    } catch (error) {
      console.error("Could not read anonymous activity:", error.message);
      sendJson(response, 500, { error: "Activity report is unavailable." });
    }
    return;
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    send(response, 405, "text/plain; charset=utf-8", "Method not allowed.");
    return;
  }
  serveStatic(request, response, pathname);
});

server.listen(port, host, () => {
  console.log(`Web Creations site: http://${host}:${port}`);
  console.log(`Private activity dashboard: http://${host}:${port}/dashboard`);
  console.log("Only anonymous daily totals are stored; visitor IPs and review text are not recorded.");
});

server.on("error", (error) => {
  console.error("Web Creations backend failed to start:", error.message);
  process.exitCode = 1;
});
