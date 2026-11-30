// Paste into Extensions -> Apps Script on your Google Sheet
// Deploy as Web App: Execute as "Me", Who has access: "Anyone"

const STATE_SHEET_NAME = "_BridgeState";
const FRIDGE_SHEET_NAME = "Cold Fridge";
const FRIDGE_START_ROW = 5;
const ACTIVE_START_ROW = 10;
const COMPLETED_START_ROW = 5;
const LOG_START_ROW = 5;

function getOrCreateTab_(ss, name) {
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
  }
  return sh;
}

function getOrCreateStateSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(STATE_SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(STATE_SHEET_NAME);
    sh.hideSheet();
    sh.getRange("A1:B1").setValues([["key", "value"]]);
  }
  return sh;
}

function readStoredPayload_() {
  const sh = getOrCreateStateSheet_();
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return null;
  const rows = sh.getRange(2, 1, lastRow - 1, 2).getValues();
  for (const [k, v] of rows) {
    if (k === "payload_json" && v) {
      return JSON.parse(v);
    }
  }
  return null;
}

function writeStoredPayload_(payload) {
  const sh = getOrCreateStateSheet_();
  const jsonText = JSON.stringify(payload);
  sh.clearContents();
  sh.getRange(1, 1, 4, 2).setValues([
    ["key", "value"],
    ["payload_json", jsonText],
    ["updated_at", new Date().toISOString()],
    ["source", payload.sourceSkill || "ui"]
  ]);
}

function normalizeDateStr_(val) {
  if (!val) return "";
  if (Object.prototype.toString.call(val) === "[object Date]" && !isNaN(val.getTime())) {
    const tz = Session.getScriptTimeZone() || "GMT";
    return Utilities.formatDate(val, tz, "yyyy-MM-dd");
  }
  return String(val).trim().slice(0, 10);
}

function isFridgeCut_(cut) {
  if (!cut) return false;
  return String(cut.stage || "").toLowerCase() === "fridge" || String(cut.zone || "").toLowerCase() === "fridge";
}

function formatCureMethodLabel_(method) {
  const m = String(method || "").toLowerCase();
  if (m === "wet_brine") return "Wet Brine";
  if (m === "dry_cure") return "Dry Salt Cure";
  return "EQ Vacuum";
}

function parseCureMethodCode_(labelOrCode) {
  const s = String(labelOrCode || "").trim().toLowerCase();
  if (s.includes("brine") || s === "wet_brine") return "wet_brine";
  if (s.includes("dry") || s === "dry_cure") return "dry_cure";
  return "eq_vacuum";
}

function normalizeFridgeStatus_(rawStatus) {
  const s = String(rawStatus || "").trim().toLowerCase();
  if (s.indexOf("post") !== -1 || s === "eq_post_cure") return "Post-Cure EQ";
  if (s.indexOf("mid") !== -1 || s === "eq_mid_cure") return "Mid-Cure EQ";
  return "Fridge Curing";
}

