const { fetchDailyText } = require("../lib/dailyText");
const { fetchOfficialAudio } = require("../lib/officialAudio");

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  try {
    const payload = await fetchDailyText();
    // Official JW.org audio rides along with the daily text so the Hobby
    // plan's 12-function limit is respected; failure here must never hide
    // the text itself, the app falls back to the chosen voice.
    let officialAudio = null;
    let officialAudioError = null;
    try {
      officialAudio = await fetchOfficialAudio(payload.date);
    } catch (error) {
      officialAudioError = String(error.message || error);
    }
    res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=600");
    res.status(200).json({ ...payload, officialAudio, officialAudioError });
  } catch (error) {
    res.status(502).json({
      error: "Impossibile ottenere il testo del giorno",
      detail: String(error.message || error),
    });
  }
};
