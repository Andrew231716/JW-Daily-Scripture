const { fetchOfficialAudio } = require("./officialAudio");

// Siri Shortcuts cannot seek inside the official monthly MP3, so for the
// no-app shortcut the server extracts exactly today's frames from the
// official JW.org track and returns them as a small MP3. Nothing is stored
// in the repository; the segment is built on request and cached briefly by
// the CDN/function like the existing neural audio.
const BITRATES_MPEG1_L3 = [
  0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320,
];
const BITRATES_MPEG2_L3 = [
  0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160,
];
const SAMPLE_RATES = {
  3: [44100, 48000, 32000], // MPEG-1
  2: [22050, 24000, 16000], // MPEG-2
  0: [11025, 12000, 8000], // MPEG-2.5
};

function parseFrameHeader(buffer, offset) {
  if (offset + 4 > buffer.length) return null;
  const b0 = buffer[offset];
  const b1 = buffer[offset + 1];
  const b2 = buffer[offset + 2];
  if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return null;

  const version = (b1 >> 3) & 0x03;
  const layer = (b1 >> 1) & 0x03;
  if (version === 1 || layer !== 1) return null; // Layer III only

  const bitrateIndex = (b2 >> 4) & 0x0f;
  const sampleRateIndex = (b2 >> 2) & 0x03;
  const padding = (b2 >> 1) & 0x01;
  if (bitrateIndex === 0 || bitrateIndex === 15 || sampleRateIndex === 3) {
    return null;
  }

  const bitrateKbps =
    version === 3
      ? BITRATES_MPEG1_L3[bitrateIndex]
      : BITRATES_MPEG2_L3[bitrateIndex];
  const sampleRate = SAMPLE_RATES[version][sampleRateIndex];
  const coefficient = version === 3 ? 144 : 72;
  const frameLength =
    Math.floor((coefficient * bitrateKbps * 1000) / sampleRate) + padding;
  const samplesPerFrame = version === 3 ? 1152 : 576;
  if (frameLength < 4 || offset + frameLength > buffer.length) return null;

  return {
    frameLength,
    durationSeconds: samplesPerFrame / sampleRate,
  };
}

function skipId3v2(buffer) {
  if (
    buffer.length > 10 &&
    buffer[0] === 0x49 && // I
    buffer[1] === 0x44 && // D
    buffer[2] === 0x33 // 3
  ) {
    const size =
      ((buffer[6] & 0x7f) << 21) |
      ((buffer[7] & 0x7f) << 14) |
      ((buffer[8] & 0x7f) << 7) |
      (buffer[9] & 0x7f);
    return Math.min(buffer.length, 10 + size);
  }
  return 0;
}

function trimMp3Segment(buffer, startSeconds, endSeconds) {
  const frames = [];
  let offset = skipId3v2(buffer);
  let time = 0;

  while (offset < buffer.length) {
    const frame = parseFrameHeader(buffer, offset);
    if (!frame) {
      offset += 1;
      continue;
    }
    if (time >= startSeconds - 0.03 && time < endSeconds - 0.03) {
      const chunk = buffer.subarray(offset, offset + frame.frameLength);
      // The first frame of the monthly file may carry a Xing/Info/VBRI
      // header describing the whole month; keeping it makes players show
      // the monthly duration for today's segment, so drop that frame.
      const headerTag = chunk.toString("latin1");
      const isInfoFrame =
        frames.length === 0 &&
        (headerTag.includes("Xing") ||
          headerTag.includes("Info") ||
          headerTag.includes("VBRI"));
      if (!isInfoFrame) frames.push(chunk);
    }
    time += frame.durationSeconds;
    offset += frame.frameLength;
    if (time >= endSeconds && frames.length) break;
  }

  const expected = endSeconds - startSeconds;
  const selectedSeconds = frames.reduce(
    (total, frame) => total + (parseFrameHeader(frame, 0)?.durationSeconds || 0),
    0
  );
  if (!frames.length || selectedSeconds < expected * 0.5) {
    throw new Error("Segmento audio ufficiale non ricavabile dalla traccia mensile.");
  }
  return Buffer.concat(frames);
}

async function fetchOfficialAudioSegment(dateKey) {
  const meta = await fetchOfficialAudio(dateKey);
  const response = await fetch(meta.url, {
    headers: {
      "User-Agent":
        "JWDailyScripture/1.4 (+personal reader; respectful caching)",
      Accept: "audio/mpeg",
    },
  });
  if (!response.ok) {
    throw new Error(`Errore scaricando l'audio ufficiale JW.org (${response.status})`);
  }
  const monthly = Buffer.from(await response.arrayBuffer());
  const buffer = trimMp3Segment(monthly, meta.startSeconds, meta.endSeconds);
  return { buffer, date: meta.date, meta };
}

module.exports = { fetchOfficialAudioSegment, trimMp3Segment, parseFrameHeader };
