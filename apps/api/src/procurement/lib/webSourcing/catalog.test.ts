import { titleMatches } from "./catalog.js";

// [request, title, expected]
const cases: [string, string, boolean][] = [
  // --- should MATCH (real motors) ---
  ["motors for drones", "Emax MT2213 935KV Brushless DC Motor for Drone Black Cap (CW Motor Rotation) With Propeller1045 Combo", true],
  ["motors for drones", "Emax MT2213 935KV Brushless DC Motor for Drone – Red Cap (CCW) With 1045 Propeller Combo", true],
  ["motors for drones", "KDE6213XF-108 Brushless Motor for Heavy-Lift Electric Multi-Rotor (UAS) Series", true],
  ["motors for drones", "KDE13218XF-105 Brushless Motor for Heavy-Lift Electric Multi-Rotor (UAS) Series", true],
  ["motors for drones", "3115 KV 400 (12S) / KV 900 (6S) BLDC Drone Motor", true],
  ["motors for drones", "2408 KV 2300 BLDC Drone Motor", true],
  ["motor for drones", "2206 KV 1600 BLDC Drone Motor", true], // singular request

  // --- should NOT match (the wrong results you saw) ---
  ["motors for drones", "3-Channel Video Switcher Module For FPV Drones", false],
  ["motors for drones", "SKYRC PC520 520W 20A 6S Charger for Drones", false],
  ["motors for drones", "SKYRC PC1080 Dual Channel Charger for Drones", false],
  ["motors for drones", "SKYRC PC1500 25A 12S/14S Charger for Drones", false],
  ["motors for drones", "2-4S 30A Electronic Speed Controller", false],
  ["motors for drones", "3011 X8+ Foldable Propeller", false],

  // --- model numbers must match exactly ---
  ["2306 motor", "Emax 2306 Brushless Motor", true],
  ["2306 motor", "Emax 2207 Brushless Motor", false],
  ["QPT 1404 4500KV", "QPT 1404 4500KV Motor", true],
  ["QPT 1404 4500KV", "QPT 1404 3000KV Motor", false],

  // --- other products still work ---
  ["charger for drones", "SKYRC PC520 520W 20A 6S Charger for Drones", true],
  ["charger for drones", "Emax MT2213 935KV Brushless DC Motor for Drone", false],

  // --- negative test: a whole sentence typed as the item (expected to find nothing) ---
  ["I need motors for drones search for the suppliers mostly from india", "Emax MT2213 935KV Brushless DC Motor for Drone", false],
];

let failed = 0;
for (const [req, title, expected] of cases) {
  const got = titleMatches(req, title);
  const ok = got === expected;
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  expected=${expected} got=${got}  | "${req}" vs "${title.slice(0, 60)}"`);
}
console.log(`\n${cases.length - failed}/${cases.length} passed`);
process.exit(failed ? 1 : 0);