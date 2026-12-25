# Crime Fighter Remake – Projekt-Handoff (v2)

## 1. Projekt-Vision
Modernes Remake des deutschen DOS-Klassikers **Crime Fighter (1993, Dr. Peter Steffen)** im **modernen Pixel-Noir-Stil** (knackige 2D-Pixel-Art kombiniert mit dynamischem Licht, Regen, Bloom und sauberer 16:9-UI).

* **Ausrichtung:** Primär als **Roguelite** (kompakte Runs, klare Eskalation, hohe Wiederspielbarkeit, Builds/Perks, Meta-Progression).
* **Kern-Identität (Unverhandelbar):** Die **eigenständigen Echtzeit-Arcade-Minispiele** sind das Herzstück des Spiels. Der plötzliche Wechsel von kalter Routenplanung in schwitzige Echtzeit-Action bleibt vollständig erhalten und wird nicht entschlackt, sondern über mehrere Versionen (v0.1 bis v1.0) schrittweise ausgebaut.
* **Zukunftssicher:** Die technische Basis deckt ~90 % ab, sodass ein klassischer **Classic+ / Karriere-Modus** (längere Partie, optional Hot-Seat) später auf derselben Engine ergänzt werden kann.
* **Tonalität:** Trockener, leicht schräger 90er-Unterwelt-Humor – ohne problematische 90er-Altlasten (z. B. wird der alte Spielplatz/Kindesentführung durch humorvolle Noir-Coups ersetzt).

---

## 2. Tech-Stack, Architektur & Asset-Pipeline

### Kern-Stack (Web / TypeScript)
* **Renderer / Engine:** **PixiJS v8** (extrem schnell, WebGL/WebGPU, knackscharfes Pixel-Art-Scaling, offizielle `pixijs-skills` für AI-Agenten) **+ React & Tailwind CSS** für alle Menüs, Inventare, Zeitung, Schwarzes Brett und HUD.
  * *Alternative:* **Phaser 4** (falls Tilemaps, Lichtkegel/`Cone Lights` und Filter out-of-the-box gewünscht sind) oder **Godot 4 + Godot AI (MCP)** (falls ein visueller Editor bevorzugt wird).
* **Sprache:** TypeScript (optimal für schnelles Prototyping und AI-Coding-Agenten; Rust/Bevy wurde wegen hoher Reibung bei UI und Prototyping bewusst verworfen).
* **Desktop-Option:** Später bei Bedarf über Tauri/Electron als `.exe` paketierbar.

### Architektur-Prinzipien (von Tag 1)
* **Headless-Engine + Seeded RNG:** Die gesamte Spiellogik (Karte, Pathfinding, Polizei-KI, Heat, Ökonomie, `OpportunityManager`) lebt strikt getrennt von PixiJS und React in reinem TypeScript und nutzt einen deterministischen Zufalls-Seed.
  * *Vorteile:* KI-Agenten können die Logik per Unit-Test prüfen, Balancing lässt sich über 1.000 simulierte Runs headless testen, und Savegames sind schlicht ein JSON-Snapshot.
* **Minispiel-Plugin-Vertrag:** Jedes Echtzeit-Minispiel liegt gekapselt in einem eigenen Modul (z. B. `/minigames/police-chase`, `/minigames/safe-crack`) mit eigenem PixiJS-Stage-Container und eigener Steuerung. Es kommuniziert nur über feste Schnittstellen mit dem Hauptspiel, sodass pro Patch neue Minispiele ohne Umbau an Karte oder UI angedockt werden können:
  * *Eingang (`MinigameContext`):* Crew-Stats, relevante Items/Perks, aktuelles Heat-Level, RNG-Seed.
  * *Ausgang (`MinigameResult`):*
    ```ts
    export interface MinigameResult {
      outcome: 'success' | 'partial' | 'escaped' | 'busted';
      lootCash: number;
      isMarkedCash: boolean;
      heatDelta: number;
      injuries?: { memberId: string; severity: number }[];
      triggeredFlags?: string[]; // z. B. "police_chief_dog" oder "ultras_angered"
    }
    ```

### Asset-, VFX- & Audio-Pipeline + Stil-Kohärenz
* **Schutz gegen „Mixels“ (Verbindliche Stil-Regeln):**
  * Feste interne Canvas-Auflösung (z. B. `480 × 270`, ganzzahlig skalierbar auf 1080p/1440p).
  * Verbindliche Noir-Farbpalette (24–32 Farben), die von allen Pixel-Assets, Generatoren und Shadern eingehalten wird.
