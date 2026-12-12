# Website bearbeiten — Kurzanleitung

Diese Anleitung beschreibt, wie du Texte änderst und Bilder austauschst,
ohne etwas kaputtmachen zu können.

---

## 1. Editor starten

Doppelklick auf **`Website bearbeiten.cmd`** im Projektordner.

Es öffnet sich ein schwarzes Fenster (das muss offen bleiben) und danach
automatisch der Browser mit dem Editor.

> Beim allerersten Mal muss **Node.js** installiert sein. Falls das schwarze
> Fenster das meldet: [nodejs.org](https://nodejs.org) öffnen, die grüne
> **LTS**-Version herunterladen, installieren, fertig. Danach nie wieder nötig.

---

### Neueste Version holen

Wurde die Website woanders geändert (z. B. von einem anderen Computer aus),
vor dem Bearbeiten einmal **`Website aktualisieren.cmd`** doppelklicken. Es
holt den neuesten Stand von GitHub. Eigene, noch nicht veröffentlichte
Änderungen bleiben dabei erhalten; falls das nicht geht, ändert es nichts
und sagt Bescheid.

---

## 2. Texte ändern

Klicke im Vorschaufenster einfach auf den Text, den du ändern willst, und
schreibe los. Bearbeitbare Bereiche haben einen dünnen roten Rahmen.

- **Fett** — Text markieren, dann `Strg` + `B`
- *Kursiv* — Text markieren, dann `Strg` + `I`
- Bei einzeiligen Überschriften beendet `Enter` die Eingabe.

Eingefügter Text (`Strg` + `V`) wird automatisch von fremden Formatierungen
befreit — du kannst also gefahrlos aus Word kopieren.

---

## 3. Bilder tauschen

Fahre mit der Maus über ein Bild. Oben erscheint eine kleine schwarze Leiste:

| Knopf | Bedeutung |
|---|---|
| **Bild tauschen** | Anderes Bild wählen oder ein neues hochladen |
| **Beschreibung** | Bildbeschreibung für blinde Besucher:innen |

Im Auswahlfenster kannst du entweder ein vorhandenes Bild anklicken oder über
**„Neues Bild vom Computer…"** ein Foto hochladen. Große Fotos werden dabei
automatisch auf Webgröße verkleinert — du musst nichts vorbereiten.

---

## 4. Einträge hinzufügen, verschieben, löschen

Das gilt für die Slideshow auf der Startseite, die Projekte-Galerie, die
Ausstellungsliste und die Bildergalerien.

Fahre über einen Eintrag — in der schwarzen Leiste erscheinen:

| Knopf | Bedeutung |
|---|---|
| **↑ / ↓** | Eintrag nach vorne / hinten schieben |
| **⧉** | Kopie einfügen (gute Basis für einen neuen Eintrag) |
| **✕** | Eintrag löschen |

Ganz unten in jeder Liste gibt es **„+ Eintrag hinzufügen"**. Damit wird der
letzte Eintrag kopiert und du wirst gleich nach dem neuen Bild gefragt.
Danach nur noch Titel und Text anpassen.

> Der letzte verbliebene Eintrag einer Liste lässt sich nicht löschen — sonst
> gäbe es keine Vorlage mehr für neue Einträge.

---

## 4a. Stickerei von der Leinwand übernehmen

Auf der Seite **Leinwand** kann jede:r sticken und das Ergebnis mit
**„Exportieren"** als Datei (`stickerei-….json`) speichern — zum Beispiel
um sie dir zu schicken. Mit **„Per E-Mail senden"** geht das direkt an
fiberart@christineguttmann.at: Am Handy wird die Datei gleich mitgeschickt,
am Computer wird sie heruntergeladen und die Besucher:innen hängen sie an
die vorbereitete E-Mail an. Die angehängte `.json`-Datei speicherst du und
importierst sie wie unten beschrieben.

So kommt die Stickerei auf die Website:

1. Im Editor oben auf **Stickerei** klicken und die Datei wählen.
2. Bei **„Wohin damit?"** gibt es zwei Möglichkeiten:
   - **Als eigene Seite in der Galerie „Stickereien"** (Standard) — Titel und
     auf Wunsch den Namen eingeben. Die Stickerei bekommt eine eigene Seite,
     und auf der Seite **Stickereien** erscheint ein Vorschaubild mit Link.
   - **Auf eine bestimmte Seite legen** (z. B. die Startseite) — die Stiche
     liegen dann über dem Seiteninhalt. Eine neue Datei ersetzt die alte.
3. Bestätigen — die Vorschau zeigt das Ergebnis sofort.
4. Mit **Veröffentlichen** geht es online.

Im selben Fenster steht unten die Liste der Galerie-Stickereien; dort lässt
sich jede mit **Entfernen** (zweimal klicken) wieder herausnehmen.

---

## 5. Speichern und veröffentlichen

Oben rechts gibt es zwei Knöpfe:

**Speichern** (oder `Strg` + `S`)
Schreibt die Änderungen auf deinen Computer. Die Website im Internet ändert
sich dadurch **noch nicht**.

**Veröffentlichen**
Überträgt alles ins Internet. Du siehst vorher eine Liste der Änderungen und
kannst kurz beschreiben, was du gemacht hast. Nach ein bis zwei Minuten ist
die Website aktualisiert.

**Verwerfen**
Setzt alles auf den Stand der letzten Veröffentlichung zurück. Praktisch, wenn
du dich verklickt hast.

---

## 6. Wenn etwas schiefgeht

- **Der Editor lässt sich nicht speichern** — die Fehlermeldung sagt, welcher
  Bereich betroffen ist. Nichts wurde geschrieben, die Seite ist unverändert.
- **Veröffentlichen schlägt fehl** — deine Arbeit ist trotzdem gespeichert.
  Einfach später nochmal probieren oder Bescheid geben.
- **Aus Versehen etwas gelöscht und schon gespeichert** — vor jedem Speichern
  legt der Editor eine Sicherungskopie im versteckten Ordner `.cms-backups`
  an. Und solange nicht veröffentlicht wurde, hilft **Verwerfen**.

Kurz gesagt: Es gibt keinen Klick, der etwas endgültig zerstört.

---

## 7. Editor beenden

Browser-Tab schließen und das schwarze Fenster schließen. Fertig.
