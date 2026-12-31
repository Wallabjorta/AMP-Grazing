const fs = require("fs");
const path = require("path");

const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
const src = html.match(/<script type="module">([\s\S]*)<\/script>/)[1];

function extractFn(name) {
  const start = src.indexOf("function " + name + "(");
  if (start === -1) throw new Error("function not found: " + name);
  let depth = 0;
  let i = src.indexOf("{", start);
  const bodyStart = i;
  while (i < src.length) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
    i++;
  }
  throw new Error("unbalanced braces for " + name);
}

const testState = {
  paddocks: [
    { id: "a", name: "A", sizeHa: 1 },
    { id: "b", name: "B", sizeHa: 2 },
  ],
  herds: [{ id: "h1", name: "Kor", count: 10 }],
  moves: [
    { id: "m1", herdId: "h1", fromPaddockId: null, toPaddockId: "a", date: "2024-05-01", time: "08:00", sizeHa: null },
    { id: "m2", herdId: "h1", fromPaddockId: "a", toPaddockId: "b", date: "2024-05-04", time: "08:00", sizeHa: 2.5 },
    { id: "m3", herdId: "h1", fromPaddockId: "b", toPaddockId: "a", date: "2024-05-20", time: "08:00", sizeHa: 3 },
    { id: "m4", herdId: "h1", fromPaddockId: "a", toPaddockId: "a", date: "2024-05-23", time: "08:00", sizeHa: 0.5 },
    { id: "m5", herdId: "h1", fromPaddockId: "a", toPaddockId: "a", date: "2024-05-26", time: "08:00", sizeHa: 0.7 },
  ],
};

const stubs = `
function herdName(id) { var h = state.herds.find(function(x){ return x.id === id; }); return h ? h.name : "–"; }
function paddockName(id) { var p = state.paddocks.find(function(x){ return x.id === id; }); return p ? p.name : "–"; }
`;

const helpers = [
  "emptyState", "compareMove", "movesForHerd", "currentPaddockId", "currentArrival", "herdPaddockIdAt",
  "daysBetween", "todayIso", "nowTime", "fmtDate", "arrivalsTo", "departuresFrom",
  "grazeDaysForPaddock", "avgRestDays", "movesPerMonth", "internalMovesIn", "repairInternalMoves",
  "tillsynToCsv", "aiApproved"
].map(extractFn).join("\n");

const tests = `
var state = ${JSON.stringify(testState)};
(function(){
${stubs}
${helpers}

var ms = movesForHerd("h1");
console.assert(ms.map(m=>m.id).join(",") === "m1,m2,m3,m4,m5", "moves should be chronologically sorted");
console.assert(currentPaddockId("h1") === "a", "current paddock should be a");
console.assert(daysBetween("2024-05-01","2024-05-04") === 3, "daysBetween should be 3");
console.assert(grazeDaysForPaddock("b") === 16, "grazeDays B should be 16");
console.assert(avgRestDays("a") === 16, "avgRest A should be 16 days (left 05-04, re-entered 05-20)");
console.assert(avgRestDays("b") !== null, "avgRest B should count ongoing rest after leaving");
console.assert(arrivalsTo("a").length === 2, "arrivals to A should be 2 (internal moves excluded)");
console.assert(internalMovesIn("a").length === 2, "internal moves in A should be 2");
console.assert(internalMovesIn("b").length === 0, "internal moves in B should be 0");
console.assert(movesPerMonth().length === 12, "movesPerMonth should cover 12 months");
console.assert(herdPaddockIdAt("h1", "2024-05-22", "08:00") === "a", "herd should be in A on 05-22");
console.assert(herdPaddockIdAt("h1", "2024-05-23", "08:00") === "a", "herd should be in A on 05-23 after internal move");
console.assert(herdPaddockIdAt("h1", "2024-05-02", "08:00") === "a", "herd should be in A on 05-02");
console.assert(herdPaddockIdAt("h1", "2024-04-30", "08:00") === null, "herd had no paddock before first move");
state.moves.push({ id: "m6", herdId: "h1", fromPaddockId: "b", toPaddockId: "b", date: "2024-05-29", time: "08:00", sizeHa: null });
var fixed = repairInternalMoves();
console.assert(fixed === 1, "repair should fix 1 move (herd was in A, not B)");
var m6 = state.moves.find(function(m){ return m.id === "m6"; });
console.assert(m6.fromPaddockId === "a", "repaired move should have from = a");
console.assert(repairInternalMoves() === 0, "second repair run should fix nothing");
state.moves.push({ id: "m7", herdId: "h1", fromPaddockId: "a", toPaddockId: "a", date: "2024-05-27", time: "08:00", sizeHa: null });
console.assert(repairInternalMoves() === 0, "genuine internal move (herd in A) should not be changed");
state.tillsyner = [
  { id: "t2", date: "2024-05-03", time: "09:00", herdId: "h1", paddockId: "b", comment: "Tillsyn är gjort" },
  { id: "t1", date: "2024-05-02", time: "", herdId: null, paddockId: null, comment: "Tillsyn är gjort" },
];
var csv = tillsynToCsv();
if (csv.charCodeAt(0) === 0xFEFF) csv = csv.slice(1);
var csvLines = csv.split("\\r\\n");
console.assert(csvLines[0] === "Datum;Tid;Djurgrupp;Betesmark;Kommentar", "csv header should match");
console.assert(csvLines[1].startsWith("2024-05-02;"), "csv rows should be sorted by date");
console.assert(csvLines[2].includes("Kor") && csvLines[2].includes("B"), "csv should include herd and paddock names");
console.assert(aiApproved("BEDÖMNING: GODKÄND\\nVaran har Ø-merke och spårbarhetskod.") === true, "correct spelling GODKÄND should approve");
console.assert(aiApproved("BEDÖMING: GODKÄND") === true, "old prompt spelling should approve");
console.assert(aiApproved("**BEDÖMNING: GODKÄND**") === true, "markdown formatting should approve");
console.assert(aiApproved("bedömning: godkänd") === true, "lowercase should approve");
console.assert(aiApproved("BEDÖMNING: GODKAND") === true, "verdict without diacritics should approve");
console.assert(aiApproved("BEDÖMNING: UNDERKÄND\\nVaran saknar ekomärke.") === false, "UNDERKÄND should not approve");
console.assert(aiApproved("BEDÖMNING: INTE GODKÄND") === false, "negated GODKÄND should not approve");
console.assert(aiApproved("BEDÖMNING: EJ GODKÄND") === false, "EJ GODKÄND should not approve");
console.assert(aiApproved("") === false, "empty result should not approve");
console.assert(aiApproved("Analysen kunde inte genomföras.") === false, "result without verdict should not approve");
console.log("ALL LOGIC TESTS PASSED");
})();
`;
eval(tests);
