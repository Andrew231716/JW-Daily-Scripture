const SOURCE_URL = "https://wol.jw.org/it/wol/h/r6/lp-i";
const TIME_ZONE = "Europe/Rome";
const CACHE_TTL_MS = 30 * 60 * 1000;
const ITALIAN_MONTHS = [
  "gennaio",
  "febbraio",
  "marzo",
  "aprile",
  "maggio",
  "giugno",
  "luglio",
  "agosto",
  "settembre",
  "ottobre",
  "novembre",
  "dicembre",
];

let cache = { at: 0, payload: null };

function stripTags(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<\/h2>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

// "Today" is Andrea's day in Italy, not the server's (UTC) day: between
// midnight and 01:00/02:00 Italian time the UTC date is still yesterday.
function todayKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type).value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function datedSourceUrl(dateKey) {
  const [year, month, day] = dateKey.split("-");
  return `${SOURCE_URL}/${year}/${month}/${day}`;
}

function attributeValue(attrs, name) {
  const match =
    attrs.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, "i")) ||
    attrs.match(new RegExp(`\\b${name}\\s*=\\s*'([^']*)'`, "i"));
  return match ? match[1] : "";
}

// Collect every daily-text block on the page, whatever the attribute order,
// extra classes, or exact data-date format (with/without time and timezone).
function parseTabBlocks(html) {
  const starts = [];
  const divRe = /<div\b([^>]*)>/gi;
  let match;
  while ((match = divRe.exec(html)) !== null) {
    const classes = attributeValue(match[1], "class").split(/\s+/);
    if (!classes.includes("tabContent")) continue;
    starts.push({
      index: match.index,
      contentStart: divRe.lastIndex,
      rawDate: attributeValue(match[1], "data-date"),
    });
  }
  return starts.map((start, i) => {
    const end = i + 1 < starts.length ? starts[i + 1].index : html.length;
    const dateMatch = start.rawDate.match(/\d{4}-\d{2}-\d{2}/);
    return {
      date: dateMatch ? dateMatch[0] : null,
      rawDate: start.rawDate,
      html: html.slice(start.contentStart, end),
    };
  });
}

function validateTitleDate(title, dateKey) {
  const [, month, day] = dateKey.split("-").map(Number);
  const monthName = ITALIAN_MONTHS[month - 1];
  if (!new RegExp(`\\b${day}(?:º|°)?\\s+${monthName}\\b`, "i").test(title)) {
    throw new Error(
      `wol.jw.org ha restituito «${title}» invece del ${day} ${monthName}: ` +
        "non uso il testo di un giorno diverso."
    );
  }
}

function extractDailyText(html, preferredDate) {
  const blocks = parseTabBlocks(html);
  if (!blocks.length) {
    throw new Error("Non riesco a trovare il testo del giorno nella pagina.");
  }

  let selected = blocks.find((block) => block.date === preferredDate);
  // A dated page may carry a single block without data-date: accept it only
  // if its title really is the requested day (validated below).
  if (!selected && blocks.length === 1 && !blocks[0].date) {
    selected = blocks[0];
  }
  if (!selected) {
    // Never fall back to another day in silence: that is how the app stayed
    // two days behind while labelling the result with today's date.
    const available = blocks
      .map((block) => block.date || block.rawDate || "senza data")
      .join(", ");
    throw new Error(
      `Testo del ${preferredDate} non trovato nella pagina wol.jw.org ` +
        `(date presenti: ${available}).`
    );
  }

  const block = selected.html;
  const titleMatch = block.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
  const themeMatch = block.match(/class="themeScrp"[^>]*>([\s\S]*?)<\/p>/i);
  const bodyMatch = block.match(
    /class="bodyTxt"[^>]*>([\s\S]*?)(?:<\/div>|<a href="\/it\/wol\/d)/i
  );

  const title = titleMatch ? stripTags(titleMatch[1]) : "";
  validateTitleDate(title, preferredDate);
  const scripture = themeMatch ? stripTags(themeMatch[1]) : "";
  const body = bodyMatch ? stripTags(bodyMatch[1]) : stripTags(block);
  const speakText = [title, scripture, body].filter(Boolean).join(". ");

  return {
    date: preferredDate,
    title,
    scripture,
    body,
    speakText,
    sourceUrl: datedSourceUrl(preferredDate),
    fetchedAt: new Date().toISOString(),
  };
}

async function fetchHtml(url) {
  const response = await fetch(url, {
    headers: {
      "User-Agent":
        "JWDailyScripture/1.2 (+personal reader; respectful caching)",
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "it,en;q=0.8",
    },
  });
  if (!response.ok) {
    throw new Error(`Errore scaricando wol.jw.org (${response.status})`);
  }
  return response.text();
}

async function fetchDailyText() {
  const now = Date.now();
  const date = todayKey();
  if (cache.payload && cache.payload.date === date && now - cache.at < CACHE_TTL_MS) {
    return cache.payload;
  }

  let payload;
  try {
    payload = extractDailyText(await fetchHtml(SOURCE_URL), date);
  } catch (homeError) {
    // The home page may not contain today (format change, stale copy):
    // ask wol.jw.org for the exact dated page, still fully validated.
    try {
      payload = extractDailyText(await fetchHtml(datedSourceUrl(date)), date);
    } catch (datedError) {
      throw new Error(
        `${datedError.message || datedError} (pagina principale: ${
          homeError.message || homeError
        })`
      );
    }
  }

  cache = { at: now, payload };
  return payload;
}

module.exports = {
  fetchDailyText,
  extractDailyText,
  todayKey,
  datedSourceUrl,
  SOURCE_URL,
};
