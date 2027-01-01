const { todayKey } = require("./dailyText");

// Official Italian audio for "Esaminiamo le Scritture ogni giorno" is
// published on JW.org as one MP3 per month. Each monthly file carries
// paragraph markers (startTime/duration); every day starts with a short
// date heading marker, followed by the scripture and the comment. We use
// those markers to play exactly today's segment, streamed directly from
// the official JW.org CDN — nothing is copied or re-hosted here.
const API_BASE = "https://b.jw-cdn.org/apis/pub-media/GETPUBMEDIALINKS";
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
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
// Date headings last about 2–3 seconds; scripture markers are longer.
const DATE_HEADING_MAX_SECONDS = 3.5;

let cache = { at: 0, key: "", payload: null };

function parseTimestamp(value) {
  if (typeof value === "number") return value;
  const parts = String(value || "")
    .split(":")
    .map((part) => Number(part));
  if (parts.some((part) => Number.isNaN(part))) return NaN;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function selectOfficialAudio(data, dateKey) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const monthName = ITALIAN_MONTHS[month - 1];
  const files = (data && data.files && data.files.I && data.files.I.MP3) || [];
  const file =
    files.find(
      (entry) => String(entry.title || "").toLowerCase() === monthName
    ) || files.find((entry) => entry.track === month + 1);

  if (!file || !file.file || !file.file.url) {
    throw new Error(
      `Audio ufficiale JW.org per ${monthName} ${year} non ancora disponibile.`
    );
  }

  const url = new URL(file.file.url);
  if (url.protocol !== "https:" || !url.hostname.endsWith("jw-cdn.org")) {
    throw new Error("URL audio ufficiale non riconosciuto.");
  }

  const markers =
    (file.markers && Array.isArray(file.markers.markers)
      ? file.markers.markers
      : []
    )
      .map((marker) => ({
        startSeconds: parseTimestamp(marker.startTime),
        durationSeconds: parseTimestamp(marker.duration),
      }))
      .filter(
        (marker) =>
          Number.isFinite(marker.startSeconds) &&
          Number.isFinite(marker.durationSeconds)
      )
      .sort((a, b) => a.startSeconds - b.startSeconds);

  const dayStarts = markers.filter(
    (marker) => marker.durationSeconds <= DATE_HEADING_MAX_SECONDS
  );
  const expectedDays = daysInMonth(year, month);
  if (dayStarts.length !== expectedDays) {
    throw new Error(
      `Marcatori audio di ${monthName} ${year} non riconosciuti ` +
        `(${dayStarts.length} giorni trovati, attesi ${expectedDays}).`
    );
  }

  const startSeconds = dayStarts[day - 1].startSeconds;
  const endSeconds =
    day < expectedDays
      ? dayStarts[day].startSeconds
      : Number(file.duration) ||
        markers[markers.length - 1].startSeconds +
          markers[markers.length - 1].durationSeconds;

  return {
    date: dateKey,
    url: file.file.url,
    startSeconds,
    endSeconds,
    durationSeconds: Math.max(0, endSeconds - startSeconds),
    monthTitle: file.title,
    publication: data.pubName || `Esaminiamo le Scritture ogni giorno del ${year}`,
    sourcePageUrl:
      "https://www.jw.org/it/biblioteca-digitale/opuscoli/" +
      `Esaminiamo-le-Scritture-ogni-giorno-del-${year}/`,
  };
}

async function fetchOfficialAudio(dateKey = todayKey()) {
  const now = Date.now();
  if (cache.payload && cache.key === dateKey && now - cache.at < CACHE_TTL_MS) {
    return cache.payload;
  }

  const year = dateKey.slice(0, 4);
  const params = new URLSearchParams({
    output: "json",
    pub: `es${year.slice(2)}`,
    fileformat: "MP3",
    alllangs: "0",
    langwritten: "I",
    txtCMSLang: "I",
  });
  const response = await fetch(`${API_BASE}?${params.toString()}`, {
    headers: {
      "User-Agent":
        "JWDailyScripture/1.3 (+personal reader; respectful caching)",
      Accept: "application/json",
      "Accept-Language": "it,en;q=0.8",
    },
  });
  if (!response.ok) {
    throw new Error(`Errore scaricando l'elenco audio JW.org (${response.status})`);
  }

  const payload = selectOfficialAudio(await response.json(), dateKey);
  cache = { at: now, key: dateKey, payload };
  return payload;
}

module.exports = { fetchOfficialAudio, selectOfficialAudio, parseTimestamp };