* **Pixelorama:** 2D-Pixel-Art-Editor für Stadtkarten-Tilesets, Gebäude, Icons, Porträts und Fahrzeuge.
* **Yohaku:** Lokaler Agent-Skill (Node 18+) für stimmungsvolle, prozedurale Pixel-Art-Location-Backdrops inkl. 12-Sekunden-Loop und dynamischer Tageszeit-/Lichtstimmung (z. B. Regen-Gasse, Bank bei Nacht, Unterschlupf).
* **PixelFX (`patch-gg/pixelfx`):** Prozedurale Pixel-Art-VFX mit 2-Buffer-Rendering (`color` + `light`) für Blaulicht, Mündungsfeuer, Funken, Safe-Effekte und Beute-Feedback (läuft nativ auf PixiJS/Canvas).
* **ACE-Step 1.5:** Lokale Open-Source-Musik-KI für eigenen 90er-Noir-/Synthwave-Soundtrack.
* **Bewusst weggelassen:** 3D-Repos (Terrain3D, GodotOceanWaves, TRELLIS, Material Maker, Jolt Physics) und Three.js.

---

## 3. DNA des Originals & Roguelite-Systeme

Das Original kombinierte **4 Spielebenen**, die vollständig erhalten und modernisiert werden:
1. **Strategie- & Kartenebene (Rundenbasiert):** Bewegung auf der Stadtkarte mit Schrittbudget.
2. **RPG- & Gang-Management:** Crew-Mitglieder mit Stats (**Stärke, Intelligenz, Brutalität**) und individueller Bewaffnung.
3. **Taktik-Kampf:** Gefechte gegen Wachen oder rivalisierende Gangs (Reichweite, Präzision, Wirkung).
4. **Eigenständige Echtzeit-Arcade-Minispiele:** Polizeiflucht (Labyrinth), Tresorknacken (8-Sekunden-Zeitdruck), Postzug-Überfall (Container aufs Gleis + Kampf) sowie die neuen Coup-Minispiele (Hundepark, Stadion, Golfplatz).

### Neue Roguelite-Systeme für hohe Wiederspielbarkeit
* **3-Akt-Heist-Struktur (Wählbares Finale statt reinem Geld-Grind):** Zu Beginn eines Runs wählt man das große Tag-14-Finale (z. B. *Zentralbank-Tresor*, *Gepanzerter Nachtzug* oder *Yacht des Polizeichefs*). Die Tage 1–13 dienen dazu, neben Geld und Crew gezielt 2–3 **Vorbereitungs-Bausteine** (Baupläne, Dienstpläne, Fluchtwagen) für dieses Finale zu beschaffen. An Tag 14 startet das Finale – egal wie gut man vorbereitet ist.
* **Die Morgenzeitung als aktives Telegraphing:** Liefert nicht nur humorvolle Rückblenden auf begangene Coups, sondern kündigt Ereignisse für den nächsten Tag an (z. B. *„Großrazzia rund um die Bank“*, *„Rivalen-Gang blockiert den Bahnhof“*) und zwingt zu spontaner Routen-Umplanung.
* **Crew-Marotten (1 Perk + 1 Macke):** Jedes Gang-Mitglied bringt neben den drei Basis-Stats eine prägende Kombination mit – z. B. *„Bleifuß“* (Auto kostet −1 Schritt, aber +2 Heat pro Kreuzung), *„Kettenraucher“* (+20 % Tresor-Zeit, aber im Stealth nach 5 Zügen automatisch entdeckt) oder *„Hundeflüsterer“* (der entführte VIP-Pudel bleibt im Unterschlupf still).
* **Schwarzes Geld vs. Sauberes Geld:** Beute aus großen Coups ist zunächst **markiert**. Direktes Ausgeben treibt den Heat sofort in die Höhe. Zum Reinwaschen braucht man den Fälscher „Duds-Dave“ (Abschlag) oder das Casino (riskant). Das macht Unterwelt-Orte mechanisch unverzichtbar.
* **Gescheiterte Runs als Rivalen-Gangs (ab v1.0 / Classic+):** Eigene gescheiterte oder siegreiche Charaktere aus früheren Runs tauchen später als KI-Rivalen in der Stadt auf und schnappen Coups am Schwarzen Brett weg.

