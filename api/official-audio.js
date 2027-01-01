const { fetchOfficialAudio } = require("../lib/officialAudio");

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  try {
    const payload = await fetchOfficialAudio();
    res.setHeader("Cache-Control", "s-maxage=3600, stale-while-revalidate=3600");
    res.status(200).json(payload);
  } catch (error) {
    res.status(502).json({
      error: "Audio ufficiale JW.org non disponibile",
      detail: String(error.message || error),
    });
  }
};
