# Crime Fighter Remake – Projekt-Handoff

## 1. Projekt-Vision
Modernes Remake des deutschen DOS-Klassikers **Crime Fighter (1993, Dr. Peter Steffen)** im **modernen Pixel-Noir-Stil** (knackige 2D-Pixel-Art kombiniert mit dynamischem Licht, Regen, Bloom und sauberer 16:9-UI).

* **Ausrichtung:** Primär als **Roguelite** (kompakte Runs, klare Eskalation, hohe Wiederspielbarkeit, Builds/Perks, Meta-Progression).
* **Zukunftssicher:** Die technische Basis deckt ~90 % ab, sodass ein klassischer **Classic+ / Karriere-Modus** (längere Partie, optional Hot-Seat) später auf derselben Engine ergänzt werden kann.
* **Tonalität:** Trockener, leicht schräger 90er-Unterwelt-Humor – ohne problematische 90er-Altlasten (z. B. wird der alte Spielplatz/Kindesentführung durch humorvolle Noir-Coups ersetzt).

---

## 2. Tech-Stack & Tool-Auswahl

### Kern-Stack (Web / TypeScript)
* **Renderer / Engine:** **PixiJS v8** (extrem schnell, WebGL/WebGPU, knackscharfes Pixel-Art-Scaling, offizielle `pixijs-skills` für AI-Agenten) **+ React & Tailwind CSS** für alle Menüs, Inventare, Zeitung, Schwarzes Brett und HUD.
  * *Alternative:* **Phaser 4** (falls Tilemaps, Lichtkegel/`Cone Lights` und Filter out-of-the-box gewünscht sind) oder **Godot 4 + Godot AI (MCP)** (falls ein visueller Editor bevorzugt wird).
* **Sprache:** TypeScript (optimal für schnelles Prototyping und AI-Coding-Agenten; Rust/Bevy wurde wegen hoher Reibung bei UI und Prototyping bewusst verworfen).
* **Desktop-Option:** Später bei Bedarf über Tauri/Electron als `.exe` paketierbar.

### Asset-, VFX- & Audio-Pipeline
* **Pixelorama:** 2D-Pixel-Art-Editor für Stadtkarten-Tilesets, Gebäude, Icons, Porträts und Fahrzeuge.
* **Yohaku:** Lokaler Agent-Skill (Node 18+) für stimmungsvolle, prozedurale Pixel-Art-Location-Backdrops inkl. 12-Sekunden-Loop und dynamischer Tageszeit-/Lichtstimmung (z. B. Regen-Gasse, Bank bei Nacht, Unterschlupf).
* **PixelFX (`patch-gg/pixelfx`):** Prozedurale Pixel-Art-VFX mit 2-Buffer-Rendering (`color` + `light`) für Blaulicht, Mündungsfeuer, Funken, Safe-Effekte und Beute-Feedback (läuft nativ auf PixiJS/Canvas).
* **ACE-Step 1.5:** Lokale Open-Source-Musik-KI für eigenen 90er-Noir-/Synthwave-Soundtrack.
* **Bewusst weggelassen:** 3D-Repos (Terrain3D, GodotOceanWaves, TRELLIS, Material Maker, Jolt Physics) und Three.js (für 2D-Pixel-Art unnötig schwerfällig).

---

## 3. DNA des Originals (Zerlegung von *Crime Fighter* 1993)

Das Original kombinierte **4 Spielebenen**:
1. **Strategie- & Kartenebene (Rundenbasiert):** Bewegung auf der Stadtkarte mit Schrittbudget.
2. **RPG- & Gang-Management:** Crew-Mitglieder mit Stats (**Stärke, Intelligenz, Brutalität**) und individueller Bewaffnung.
3. **Taktik-Kampf:** Gefechte gegen Wachen oder rivalisierende Gangs (Reichweite, Präzision, Wirkung).
4. **Kurze Echtzeit-Arcade-Minispiele:** Polizeiflucht (Labyrinth), Tresorknacken (8-Sekunden-Zeitdruck), Postzug-Überfall (Container aufs Gleis + Kampf), Verfolgungs-Labyrinth.

### Gebäude & Systeme (zu erhalten & zu modernisieren)
* **Coup-Ziele:** Bank (Überfall, Tresor, Direktor), Bahnhof (Taschendiebstahl, Postzug), Supermarkt (Schutzgeld), Hotel, Flughafen (Schmuggel).
* **Crew & Ausrüstung:** Waffenladen & Trainingslager, Gangster-Kneipe/Pub (Crew + Aufträge), Autohändler (Fahrzeuge für Reichweite).
* **Unterwelt & Geld:** Fälscher „Duds-Dave“ (Falschgeld, falscher Pass), Kredithai (Kredit & Übernahme), Casino.
* **Logistik & Justiz:** U-Bahn (Schnellreise), Polizeirevier, Anwalt bei höherem Rang.
* **Modernisierungs-Fokus:** Intransparente Zufallswürfe durch sichtbare Chancen/Vorbereitung ersetzen; leere Straßen durch echtes Risiko beleben; aktives **Heat-/Fahndungssystem** einführen.

---

## 4. Kern-Mechanik: Bewegung & Polizei-Interrupts

Gewählter Ansatz: **Hybrid aus Klick-Routing + kompaktem Taktik-Grid mit Interrupts**.

