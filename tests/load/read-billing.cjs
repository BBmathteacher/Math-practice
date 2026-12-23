// The billing table and the recorder live in usage-meter.js, so that the app's device meter and the tests count alike.
const meter = require("../../usage-meter.js");
// Runs in the page after the Firestore SDK: window.__reads.list / .fly (requests without an answer yet).
module.exports = {...meter, HOOK: String(meter.install)};
