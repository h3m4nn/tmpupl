/* Finanzierungsexposé des Immo-Rechners: feste Seiten wie eine Präsentation (Querformat 16:9 oder A4 hoch).
 * Bildsprache nach einem eigenen Vorbild-Exposé: große fette Überschriften (Inter), Fotos randlos oder halbseitig, verblasste Hausfotos
 * als Hintergrund, Kästen hellgrau / mittelgrau / schwarz, Logo-Kasten oben links, grauer Eckblock oben rechts, Seitenzahl unten links.
 * ImmoExpose.html(d) liefert ein vollständiges HTML-Dokument; ui.js zeigt es in der Vorschau und druckt es als PDF.
 */
(function (root) {
  "use strict";

  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const zahlFmt = (v, d = 0) => v == null || !isFinite(v) ? "–" : v.toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });
  const eur = v => v == null || !isFinite(v) ? "–" : zahlFmt(Math.round(v)) + " €";
  const eurC = v => v == null || !isFinite(v) ? "–" : zahlFmt(v, 2) + " €";
  const pct = (v, d = 2) => v == null || !isFinite(v) ? "–" : zahlFmt(v * 100, d) + " %";
  const zeilen = t => String(t || "").split("\n").map(z => z.replace(/^\s*[-•*✓]\s*/, "").trim()).filter(Boolean);
  const spalten = z => z.split(/\s+[–—-]\s+|:\s+/).map(x => x.trim());
  const absaetze = t => String(t || "").split(/\n\s*\n|\n/).map(x => x.trim()).filter(Boolean).map(x => `<p>${esc(x)}</p>`).join("");
  const initialen = n => String(n || "").replace(/\b(GbR|GmbH|UG|KG|Co\.?|haftungsbeschränkt|&)\b/gi, "").trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase() || "•";

  const HAUS = `<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M8 20 20 9l12 11v12H8z" fill="none" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/><path d="M16 32v-8h8v8" fill="none" stroke="#fff" stroke-width="2.2"/></svg>`;
  const HAKEN = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2"/><path d="m7 12.5 3.2 3.2L17.5 8" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  // Fotos nach Verwendung; was fehlt, kommt aus den übrigen (erst gleiche Art, dann irgendeins), nie doppelt auf derselben Seite
  function fotoWahl(bilder) {
    const alle = (bilder || []).filter(b => b && b.daten);
    const von = (...arten) => alle.filter(b => arten.includes(b.kategorie || "galerie"));
    const titel = von("titel")[0] || von("aussen")[0] || alle[0] || null;
    return {
      titel, alle,
      nimm(arten, n, ohne = []) {
        const weg = new Set(ohne.filter(Boolean).map(b => b.daten));
        const erst = von(...arten).filter(b => !weg.has(b.daten));
        const rest = alle.filter(b => !weg.has(b.daten) && !erst.includes(b));
        return erst.concat(rest).slice(0, n);
      },
    };
  }

  function html(d) {
    const { e, r, kaeufer } = d;
    const kpBezahlt = (r && r.kaufpreis) ?? e.kaufpreis;     // Szenario mit verhandeltem Preis: den finanziert die Bank
    const k = r.kz;
    const quer = d.format !== "hoch";
    const F = fotoWahl(d.bilder);
    const fl = Math.round(e.wohnflaeche * 100) / 100;
    const darlehen = r.darlehen ?? r.d1 + r.d2;
    const jnkmIst = e.kaltmiete * 12;
    const einheiten = r.einheiten || [];
    // Ziel-Miete je Einheit: Vergleichsmiete, wenn sie höher liegt (§558-Potenzial), leere Einheiten mit der erwarteten Miete
    const ziel = u => Math.max(u.miete || 0, u.vmStart > 0 && u.art === "wohnung" ? u.vmStart : 0);
    const jnkmZiel = einheiten.length ? einheiten.reduce((s, u) => s + ziel(u), 0) * 12 + (e.nebenEinnahmen || 0) * 12 : (k.mieteSoll || e.kaltmiete) * 12;
    const marktQm = e.vergleichspreisQm > 0 ? e.vergleichspreisQm : null;
    const marktwert = marktQm ? marktQm * e.wohnflaeche : e.marktFaktor > 0 ? e.marktFaktor * jnkmIst : null;
    const adresse = [e.adresse, e.ort].filter(Boolean).join(", ");
    const ARTTEXT = { ETW: "Eigentumswohnung", MFH: "Mehrfamilienhaus", EFH: "Einfamilienhaus", Gewerbe: "Gewerbeimmobilie" }[e.typ] || e.typ;
    const weZahl = einheiten.filter(u => u.art !== "stellplatz").length;
    const gesellschaft = kaeufer.art !== "person";
    const personen = (kaeufer.gesellschafter || []).filter(g => g.name);
    const name = kaeufer.name || d.absender[0] || "";

    const seiten = [];
    let nr = 0;
    const logo = `<div class="marke">${kaeufer.logo ? `<img src="${kaeufer.logo}" alt="">` : `<div class="mono">${HAUS}<b>${esc(initialen(name))}</b></div>`}<span>${esc(name)}</span></div>`;
    // art: Grundfarbe der Seite (hell, dunkel), bg: Hintergrundfoto mit Schleier (blass oder dunkel)
    const seite = (inhalt, { art = "hell", bg = null, schleier = "blass", ohneNr = false, klasse = "" } = {}) => {
      nr++;
      if (/^\s*<div class="(split|tabseite|person|marktwert)/.test(inhalt)) klasse += " voll";
      seiten.push(`<section class="blatt ${art} ${klasse}">${bg ? `<div class="bg" style="background-image:url('${bg.daten}')"></div><div class="schleier ${schleier}"></div>` : ""}
        ${logo}<div class="ecke"></div><div class="inhalt">${inhalt}</div>${ohneNr ? "" : `<div class="nr">${nr}</div>`}</section>`);
    };
    const tabelle = (zeilenListe, { dunkleLetzte = false, kopf = null } = {}) => `<table class="tab">${kopf ? `<thead><tr>${kopf.map(x => `<th>${x}</th>`).join("")}</tr></thead>` : ""}<tbody>
      ${zeilenListe.map((z, i) => `<tr class="${dunkleLetzte && i === zeilenListe.length - 1 ? "dunkel" : ""}">${z.map((c, j) => j === 0 && !kopf ? `<th>${c}</th>` : `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    const kasten3 = (liste) => `<div class="kaesten">${liste.map(([titel, punkte], i) => `<div class="kasten k${i}"><h3>${titel}</h3><ul>${punkte.map(p => p.startsWith("◦") ? `<li class="unter">${p.slice(1)}</li>` : `<li>${p}</li>`).join("")}</ul></div>`).join("")}</div>`;
    const fotoSpalte = (bilder) => `<div class="fotospalte">${bilder.map(b => `<div class="foto" style="background-image:url('${b.daten}')"></div>`).join("")}</div>`;

    // 1 Deckblatt
    seite(`<div class="mitte deck"><h1 class="riesig">Finanzierungs-<br>Exposé</h1><div class="strich"></div><p class="unter">${esc(adresse || e.name)}</p></div>`,
      { art: "dunkel", bg: F.titel, schleier: "dunkel", ohneNr: true, klasse: "deckblatt" });
    // 2 Ein Objekt der …
    seite(`<div class="mitte"><p class="vor">Ein Objekt der</p><div class="strich dunkel"></div><h1 class="riesig">${esc(name)}</h1></div>`, { bg: F.titel, ohneNr: true });
    // 3 Vorhaben
    seite(`<h1 class="zentriert">Vorhaben</h1>${kasten3([
      ["Objekt", [`${esc(ARTTEXT)}${weZahl > 1 ? ` mit ${weZahl} Einheiten` : ""}`, esc(adresse || e.ort || "")]],
      ["Kennzahlen", [`${eur(kpBezahlt)} Kaufpreis`, `${zahlFmt(fl, 2)} m² Fläche`, `${eurC(k.preisQm)} / m²`, `${eurC(jnkmIst)} JNKM`]],
      [gesellschaft ? "Gesellschaft" : "Käufer", [esc(name), ...(personen.length ? [personen.length > 1 ? "Gesellschafter:" : "Gesellschafter", ...personen.map(g => `◦${esc(g.name)}`)] : [])]],
    ])}`, { bg: F.titel });

    // Kapitel sammeln (fürs Inhaltsverzeichnis), dann Inhaltsverzeichnis an Stelle 4
    const teil1 = [], teil2 = [], anlagen = [];
    if (kaeufer.vorstellung || personen.length) teil1.push(gesellschaft ? "Vorstellung Gesellschaft" : "Vorstellung Käufer");
    if (e.exposeLage || e.exposeMikro || e.exposeErreichbar) teil1.push("Vorstellung Standort");
    teil1.push("Vorstellung Immobilie", "Stammdaten zum Objekt");
    if ((d.zustand || []).length || e.exposeZustand) teil1.push("Zustand");
    teil1.push("Vermietungssituation");
    teil2.push("Angestrebte Finanzierungsstruktur", "Kapitaldienst und Planung", "Schlusswort");
    if (F.alle.length > 1) anlagen.push("Bilder-Dokumentation");
    if (marktwert) anlagen.push("Marktwert-Ermittlung");
    if (einheiten.length) anlagen.push("Mietaufstellung");
    seite(`<h1 class="zentriert">Inhaltsverzeichnis</h1>${kasten3([["Teil I", teil1], ["Teil II", teil2], ["Anlagen", anlagen.length ? anlagen : ["Unterlagen auf Anfrage"]]])}`, { bg: F.titel });

    // Teil I: Gesellschaft und Personen
    if (kaeufer.vorstellung) {
      const b = F.nimm(["aussen", "titel"], 1)[0];
      seite(`<div class="split ${b ? "" : "ohnebild"}"><div class="text"><h1>${gesellschaft ? "Gesellschaft" : "Über uns"}</h1>${absaetze(kaeufer.vorstellung)}
        ${personen.length ? `<p class="klein">${personen.map(g => `<b>${esc(g.name)}</b>${g.rolle ? ` · ${esc(g.rolle)}` : ""}${g.anteil ? ` · ${zahlFmt(g.anteil)} %` : ""}`).join("<br>")}</p>` : ""}</div>
        ${b ? `<div class="bild" style="background-image:url('${b.daten}')"></div>` : ""}</div>`);
    }
    if (personen.length > 1) {
      seite(`<div class="band"></div><h1 class="zentriert weiss">${gesellschaft ? `Gesellschafter – ${esc(name)}` : "Käufer"}</h1>
        <div class="koepfe n${Math.min(personen.length, 4)}">${personen.slice(0, 4).map(g => `<div class="kopf"><div class="portraet">${g.foto ? `<img src="${g.foto}" alt="">` : `<span>${esc(initialen(g.name))}</span>`}</div>
          <b>${esc(g.name).replace(" ", "<br>")}</b></div>`).join("")}</div>`, { klasse: "personen" });
    }
    for (const g of personen.filter(x => x.vita || x.foto)) {
      seite(`<div class="person"><div class="links">${g.foto ? `<img src="${g.foto}" alt="">` : `<span class="gross-ini">${esc(initialen(g.name))}</span>`}</div>
        <div class="rechts"><h1>${esc(g.name)}</h1><div class="pille">${esc(g.rolle || (gesellschaft ? "Gesellschafter" : "Käufer"))}</div>${absaetze(g.vita)}</div></div>`, { klasse: "personenseite" });
    }

    // Standort
    if (e.exposeLage) {
      const b = F.nimm(["lage"], 1)[0];
      seite(`<div class="split ${b ? "" : "ohnebild"}"><div class="text"><h1>Standort</h1>${absaetze(e.exposeLage)}</div>${b ? `<div class="bild" style="background-image:url('${b.daten}')"></div>` : ""}</div>`);
    }
    if (e.exposeZitat) {
      const b = F.nimm(["lage", "aussen"], 1)[0];
      seite(`<div class="split zitat links-bild ${b ? "" : "ohnebild"}">${b ? `<div class="bild" style="background-image:url('${b.daten}')"></div>` : ""}
        <div class="text"><div class="quote">“</div><blockquote>${esc(e.exposeZitat)}</blockquote>${e.exposeZitatQuelle ? `<p class="quelle">Quelle: ${esc(e.exposeZitatQuelle)}</p>` : ""}<div class="quote zu">”</div></div></div>`);
    }
    if (e.exposeMikro || e.exposeErreichbar) {
      const b = F.nimm(["lage"], 2);
      seite(`<div class="split ${b.length ? "" : "ohnebild"}"><div class="text"><h1>Mikro-Lage</h1>${absaetze(e.exposeMikro)}
        ${zeilen(e.exposeErreichbar).length ? `<div class="grau"><h3>Erreichbarkeiten:</h3>${zeilen(e.exposeErreichbar).map(z => { const s = spalten(z); return `<p><b>${esc(s[0])}</b>${s.length > 1 ? ` – ${esc(s.slice(1).join(" – "))}` : ""}</p>`; }).join("")}</div>` : ""}</div>
        ${b.length ? `<div class="bildstapel">${b.map(x => `<div class="bild" style="background-image:url('${x.daten}')"></div>`).join("")}</div>` : ""}</div>`);
    }
    if (zeilen(e.exposeEntwicklung).length) {
      const g = F.nimm(["grafik"], 2).filter(x => x.kategorie === "grafik");
      seite(`<div class="split dunkelsplit ${g.length ? "" : "ohnebild"}"><div class="text"><h1>Entwicklung in ${esc(String(e.ort || "der Region").replace(/^\d{4,5}\s+/, ""))}</h1>
        <ul class="haken">${zeilen(e.exposeEntwicklung).map(z => `<li>${HAKEN}<span>${esc(z)}</span></li>`).join("")}</ul></div>
        ${g.length ? `<div class="grafiken">${g.map(x => `<figure>${x.titel ? `<figcaption>${esc(x.titel)}</figcaption>` : ""}<img src="${x.daten}" alt=""></figure>`).join("")}</div>` : ""}</div>`, { art: "dunkel" });
    }

    // Objekt
    const objektBild = F.nimm(["aussen", "titel"], 1)[0];
    seite(`<div class="split ${objektBild ? "" : "ohnebild"}"><div class="text"><h1>Objektvorstellung</h1>${e.exposeObjekt ? absaetze(e.exposeObjekt)
      : `<p>${esc(ARTTEXT)} in ${esc(e.ort || "")}, Baujahr ${e.baujahr}, ${zahlFmt(fl, 2)} m² Wohn- und Nutzfläche${weZahl > 1 ? ` in ${weZahl} Einheiten` : ""}.</p>`}</div>
      ${objektBild ? `<div class="bild" style="background-image:url('${objektBild.daten}')"></div>` : ""}</div>`);
    const mj = d.modernisierung;
    const stamm = [
      ["Baujahr / Modernisierungsjahr", `<b>${e.baujahr}${mj ? ` / ${mj}` : ""}</b>`],
      ["Kaufpreis", `<b>${eurC(kpBezahlt)}</b> (${eurC(k.preisQm)} / qm)`],
      ["Maklerkosten", e.makler ? `<b>${eurC(kpBezahlt * e.makler / 100)}</b> (${zahlFmt(e.makler, 2)} %)` : "<b>provisionsfrei</b>"],
      ["Grunderwerbsteuer", `<b>${eurC(kpBezahlt * r.grestSatz / 100)}</b> (${zahlFmt(r.grestSatz, 2)} %)`],
      ["Notar- und Gerichtskosten", `<b>${eurC(kpBezahlt * e.notar / 100)}</b> (${zahlFmt(e.notar, 2)} %)`],
      ["Vermietbare Fläche", `<b>${zahlFmt(fl, 2)} qm</b>`],
      ...(e.grundstueck > 0 ? [["Grundstücksfläche", `<b>${zahlFmt(e.grundstueck, 2)} qm</b>`]] : []),
      ["JNKM IST", `<b>${eurC(jnkmIst)}</b>`], ["Rendite IST", `<b>${pct(jnkmIst / kpBezahlt)}</b>`],
      ...(jnkmZiel > jnkmIst + 1 ? [["JNKM FINAL", `<b>${eurC(jnkmZiel)}</b>`], ["Rendite FINAL", `<b>${pct(jnkmZiel / kpBezahlt)}</b>`]] : []),
    ];
    seite(`<div class="tabseite">${fotoSpalte(F.nimm(["aussen"], 2, [objektBild]))}<div class="text"><h1 class="zentriert">Stammdaten</h1>${tabelle(stamm)}</div></div>`);
    if ((d.zustand || []).length) {
      const z = d.zustand.map(x => [esc(x.gewerk), `<b>${esc(x.text)}</b>${x.jahr ? ` (${esc(x.jahr)})` : ""}`]);
      if (d.geplant > 0) z.push(["Geplante Modernisierungskosten", `<b>${eurC(d.geplant)}</b> (inkl. Umsatzsteuer)`]);
      const kurz = e.exposeZustand && e.exposeZustand.length <= (quer ? 420 : 700) && z.length <= 7;
      seite(`<div class="tabseite">${fotoSpalte(F.nimm(["innen"], 2))}<div class="text"><h1 class="zentriert">Zustand</h1>${tabelle(z, { dunkleLetzte: d.geplant > 0 })}
        ${kurz ? `<div class="zusatz">${absaetze(e.exposeZustand)}</div>` : ""}</div></div>`);
      if (e.exposeZustand && !kurz) {
        const b = F.nimm(["innen"], 1, F.nimm(["innen"], 2))[0];
        seite(`<div class="split ${b ? "" : "ohnebild"}"><div class="text"><h1>Zustand</h1>${absaetze(e.exposeZustand)}</div>${b ? `<div class="bild" style="background-image:url('${b.daten}')"></div>` : ""}</div>`);
      }
    } else if (e.exposeZustand) {
      const b = F.nimm(["innen"], 1)[0];
      seite(`<div class="split ${b ? "" : "ohnebild"}"><div class="text"><h1>Zustand</h1>${absaetze(e.exposeZustand)}</div>${b ? `<div class="bild" style="background-image:url('${b.daten}')"></div>` : ""}</div>`);
    }

    // Vermietung mit Referenzmieten
    const ref = zeilen(e.exposeMarktmiete).map(spalten).map(s => ({ quelle: s[0], wert: parseFloat(String(s.slice(1).join(" ")).replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3})/g, "").replace(",", ".")), url: (s.join(" ").match(/https?:\/\/\S+/) || [])[0] }));
    const refOk = ref.filter(x => isFinite(x.wert));
    const schnitt = refOk.length ? refOk.reduce((s, x) => s + x.wert, 0) / refOk.length : null;
    const vermText = e.exposeVermietung || `${einheiten.length ? `Von ${einheiten.length} Einheiten sind ${einheiten.filter(u => !u.leer).length} vermietet.` : ""} Die Ist-Miete liegt bei ${zahlFmt(k.mieteQm, 2)} €/m²${schnitt ? `, der Markt bei rund ${zahlFmt(schnitt, 2)} €/m²` : ""}.`;
    seite(`<h1 class="zentriert">Vermietungssituation</h1><div class="zweispalt"><div class="lesetext">${absaetze(vermText)}</div>
      ${refOk.length ? `<div><div class="pille breit">Referenz-Mieten</div>${tabelle(refOk.map(x => [esc(x.quelle.replace(/https?:\/\/\S+/, "").trim() || "Quelle"), `${zahlFmt(x.wert, 2)} €`]).concat([["<b>Durchschnitt</b>", `<b>${zahlFmt(schnitt, 2)} €</b>`]]), { kopf: ["Quelle", "Miete pro qm"] })}
        ${refOk.some(x => x.url) ? `<p class="fussnote">Quellen:<br>${refOk.filter(x => x.url).map((x, i) => `[${i + 1}] ${esc(x.url)}`).join("<br>")}</p>` : ""}</div>` : ""}</div>`);

    // Teil II: Finanzierung
    const kond = zeilen(e.exposeKonditionen);
    const angebot = zeilen(e.exposeAngebot);
    seite(`<h1 class="zentriert">Finanzierungsstruktur</h1>${kasten3([
      ["Darlehen", ["Annuitäten-Darlehen", `<b>${eurC(darlehen)}</b>`, `◦Kaufpreis: ${eurC(kpBezahlt)}`, `◦Nebenkosten: ${eurC(r.nebenkosten)}`,
        ...(e.renovierung ? [`◦Modernisierung: ${eurC(e.renovierung)} (aus Eigenkapital)`] : [])]],
      ["Konditionen", kond.length ? kond.map(esc) : [`Zinsbindung ${e.d1Bindung} Jahre`, `${zahlFmt(e.d1Tilgung, 1)} % anfängliche Tilgung`, `Eigenkapital ${eurC(r.ekEinsatz)}`]],
      ["Wir bieten", angebot.length ? angebot.map(esc) : ["Grundschuld im 1. Rang", `Eigenkapital ${pct(r.ekEinsatz / r.gesamtkosten, 0)} der Gesamtkosten`]],
    ])}`, { bg: F.titel });
    const j1 = r.jahre[0], kap = j1.zins + j1.tilgung, rein = j1.miete - j1.kosten;
    seite(`<h1 class="zentriert">Kapitaldienst und Planung</h1>
      <div class="kpis"><div><span>Gesamtinvestition</span><b>${eur(r.gesamtkosten)}</b></div><div><span>Darlehen</span><b>${eur(darlehen)}</b></div>
        <div><span>Kapitaldienst p. a.</span><b>${eur(kap)}</b></div><div class="dunkel"><span>Kapitaldienstdeckung</span><b>${kap > 0 ? zahlFmt(rein / kap, 2) : "–"}</b></div></div>
      ${tabelle(r.jahre.slice(0, quer ? 6 : 10).map(j => [String(j.jahr), eur(j.miete), eur(j.kosten), eur(j.zins), eur(j.tilgung), `<b>${eur(j.cfVor)}</b>`, eur(j.restschuld),
        j.zins + j.tilgung > 0 ? zahlFmt((j.miete - j.kosten) / (j.zins + j.tilgung), 2) : "–"]), { kopf: ["Jahr", "Miete", "Kosten", "Zinsen", "Tilgung", "Überschuss", "Restschuld", "DSCR"] })}
      <p class="fussnote">Vor Steuern. Miete ${zahlFmt(e.mietsteigerung, 1)} % und Kosten ${zahlFmt(e.kostensteigerung, 1)} % Steigerung p. a., kalkuliert mit ${zahlFmt(e.d1Zins, 2)} % Zins.</p>`, { klasse: "dicht" });

    // Anlagen: Galerie, Marktwert, Mietaufstellung
    if (F.alle.length > 1) {
      const g = F.alle.slice(0, 6);
      seite(`<div class="galerie n${g.length}">${g.map((b, i) => `<div class="g g${i}" style="background-image:url('${b.daten}')"></div>`).join("")}<div class="galerie-titel">Galerie</div></div>`, { klasse: "galerieseite" });
    }
    if (marktwert) {
      const mw = [["Kaufpreis", `<b>${eurC(kpBezahlt)}</b>`], ["JNKM IST", `<b>${eurC(jnkmIst)}</b>`],
        ...(marktQm ? [["Realistischer QM-Preis", `<b>${eurC(marktQm)}</b>`]] : [["Marktüblicher Faktor", `<b>${zahlFmt(e.marktFaktor, 1)}</b>`]]),
        ["Realistischer Marktpreis", `<b>${eurC(marktwert)}</b>`], [marktwert >= kpBezahlt ? "Einkaufsgewinn" : "Aufschlag zum Marktwert", `<b>${eurC(Math.abs(marktwert - kpBezahlt))}</b>`]];
      const b = F.nimm(["aussen", "innen"], 4, [F.titel]);
      seite(`<div class="marktwert"><div class="text"><h1>Marktwert-<br>ermittlung</h1>${tabelle(mw, { dunkleLetzte: true })}${e.exposeMarktwert ? absaetze(e.exposeMarktwert) : ""}</div>
        <div class="collage n${b.length}">${b.map(x => `<div style="background-image:url('${x.daten}')"></div>`).join("")}</div></div>`, { klasse: "mwseite" });
    }
    if (einheiten.length) {
      const proSeite = quer ? 14 : 26;
      const zeile = (u, i) => {
        const [bez, lage] = String(u.name).split(" · ");
        const z = ziel(u);
        return `<tr><td>${esc(bez)}</td><td>${esc(lage || "")}</td><td>${u.leer ? "Leerstand" : "Vermietet"}</td><td>${{ wohnung: "Wohnen", gewerbe: "Gewerbe", stellplatz: "Stellplatz" }[u.art] || ""}</td>
          <td>${u.seit ? esc(u.seit.slice(5) + "/" + u.seit.slice(0, 4)) : ""}</td><td>${u.flaeche ? zahlFmt(u.flaeche, 2) : ""}</td><td>${u.leer ? "–" : eurC(u.miete)}</td><td>${u.leer ? "–" : eurC(u.miete * 12)}</td>
          <td>${u.flaeche && !u.leer ? eurC(u.miete / u.flaeche) : "–"}</td><td class="soll">${eurC(z)}</td><td class="soll">${eurC(z * 12)}</td><td class="soll">${u.flaeche ? eurC(z / u.flaeche) : "–"}</td></tr>`;
      };
      const summeIst = einheiten.filter(u => !u.leer).reduce((s, u) => s + u.miete, 0), summeZiel = einheiten.reduce((s, u) => s + ziel(u), 0);
      for (let i = 0; i < einheiten.length; i += proSeite) {
        const letzte = i + proSeite >= einheiten.length;
        seite(`<h1 class="zentriert">Mietaufstellung</h1><table class="miet"><thead><tr><th>Einheit</th><th>Lage</th><th>Status</th><th>Nutzung</th><th>seit</th><th>Fläche m²</th><th>NKM IST</th><th>IST p. a.</th><th>IST / m²</th>
          <th class="soll">NKM ZIEL</th><th class="soll">ZIEL p. a.</th><th class="soll">ZIEL / m²</th></tr></thead><tbody>${einheiten.slice(i, i + proSeite).map(zeile).join("")}
          ${letzte ? `<tr class="summe"><td>Summe</td><td></td><td></td><td></td><td></td><td>${zahlFmt(fl, 2)}</td><td>${eurC(summeIst)}</td><td>${eurC(summeIst * 12)}</td><td></td><td>${eurC(summeZiel)}</td><td>${eurC(summeZiel * 12)}</td><td></td></tr>` : ""}</tbody></table>
          <p class="fussnote">ZIEL = ortsübliche Vergleichsmiete, soweit über der Ist-Miete (§558 BGB, Kappungsgrenze beachten); leere Einheiten mit der erwarteten Miete.</p>`, { bg: F.titel, klasse: "dicht" });
      }
    }

    // Schluss
    seite(`<div class="mitte schluss"><h1 class="riesig">Vielen Dank</h1><div class="strich"></div>
      <p>Wir freuen uns auf Ihre Rückmeldung, sodass wir idealerweise in einem nächsten Schritt die Konditionen gemeinsam beschließen können. Mit der Intention einer langfristigen und fruchtbaren Zusammenarbeit verbleiben wir</p>
      <p class="gruss">Mit freundlichen Grüßen</p><div class="unterschriften">${d.absender.map(n => `<span>${esc(n)}</span>`).join("")}</div>
      ${d.kontakt ? `<p class="kontakt">${esc(d.kontakt)}</p>` : ""}</div>`, { art: "dunkel" });

    const W = quer ? "338.67mm" : "210mm", H = quer ? "190.5mm" : "297mm";
    return `<!doctype html><html lang="de" class="${quer ? "quer" : "hoch"}"><head><meta charset="utf-8"><title>Finanzierungsexposé ${esc(e.name)}</title>
      <link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
      <link href="https://fonts.googleapis.com/css2?family=Allura&family=Inter:ital,wght@0,400;0,600;0,800;1,700&family=Open+Sans:wght@400;600&display=swap" rel="stylesheet">
      <style>@page { size: ${W} ${H}; margin: 0; } :root { --w: ${W}; --h: ${H}; } ${CSS}</style></head><body>${seiten.join("\n")}</body></html>`;
  }

  const CSS = `
    :root { --schwarz: #201e1e; --grau: #75757d; --hell: #dedede; --text: #201e1e; color-scheme: light; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { font-family: "Open Sans", "Segoe UI", Arial, sans-serif; color: var(--text); background: #8a8a8a; }
    h1, h3, .riesig, .pille, .nr, th, .kpis b, .galerie-titel { font-family: Inter, "Segoe UI", Arial, sans-serif; }
    .quer { font-size: 4.5mm; } .hoch { font-size: 3.7mm; }
    .blatt { width: var(--w); height: var(--h); position: relative; overflow: hidden; background: #fff; break-after: page; page-break-after: always; }
    @media screen { body { padding: 10mm 0; } .blatt { margin: 0 auto 8mm; box-shadow: 0 2mm 8mm rgba(0,0,0,.35); } }
    .blatt.dunkel { background: var(--schwarz); color: #fff; }
    .bg { position: absolute; inset: 0; background: center / cover no-repeat; }
    .schleier { position: absolute; inset: 0; } .schleier.blass { background: rgba(255,255,255,.8); } .schleier.dunkel { background: rgba(18,18,18,.62); }
    .inhalt { position: relative; height: 100%; padding: 13% 6% 9%; display: flex; flex-direction: column; }
    .hoch .inhalt { padding: 22% 8% 10%; }
    .marke { position: absolute; z-index: 3; top: 7mm; left: 7.5mm; width: 23mm; height: 23.5mm; background: #fff; border: .4mm solid var(--schwarz);
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1.2mm; padding: 2mm; }
    .hoch .marke { width: 20mm; height: 20.5mm; top: 8mm; left: 8mm; }
    .marke img { max-width: 100%; max-height: 100%; object-fit: contain; }
    .marke .mono { width: 12.5mm; height: 12.5mm; background: var(--schwarz); color: #fff; position: relative; flex: none; }
    .marke .mono svg { width: 8.5mm; position: absolute; left: 2mm; top: .6mm; }
    .marke .mono b { position: absolute; left: 0; right: 0; bottom: .9mm; text-align: center; font: 800 2.1mm/1 Inter, Arial; letter-spacing: .12em; }
    .marke span { font: 600 1.55mm/1.15 Inter, Arial; text-transform: uppercase; letter-spacing: .06em; text-align: center; color: var(--schwarz); max-height: 3.6mm; overflow: hidden; }
    .ecke { position: absolute; z-index: 3; top: 0; right: 0; width: 5.6%; height: 10%; background: var(--grau); }
    .hoch .ecke { width: 9%; height: 6%; }
    .nr { position: absolute; z-index: 3; left: 3%; bottom: 3.5%; font-weight: 800; font-size: .95em; letter-spacing: .25em; }
    .dunkel .nr, .personen .nr, .deckblatt .nr { color: #fff; }
    h1 { font-weight: 800; font-size: 3.3em; line-height: 1.08; letter-spacing: -.01em; margin-bottom: .45em; }
    .hoch h1 { font-size: 2.9em; }
    h1.zentriert { text-align: center; } h1.weiss { color: #fff; }
    .riesig { font-weight: 800; font-size: 5.6em; line-height: 1.05; text-align: center; margin: 0; }
    .hoch .riesig { font-size: 4.4em; }
    p { line-height: 1.6; margin-bottom: .75em; text-align: justify; hyphens: auto; } .klein { font-size: .85em; text-align: left; }
    .mitte { margin: auto; text-align: center; display: flex; flex-direction: column; align-items: center; width: 80%; }
    .mitte p { text-align: center; }
    .strich { width: 70%; height: .35mm; background: #fff; margin: 1.2em auto; } .strich.dunkel { background: var(--schwarz); }
    .deck .unter { font-family: Inter, Arial; font-size: 1.9em; line-height: 1.3; color: #fff; }
    .vor { font-family: Inter, Arial; font-size: 1.7em; margin: 0; }
    .kaesten { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2.2%; width: 80%; margin: 1em auto 0; flex: 0 0 auto; }
    .hoch .kaesten { grid-template-columns: 1fr; width: 76%; gap: 1.2em; }
    .kasten { padding: 1.4em 1.5em 1.6em; min-height: 16em; } .hoch .kasten { min-height: 0; }
    .kasten.k0 { background: var(--hell); } .kasten.k1 { background: var(--grau); color: #fff; } .kasten.k2 { background: var(--schwarz); color: #fff; }
    .kasten h3 { font-size: 1.55em; text-align: center; padding-bottom: .25em; margin: 0 12% .7em; border-bottom: .3mm solid currentColor; }
    .kasten ul { padding-left: 1.2em; } .kasten li { line-height: 1.7; font-size: 1.05em; } .kasten li.unter { list-style: circle; margin-left: 1.3em; }
    .voll .inhalt { padding: 0; }
    .split { display: grid; grid-template-columns: 52% 48%; height: 100%; }
    .split .text { padding: 22% 5% 9% 6%; display: flex; flex-direction: column; justify-content: center; }
    .split .bild, .bildstapel .bild { background: center / cover no-repeat; } .split.ohnebild { grid-template-columns: 1fr; } .split.ohnebild .text { padding: 22% 14% 9%; }
    .split.links-bild { grid-template-columns: 48% 52%; }
    .hoch .split { grid-template-columns: 1fr; grid-template-rows: 44% 1fr; }
    .hoch .split .bild { grid-row: 1; } .hoch .split .text { grid-row: 2; padding: 6% 8% 12%; justify-content: flex-start; }
    .hoch .split.ohnebild { grid-template-rows: 1fr; } .hoch .split.ohnebild .text { grid-row: 1; padding: 30% 9% 12%; } .hoch .split .bildstapel { grid-row: 1; }
    .bildstapel { display: grid; grid-template-rows: 1fr 1fr; gap: 3%; padding: 10% 6% 9% 0; } .hoch .bildstapel { grid-template-rows: none; grid-template-columns: 1fr 1fr; padding: 0; gap: 0; } .hoch .bildstapel .bild { border: 0; }
    .bildstapel .bild { border: .35mm solid var(--schwarz); }
    .grau { background: var(--grau); color: #fff; padding: 1em 1.4em; margin-top: .6em; } .grau h3 { font-size: 1.25em; text-decoration: underline; margin-bottom: .4em; }
    .grau p { margin: .2em 0 .2em 1em; font-size: 1.15em; text-align: left; }
    .zitat .text { justify-content: center; padding: 14% 7% 10%; } .quote { font: 800 6em/0.5 Inter, Arial; color: var(--grau); height: .55em; }
    .quote.zu { align-self: flex-end; } blockquote { font: italic 700 2em/1.35 Inter, Arial; margin: .4em 0; }
    .quelle { font: 600 .65em Inter, Arial; letter-spacing: .25em; text-transform: uppercase; text-align: left; }
    .dunkelsplit .text { color: #fff; } .haken { list-style: none; margin-top: .5em; } .haken li { display: flex; align-items: center; gap: .9em; font-size: 1.3em; margin: .55em 0; }
    .haken svg { width: 1.7em; flex: none; } .grafiken { display: grid; gap: 4%; padding: 16% 6% 9% 0; align-content: center; }
    .grafiken figure { text-align: center; color: #fff; font-size: .9em; } .grafiken img { width: 100%; max-height: 32mm; object-fit: contain; background: #fff; }
    .hoch .grafiken { padding: 0 8% 4%; } .hoch .grafiken img { max-height: 45mm; }
    .tabseite { display: grid; grid-template-columns: 28% 1fr; gap: 5%; height: 100%; }
    .tabseite .text { padding: 7% 6% 6% 0; display: flex; flex-direction: column; justify-content: center; }
    .tabseite .zusatz { margin-top: 1em; font-size: .92em; }
    .fotospalte { display: grid; grid-template-rows: 1fr 1fr; gap: 1%; } .fotospalte .foto { background: center / cover no-repeat; }
    .hoch .tabseite { grid-template-columns: 1fr; grid-template-rows: 30% 1fr; gap: 0; } .hoch .tabseite .text { padding: 5% 8% 12%; }
    .hoch .fotospalte { grid-template-rows: none; grid-template-columns: 1fr 1fr; }
    table.tab { width: 100%; border-collapse: collapse; font-family: Inter, Arial; font-size: 1.08em; }
    .tab th, .tab td { border: .3mm solid var(--schwarz); padding: .55em .8em; text-align: center; }
    .tab tbody th { background: var(--hell); font-weight: 600; width: 50%; } .tab td { background: #fff; font-weight: 400; } .tab td b { font-weight: 700; }
    .tab thead th { background: var(--hell); font-weight: 600; } .tab tr.dunkel th, .tab tr.dunkel td { background: var(--grau); color: #fff; }
    .zweispalt { display: grid; grid-template-columns: 1.15fr 1fr; gap: 6%; align-items: center; flex: 1; } .hoch .zweispalt { grid-template-columns: 1fr; gap: 1.5em; }
    .lesetext p { font-size: 1.12em; } .lesetext { max-width: 100%; }
    .pille { background: var(--schwarz); color: #fff; font-weight: 600; letter-spacing: .55em; text-align: center; padding: .7em 1em; margin: .2em 0 1.2em; font-size: 1.05em; text-transform: none; }
    .pille.breit { width: 80%; margin: 0 auto 1.2em; }
    .fussnote { font-size: .7em; line-height: 1.4; margin-top: .6em; text-align: left; color: #555; }
    .personen .band { position: absolute; left: -6%; right: -6%; top: -13%; height: 60%; background: var(--schwarz); }
    .personen h1 { position: relative; margin-top: .2em; font-size: 2.6em; }
    .koepfe { position: relative; display: grid; gap: 3%; margin: 1em auto 0; width: 96%; } .koepfe.n2 { grid-template-columns: repeat(2, 30%); justify-content: center; }
    .koepfe.n3 { grid-template-columns: repeat(3, 1fr); } .koepfe.n4 { grid-template-columns: repeat(4, 1fr); } .hoch .koepfe.n4, .hoch .koepfe.n3 { grid-template-columns: repeat(2, 1fr); } .hoch .koepfe.n2 { grid-template-columns: repeat(2, 40%); } .hoch .koepfe { margin-top: 3em; }
    .hoch .personen .band { height: 42%; }
    .kopf { text-align: center; } .kopf b { font: 800 1.7em/1.2 Inter, Arial; display: block; margin-top: .6em; }
    .portraet { aspect-ratio: 1.1; border: .5mm solid var(--schwarz); background: #a9aab3; overflow: hidden; display: grid; place-items: center; }
    .portraet img { width: 100%; height: 100%; object-fit: cover; } .portraet span { font: 800 4em Inter, Arial; color: #fff; }
    .person { display: grid; grid-template-columns: 24% 1fr; height: 100%; }
    .person .links { background: var(--schwarz); position: relative; } .person .links img { position: absolute; left: 0; bottom: 0; width: 180%; max-height: 82%; object-fit: cover; object-position: top; }
    .person .gross-ini { position: absolute; top: 40%; left: 20%; font: 800 6em Inter, Arial; color: #fff; }
    .person .rechts { padding: 14% 9% 9% 20%; display: flex; flex-direction: column; justify-content: center; } .person .pille { width: 70%; }
    .hoch .person { grid-template-columns: 1fr; grid-template-rows: 46% 1fr; } .hoch .person .links img { width: 70%; left: 15%; max-height: 92%; }
    .hoch .person .rechts { padding: 6% 9% 12%; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 1.6%; margin-bottom: 1.2em; } .hoch .kpis { grid-template-columns: 1fr 1fr; }
    .kpis div { background: var(--hell); padding: .8em 1em; } .kpis div.dunkel { background: var(--schwarz); color: #fff; }
    .kpis span { display: block; font-size: .85em; } .kpis b { font-size: 1.6em; font-weight: 800; }
    .dicht .tab th, .dicht .tab td { padding: .4em .6em; font-size: .95em; } .dicht h1 { margin-bottom: .35em; }
    .galerieseite .inhalt { padding: 10% 5.5% 9%; } .galerie { position: relative; display: grid; grid-template-columns: repeat(3, 1fr); grid-template-rows: 1fr 1fr; gap: 0; height: 100%;
      border: .35mm solid var(--schwarz); } .galerie .g { background: center / cover no-repeat; border: .2mm solid var(--schwarz); }
    .galerie-titel { position: absolute; left: 33.33%; width: 33.34%; top: 40%; height: 20%; background: var(--schwarz); color: #fff; display: grid; place-items: center; font-size: 3em; font-weight: 800; }
    .galerie.n2, .galerie.n3 { grid-template-rows: 1fr; } .galerie.n2 { grid-template-columns: 1fr 1fr; } .galerie.n2 .galerie-titel { left: 25%; width: 50%; }
    .hoch .galerie { grid-template-columns: 1fr 1fr; grid-template-rows: repeat(3, 1fr); } .hoch .galerie-titel { left: 25%; width: 50%; top: 42%; height: 16%; }
    .marktwert { display: grid; grid-template-columns: 50% 50%; height: 100%; }
    .marktwert .text { padding: 20% 6% 9% 6%; display: flex; flex-direction: column; justify-content: center; } .marktwert .tab { margin-bottom: 1em; font-size: .98em; }
    .marktwert .collage { background: linear-gradient(90deg, #fff 0 20%, var(--schwarz) 20% 100%); padding: 10% 6% 9% 0; display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: 1fr 1fr; }
    .marktwert .collage div { background: center / cover no-repeat; } .marktwert .collage.n1 div { grid-column: 1 / -1; grid-row: 1 / -1; }
    .marktwert .collage.n2 div { grid-row: 1 / -1; } .marktwert .collage.n3 div:last-child { grid-column: 1 / -1; }
    .hoch .marktwert { grid-template-columns: 1fr; grid-template-rows: 1fr 36%; } .hoch .marktwert .text { padding: 22% 8% 4%; } .hoch .marktwert .collage { padding: 0 8% 10%; background: var(--schwarz); }
    table.miet { width: 100%; border-collapse: collapse; font: .78em Inter, Arial; background: #fff; border: .35mm solid var(--schwarz); }
    .hoch table.miet { font-size: .7em; }
    .miet th { background: #2a3540; color: #fff; padding: .55em .4em; font-weight: 600; text-align: right; } .miet th:nth-child(-n+5) { text-align: left; }
    .miet td { padding: .35em .4em; border-bottom: .15mm solid #c9c9c9; text-align: right; white-space: nowrap; } .miet td:nth-child(-n+5) { text-align: left; }
    .miet .soll { background: #9fd36b; } .miet thead .soll { background: #6aa84f; } .miet tr.summe td { background: #9fd36b; font-weight: 700; border-top: .35mm solid var(--schwarz); }
    .schluss p { font-family: Inter, Arial; font-size: 1.35em; line-height: 1.5; max-width: 82%; margin: 0 auto .6em; }
    .schluss .gruss { font-weight: 600; font-size: 1.6em; margin-top: .5em; } .schluss .kontakt { font-size: 1em; opacity: .75; margin-top: 1.2em; }
    .unterschriften { display: flex; flex-wrap: wrap; justify-content: center; gap: .4em 2.2em; margin-top: .6em; }
    .unterschriften span { font: 2.4em Allura, "Segoe Script", cursive; }`;

  root.ImmoExpose = { html };
})(typeof window !== "undefined" ? window : globalThis);