* **Kompakte Stadtkarte:** Dichtes Raster (z. B. `18 x 14` Felder) mit zwei Straßentypen:
  * **Hauptstraßen:** Schnell (v. a. mit Auto), aber hohe Polizeidichte.
  * **Gassen / Hinterhöfe:** Langsamer bzw. nur zu Fuß, dafür keine Streifenwagen.
* **Klick-Routing mit Vorschau:** Ziel anklicken → automatische Wegberechnung mit Anzeige der **Schrittkosten** und farblich markierten Gefahrenzonen (Sichtkegel von Streifen).
* **Gleichzeitige Bewegung & Interrupt:** Figur zieht Feld für Feld automatisch; pro Schritt rücken Polizeistreifen 1 Feld weiter. Bei Sichtkontakt oder Abfangen an einer Kreuzung **bricht die Bewegung sofort ab** → klassische Polizeikontrolle (*Pass zeigen, Bestechen, Flucht-Labyrinth oder Kampf*).
* **Kalkulierbare Spannung (skaliert mit Heat):**
  * Zivilstreifen (`?`-Marker auf Hauptstraßen bei höherem Heat, enttarnen sich erst 1–2 Felder vorher).
  * Nach einem Coup ziehen Streifen aktiv Richtung Tatort (Rückweg zum Unterschlupf wird riskant).
* **Item- & Perk-Synergien:** Polizeifunk-Scanner (deckt Zivilstreifen auf), Falscher Pass (Lebensversicherung bei Interrupt), Sportwagen (halbe Kosten auf Hauptstraßen, aber keine Gassen), Ablenkungs-Perks.

---

## 5. Humorvolle Coups & „Schwarzes Brett“-System

Ersatz für alte 90er-Altlasten durch drei humorvolle, datengetriebene Coups:

1. **Der VIP-Preis-Hund (Edel-Hundepark):** Show-Pudel entführen (Park-Labyrinth mit Leckerlis). *Humor-Mechanik:* Bellt im Unterschlupf und erhöht Heat, wenn man kein teures Bio-Steak kauft. 10 % Twist: Gehört dem Polizeichef (doppeltes Lösegeld, massiver Heat).
2. **Das Kult-Maskottchen / Der „Heilige“ Wanderpokal (Stadion-Park):** Vor dem Derby stehlen (Flucht-Labyrinth, „Einfrieren & Winken“-Mechanik gegen Taschenlampen). *Verwertung:* Heimliches Lösegeld vom Verein oder Verkauf im Pub an Erzrivalen (viel Status, wütende Ultras im Viertel).
3. **Das peinliche Geheimnis des Stadtrats (Nobel-Golfplatz):** Toupet / 90er-Eurodance-Tapes / Bau-Notizbuch schnappen (Golfcart- & Rasensprenger-Verfolgung). *Humor-Mechanik:* Opfer kann nicht zur Polizei (niedriger Heat). *Verwertung:* Schweigegeld, Leak an die Presse (senkt gesamten Heat) oder dauerhafter Erpressungs-Perk (halbe Anwaltskosten).

### Technisches Design: Opportunity-Manager (Rotation & freie Wahl)
Alle Coups laufen über eine einheitliche Datenstruktur (JSON) und das **Schwarze Brett** in der Gangster-Kneipe:
* **Standard / Roguelite (Dynamische Rotation):** Alle 2–3 Tage rotieren 2 aktive Tipps mit Ablaufdatum; gezielte Wunsch-Tipps gegen Geld/Status beim Barkeeper anforderbar.
* **Modus-Toggle:** „Dynamische Stadt“ (Rotation) vs. „Freie Karte“ (alle Coups jederzeit offen).

```json
{
  "id": "vip_dog",
  "title": "Der VIP-Pudel",
  "location": "dog_park",
  "minigame": "stealth_labyrinth",
  "durationDays": 3,
  "upkeepEffect": "barking_heat_risk",
  "outcomes": [
    { "type": "ransom", "cash": 4500, "heat": 15 },
    { "type": "pub_fence", "cash": 2800, "status": 25 }
  ],
  "twist": { "id": "police_chief_dog", "chance": 0.10 }
}
```

---

## 6. Offene Entscheidungen & Nächste Schritte

Für die nächste Session bieten sich folgende direkte Einstiegspunkte an:

1. **Spielbarer Browser-Prototyp (Vertical Slice 0.1):**
   * Kompaktes Pixel-Noir-Grid (`18 x 14`) mit Hauptstraßen & Gassen.
   * Klick-Routing mit Schrittbudget + ziehende Polizeistreifen + Interrupt-Popup (Pass / Bestechen / Flucht).
   * Erste 4–5 Orte: Unterschlupf, Pub (Schwarzes Brett mit Rotation/Wahl), Waffenladen, Kiosk/Bank, VIP-Hund-Coup.
2. **Lokales Projekt-Setup anlegen:**
   * Vite + TypeScript + PixiJS v8 + React/Tailwind + `pixelfx` sauber aufsetzen inkl. State-Management und `OpportunityManager`.
3. **Heat- & Run-Balancing definieren:**
   * Exakte Heat-Stufen (0–100), Run-Ziel (z. B. 14 Tage bis zum großen Coup / Ziel-Status) und erstes Perk-Set ausarbeiten.
4. **Erstes Signature-Minispiel isoliert bauen:**
   * Entweder das 8-Sekunden-Tresorknacken oder das Park-/Polizeiflucht-Labyrinth als eigenständiges Modul.