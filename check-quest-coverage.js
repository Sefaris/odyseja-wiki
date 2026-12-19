/**
 * node check-quest-coverage.js [katalog Scripts/Content] [--check]
 * Wymaga polskich źródeł. Nie uruchamia kompilatora gry.
 */
const fs = require("node:fs");
const path = require("node:path");

const args = process.argv.slice(2);
const content = path.resolve(args.find(arg => arg !== "--check") ||
  path.join(__dirname, "../Odyseja/mod_source/Scripts/Content"));
const docs = path.join(__dirname, "docs/sekcje/zadania");
const output = path.join(__dirname, "quest-coverage-report.html");
const read = file => fs.readFileSync(file, "utf8");
const normalize = title => title.toLowerCase().replace(/[^\p{L}\d]+/gu, "");

// Wyjątki dotyczą konkretnych identyfikatorów w 2.7.5.2 PL.
// Nowy LOG_MISSION trafi domyślnie do porównania, nawet poza LOG_Constants_Mattes.
const exclusions = new Map();
function exclude(reason, names) {
  for (const name of names.split(/\s+/)) exclusions.set("topic_" + name.toLowerCase(), reason);
}
exclude("Prolog korsarzy „Das Korsarennest”", [
  "FluchtMendozasInsel ProblemHarry Klabautermann MendozaSchatzkarte VersteckteBeute",
  "VertrauenMendoza Rumtrinken StarkerRaucher Strandwache Alligatorplage FleischFuerCrew",
  "JeromeTabakundRum SnipeSchutzgeld Piratenduell SextantUntotengrotte Honigbienen",
  "NatsRing HuckHunger Bewaffnung WrackKorsareninsel GoldgierTurner AlkoholFuerGonzales",
  "HawkinsSchildkroetenfleisch MendozasGold",
].join(" "));
exclude("Araxos · wyłączony rejs na wyspę gildii", "Segeltuch AhabsRache");
exclude("Tarsos · brak zdarzenia PIRATEN_ERTRUNKEN w światach kampanii", "PiratenVorTharos");
exclude("Pozostałość po Gothic II lub Nocy Kruka", [
  "Ship FireContest Addon_Ornament Addon_RingOfWater Addon_KDW Addon_WhoStolePeople",
  "Addon_RavenKDW Urshak HallenVonIrdorath BackToShip MyCrew",
].join(" "));

const aliases = new Map([
  ["Poszukiwanie Xardasa w Varancie — kontynuacja", "topic_schwarzerturm"],
  ["Zło w Świątyni Śniącego", "topic_schlaefertempel"],
  ["Atak orków na Gońców Leśnych", "topic_orkswaldlaeuferdorf"], // w grze „Leśnnych”
]);

// Zachowaj numery wierszy i ciągi znaków zawierające np. „//”.
function uncomment(text) {
  return text.replace(/"[^"\n]*"|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g,
    part => part.startsWith('"') ? part : part.replace(/[^\n]/g, " "));
}

function sources() {
  const files = new Map();
  for (const file of fs.readdirSync(content, { recursive: true })) {
    if (!/\.(d|src)$/i.test(file)) continue;
    const relative = file.split(path.sep).join("/");
    const dir = path.posix.dirname(relative).toLowerCase();
    if (!files.has(dir)) files.set(dir, []);
    files.get(dir).push(relative);
  }

  const loaded = new Set();
  function include(pattern) {
    const dir = path.posix.dirname(pattern).toLowerCase();
    const name = path.posix.basename(pattern).toLowerCase();
    const matches = (files.get(dir) || []).filter(file =>
      path.matchesGlob(path.posix.basename(file).toLowerCase(), name));
    if (!matches.length) throw Error("Nie znaleziono źródła " + pattern);
    for (const file of matches) {
      if (loaded.has(file)) continue;
      loaded.add(file);
      if (!/\.src$/i.test(file)) continue;
      for (const line of uncomment(read(path.join(content, file))).split("\n")) {
        if (line.trim()) include(path.posix.join(dir, line.trim().replaceAll("\\", "/")));
      }
    }
  }
  include("Gothic.src");
  return [...loaded].filter(file => /\.d$/i.test(file)).sort();
}