### Gebäude & Systeme (zu erhalten & zu modernisieren)
* **Coup-Ziele:** Bank (Überfall, Tresor, Direktor), Bahnhof (Taschendiebstahl, Postzug), Supermarkt (Schutzgeld), Hotel, Flughafen (Schmuggel).
* **Crew & Ausrüstung:** Waffenladen & Trainingslager, Gangster-Kneipe/Pub (Crew + Aufträge), Autohändler (Fahrzeuge für Reichweite).
* **Unterwelt & Geld:** Fälscher „Duds-Dave“ (Falschgeld, falscher Pass, Geldwäsche), Kredithai (Kredit & Übernahme), Casino.
* **Logistik & Justiz:** U-Bahn (Schnellreise), Polizeirevier, Anwalt bei höherem Rang.

---

## 4. Kern-Mechanik: Bewegung & Polizei-Interrupts

Gewählter Ansatz: **Hybrid aus Klick-Routing + kompaktem Taktik-Grid mit Interrupts**.

* **Kompakte Stadtkarte:** Dichtes Raster (`18 × 14` Felder) mit zwei Straßentypen:
  * **Hauptstraßen:** Schnell (v. a. mit Auto), aber hohe Polizeidichte.
  * **Gassen / Hinterhöfe:** Langsamer bzw. nur zu Fuß, dafür keine Streifenwagen.
* **Klick-Routing mit Vorschau:** Ziel anklicken → automatische Wegberechnung mit Anzeige der **Schrittkosten** und farblich markierten Gefahrenzonen (Sichtkegel von Streifen).
* **Gleichzeitige Bewegung & Interrupt:** Figur zieht Feld für Feld automatisch; pro Schritt rücken Polizeistreifen 1 Feld weiter. Bei Sichtkontakt oder Abfangen an einer Kreuzung **bricht die Bewegung sofort ab** → klassische Polizeikontrolle (*Pass zeigen, Bestechen, Flucht-Labyrinth oder Kampf*).
* **Kalkulierbare Spannung (skaliert mit Heat):**
  * Zivilstreifen (`?`-Marker auf Hauptstraßen bei höherem Heat, enttarnen sich erst 1–2 Felder vorher).
  * Nach einem Coup ziehen Streifen aktiv Richtung Tatort (Rückweg zum Unterschlupf wird riskant).
* **Item- & Perk-Synergien (ausbalanciert):**
  * *Polizeifunk-Scanner:* Deckt Zivilstreifen auf.
  * *Falscher Pass:* Hat **Haltbarkeit** (z. B. 2 Kontrollen, danach verbrannt) und/oder eine mit dem Heat sinkende Erfolgschance (ab Heat 60 kennen die Streifen dein Gesicht → nur noch Bestechung, Tarnung oder Flucht).
  * *Sportwagen:* Halbe Schrittkosten auf Hauptstraßen, aber keine Gassen.

---

## 5. Humorvolle Coups & „Schwarzes Brett“-System

Ersatz für alte 90er-Altlasten durch drei humorvolle, datengetriebene Coups:

1. **Der VIP-Preis-Hund (Edel-Hundepark):** Show-Pudel entführen (Park-Labyrinth mit Leckerlis). *Humor-Mechanik:* Bellt im Unterschlupf und erhöht Heat, wenn man kein teures Bio-Steak kauft. 10 % Twist: Gehört dem Polizeichef (doppeltes Lösegeld, massiver Heat).
2. **Das Kult-Maskottchen / Der „Heilige“ Wanderpokal (Stadion-Park):** Vor dem Derby stehlen (Flucht-Labyrinth, „Einfrieren & Winken“-Mechanik gegen Taschenlampen). *Verwertung:* Heimliches Lösegeld vom Verein oder Verkauf im Pub an Erzrivalen (viel Status, wütende Ultras im Viertel).
3. **Das peinliche Geheimnis des Stadtrats (Nobel-Golfplatz):** Toupet / 90er-Eurodance-Tapes / Bau-Notizbuch schnappen (Golfcart- & Rasensprenger-Verfolgung). *Humor-Mechanik:* Opfer kann nicht zur Polizei (niedriger Heat). *Verwertung:* Schweigegeld, Leak an die Presse (senkt gesamten Heat) oder dauerhafter Erpressungs-Perk (halbe Anwaltskosten).

