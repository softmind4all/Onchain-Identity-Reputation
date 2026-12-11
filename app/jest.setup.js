// jsdom does not expose TextEncoder/TextDecoder, but Node does. The SDK's
// commitment helper (and Web Crypto in Node) relies on them.
const { TextDecoder, TextEncoder } = require("node:util");
const { webcrypto } = require("node:crypto");

if (typeof global.TextEncoder === "undefined") {
  global.TextEncoder = TextEncoder;
}
if (typeof global.TextDecoder === "undefined") {
  global.TextDecoder = TextDecoder;
}
// jsdom's global exists but has no Web Crypto `subtle`; use Node's
// implementation, which the SDK commitment helper expects in Node 20+.
if (!global.crypto?.subtle) {
  // jsdom exposes `crypto` as a read-only accessor, so a plain assignment is
  // ignored; redefine the property instead.
  Object.defineProperty(global, "crypto", {
    value: webcrypto,
    configurable: true,
    writable: true,
  });
}