function applySheetDesignOverride_(fridgeSh, activeSh, completedSh, logSh, payload) {
  const env = (payload && payload.environment) || {};
  const curingTemp = env.chamberTempRange || "10–15°C";
  const curingRh = env.chamberHumidityRange || "70–80% RH";
  const fermentTemp = env.fermentationTempRange || "20–24°C";
  const fermentRh = env.fermentationHumidityRange || "85–90% RH";
  const syncedAt = (payload && payload.syncedAt) || Utilities.formatDate(new Date(), Session.getScriptTimeZone() || "GMT", "yyyy-MM-dd HH:mm");

  const allActive = Array.isArray(payload && payload.cuts) ? payload.cuts : [];
  const fridgeCount = allActive.filter(c => isFridgeCut_(c)).length;
  const chamberCount = allActive.filter(c => !isFridgeCut_(c)).length;
  const endChamberRow = Math.max(ACTIVE_START_ROW, ACTIVE_START_ROW + chamberCount - 1);

  if (fridgeSh) {
    fridgeSh.setFrozenRows(4);
    fridgeSh.setRowHeight(1, 12);
    fridgeSh.setRowHeight(2, 34);
    fridgeSh.setRowHeight(3, 22);
    fridgeSh.setRowHeight(4, 28);

    fridgeSh.getRange("A2:J2").merge()
      .setValue("❄️ EQ FRIDGE — EQUILIBRIUM CURE & WET BRINE")
      .setBackground("#111827").setFontColor("#f8fafc")
      .setFontFamily("Inter").setFontSize(13).setFontWeight("bold")
      .setVerticalAlignment("middle").setHorizontalAlignment("left");

    fridgeSh.getRange("A3:J3").merge()
      .setValue(`Dedicated EQ Fridge Tab (2–4°C) • Synced: ${syncedAt}`)
      .setBackground("#1f2937").setFontColor("#cbd5e1")
      .setFontFamily("Inter").setFontSize(9)
      .setVerticalAlignment("middle").setHorizontalAlignment("left");

    const fridgeHeaders = [[
      "Cut ID", "Cut Name", "Method", "Start Date", "Target Date",
      "Days Left", "Meat Weight (g)", "Brine Water (g)", "Status", "Notes"
    ]];
    fridgeSh.getRange("A4:J4").setValues(fridgeHeaders)
      .setBackground("#1e293b").setFontColor("#f8fafc")
      .setFontWeight("bold").setFontSize(10)
      .setHorizontalAlignment("center").setVerticalAlignment("middle")
      .setWrap(true);

    const fridgeWidths = [135, 175, 130, 110, 120, 105, 125, 125, 125, 280];
    fridgeWidths.forEach((w, idx) => fridgeSh.setColumnWidth(idx + 1, w));
  }

  if (activeSh) {
    activeSh.setFrozenRows(9);
    activeSh.setRowHeight(1, 12);
    activeSh.setRowHeight(2, 34);
    activeSh.setRowHeight(3, 22);
    activeSh.setRowHeight(4, 12);
    activeSh.setRowHeight(5, 20);
    activeSh.setRowHeight(6, 28);
    activeSh.setRowHeight(7, 20);
    activeSh.setRowHeight(8, 12);
    activeSh.setRowHeight(9, 30);

    activeSh.getRange("A2:N2").merge()
      .setValue("🥩 MASTER CURING & FERMENTATION CHAMBER TRACKER")
      .setBackground("#111827").setFontColor("#f8fafc")
      .setFontFamily("Inter").setFontSize(14).setFontWeight("bold")
      .setVerticalAlignment("middle").setHorizontalAlignment("left");

    activeSh.getRange("A3:N3").merge()
      .setValue(`Telemetry Sync: ${syncedAt} | Curing (${curingTemp}, ${curingRh}) • Fermentation (${fermentTemp}, ${fermentRh}) • EQ Fridge in Cold Fridge tab`)
      .setBackground("#1f2937").setFontColor("#cbd5e1")
      .setFontFamily("Inter").setFontSize(9)
      .setVerticalAlignment("middle").setHorizontalAlignment("left");

    const kpiBlocks = [
      {
        range: "A5:C7", title: "CURING CHAMBER TEMP",
        val: curingTemp, sub: "Target: 10–15°C • Drying & Curing",
        bg: "#fffbeb", border: "#f59e0b", accent: "#b45309"
      },
      {
        range: "D5:F7", title: "CURING CHAMBER HUMIDITY",
        val: curingRh, sub: "Target: 70–80% RH • Humidity Controlled",
        bg: "#f0f9ff", border: "#0ea5e9", accent: "#0369a1"
      },
      {
        range: "G5:I7", title: "FERMENTATION CHAMBER",
        val: `${fermentTemp} / ${fermentRh}`, sub: "Starter Acidification • 48–72h Window",
        bg: "#fef3c7", border: "#d97706", accent: "#92400e"
      },
      {
        range: "J5:L7", title: "HANGING DRYING INVENTORY",
        formulaVal: chamberCount > 0
          ? `=TEXT(SUM(E${ACTIVE_START_ROW}:E${endChamberRow}),"#,##0.0")&"g → "&TEXT(SUM(F${ACTIVE_START_ROW}:F${endChamberRow}),"#,##0.0")&"g"`
          : '="0.0g → 0.0g"',
        formulaSub: chamberCount > 0
          ? `="Overall Loss: "&TEXT(IF(SUM(E${ACTIVE_START_ROW}:E${endChamberRow})>0,(SUM(E${ACTIVE_START_ROW}:E${endChamberRow})-SUM(F${ACTIVE_START_ROW}:F${endChamberRow}))/SUM(E${ACTIVE_START_ROW}:E${endChamberRow}),0),"0.0%")`
          : '="Overall Loss: 0.0%"',
        bg: "#ecfdf5", border: "#10b981", accent: "#047857"
      },
      {
        range: "M5:N7", title: "ACTIVE BATCHES",
        formulaVal: chamberCount > 0
          ? `=(COUNTIF(C${ACTIVE_START_ROW}:C${endChamberRow},"Curing")+COUNTIF(C${ACTIVE_START_ROW}:C${endChamberRow},"Fermentation"))&" Hanging"`
          : '="0 Hanging"',
        formulaSub: `="${fridgeCount} EQ Fridge • "&COUNTIF(C${ACTIVE_START_ROW}:C${endChamberRow},"Fermentation")&" Fermenting"`,
        bg: "#f8fafc", border: "#64748b", accent: "#334155"
      }
    ];

    kpiBlocks.forEach(card => {
      const rng = activeSh.getRange(card.range);
      const startCol = rng.getColumn();
      const numCols = rng.getNumColumns();

      const rTitle = activeSh.getRange(5, startCol, 1, numCols).merge();
      const rVal = activeSh.getRange(6, startCol, 1, numCols).merge();
      const rSub = activeSh.getRange(7, startCol, 1, numCols).merge();

      rng.setBackground(card.bg)
        .setBorder(true, true, true, true, false, false, card.border, SpreadsheetApp.BorderStyle.SOLID_MEDIUM);

      rTitle.setValue(card.title).setFontSize(8).setFontWeight("bold").setFontColor(card.accent).setVerticalAlignment("middle");
      if (card.formulaVal) {
        rVal.setFormula(card.formulaVal);
      } else {
        rVal.setValue(card.val);
      }
      rVal.setFontSize(12).setFontWeight("bold").setFontColor("#0f172a").setVerticalAlignment("middle");

      if (card.formulaSub) {
        rSub.setFormula(card.formulaSub);
      } else {
        rSub.setValue(card.sub);
      }
      rSub.setFontSize(8).setFontColor("#475569").setVerticalAlignment("middle");
    });

    const activeHeaders = [[
      "Cut ID", "Cut Name", "Stage / Zone", "Start Date", "Initial Weight (g)",
      "Current Weight (g)", "Current Loss (%)", "Target Loss (%)", "Target Weight (g)",
      "Remaining to Target (g)", "Loss Rate (%/day)", "Est. Finish Date", "Status", "Notes"
    ]];
    activeSh.getRange("A9:N9").setValues(activeHeaders)
      .setBackground("#1e293b").setFontColor("#f8fafc")
      .setFontWeight("bold").setFontSize(10)
      .setHorizontalAlignment("center").setVerticalAlignment("middle")
      .setWrap(true);

    const activeWidths = [135, 165, 135, 105, 125, 130, 120, 115, 125, 140, 120, 125, 120, 240];
    activeWidths.forEach((w, idx) => activeSh.setColumnWidth(idx + 1, w));
  }

  if (completedSh) {
    completedSh.setFrozenRows(4);
    completedSh.setRowHeight(1, 12);
    completedSh.setRowHeight(2, 34);
    completedSh.setRowHeight(3, 22);
    completedSh.setRowHeight(4, 28);

    completedSh.getRange("A2:J2").merge()
      .setValue("✅ COMPLETED & PULLED CUTS ARCHIVE")
      .setBackground("#111827").setFontColor("#f8fafc")
      .setFontFamily("Inter").setFontSize(13).setFontWeight("bold")
      .setVerticalAlignment("middle").setHorizontalAlignment("left");

    completedSh.getRange("A3:J3").merge()
      .setValue("Historical record of pulled cuts (both dry-cured chamber cuts and direct EQ fridge items)")
      .setBackground("#1f2937").setFontColor("#cbd5e1")
      .setFontFamily("Inter").setFontSize(9)
      .setVerticalAlignment("middle").setHorizontalAlignment("left");

    const compHeaders = [[
      "Cut ID", "Cut Name", "Start Date", "Pulled Date", "Initial Weight (g)",
      "Final Weight (g)", "Final Loss (%)", "Target Loss (%)", "Status", "Notes"
    ]];
    completedSh.getRange("A4:J4").setValues(compHeaders)
      .setBackground("#1e293b").setFontColor("#f8fafc")
      .setFontWeight("bold").setFontSize(10)
      .setHorizontalAlignment("center").setVerticalAlignment("middle")
      .setWrap(true);

    const compWidths = [135, 175, 105, 105, 125, 125, 120, 115, 115, 250];
    compWidths.forEach((w, idx) => completedSh.setColumnWidth(idx + 1, w));
  }

  if (logSh) {
    logSh.setFrozenRows(4);
    logSh.setRowHeight(1, 12);
    logSh.setRowHeight(2, 34);
    logSh.setRowHeight(3, 22);
    logSh.setRowHeight(4, 28);

    logSh.getRange("A2:H2").merge()
      .setValue("⚖️ CHAMBER WEIGHT LOG HISTORY")
      .setBackground("#111827").setFontColor("#f8fafc")
      .setFontFamily("Inter").setFontSize(13).setFontWeight("bold")
      .setVerticalAlignment("middle").setHorizontalAlignment("left");

    logSh.getRange("A3:H3").merge()
      .setValue("Chronological weighing entries for hanging cuts (loss % computed dynamically)")
      .setBackground("#1f2937").setFontColor("#cbd5e1")
      .setFontFamily("Inter").setFontSize(9)
      .setVerticalAlignment("middle").setHorizontalAlignment("left");

    const logHeaders = [[
      "Log ID", "Cut ID", "Cut Name", "Log Date", "Logged Weight (g)",
      "Loss vs Start (g)", "Loss vs Start (%)", "Notes"
    ]];
    logSh.getRange("A4:H4").setValues(logHeaders)
      .setBackground("#1e293b").setFontColor("#f8fafc")
      .setFontWeight("bold").setFontSize(10)
      .setHorizontalAlignment("center").setVerticalAlignment("middle")
      .setWrap(true);

    const logWidths = [145, 135, 175, 115, 130, 125, 125, 260];
    logWidths.forEach((w, idx) => logSh.setColumnWidth(idx + 1, w));
  }
}

