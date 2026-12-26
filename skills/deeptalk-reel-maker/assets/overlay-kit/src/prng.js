(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.YourChannelPRNG = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function fmix32(h) {
    h = h | 0;
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return h >>> 0;
  }

  function mulberry32(seed) {
    var a = (Number.isFinite(seed) ? seed : 0) >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hashFloat(n, seed) {
    var s = (Number.isFinite(seed) ? seed : 0) | 0;
    var x = (Number.isFinite(n) ? Math.trunc(n) : 0) | 0;
    var h = Math.imul(x ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(s ^ 0x27d4eb2d, 0x165667b1);
    return fmix32(h) / 4294967296;
  }

  function hash2D(a, b, seed) {
    var s = (Number.isFinite(seed) ? seed : 0) | 0;
    var x = (Number.isFinite(a) ? Math.trunc(a) : 0) | 0;
    var y = (Number.isFinite(b) ? Math.trunc(b) : 0) | 0;
    var h = (s ^ 0x9e3779b9) | 0;
    h = Math.imul(h ^ x, 0x85ebca6b);
    h = Math.imul((h ^ (h >>> 13)) ^ y, 0xc2b2ae35);
    return fmix32(h) / 4294967296;
  }

  function triNoise(rng) {
    return rng() + rng() - 1;
  }

  return {
    mulberry32: mulberry32,
    hashFloat: hashFloat,
    hash2D: hash2D,
    triNoise: triNoise,
  };
});
