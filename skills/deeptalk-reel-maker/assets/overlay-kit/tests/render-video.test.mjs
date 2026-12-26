import test from "node:test";
import assert from "node:assert/strict";

import {
  buildRenderCmd,
  buildSeek2mp4RenderCmd,
  buildContactSheetCmd,
  verifyVideoBudget,
} from "../scripts/render_video.mjs";

test("render cmd includes crf and bitrate caps", () => {
  const cmd = buildRenderCmd("/tmp/dist/script1", "/tmp/out.mp4");
  assert.equal(cmd[cmd.indexOf("--crf") + 1], "22");
  assert.equal(cmd[cmd.indexOf("--max-bitrate") + 1], "6M");
  assert.equal(cmd[cmd.indexOf("--buffer-size") + 1], "12M");
  assert.equal(cmd[cmd.indexOf("--keyframe-interval") + 1], "2");
  assert.ok(cmd.includes("--strict"));
  assert.ok(!cmd.includes("--quality"));
  assert.ok(!cmd.includes("looks"));
});

test("verify video budget rejects 163MB regression", () => {
  const probe163mb = {
    format: {
      size: "171178580",
      duration: "21.500000",
      bit_rate: "63694355",
    },
    streams: [
      {
        codec_type: "video",
        width: 1080,
        height: 1920,
        pix_fmt: "yuv420p",
        r_frame_rate: "30/1",
      },
    ],
  };
  assert.throws(
    () => verifyVideoBudget(probe163mb, 21.5, 15.0),
    (err) => err.message.includes("15.0 MB") && err.message.includes("Mbps")
  );
});

test("verify video budget accepts upload-ready mp4", () => {
  const probeOk = {
    format: {
      size: "8500000",
      duration: "21.500000",
      bit_rate: "3162790",
    },
    streams: [
      {
        codec_type: "video",
        width: 1080,
        height: 1920,
        pix_fmt: "yuv420p",
        r_frame_rate: "30/1",
      },
    ],
  };
  const summary = verifyVideoBudget(probeOk, 21.5, 15.0);
  assert.equal(summary.ok, true);
  assert.ok(summary.size_mb < 15.0);
  assert.equal(summary.width, 1080);
  assert.equal(summary.height, 1920);
  assert.equal(summary.pix_fmt, "yuv420p");
});

test("contact sheet cmd builds tile filter", () => {
  const cmd = buildContactSheetCmd("/tmp/out.mp4", "/tmp/sheet.jpg", 21.5, { cols: 4, rows: 2 });
  assert.equal(cmd[0], "ffmpeg");
  const vfVal = cmd[cmd.indexOf("-vf") + 1];
  assert.ok(vfVal.includes("fps="));
  assert.ok(vfVal.includes("tile=4x2"));
});

test("seek2mp4 render cmd includes dimensions, duration, and audio", () => {
  const cmd = buildSeek2mp4RenderCmd("/tmp/dist/script1", "/tmp/out.mp4", {
    width: 1080,
    height: 1920,
    duration: 23.4,
    fps: 30,
    crf: 22,
    audioPath: "/tmp/dist/script1/assets/audio/mix.m4a",
  });
  assert.deepEqual(cmd.slice(0, 3), ["seek2mp4", "render", "/tmp/dist/script1/index.html"]);
  assert.equal(cmd[cmd.indexOf("--width") + 1], "1080");
  assert.equal(cmd[cmd.indexOf("--height") + 1], "1920");
  assert.equal(cmd[cmd.indexOf("--duration") + 1], "23.4");
  assert.equal(cmd[cmd.indexOf("--fps") + 1], "30");
  assert.equal(cmd[cmd.indexOf("--crf") + 1], "22");
  assert.equal(cmd[cmd.indexOf("--seek") + 1], "custom");
  assert.equal(cmd[cmd.indexOf("--audio") + 1], "/tmp/dist/script1/assets/audio/mix.m4a");
});
