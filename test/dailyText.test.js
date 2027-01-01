const test = require("node:test");
const assert = require("node:assert/strict");
const { extractDailyText, todayKey, datedSourceUrl } = require("../lib/dailyText");

function block({ date, title, attrs }) {
  const dateAttr = date ? ` data-date="${date}"` : "";
  const opening = attrs || `<div class="tabContent"${dateAttr}>`;
  return (
    `${opening}<h2>${title}</h2>` +
    `<p class="themeScrp">Scrittura di prova</p>` +
    `<div class="bodyTxt"><p>Commento di prova.</p></div></div>`
  );
}

test("selects the exact day regardless of attribute order, extra classes and date format", () => {
  const html = [
    block({ date: "2026-12-20T00:00:00.000+01:00", title: "Domenica 20 dicembre" }),
    block({
      title: "Martedì 22 dicembre",
      attrs: '<div data-date="2026-12-22" class="extra tabContent">',
    }),
    block({ date: "2026-12-21T00:00:00.000Z", title: "Lunedì 21 dicembre" }),
  ].join("\n");

  const payload = extractDailyText(html, "2026-12-22");
  assert.equal(payload.date, "2026-12-22");
  assert.equal(payload.title, "Martedì 22 dicembre");
  assert.equal(payload.sourceUrl, "https://wol.jw.org/it/wol/h/r6/lp-i/2026/12/22");
});

test("never falls back silently to another day", () => {
  const html = [
    block({ date: "2026-12-20T00:00:00.000Z", title: "Domenica 20 dicembre" }),
    block({ date: "2026-12-21T00:00:00.000Z", title: "Lunedì 21 dicembre" }),
  ].join("\n");

  assert.throws(() => extractDailyText(html, "2026-12-22"), /non trovato/);
});

test("accepts a single undated block only when its title is the requested day", () => {
  const ok = block({ title: "Martedì 22 dicembre" });
  assert.equal(extractDailyText(ok, "2026-12-22").title, "Martedì 22 dicembre");

  const wrongDay = block({ title: "Domenica 20 dicembre" });
  assert.throws(() => extractDailyText(wrongDay, "2026-12-22"), /giorno diverso/);
});

test("rejects a block whose title does not match its data-date", () => {
  const html = block({
    date: "2026-12-22T00:00:00.000Z",
    title: "Domenica 20 dicembre",
  });
  assert.throws(() => extractDailyText(html, "2026-12-22"), /giorno diverso/);
});

test("todayKey uses the Europe/Rome day, not the server UTC day", () => {
  assert.equal(todayKey(new Date("2026-12-22T22:30:00Z")), "2026-12-22");
  assert.equal(todayKey(new Date("2026-12-22T23:30:00Z")), "2026-12-23");
});

test("datedSourceUrl points at the exact day on wol.jw.org", () => {
  assert.equal(
    datedSourceUrl("2026-12-22"),
    "https://wol.jw.org/it/wol/h/r6/lp-i/2026/12/22"
  );
});

test("accepts the ordinal first day of the month (1º gennaio)", () => {
  const html = block({
    date: "2027-01-01T00:00:00.000Z",
    title: "Venerdì 1º gennaio",
  });
  const payload = extractDailyText(html, "2027-01-01");
  assert.equal(payload.title, "Venerdì 1º gennaio");
});