function getLatestCutWeight_(cut) {
  if (!cut) return 0;
  if (Array.isArray(cut.history) && cut.history.length > 0) {
    const lastEntry = cut.history[cut.history.length - 1];
    const hw = Number(lastEntry.weightGrams);
    if (!isNaN(hw) && hw > 0) return hw;
  }
  const cw = Number(cut.currentWeight);
  if (!isNaN(cw) && cw > 0) return cw;
  const gw = Number(cut.greenWeightGrams);
  if (!isNaN(gw) && gw > 0) return gw;
  return Number(cut.startingWeightGrams) || 0;
}

function getLatestLogDate_(cut) {
  if (!cut) return "";
  if (Array.isArray(cut.history) && cut.history.length > 0) {
    const lastEntry = cut.history[cut.history.length - 1];
    if (lastEntry.date) return normalizeDateStr_(lastEntry.date);
  }
  return normalizeDateStr_(cut.lastLogged || cut.startDate || "");
}

function recalculateCutFromHistory_(cut) {
  const hist = Array.isArray(cut.history) ? cut.history : [];
  if (hist.length > 0) {
    const lastEntry = hist[hist.length - 1];
    const w = Number(lastEntry.weightGrams);
    cut.currentWeight = (!isNaN(w) && w > 0) ? w : (Number(cut.startingWeightGrams) || 0);
    cut.lastLogged = normalizeDateStr_(lastEntry.date) || normalizeDateStr_(cut.startDate) || "";
  } else {
    cut.currentWeight = Number(cut.startingWeightGrams) || 0;
    cut.lastLogged = normalizeDateStr_(cut.startDate) || "";
  }
}