function missions() {
  const definitions = new Map();
  const calls = new Map();
  for (const file of sources()) {
    const code = uncomment(read(path.join(content, file)));
    const ref = match => file + ":" + code.slice(0, match.index).split("\n").length;
    for (const match of code.matchAll(/\bconst\s+string\s+(\w+)\s*=\s*"([^"\n]*)"/gi)) {
      const [, id, title] = match;
      definitions.set(id.toLowerCase(), { id, title, source: ref(match) });
    }
    for (const match of code.matchAll(/"[^"\n]*"|\bLog_CreateTopic\s*\(\s*([^,]+?)\s*,\s*LOG_MISSION\s*\)/gi)) {
      if (!match[1]) continue;
      const key = match[1].toLowerCase();
      if (!calls.has(key)) calls.set(key, []);
      calls.get(key).push(ref(match));
    }
  }
  const quests = new Map();
  for (const [key, refs] of calls) {
    const def = definitions.get(key);
    if (!def) throw Error("Nieznany temat " + key + " w " + refs[0]);
    quests.set(key, { ...def, refs, reason: exclusions.get(key), sections: [] });
  }
  if (!quests.size) throw Error("Nie znaleziono zadań w " + content);
  return quests;
}

function headings() {
  const sections = [];
  for (const file of fs.readdirSync(docs).filter(f => /^rozdzial_.*\.mdx?$/.test(f)).sort()) {
    const lines = read(path.join(docs, file)).split(/\r?\n/);
    const ids = new Set();
    for (const [i, line] of lines.entries()) {
      if (!/^####\s/.test(line)) continue;
      const source = file + ":" + (i + 1);
      const match = line.match(/^####\s+(.+?)\s+\{#([^}]+)\}\s*$/);
      if (!match || ids.has(match[2])) throw Error("Sprawdź kotwicę w " + source);
      ids.add(match[2]);
      let end = i + 1;
      while (end < lines.length && !/^#{1,4}\s/.test(lines[end])) end++;
      const body = lines.slice(i + 1, end).join("\n").replace(/<!--[\s\S]*?-->|<[^>]+>/g, "").trim();
      sections.push({ title: match[1], source, anchor: match[2], empty: !body });
    }
  }
  return sections;
}

const quests = missions();
const campaign = [...quests.values()].filter(q => !q.reason);
const other = [...quests.values()].filter(q => q.reason);
const names = new Map();
for (const quest of campaign) {
  const name = normalize(quest.title);
  if (names.has(name)) throw Error("Niejednoznaczny tytuł " + quest.title);
  names.set(name, quest);
}
const sections = headings();
const unmatched = [];
for (const section of sections) {
  const quest = aliases.has(section.title)
    ? quests.get(aliases.get(section.title))
    : names.get(normalize(section.title));
  if (!quest || quest.reason || section.empty) unmatched.push(section);
  else quest.sections.push(section);
}
const missing = campaign.filter(q => !q.sections.length);
const multiple = campaign.filter(q => q.sections.length > 1);
const result = [
  "Zadania kampanii z opisem / wszystkie zadania kampanii",
  (campaign.length - missing.length) + " / " + campaign.length,
  "Sekcje z odpowiednikiem w grze / wszystkie sekcje zadań",
  (sections.length - unmatched.length) + " / " + sections.length,
  "Zadania opisane w kilku sekcjach", multiple.length,
  "Pozostałe tematy LOG_MISSION", other.length,
];

function escape(text) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function report() {
  const located = (title, source) => escape(title) + "<small>" + escape(source) + "</small>";
  const sectionCell = s => located(s.title, s.source + " #" + s.anchor);
  function row(quest) {
    const state = quest.reason ? "other" : !quest.sections.length ? "missing" :
      quest.sections.length > 1 ? "multiple" : "ok";
    return '<tr data-state="' + state + '"><td>' + located(quest.title, quest.id) +
      "</td><td>" + (quest.reason || quest.sections.map(sectionCell).join("") || "Brak opisu") +
      "</td><td>" + escape(quest.source) + "<small>" + quest.refs.map(escape).join("<br>") +
      "</small></td></tr>";
  }
  const rows = unmatched.map(s => '<tr data-state="unmatched"><td>Brak dopasowania</td><td>' +
    sectionCell(s) + "</td><td>" + (s.empty ? "Pusta sekcja" : "Sprawdź tytuł") + "</td></tr>");
  const compare = (a, b) => a.title.localeCompare(b.title, "pl");
  rows.push(...campaign.sort(compare).map(row), ...other.sort(compare).map(row));
  return `<!doctype html>
<html lang="pl">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Odyseja 2.7.5.2 PL · Zgodność zadań z solucją</title>
<style>
body{font:16px/1.45 system-ui;color:#222f38;max-width:1250px;margin:2em auto;padding:0 1em}
h1{font-size:1.55em}dt{float:left;clear:left}dd{font-weight:bold;text-align:right}dl{max-width:40em}
nav{display:flex;gap:.6em;flex-wrap:wrap;align-items:center;padding:1em 0;position:sticky;top:0;background:white}
input,select{font:inherit;padding:.35em;max-width:100%}input{flex:auto;min-width:12em}
table{width:100%;border-collapse:collapse;table-layout:fixed;text-align:left;overflow-wrap:anywhere}
th,td{padding:.65em;border-bottom:1px solid #ccd6dc;vertical-align:top}
th{background:#1b4853;color:white}small{display:block;color:#495f6a;margin:.2em 0}
[data-state=other]{background:#f1f3f5}[data-state=multiple]{background:#e2f5ef}
[data-state=unmatched],[data-state=missing]{background:#ffe5dd}
@media(max-width:680px){dt{float:none}dd{text-align:left;margin:0}table{font-size:13px}}
</style>
<h1>Odyseja 2.7.5.2 PL · Zgodność zadań z solucją</h1>
<dl>` + result.map((x, i) => i % 2 ? "<dd>" + x + "</dd>" : "<dt>" + x + "</dt>").join("") + `</dl>
<p>Porównanie tematów tworzonych przez Log_CreateTopic z typem LOG_MISSION w plikach z Gothic.src
z niepustymi sekcjami #### siedmiu rozdziałów. Kontynuacje są zgrupowane przy tym samym zadaniu.
Pomijamy odstępy, wielkość liter i interpunkcję. Trzy osobno przypisane tytuły obejmują
kontynuację poszukiwań Xardasa, „Zło w Świątyni Śniącego” i poprawioną pisownię „Leśnych”.
Wynik dotyczy obecności opisów. Dostępność wszystkich ścieżek w grze wymaga osobnego sprawdzenia.</p>
<p>Numery wierszy dotyczą plików w docs/sekcje/zadania oraz Scripts/Content.
W ostatniej kolumnie podano definicję tytułu i miejsca utworzenia tematu.</p>
<nav>
<input type="search" id="query" aria-label="Szukaj" placeholder="Wpisz tytuł, TOPIC lub nazwę pliku…">
<select id="filter" aria-label="Rodzaj wpisu">
<option value="">Wszystkie wpisy</option><option value="campaign">Kampania</option>
<option value="missing">Brakuje w solucji</option><option value="unmatched">Bez dopasowania lub puste</option>
<option value="multiple">Kilka sekcji</option><option value="other">Poza zakresem kampanii</option>
</select>
<output></output>
</nav>
<table><thead><tr><th>Temat dziennika</th><th>Solucja lub powód wyłączenia</th><th>Skrypty</th></tr></thead>
<tbody>
` + rows.join("\n") + `
</tbody></table>
<script>
const input = document.querySelector("#query");
const select = document.querySelector("#filter");
const rows = [...document.querySelectorAll("tbody tr")];
function update() {
  let count = 0;
  for (const row of rows) {
    const state = row.dataset.state;
    const match = select.value === "campaign" ? ["ok","multiple","missing"].includes(state)
      : !select.value || select.value === state;
    row.hidden = !match || !row.textContent.toLowerCase().includes(input.value.trim().toLowerCase());
    if (!row.hidden) count++;
  }
  document.querySelector("output").textContent = count + " / " + rows.length;
}
input.addEventListener("input", update);
select.addEventListener("change", update);
update();
</script>
</html>
`;
}

for (let i = 0; i < result.length; i += 2) console.log(result[i], result[i + 1]);
for (const q of missing) console.error("Brak w solucji", q.title, q.id);
for (const s of unmatched) console.error(s.empty ? "Pusta sekcja" : "Brak w kampanii", s.title, s.source);
if (missing.length || unmatched.length) process.exitCode = 1;
if (!args.includes("--check")) fs.writeFileSync(output, report());
