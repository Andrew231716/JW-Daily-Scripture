const test = require("node:test");
const assert = require("node:assert/strict");
const { selectOfficialAudio, parseTimestamp } = require("../lib/officialAudio");

function monthlyFile(title, track, days) {
  const markers = [];
  let start = 0;
  for (let day = 1; day <= days; day += 1) {
    // Date heading (~2.4s), scripture (~12s), comment (~45s).
    for (const duration of [2.4, 12, 45]) {
      markers.push({
        startTime: new Date(start * 1000).toISOString().slice(11, 23),
        duration: new Date(duration * 1000).toISOString().slice(11, 23),
      });
      start += duration;
    }
  }
  return {
    title,
    track,
    duration: start,
    file: { url: `https://cfp2.jw-cdn.org/a/test/2/o/es27_I_0${track}.mp3` },
    markers: { markers },
  };
}

function apiData(files) {
  return {
    pubName: "Esaminiamo le Scritture ogni giorno del 2027",
    files: { I: { MP3: files } },
  };
}

test("parseTimestamp reads JW.org marker times", () => {
  assert.equal(parseTimestamp("00:01:01.437"), 61.437);
  assert.equal(parseTimestamp("00:00:02.311"), 2.311);
});

test("selects today's segment inside the monthly official MP3", () => {
  const data = apiData([monthlyFile("Gennaio", 2, 31), monthlyFile("Febbraio", 3, 28)]);

  const jan1 = selectOfficialAudio(data, "2027-01-01");
  assert.equal(jan1.startSeconds, 0);
  assert.ok(Math.abs(jan1.endSeconds - 59.4) < 0.001);
  assert.match(jan1.url, /es27_I_02\.mp3$/);

  const jan2 = selectOfficialAudio(data, "2027-01-02");
  assert.ok(Math.abs(jan2.startSeconds - 59.4) < 0.001);

  const feb28 = selectOfficialAudio(data, "2027-02-28");
  assert.match(feb28.url, /es27_I_03\.mp3$/);
  assert.ok(feb28.endSeconds > feb28.startSeconds);
});

test("fails clearly when the month is not published yet", () => {
  const data = apiData([monthlyFile("Gennaio", 2, 31)]);
  assert.throws(() => selectOfficialAudio(data, "2027-05-01"), /non ancora disponibile/);
});

test("fails instead of guessing when day markers do not match the month", () => {
  const data = apiData([monthlyFile("Gennaio", 2, 30)]);
  assert.throws(() => selectOfficialAudio(data, "2027-01-01"), /non riconosciuti/);
});