function mergeSheetEditsIntoPayload_(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const fridgeSh = ss.getSheetByName(FRIDGE_SHEET_NAME);
  const activeSh = ss.getSheetByName("Active Cuts");
  const completedSh = ss.getSheetByName("Completed Cuts");
  const logSh = ss.getSheetByName("Weight Log");

  if (!payload) return payload;
  if (!Array.isArray(payload.cuts)) payload.cuts = [];
  if (!Array.isArray(payload.completedCuts)) payload.completedCuts = [];

  const allCuts = [...payload.cuts, ...payload.completedCuts];
  const byId = {};
  allCuts.forEach(c => {
    if (c && c.id) byId[String(c.id)] = c;
  });

  if (fridgeSh && fridgeSh.getLastRow() >= FRIDGE_START_ROW) {
    const numRows = fridgeSh.getLastRow() - FRIDGE_START_ROW + 1;
    const rows = fridgeSh.getRange(FRIDGE_START_ROW, 1, numRows, 10).getValues();
    rows.forEach(r => {
      const id = String(r[0] || "").trim();
      const name = String(r[1] || "").trim();
      if (!id && !name) return;

      const methodCode = parseCureMethodCode_(r[2]);
      const startDate = normalizeDateStr_(r[3]);
      const readyDate = normalizeDateStr_(r[4]);
      const meatW = Number(r[6]) || 0;
      const waterW = Number(r[7]) || 0;
      const statusText = normalizeFridgeStatus_(r[8]);
      const notes = String(r[9] || "").trim();

      let target = id ? byId[id] : null;
      if (!target) {
        const newId = id || ("cut-" + new Date().getTime() + "-" + Math.floor(Math.random() * 1000));
        target = {
          id: newId,
          name: name || "EQ Fridge Cut",
          cutType: "coppa",
          stage: "fridge",
          zone: "fridge",
          cureMethod: methodCode,
          startDate: startDate || normalizeDateStr_(new Date()),
          readyDate: readyDate,
          greenWeightGrams: meatW,
          brineWaterGrams: waterW,
          location: "EQ Fridge (2–4°C)",
          startingWeightGrams: 0,
          currentWeight: meatW,
          targetMinLossPct: 30,
          targetMaxLossPct: 35,
          status: statusText,
          notes: notes,
          history: [],
          isCompleted: false
        };
        payload.cuts.push(target);
        byId[newId] = target;
      } else {
        target.stage = "fridge";
        target.zone = "fridge";
        if (name) target.name = name;
        target.cureMethod = methodCode;
        if (startDate) target.startDate = startDate;
        target.readyDate = readyDate;
        if (meatW > 0) {
          target.greenWeightGrams = meatW;
          target.currentWeight = meatW;
        }
        target.brineWaterGrams = waterW > 0 ? waterW : 0;
        target.status = statusText;
        target.notes = notes;
        target.isCompleted = false;
      }
    });
  }

  if (activeSh && activeSh.getLastRow() >= ACTIVE_START_ROW) {
    const numRows = activeSh.getLastRow() - ACTIVE_START_ROW + 1;
    const rows = activeSh.getRange(ACTIVE_START_ROW, 1, numRows, 14).getValues();
    rows.forEach(r => {
      const id = String(r[0] || "").trim();
      const name = String(r[1] || "").trim();
      if (!id && !name) return;

      const rawZone = String(r[2] || "").trim().toLowerCase();
      const zone = rawZone.indexOf("ferment") !== -1 ? "fermentation" : "curing";
      const startDate = normalizeDateStr_(r[3]);
      const initW = Number(r[4]) || 0;
      const currW = Number(r[5]) || initW;
      const targetLossRaw = r[7];
      let minLoss = 30;
      let maxLoss = 35;
      if (typeof targetLossRaw === "number" && !isNaN(targetLossRaw)) {
        const pct = targetLossRaw <= 1 ? +(targetLossRaw * 100).toFixed(1) : +targetLossRaw;
        minLoss = pct;
        maxLoss = pct;
      } else if (typeof targetLossRaw === "string" && targetLossRaw.trim()) {
        const parts = targetLossRaw.replace(/%/g, "").split(/[-–]/).map(s => parseFloat(s.trim())).filter(n => !isNaN(n));
        if (parts.length >= 2) {
          minLoss = Math.min(parts[0], parts[1]);
          maxLoss = Math.max(parts[0], parts[1]);
        } else if (parts.length === 1) {
          minLoss = parts[0];
          maxLoss = parts[0];
        }
      }

      const statusText = String(r[12] || "").trim() || (zone === "fermentation" ? "Fermenting" : "Curing");
      const notes = String(r[13] || "").trim();

      let target = id ? byId[id] : null;
      if (!target) {
        const newId = id || ("cut-" + new Date().getTime() + "-" + Math.floor(Math.random() * 1000));
        target = {
          id: newId,
          name: name || "Untitled Cut",
          cutType: "coppa",
          stage: "chamber",
          zone: zone,
          location: zone === "fermentation"
            ? "Fermentation Chamber (20–24°C, 85–90% RH)"
            : "Curing Chamber (10–15°C, 70–80% RH)",
          startDate: startDate || normalizeDateStr_(new Date()),
          lastLogged: startDate || normalizeDateStr_(new Date()),
          startingWeightGrams: initW,
          currentWeight: currW,
          targetMinLossPct: minLoss,
          targetMaxLossPct: maxLoss,
          status: statusText,
          notes: notes,
          history: initW > 0 ? [{ id: "w-init-" + newId, date: startDate || normalizeDateStr_(new Date()), weightGrams: initW, note: "Initial weight" }] : [],
          isCompleted: false
        };
        payload.cuts.push(target);
        byId[newId] = target;
      } else {
        target.stage = "chamber";
        target.zone = zone;
        if (name) target.name = name;
        if (startDate) target.startDate = startDate;
        if (initW > 0) target.startingWeightGrams = initW;
        if (currW > 0) target.currentWeight = currW;
        target.targetMinLossPct = minLoss;
        target.targetMaxLossPct = maxLoss;
        target.status = statusText;
        target.notes = notes;
        target.isCompleted = false;
      }
    });
  }

  if (completedSh && completedSh.getLastRow() >= COMPLETED_START_ROW) {
    const numRows = completedSh.getLastRow() - COMPLETED_START_ROW + 1;
    const rows = completedSh.getRange(COMPLETED_START_ROW, 1, numRows, 10).getValues();
    rows.forEach(r => {
      const id = String(r[0] || "").trim();
      const name = String(r[1] || "").trim();
      if (!id && !name) return;

      const startDate = normalizeDateStr_(r[2]);
      const pulledDate = normalizeDateStr_(r[3]);
      const initW = Number(r[4]) || 0;
      const finalW = Number(r[5]) || initW;
      const notes = String(r[9] || "").trim();

      let target = id ? byId[id] : null;
      if (!target) {
        const newId = id || ("cut-comp-" + new Date().getTime() + "-" + Math.floor(Math.random() * 1000));
        target = {
          id: newId,
          name: name || "Completed Cut",
          cutType: "coppa",
          stage: "chamber",
          zone: "curing",
          startDate: startDate || pulledDate || normalizeDateStr_(new Date()),
          lastLogged: pulledDate || startDate || normalizeDateStr_(new Date()),
          startingWeightGrams: initW,
          currentWeight: finalW,
          targetMinLossPct: 30,
          targetMaxLossPct: 35,
          status: "Completed",
          notes: notes,
          history: [],
          isCompleted: true
        };
        payload.completedCuts.push(target);
        byId[newId] = target;
      } else {
        if (name) target.name = name;
        if (startDate) target.startDate = startDate;
        if (pulledDate) target.lastLogged = pulledDate;
        if (initW > 0) target.startingWeightGrams = initW;
        if (finalW > 0) target.currentWeight = finalW;
        target.notes = notes;
        target.status = "Completed";
        target.isCompleted = true;
      }
    });
  }

  if (logSh && logSh.getLastRow() >= LOG_START_ROW) {
    const numRows = logSh.getLastRow() - LOG_START_ROW + 1;
    const rows = logSh.getRange(LOG_START_ROW, 1, numRows, 8).getValues();
    const logsByCutId = {};
    const seenKeysByCut = {};

    rows.forEach(r => {
      const logId = String(r[0] || "").trim();
      const cutId = String(r[1] || "").trim();
      const logDate = normalizeDateStr_(r[3]);
      const weightVal = Number(r[4]);
      const note = String(r[7] || "").trim();
      if (!cutId || isNaN(weightVal) || weightVal <= 0) return;
      if (!byId[cutId]) return;

      if (!logsByCutId[cutId]) {
        logsByCutId[cutId] = [];
        seenKeysByCut[cutId] = {};
      }
      const dedupeKey = logId || (logDate + "|" + weightVal + "|" + note);
      if (seenKeysByCut[cutId][dedupeKey]) return;
      seenKeysByCut[cutId][dedupeKey] = true;

      logsByCutId[cutId].push({
        id: logId || ("w-" + new Date().getTime() + "-" + logsByCutId[cutId].length),
        date: logDate || byId[cutId].startDate || normalizeDateStr_(new Date()),
        weightGrams: weightVal,
        note: note
      });
    });

    Object.keys(logsByCutId).forEach(cutId => {
      const cut = byId[cutId];
      if (!cut) return;
      const sheetLogs = logsByCutId[cutId];
      const existingHist = Array.isArray(cut.history) ? cut.history : [];

      if (sheetLogs.length >= existingHist.length) {
        cut.history = sheetLogs;
      } else {
        const merged = [];
        const usedSheetIdx = {};
        existingHist.forEach(h => {
          const hDate = normalizeDateStr_(h.date);
          const hW = Number(h.weightGrams);
          const hNote = String(h.note || "").trim();
          const matchIdx = sheetLogs.findIndex((s, idx) =>
            !usedSheetIdx[idx] &&
            ((h.id && s.id && String(h.id) === String(s.id)) ||
             (normalizeDateStr_(s.date) === hDate && Number(s.weightGrams) === hW && String(s.note || "").trim() === hNote))
          );
          if (matchIdx !== -1) {
            usedSheetIdx[matchIdx] = true;
            merged.push(sheetLogs[matchIdx]);
          }
        });
        sheetLogs.forEach((s, idx) => {
          if (!usedSheetIdx[idx]) merged.push(s);
        });
        cut.history = merged;
      }
      recalculateCutFromHistory_(cut);
    });
  }

  payload.cuts = payload.cuts.filter(c => !c.isCompleted);
  return payload;
}