### Technisches Design: Opportunity-Manager (Rotation & freie Wahl)
Alle Coups laufen über eine einheitliche JSON-Datenstruktur und das **Schwarze Brett** in der Gangster-Kneipe:
* **Standard / Roguelite (Dynamische Rotation):** Alle 2–3 Tage rotieren 2 aktive Tipps mit Ablaufdatum; gezielte Wunsch-Tipps gegen Geld/Status beim Barkeeper anforderbar.
* **Modus-Toggle:** „Dynamische Stadt“ (Rotation) vs. „Freie Karte“ (alle Coups jederzeit offen).

```json
{
  "id": "vip_dog",
  "title": "Der VIP-Pudel",
  "location": "dog_park",
  "minigameId": "dog_park_labyrinth",
  "durationDays": 3,
  "upkeepEffect": "barking_heat_risk",
  "outcomes": [
    { "type": "ransom", "cash": 4500, "isMarkedCash": true, "heat": 15 },
    { "type": "pub_fence", "cash": 2800, "isMarkedCash": false, "status": 25 }
  ],
  "twist": { "id": "police_chief_dog", "chance": 0.10 }
}
```

---

## 6. Gestaffelte Versions-Roadmap

Um die Entwicklung sauber zu halten und dennoch alle eigenständigen Minispiele in voller Qualität umzusetzen, wächst das Spiel modular über feste Meilensteine:

| Version | Neue Echtzeit-Minispiele | Kern-Features & Systeme |
| :--- | :--- | :--- |
| **v0.1 – Vertical Slice** | **1. Polizeiflucht-Labyrinth** (Interrupt)<br>**2. 8-Sek.-Tresorknacken** (Bank) | Headless-TS-Engine + Seeded RNG, Minispiel-Plugin-Vertrag, `18 × 14`-Raster (Hauptstraßen/Gassen), Klick-Routing mit Sichtkegeln, Heat-Basis, feste Pixel-Auflösung + Noir-Palette, 4–5 Basis-Orte (Unterschlupf, Pub, Waffenladen, Bank). |
| **v0.2 – Unterwelt & Druck** | **3. Hundepark-Labyrinth** (Leckerli-Mechanik für VIP-Pudel) | `OpportunityManager` (Schwarzes Brett + Rotation), **Morgenzeitung als Telegraphing**, **Crew-Marotten** (1 Perk + 1 Macke), **markiertes vs. sauberes Geld** (Duds-Dave & Casino), falscher Pass mit Haltbarkeit / Heat-Skalierung. |
| **v0.3 – Der große Coup** | **4. Stadion-Flucht** („Einfrieren & Winken“-Taschenlampen)<br>*(optional: Taschendiebstahl am Bahnhof)* | **3-Akt-Heist-Struktur** (wählbares Tag-14-Finale + 2–3 Vorbereitungs-Bausteine), eigenständiger **Taktik-Kampf** (Wachen & rivalisierende Gangs mit Reichweite/Präzision), Zivilstreifen-Eskalation. |
| **v0.4 – Eskalation & Kult** | **5. Golfcart- & Rasensprenger-Verfolgung** (Stadtrat)<br>**6. Postzug-Überfall** (Container aufs Gleis + Taktik-Kampf) | Kredithai (inkl. Übernahme-Mechanik), Anwalt/Justiz-System, Hotel & Flughafen (Schmuggel), vollständiges Perk- & Fahrzeug-Set. |
| **v1.0 – Noir-Finish & Classic+** | Feinschliff & Varianten für alle 6+ Minispiele | **Gescheiterte Runs als Rivalen-Gangs**, Yohaku-Backdrops, PixelFX-Feinschliff, ACE-Step-1.5-Soundtrack, Meta-Progression, Modus-Toggle („Dynamische Stadt“ vs. „Freie Karte“ / Classic+-Basis). |

---

## 7. Direkte Einstiegspunkte für die nächste Session

1. **Projekt-Setup & Ordnerstruktur für v0.1 anlegen:** Vite + TypeScript + PixiJS v8 + React/Tailwind + `pixelfx`, strikte Trennung in `/engine` (headless), `/minigames` (Plugin-Module) und `/ui` (React).
2. **Heat- & Grid-Balancing für v0.1 ausarbeiten:** Exakte Heat-Stufen (0–100), Schrittkosten-Tabelle, Sichtkegel-Regeln und Zivilstreifen-Formel definieren.
3. **Erster spielbarer Prototyp (v0.1):** `18 × 14`-Noir-Karte mit Klick-Routing, Streifen-Interrupts und den ersten beiden Minispielen (*Polizeiflucht* + *8-Sekunden-Tresor*).