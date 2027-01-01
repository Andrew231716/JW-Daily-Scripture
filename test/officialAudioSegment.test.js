const test = require("node:test");
const assert = require("node:assert/strict");
const { trimMp3Segment, parseFrameHeader } = require("../lib/officialAudioSegment");

function syntheticMp3(frameCount) {
  // MPEG-1 Layer III, 128 kbps, 44.1 kHz: 417-byte frames, ~26.12 ms each.
  const frame = Buffer.alloc(417);
  frame[0] = 0xff;
  frame[1] = 0xfb;
  frame[2] = 0x90;
  frame[3] = 0x00;
  return Buffer.concat(Array.from({ length: frameCount }, () => frame));
}

test("parses an MP3 frame header", () => {
  const frame = parseFrameHeader(syntheticMp3(1), 0);
  assert.equal(frame.frameLength, 417);
  assert.ok(Math.abs(frame.durationSeconds - 1152 / 44100) < 1e-9);
});

test("trims exactly the requested seconds", () => {
  const monthly = syntheticMp3(400); // about 10.45 seconds
  const segment = trimMp3Segment(monthly, 2, 5);
  const frames = segment.length / 417;
  assert.ok(frames >= 113 && frames <= 117, `frames=${frames}`);
});

test("fails clearly when no segment can be extracted", () => {
  assert.throws(
    () => trimMp3Segment(Buffer.from("not mp3"), 0, 60),
    /non ricavabile/
  );
});

test("drops the Xing header frame that describes the whole month", () => {
  const monthly = Buffer.from(syntheticMp3(400));
  monthly.write("Xing", 36, "latin1");
  const segment = trimMp3Segment(monthly, 0, 5);
  assert.ok(!segment.toString("latin1").includes("Xing"));
});