function syncVisibleTabs_(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const fridgeSh = getOrCreateTab_(ss, FRIDGE_SHEET_NAME);
  const activeSh = getOrCreateTab_(ss, "Active Cuts");
  const completedSh = getOrCreateTab_(ss, "Completed Cuts");
  const logSh = getOrCreateTab_(ss, "Weight Log");

  applySheetDesignOverride_(fridgeSh, activeSh, completedSh, logSh, payload);

  const allActive = Array.isArray(payload.cuts) ? payload.cuts : [];
  const fridgeCuts = allActive.filter(c => isFridgeCut_(c));
  const chamberCuts = allActive.filter(c => !isFridgeCut_(c));
  const completedCuts = Array.isArray(payload.completedCuts) ? payload.completedCuts : [];

  const maxFridgeClear = Math.max(fridgeSh.getLastRow(), FRIDGE_START_ROW + 25);
  if (maxFridgeClear >= FRIDGE_START_ROW) {
    fridgeSh.getRange(FRIDGE_START_ROW, 1, maxFridgeClear - FRIDGE_START_ROW + 1, 10)
      .clearContent().setBackground(null).setFontColor("#0f172a").setFontWeight("normal");
  }

  if (fridgeCuts.length > 0) {
    const fridgeRows = fridgeCuts.map((fc, idx) => {
      const r = FRIDGE_START_ROW + idx;
      const latestW = getLatestCutWeight_(fc);
      const brineW = Number(fc.brineWaterGrams) || 0;
      return [
        fc.id || "",
        fc.name || "",
        formatCureMethodLabel_(fc.cureMethod),
        fc.startDate || "",
        fc.readyDate || "",
        `=IF(E${r}="","",E${r}-TODAY())`,
        latestW > 0 ? latestW : "",
        brineW > 0 ? brineW : "",
        normalizeFridgeStatus_(fc.status),
        fc.notes || ""
      ];
    });
    fridgeSh.getRange(FRIDGE_START_ROW, 1, fridgeRows.length, 10).setValues(fridgeRows);

    fridgeRows.forEach((_, idx) => {
      const r = FRIDGE_START_ROW + idx;
      const rowBg = idx % 2 === 0 ? "#ffffff" : "#f8fafc";
      fridgeSh.getRange(r, 1, 1, 10)
        .setBackground(rowBg).setFontColor("#0f172a").setFontSize(10).setVerticalAlignment("middle");
      fridgeSh.getRange(r, 1).setFontFamily("JetBrains Mono").setFontSize(9).setFontColor("#64748b");
      fridgeSh.getRange(r, 2).setFontWeight("bold");
      fridgeSh.getRange(r, 3).setHorizontalAlignment("center").setFontWeight("bold").setBackground("#f0f9ff").setFontColor("#0369a1");
      fridgeSh.getRange(r, 4, 1, 2).setHorizontalAlignment("center").setNumberFormat("yyyy-mm-dd");
      fridgeSh.getRange(r, 6).setHorizontalAlignment("center").setFontWeight("bold").setNumberFormat('+0"d";-0"d";"Today"');
      fridgeSh.getRange(r, 7, 1, 2).setHorizontalAlignment("right").setFontWeight("bold").setNumberFormat("#,##0.0");
      fridgeSh.getRange(r, 9).setHorizontalAlignment("center").setFontWeight("bold").setBackground("#e0f2fe").setFontColor("#0369a1");
      fridgeSh.getRange(r, 10).setFontColor("#334155");
    });
  }

  const maxActiveClear = Math.max(activeSh.getLastRow(), ACTIVE_START_ROW + 25);
  if (maxActiveClear >= ACTIVE_START_ROW) {
    activeSh.getRange(ACTIVE_START_ROW, 1, maxActiveClear - ACTIVE_START_ROW + 1, 14)
      .clearContent().setBackground(null).setFontColor("#0f172a").setFontWeight("normal");
  }

  if (chamberCuts.length > 0) {
    const activeRows = chamberCuts.map((c, idx) => {
      const r = ACTIVE_START_ROW + idx;
      const minLoss = Number(c.targetMinLossPct ?? 30) / 100;
      const maxLoss = Number(c.targetMaxLossPct ?? 35) / 100;
      const midLoss = (minLoss + maxLoss) / 2;
      const zoneLabel = c.zone === "fermentation" ? "Fermentation" : "Curing";
      const currW = getLatestCutWeight_(c);
      const lastDateStr = getLatestLogDate_(c) || normalizeDateStr_(c.startDate) || normalizeDateStr_(new Date());

      return [
        c.id || "",
        c.name || "",
        zoneLabel,
        c.startDate || "",
        Number(c.startingWeightGrams) || 0,
        currW,
        `=IF(E${r}>0,(E${r}-F${r})/E${r},0)`,
        midLoss,
        `=E${r}*(1-H${r})`,
        `=MAX(0,F${r}-I${r})`,
        `=IF(AND(G${r}>0,DATEDIF(D${r},DATEVALUE("${lastDateStr}"),"D")>=1),G${r}/DATEDIF(D${r},DATEVALUE("${lastDateStr}"),"D"),0)`,
        `=IF(G${r}>=H${r},DATEVALUE("${lastDateStr}"),IF(K${r}>0,DATEVALUE("${lastDateStr}")+ROUND((H${r}-G${r})/K${r},0),""))`,
        c.status || (zoneLabel === "Fermentation" ? "Fermenting" : "Curing"),
        c.notes || ""
      ];
    });
    activeSh.getRange(ACTIVE_START_ROW, 1, activeRows.length, 14).setValues(activeRows);

    activeRows.forEach((rowVals, idx) => {
      const r = ACTIVE_START_ROW + idx;
      const isFerment = rowVals[2] === "Fermentation";
      const rowBg = idx % 2 === 0 ? "#ffffff" : "#f8fafc";
      activeSh.getRange(r, 1, 1, 14)
        .setBackground(rowBg).setFontColor("#0f172a").setFontSize(10).setVerticalAlignment("middle");
      activeSh.getRange(r, 1).setFontFamily("JetBrains Mono").setFontSize(9).setFontColor("#64748b");
      activeSh.getRange(r, 2).setFontWeight("bold");
      activeSh.getRange(r, 3).setHorizontalAlignment("center").setFontWeight("bold")
        .setBackground(isFerment ? "#fef3c7" : "#ecfdf5")
        .setFontColor(isFerment ? "#92400e" : "#047857");
      activeSh.getRange(r, 4).setHorizontalAlignment("center").setNumberFormat("yyyy-mm-dd");
      activeSh.getRange(r, 5, 1, 2).setHorizontalAlignment("right").setFontWeight("bold").setNumberFormat("#,##0.0");
      activeSh.getRange(r, 7, 1, 2).setHorizontalAlignment("center").setFontWeight("bold").setNumberFormat("0.0%");
      activeSh.getRange(r, 9, 1, 2).setHorizontalAlignment("right").setNumberFormat("#,##0.0");
      activeSh.getRange(r, 11).setHorizontalAlignment("center").setNumberFormat('0.00"%/d"');
      activeSh.getRange(r, 12).setHorizontalAlignment("center").setFontWeight("bold").setFontColor("#0369a1").setNumberFormat("yyyy-mm-dd");
      activeSh.getRange(r, 13).setHorizontalAlignment("center").setFontWeight("bold");
      activeSh.getRange(r, 14).setFontColor("#334155");
    });
  }

  const maxCompClear = Math.max(completedSh.getLastRow(), COMPLETED_START_ROW + 20);
  if (maxCompClear >= COMPLETED_START_ROW) {
    completedSh.getRange(COMPLETED_START_ROW, 1, maxCompClear - COMPLETED_START_ROW + 1, 10)
      .clearContent().setBackground(null).setFontColor("#0f172a").setFontWeight("normal");
  }

  if (completedCuts.length > 0) {
    const compRows = completedCuts.map((c, idx) => {
      const r = COMPLETED_START_ROW + idx;
      const minLoss = Number(c.targetMinLossPct ?? 30) / 100;
      const maxLoss = Number(c.targetMaxLossPct ?? 35) / 100;
      const midLoss = (minLoss + maxLoss) / 2;
      const finalW = getLatestCutWeight_(c);
      const initW = Number(c.startingWeightGrams) || (isFridgeCut_(c) ? finalW : 0);
      return [
        c.id || "",
        c.name || "",
        c.startDate || "",
        c.lastLogged || "",
        initW,
        finalW,
        `=IF(E${r}>0,(E${r}-F${r})/E${r},0)`,
        midLoss,
        "Completed",
        c.notes || ""
      ];
    });
    completedSh.getRange(COMPLETED_START_ROW, 1, compRows.length, 10).setValues(compRows);

    compRows.forEach((_, idx) => {
      const r = COMPLETED_START_ROW + idx;
      const rowBg = idx % 2 === 0 ? "#ffffff" : "#f8fafc";
      completedSh.getRange(r, 1, 1, 10)
        .setBackground(rowBg).setFontColor("#0f172a").setFontSize(10).setVerticalAlignment("middle");
      completedSh.getRange(r, 1).setFontFamily("JetBrains Mono").setFontSize(9).setFontColor("#64748b");
      completedSh.getRange(r, 2).setFontWeight("bold");
      completedSh.getRange(r, 3, 1, 2).setHorizontalAlignment("center").setNumberFormat("yyyy-mm-dd");
      completedSh.getRange(r, 5, 1, 2).setHorizontalAlignment("right").setNumberFormat("#,##0.0");
      completedSh.getRange(r, 7, 1, 2).setHorizontalAlignment("center").setFontWeight("bold").setNumberFormat("0.0%");
      completedSh.getRange(r, 9).setHorizontalAlignment("center").setFontWeight("bold").setBackground("#dcfce7").setFontColor("#166534");
      completedSh.getRange(r, 10).setFontColor("#334155");
    });
  }

  const maxLogClear = Math.max(logSh.getLastRow(), LOG_START_ROW + 50);
  if (maxLogClear >= LOG_START_ROW) {
    logSh.getRange(LOG_START_ROW, 1, maxLogClear - LOG_START_ROW + 1, 8)
      .clearContent().setBackground(null).setFontColor("#0f172a").setFontWeight("normal");
  }

  const allCuts = [...chamberCuts, ...completedCuts];
  const cutStartById = {};
  allCuts.forEach(c => {
    if (c && c.id) cutStartById[c.id] = Number(c.startingWeightGrams) || 0;
  });

  const logRows = [];
  allCuts.forEach(c => {
    const startW = Number(c.startingWeightGrams) || 0;
    (c.history || []).forEach((h, i) => {
      const r = LOG_START_ROW + logRows.length;
      const w = Number(h.weightGrams) || 0;
      logRows.push([
        h.id || `${c.id}-w${i + 1}`,
        c.id,
        c.name,
        h.date || "",
        w,
        startW > 0 ? `=MAX(0,${startW}-E${r})` : 0,
        startW > 0 ? `=IF(${startW}>0,MAX(0,(${startW}-E${r})/${startW}),0)` : 0,
        h.note || ""
      ]);
    });
  });

  if (logRows.length > 0) {
    logSh.getRange(LOG_START_ROW, 1, logRows.length, 8).setValues(logRows);
    logRows.forEach((_, idx) => {
      const r = LOG_START_ROW + idx;
      const rowBg = idx % 2 === 0 ? "#ffffff" : "#f8fafc";
      logSh.getRange(r, 1, 1, 8)
        .setBackground(rowBg).setFontColor("#0f172a").setFontSize(10).setVerticalAlignment("middle");
      logSh.getRange(r, 1, 1, 2).setFontFamily("JetBrains Mono").setFontSize(9).setFontColor("#64748b");
      logSh.getRange(r, 3).setFontWeight("bold");
      logSh.getRange(r, 4).setHorizontalAlignment("center").setNumberFormat("yyyy-mm-dd");
      logSh.getRange(r, 5, 1, 2).setHorizontalAlignment("right").setFontWeight("bold").setNumberFormat("#,##0.0");
      logSh.getRange(r, 7).setHorizontalAlignment("center").setFontWeight("bold").setNumberFormat("0.0%");
      logSh.getRange(r, 8).setFontColor("#334155");
    });
  }

  [fridgeSh, activeSh, completedSh, logSh].forEach(sh => {
    if (sh) sh.setHiddenGridlines(false);
  });
}

function buildResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheetUrl = ss.getUrl();
    let payload = readStoredPayload_();
    if (payload) {
      payload = mergeSheetEditsIntoPayload_(payload);
      writeStoredPayload_(payload);
      syncVisibleTabs_(payload);
    }
    return buildResponse_({
      ok: true,
      syncedAt: (payload && payload.syncedAt) || new Date().toISOString(),
      sheetUrl: sheetUrl,
      payload: payload
    });
  } catch (err) {
    return buildResponse_({ ok: false, error: err.message });
  }
}

function doPost(e) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheetUrl = ss.getUrl();
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : "{}";
    const body = JSON.parse(raw);
    const payload = body.payload || body;

    if (!payload || !Array.isArray(payload.cuts)) {
      return buildResponse_({ ok: false, error: "Invalid payload: missing cuts array" });
    }

    payload.syncedAt = payload.syncedAt || new Date().toISOString();
    writeStoredPayload_(payload);
    syncVisibleTabs_(payload);

    return buildResponse_({
      ok: true,
      syncedAt: payload.syncedAt,
      sheetUrl: sheetUrl,
      activeCuts: payload.cuts.length,
      completedCuts: (payload.completedCuts || []).length
    });
  } catch (err) {
    return buildResponse_({ ok: false, error: err.message });
  }
}