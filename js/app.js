// Curing Chamber, EQ Fridge & Fermentation Control — Frontend Logic
// Loads ./apps_script/Code.gs directly as single source of truth

(function () {
  const BRIDGE_CFG_KEY = 'curing_chamber_sheet_bridge_cfg_v1';
  const MOBILE_CHAMBER_ORDER = ['fridge', 'curing', 'fermentation'];

  const APPS_SCRIPT_INSTRUCTIONS = [
    '// 1. Paste this code into Extensions -> Apps Script in your Google Sheet',
    '// 2. Click Deploy -> New deployment -> Web app',
    '// 3. Set "Execute as: Me" and "Who has access: Anyone", then copy the /exec URL',
    '',
  ].join('\n');

  async function loadAppsScriptSource() {
    const res = await fetch('./apps_script/Code.gs', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rawCode = (await res.text()).trim();
    if (rawCode.startsWith('// 1. Paste this code into Extensions')) {
      return rawCode;
    }
    return `${APPS_SCRIPT_INSTRUCTIONS}${rawCode}`;
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function formatOffsetIsoDate(offsetDays = 0) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function todayIsoDate() {
    return formatOffsetIsoDate(0);
  }

  function nowIsoTimestamp(offsetHours = 0) {
    const now = new Date(Date.now() + offsetHours * 3600000);
    return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}T${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
  }

  function formatLocalSyncStamp(dateObj = new Date()) {
    return `${dateObj.getFullYear()}-${pad2(dateObj.getMonth() + 1)}-${pad2(dateObj.getDate())} ${pad2(dateObj.getHours())}:${pad2(dateObj.getMinutes())}:${pad2(dateObj.getSeconds())}`;
  }

  function parseDateFlexible(raw) {
    if (!raw) return null;
    const str = String(raw).trim();
    const isoFull = str.match(/^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})(?::(\d{2}))?/);
    if (isoFull) {
      return new Date(
        Number(isoFull[1]),
        Number(isoFull[2]) - 1,
        Number(isoFull[3]),
        Number(isoFull[4]),
        Number(isoFull[5]),
        Number(isoFull[6] || 0)
      );
    }
    const dateOnly = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (dateOnly) {
      return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]), 8, 0, 0);
    }
    const parsed = new Date(str);
    return isNaN(parsed.getTime()) ? null : parsed;
  }

  function toDatetimeLocalValue(raw) {
    const d = parseDateFlexible(raw);
    if (!d) return '';
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function formatShortDateTime(dateObj) {
    if (!(dateObj instanceof Date) || isNaN(dateObj.getTime())) return '—';
    return dateObj.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }

  function parseIsoDateOnly(dateStr) {
    if (!dateStr) return null;
    const m = String(dateStr).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function formatShortSlashedDate(dateObj) {
    if (!(dateObj instanceof Date) || isNaN(dateObj.getTime())) return '';
    return `${pad2(dateObj.getDate())}/${pad2(dateObj.getMonth() + 1)}/${String(dateObj.getFullYear()).slice(-2)}`;
  }

  function formatCureMethodName(method) {
    const m = String(method || '').toLowerCase();
    if (m === 'wet_brine') return 'Wet Brine';
    if (m === 'dry_cure') return 'Dry Salt Cure';
    return 'EQ Vacuum';
  }

  function normalizeFridgeStatus(rawStatus) {
    const s = String(rawStatus || '').trim().toLowerCase();
    if (s.includes('post') || s === 'eq_post_cure') return 'Post-Cure EQ';
    if (s.includes('mid') || s === 'eq_mid_cure') return 'Mid-Cure EQ';
    return 'Fridge Curing';
  }

  function isFridgeItem(item) {
    return Boolean(item && (item.stage === 'fridge' || item.zone === 'fridge'));
  }

  function getItemZone(item) {
    if (!item) return '';
    return isFridgeItem(item) ? 'fridge' : (item.zone || 'curing');
  }

  function getLatestCutWeight(item) {
    if (!item) return 0;
    if (Array.isArray(item.history) && item.history.length > 0) {
      const lastEntry = item.history[item.history.length - 1];
      const histW = Number(lastEntry.weightGrams);
      if (!isNaN(histW) && histW > 0) return histW;
    }
    const currW = Number(item.currentWeight);
    if (!isNaN(currW) && currW > 0) return currW;
    const greenW = Number(item.greenWeightGrams);
    if (!isNaN(greenW) && greenW > 0) return greenW;
    return Number(item.startWeight) || 0;
  }

  function normalizeCutSilhouette(rawType, name = '') {
    const t = String(rawType || '').trim().toLowerCase();
    if (t === 'fish' || t === 'salmon') return 'fish';
    if (t === 'tenderloin') return 'tenderloin';
    if (t === 'pork_leg' || t === 'pork-leg' || t === 'leg') return 'pork_leg';
    if (t === 'salami') return 'salami';
    if (t === 'coppa' || t === 'whole_muscle' || t === 'whole-muscle') return 'coppa';

    const n = String(name || '').toLowerCase();
    if (n.includes('salmon') || n.includes('fish') || n.includes('trout') || n.includes('tuna') || n.includes('swordfish') || n.includes('mackerel') || n.includes('gravlax')) return 'fish';
    if (n.includes('tenderloin') || n.includes('lonza') || n.includes('lamb loin') || n.includes('chicken roll')) return 'tenderloin';
    if (n.includes('leg') || n.includes('ham') || n.includes('speck') || n.includes('bresaola')) return 'pork_leg';
    if (
      n.includes('salami') ||
      n.includes('stick') ||
      n.includes('soppressata') ||
      n.includes('finocchiona') ||
      n.includes('chorizo') ||
      n.includes('saucisson') ||
      n.includes('fuet') ||
      n.includes('cacciatore') ||
      n.includes('landjäger')
    ) return 'salami';
    return 'coppa';
  }

  async function commitStateChange(msg) {
    if (msg) refreshPayloadPreview(msg);
    renderAll();
    if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
      await pushToSheetBridge();
    }
  }

  function applyZoneMoveState(item, destZone) {
    if (!item) return;
    if (destZone === 'fermentation') {
      const restoredStart = item.lastFermentationStartedAt || nowIsoTimestamp();
      item.status = 'active';
      item.stage = 'chamber';
      item.zone = 'fermentation';
      item.fermentationStartedAt = restoredStart;
      item.lastFermentationStartedAt = restoredStart;
      item.location = `Fermentation Chamber (${state.fermentTempRange || '20–24°C'}, ${state.fermentHumidityRange || '85–90% RH'})`;
      item.sheetStatus = 'Fermenting';
    } else if (destZone === 'curing') {
      if (item.fermentationStartedAt) {
        item.lastFermentationStartedAt = item.fermentationStartedAt;
      }
      item.status = 'active';
      item.stage = 'chamber';
      item.zone = 'curing';
      item.fermentationStartedAt = '';
      item.location = `Curing Chamber (${state.curingTempRange || '10–15°C'}, ${state.curingHumidityRange || '70–80% RH'})`;
      item.sheetStatus = 'Curing';
    }
  }

  function reorderItemsInState(draggedId, targetId, destZone, insertAfter = false) {
    if (!draggedId || draggedId === targetId) return false;
    const fromIdx = state.items.findIndex((i) => i.id === draggedId);
    if (fromIdx === -1) return false;

    const [draggedItem] = state.items.splice(fromIdx, 1);
    draggedItem.manualOrder = true;
    if (destZone) {
      applyZoneMoveState(draggedItem, destZone);
    }

    if (targetId) {
      const targetIdx = state.items.findIndex((i) => i.id === targetId);
      if (targetIdx !== -1) {
        const insertAt = insertAfter ? targetIdx + 1 : targetIdx;
        state.items.splice(insertAt, 0, draggedItem);
        return true;
      }
    }

    const activeZone = getItemZone(draggedItem);
    let lastZoneIdx = -1;
    state.items.forEach((it, idx) => {
      if (it.status === 'active' && getItemZone(it) === activeZone) {
        lastZoneIdx = idx;
      }
    });
    if (lastZoneIdx !== -1) {
      state.items.splice(lastZoneIdx + 1, 0, draggedItem);
    } else {
      state.items.push(draggedItem);
    }
    return true;
  }

  function clearDragIndicators() {
    document.querySelectorAll('.drag-over-zone, .drag-over-before, .drag-over-after, .drag-over-trash, .dragging-cut-card').forEach((el) => {
      el.classList.remove('drag-over-zone', 'drag-over-before', 'drag-over-after', 'drag-over-trash', 'dragging-cut-card');
    });
  }

  async function handleCardDrop(sourceId, targetZone, targetCardId = '', insertAfter = false) {
    const item = state.items.find((i) => i.id === sourceId);
    if (!item || !targetZone) return;

    const fromZone = getItemZone(item);

    if (fromZone === targetZone) {
      if (targetCardId && targetCardId === sourceId) return;
      const moved = reorderItemsInState(sourceId, targetCardId, targetZone, insertAfter);
      if (moved) {
        state.selectedId = item.id;
        await commitStateChange(`Reordered "${item.name}"`);
      }
      return;
    }

    if (fromZone === 'fridge' && (targetZone === 'curing' || targetZone === 'fermentation')) {
      openPrepHangModal(item.id);
      const zoneSelectEl = document.getElementById('prep-hang-zone');
      if (zoneSelectEl) zoneSelectEl.value = targetZone;
      return;
    }

    if (
      (fromZone === 'curing' && targetZone === 'fermentation') ||
      (fromZone === 'fermentation' && targetZone === 'curing')
    ) {
      reorderItemsInState(sourceId, targetCardId, targetZone, insertAfter);
      state.selectedId = item.id;
      const label = targetZone === 'fermentation' ? 'Fermentation Chamber' : 'Curing Chamber';
      await commitStateChange(`Moved "${item.name}" to ${label}`);
      return;
    }

    if ((fromZone === 'curing' || fromZone === 'fermentation') && targetZone === 'fridge') {
      openPullActionModal(item, 'eq_mid_cure');
    }
  }

  const TRASH_ICON_SVG = `
    <svg class="w-4 h-4 text-rose-400 pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M19 6l-1 14H6L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
    </svg>
  `;

  function ensureChamberBottomTrashZones() {
    const targets = [
      { containerId: 'fridge-shelf-container', zoneName: 'fridge' },
      { containerId: 'curing-rack-container', zoneName: 'curing' },
      { containerId: 'ferment-rack-container', zoneName: 'fermentation' },
    ];

    targets.forEach(({ containerId, zoneName }) => {
      const container = document.getElementById(containerId);
      if (!container || !container.parentNode) return;

      const dropId = `chamber-trash-zone-${zoneName}`;
      let dropEl = document.getElementById(dropId);
      if (!dropEl) {
        dropEl = document.createElement('div');
        dropEl.id = dropId;
        dropEl.setAttribute('data-chamber-trash-zone', zoneName);
        dropEl.setAttribute('aria-label', 'Delete cut');
        dropEl.className =
          'mt-2.5 h-9 w-full rounded-xl border border-rose-500/35 bg-rose-950/20 hover:bg-rose-950/35 flex items-center justify-center transition select-none';
        dropEl.innerHTML = TRASH_ICON_SVG;
        container.insertAdjacentElement('afterend', dropEl);
      }
    });
  }

  function getTrashDropElements() {
    ensureChamberBottomTrashZones();
    return Array.from(document.querySelectorAll('[data-chamber-trash-zone], #trash-drop-zone, #btn-delete-selected-cut'));
  }

  const ZONE_CONTAINERS = [
    { id: 'fridge-shelf-container', zone: 'fridge' },
    { id: 'curing-rack-container', zone: 'curing' },
    { id: 'ferment-rack-container', zone: 'fermentation' },
  ];

  let pointerDragState = null;
  let suppressCardClickUntil = 0;
  let pointerAutoScrollRafId = null;
  let activeMobileTab = 'fridge';
  let mobileLoggerPopupOpen = false;
  let edgeSwitchTimer = null;
  let pendingEdgeDir = 0;

  function isMobileTabViewport() {
    return window.innerWidth < 1024;
  }

  function applyMobileLayoutState() {
    const isMobile = isMobileTabViewport();
    document.body.classList.toggle('mobile-tab-mode', isMobile);

    const zonesColumn = document.querySelector('#app > div.grid > div.lg\\:col-span-7');
    const loggerSection = document.getElementById('weight-logger-section');
    const chamberSections = [
      { zone: 'fridge', el: document.querySelector('section[aria-label="Cold EQ Fridge Equilibrium Cure and Wet Brine"]') },
      { zone: 'curing', el: document.querySelector('section[aria-label="Curing Chamber"]') },
      { zone: 'fermentation', el: document.querySelector('section[aria-label="Fermentation Chamber"]') },
    ];

    if (zonesColumn) {
      zonesColumn.classList.toggle('mobile-zone-host', isMobile);
    }

    chamberSections.forEach(({ zone, el }) => {
      if (!el) return;
      el.classList.toggle('mobile-active-chamber', isMobile && activeMobileTab === zone);
    });

    if (loggerSection) {
      loggerSection.classList.toggle('mobile-popup-open', isMobile && mobileLoggerPopupOpen);
    }

    document.querySelectorAll('#mobile-bottom-bar .mobile-tab-btn').forEach((btn) => {
      const tab = btn.getAttribute('data-mobile-tab');
      const isSelected = tab === 'logger' ? mobileLoggerPopupOpen : (!mobileLoggerPopupOpen && activeMobileTab === tab);
      btn.classList.toggle('is-active', Boolean(isSelected));
    });
  }

  function setMobileTab(tabName) {
    if (tabName === 'logger') {
      mobileLoggerPopupOpen = !mobileLoggerPopupOpen;
    } else if (MOBILE_CHAMBER_ORDER.includes(tabName)) {
      activeMobileTab = tabName;
      mobileLoggerPopupOpen = false;
    }
    applyMobileLayoutState();
  }

  function switchChamberByEdgeDirection(dir) {
    const idx = MOBILE_CHAMBER_ORDER.indexOf(activeMobileTab);
    const baseIdx = idx === -1 ? 0 : idx;
    const nextIdx = (baseIdx + dir + MOBILE_CHAMBER_ORDER.length) % MOBILE_CHAMBER_ORDER.length;
    activeMobileTab = MOBILE_CHAMBER_ORDER[nextIdx];
    mobileLoggerPopupOpen = false;
    applyMobileLayoutState();
    renderChamberRacks();
  }

  function updateEdgeDragSwitch(clientX, cutId) {
    if (!isMobileTabViewport()) return;
    const vw = window.innerWidth || document.documentElement.clientWidth || 390;
    const edgeZonePx = 42;
    const leftEl = document.getElementById('edge-drop-left');
    const rightEl = document.getElementById('edge-drop-right');

    document.body.classList.add('is-dragging-cut');

    let dir = 0;
    if (clientX <= edgeZonePx) dir = -1;
    else if (clientX >= vw - edgeZonePx) dir = 1;

    leftEl?.classList.toggle('is-hot', dir === -1);
    rightEl?.classList.toggle('is-hot', dir === 1);

    document.querySelectorAll('#mobile-bottom-bar .mobile-tab-btn').forEach((btn) => {
      const tab = btn.getAttribute('data-mobile-tab');
      const idx = MOBILE_CHAMBER_ORDER.indexOf(activeMobileTab);
      const targetIdx = dir !== 0 ? (idx + dir + MOBILE_CHAMBER_ORDER.length) % MOBILE_CHAMBER_ORDER.length : -1;
      btn.classList.toggle('edge-target-hover', targetIdx !== -1 && tab === MOBILE_CHAMBER_ORDER[targetIdx]);
    });

    if (dir !== pendingEdgeDir) {
      pendingEdgeDir = dir;
      if (edgeSwitchTimer) {
        clearTimeout(edgeSwitchTimer);
        edgeSwitchTimer = null;
      }
      if (dir !== 0) {
        edgeSwitchTimer = setTimeout(() => {
          switchChamberByEdgeDirection(dir);
          if (pointerDragState && pointerDragState.active) {
            pointerDragState.placement = findDropPlacementAtPoint(
              pointerDragState.lastClientX,
              pointerDragState.lastClientY,
              cutId
            );
            updatePointerDropHighlights(pointerDragState.placement);
          }
        }, 420);
      }
    }
  }

  function clearEdgeDragSwitch() {
    pendingEdgeDir = 0;
    if (edgeSwitchTimer) {
      clearTimeout(edgeSwitchTimer);
      edgeSwitchTimer = null;
    }
    document.body.classList.remove('is-dragging-cut');
    document.getElementById('edge-drop-left')?.classList.remove('is-hot');
    document.getElementById('edge-drop-right')?.classList.remove('is-hot');
    document.querySelectorAll('#mobile-bottom-bar .mobile-tab-btn').forEach((btn) => {
      btn.classList.remove('edge-target-hover');
    });
  }

  function stopPointerAutoScroll() {
    if (pointerAutoScrollRafId !== null) {
      cancelAnimationFrame(pointerAutoScrollRafId);
      pointerAutoScrollRafId = null;
    }
  }

  function findDropPlacementAtPoint(clientX, clientY, draggedId) {
    const padTrash = 16;
    for (const trashEl of getTrashDropElements()) {
      const r = trashEl.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (
        clientX >= r.left - padTrash &&
        clientX <= r.right + padTrash &&
        clientY >= r.top - padTrash &&
        clientY <= r.bottom + padTrash
      ) {
        return {
          zone: 'trash',
          overTrash: true,
          trashEl,
          zoneEl: null,
          targetCard: null,
          targetCardId: '',
          insertAfter: true,
        };
      }
    }

    let matchedZone = null;
    for (const z of ZONE_CONTAINERS) {
      const el = document.getElementById(z.id);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const padY = 18;
      if (clientX >= r.left && clientX <= r.right && clientY >= r.top - padY && clientY <= r.bottom + padY) {
        matchedZone = { ...z, el, rect: r };
        break;
      }
    }

    if (!matchedZone) {
      return {
        zone: '',
        overTrash: false,
        trashEl: null,
        zoneEl: null,
        targetCard: null,
        targetCardId: '',
        insertAfter: true,
      };
    }

    const candidateCards = Array.from(
      matchedZone.el.querySelectorAll('.fridge-cut-card[data-fridge-item-id], .rack-item-card[data-item-id]')
    ).filter((c) => (c.getAttribute('data-fridge-item-id') || c.getAttribute('data-item-id')) !== draggedId);

    let bestCard = null;
    let bestCardId = '';
    let bestInsertAfter = true;
    let bestScore = Infinity;

    candidateCards.forEach((c) => {
      const r = c.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const dx = clientX - cx;
      const dy = clientY - cy;
      const score = Math.hypot(dx, dy * 1.45);
      if (score < bestScore) {
        bestScore = score;
        bestCard = c;
        bestCardId = c.getAttribute('data-fridge-item-id') || c.getAttribute('data-item-id') || '';
        bestInsertAfter = clientX >= cx;
      }
    });

    return {
      zone: matchedZone.zone,
      overTrash: false,
      trashEl: null,
      zoneEl: matchedZone.el,
      targetCard: bestCard,
      targetCardId: bestCardId,
      insertAfter: bestInsertAfter,
    };
  }

  function updatePointerDropHighlights(placement) {
    document.querySelectorAll('.drag-over-zone, .drag-over-before, .drag-over-after, .drag-over-trash').forEach((el) => {
      el.classList.remove('drag-over-zone', 'drag-over-before', 'drag-over-after', 'drag-over-trash');
    });

    if (placement && placement.overTrash && placement.trashEl) {
      placement.trashEl.classList.add('drag-over-trash');
      return;
    }

    if (placement && placement.zoneEl) {
      placement.zoneEl.classList.add('drag-over-zone');
    }
    if (placement && placement.targetCard) {
      placement.targetCard.classList.add(placement.insertAfter ? 'drag-over-after' : 'drag-over-before');
    }
  }

  function stepPointerAutoScroll() {
    if (!pointerDragState || !pointerDragState.active) {
      stopPointerAutoScroll();
      return;
    }

    const edgeThreshold = 84;
    const maxStep = 18;
    const vh = window.innerHeight || document.documentElement.clientHeight || 800;
    const y = pointerDragState.lastClientY;
    let deltaY = 0;

    if (y < edgeThreshold) {
      const ratio = (edgeThreshold - y) / edgeThreshold;
      deltaY = -Math.max(3, Math.round(ratio * maxStep));
    } else if (y > vh - edgeThreshold) {
      const ratio = (y - (vh - edgeThreshold)) / edgeThreshold;
      deltaY = Math.max(3, Math.round(ratio * maxStep));
    }

    if (deltaY !== 0) {
      const prevScrollY = window.scrollY;
      window.scrollBy({ top: deltaY, left: 0, behavior: 'auto' });
      const actualDelta = window.scrollY - prevScrollY;
      if (actualDelta !== 0) {
        const placement = findDropPlacementAtPoint(
          pointerDragState.lastClientX,
          pointerDragState.lastClientY,
          pointerDragState.cutId
        );
        pointerDragState.placement = placement;
        updatePointerDropHighlights(placement);
      }
    }

    pointerAutoScrollRafId = requestAnimationFrame(stepPointerAutoScroll);
  }

  function finishPointerDrag(commitDrop) {
    stopPointerAutoScroll();
    clearEdgeDragSwitch();
    const current = pointerDragState;
    pointerDragState = null;

    if (!current) return;

    if (current.cardEl) {
      current.cardEl.classList.remove('dragging-cut-card');
    }
    clearDragIndicators();

    if (current.active) {
      suppressCardClickUntil = Date.now() + 300;
      if (commitDrop && current.placement) {
        if (current.placement.overTrash) {
          requestDeleteCutModal(current.cutId);
        } else {
          const targetZone = current.placement.zone || (isMobileTabViewport() ? activeMobileTab : '');
          if (targetZone) {
            handleCardDrop(
              current.cutId,
              targetZone,
              current.placement.targetCardId,
              current.placement.insertAfter
            );
          }
        }
      }
    }
  }

  function enhanceCardsWithDragAndDrop() {
    const cardSelector = '.fridge-cut-card[data-fridge-item-id], .rack-item-card[data-item-id]';
    document.querySelectorAll(cardSelector).forEach((card) => {
      const cutId = card.getAttribute('data-fridge-item-id') || card.getAttribute('data-item-id');
      if (!cutId) return;

      card.setAttribute('draggable', 'false');
      card.style.touchAction = 'pan-y';

      card.addEventListener(
        'click',
        (e) => {
          if (Date.now() < suppressCardClickUntil) {
            e.preventDefault();
            e.stopPropagation();
          }
        },
        true
      );

      card.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        if (e.target.closest('button')) return;
        const item = state.items.find((i) => i.id === cutId);
        if (!item) return;

        pointerDragState = {
          pointerId: e.pointerId,
          cutId: item.id,
          cardEl: card,
          startX: e.clientX,
          startY: e.clientY,
          lastClientX: e.clientX,
          lastClientY: e.clientY,
          active: false,
          placement: null,
        };
      });
    });
  }

  function bindPointerDragListeners() {
    document.addEventListener('pointermove', (e) => {
      if (!pointerDragState || e.pointerId !== pointerDragState.pointerId) return;

      pointerDragState.lastClientX = e.clientX;
      pointerDragState.lastClientY = e.clientY;

      const movedDist = Math.hypot(e.clientX - pointerDragState.startX, e.clientY - pointerDragState.startY);
      if (!pointerDragState.active && movedDist >= 6) {
        pointerDragState.active = true;
        suppressCardClickUntil = Date.now() + 600;
        if (pointerDragState.cardEl) {
          pointerDragState.cardEl.classList.add('dragging-cut-card');
        }
        if (pointerAutoScrollRafId === null) {
          pointerAutoScrollRafId = requestAnimationFrame(stepPointerAutoScroll);
        }
      }

      if (!pointerDragState.active) return;

      if (e.cancelable) e.preventDefault();
      updateEdgeDragSwitch(e.clientX, pointerDragState.cutId);
      const placement = findDropPlacementAtPoint(e.clientX, e.clientY, pointerDragState.cutId);
      pointerDragState.placement = placement;
      updatePointerDropHighlights(placement);
    });

    document.addEventListener('pointerup', (e) => {
      if (!pointerDragState || e.pointerId !== pointerDragState.pointerId) return;
      finishPointerDrag(true);
    });

    document.addEventListener('pointercancel', (e) => {
      if (!pointerDragState || e.pointerId !== pointerDragState.pointerId) return;
      finishPointerDrag(false);
    });
  }

  function computeVisualDimensions(item) {
    const silhouette = normalizeCutSilhouette(item.cutType || item.type, item.name);
    const weightRef = Math.max(150, Number(item.startWeight || item.currentWeight || item.greenWeightGrams || 500));
    const weightNorm = Math.min(1, Math.max(0, (weightRef - 250) / 2250));
    const scale = 0.82 + weightNorm * 0.42;

    let widthPx = Math.round(44 * scale);
    let heightPx = Math.round(74 * scale);
    let cssClass = 'cut-coppa';

    if (silhouette === 'tenderloin') {
      cssClass = 'cut-tenderloin';
      widthPx = Math.round(18 * scale);
      heightPx = Math.round(84 * scale);
    } else if (silhouette === 'pork_leg') {
      cssClass = 'cut-pork-leg';
      widthPx = Math.round(58 * scale);
      heightPx = Math.round(86 * scale);
    } else if (silhouette === 'salami') {
      cssClass = 'cut-salami';
      widthPx = Math.round(24 * scale);
      heightPx = Math.round(78 * scale);
    } else if (silhouette === 'fish') {
      cssClass = 'cut-fish';
      widthPx = Math.round(52 * scale);
      heightPx = Math.round(64 * scale);
    }

    const hookLinePx = Math.max(8, Math.round(18 - (scale - 0.82) * 14));

    return {
      silhouette,
      cssClass,
      widthPx,
      heightPx,
      hookLinePx,
    };
  }

  function computeFridgeScheduleInfo(item) {
    const readyObj = parseIsoDateOnly(item.readyDate);
    const todayObj = parseIsoDateOnly(todayIsoDate());

    if (!readyObj || !todayObj) {
      return {
        daysRemaining: null,
        countdownLabel: 'EQ Active',
        tone: 'sky',
      };
    }

    const daysRemaining = Math.round((readyObj - todayObj) / 86400000);
    if (daysRemaining > 0) {
      return {
        daysRemaining,
        countdownLabel: `${daysRemaining}d left`,
        tone: 'sky',
      };
    }
    if (daysRemaining === 0) {
      return {
        daysRemaining: 0,
        countdownLabel: 'Ready today',
        tone: 'emerald',
      };
    }
    return {
      daysRemaining,
      countdownLabel: `+${Math.abs(daysRemaining)}d past`,
      tone: 'amber',
    };
  }

  function computeFermentationInfo(item) {
    if (item.zone !== 'fermentation') return null;
    const startObj = parseDateFlexible(item.fermentationStartedAt || item.lastFermentationStartedAt || item.startDate);
    if (!startObj) {
      return {
        elapsedHours: 0,
        window48hText: '—',
        window72hText: '—',
        badgeText: '0.0h / 48–72h',
        statusLabel: 'Awaiting start timestamp',
        tone: 'amber',
      };
    }

    const nowMs = Date.now();
    const elapsedHours = Math.max(0, (nowMs - startObj.getTime()) / 3600000);
    const date48 = new Date(startObj.getTime() + 48 * 3600000);
    const date72 = new Date(startObj.getTime() + 72 * 3600000);

    let badgeText = `${elapsedHours.toFixed(1)}h / 48–72h`;
    let statusLabel = `${Math.max(0, 48 - elapsedHours).toFixed(1)}h until 48h window`;
    let tone = 'sky';

    if (elapsedHours >= 48 && elapsedHours <= 72) {
      statusLabel = `In 48–72h window (${(72 - elapsedHours).toFixed(1)}h left before 72h)`;
      tone = 'emerald';
    } else if (elapsedHours > 72) {
      statusLabel = `Past 72h by ${(elapsedHours - 72).toFixed(1)}h — transfer to curing`;
      tone = 'rose';
    }

    return {
      elapsedHours,
      startedText: formatShortDateTime(startObj),
      window48hText: formatShortDateTime(date48),
      window72hText: formatShortDateTime(date72),
      badgeText,
      statusLabel,
      tone,
    };
  }

  function resolveActualWeight(cut) {
    if (Array.isArray(cut.history) && cut.history.length > 0) {
      const lastEntry = cut.history[cut.history.length - 1];
      const w = Number(lastEntry.weightGrams);
      if (!isNaN(w) && w > 0) return w;
    }
    if (typeof cut.currentWeight === 'number' && !isNaN(cut.currentWeight) && cut.currentWeight > 0) {
      return Number(cut.currentWeight);
    }
    return Number(cut.startingWeightGrams) || 0;
  }

  function resolveLastDate(cut) {
    if (Array.isArray(cut.history) && cut.history.length > 0) {
      const lastEntry = cut.history[cut.history.length - 1];
      if (lastEntry.date) return String(lastEntry.date).slice(0, 10);
    }
    return cut.startDate || '';
  }

  function recalculateCutFromHistory(item) {
    const hist = Array.isArray(item.history) ? item.history : [];
    if (hist.length > 0) {
      const lastEntry = hist[hist.length - 1];
      const w = Number(lastEntry.weightGrams);
      item.currentWeight = (!isNaN(w) && w > 0) ? w : (Number(item.startWeight) || 0);
      item.lastLogged = lastEntry.date ? String(lastEntry.date).slice(0, 10) : (item.startDate || '');
    } else {
      item.currentWeight = Number(item.startWeight) || 0;
      item.lastLogged = item.startDate || '';
    }
  }

  function moveCutToFridgeWithLatestWeight(item, { mode = 'eq_mid_cure', days = 7, readyDate = '', notes = '' } = {}) {
    if (!item) return;
    const latestWeight = getLatestCutWeight(item);
    const startStr = todayIsoDate();
    const computedReady = readyDate || formatOffsetIsoDate(Math.max(1, Number(days) || 7));

    if (item.zone === 'fermentation' && item.fermentationStartedAt) {
      item.lastFermentationStartedAt = item.fermentationStartedAt;
    }

    item.status = 'active';
    item.stage = 'fridge';
    item.zone = 'fridge';
    item.fermentationStartedAt = '';
    item.location = 'EQ Fridge (2–4°C)';
    item.sheetStatus = normalizeFridgeStatus(mode === 'eq_post_cure' ? 'Post-Cure EQ' : 'Mid-Cure EQ');
    item.startDate = startStr;
    item.lastLogged = startStr;
    item.readyDate = computedReady;

    if (latestWeight > 0) {
      item.currentWeight = latestWeight;
      item.greenWeightGrams = latestWeight;
    }

    if (notes) {
      item.notes = notes;
    }
  }

  function createEmptyState() {
    return {
      curingTempRange: '10–15°C',
      curingHumidityRange: '70–80% RH',
      fermentTempRange: '20–24°C',
      fermentHumidityRange: '85–90% RH',
      syncedAt: '',
      selectedId: '',
      completedExpanded: true,
      fridgeSummaryExpanded: false,
      curingSummaryExpanded: false,
      fermentSummaryExpanded: false,
      items: [],
    };
  }

  function buildStateFromSheetPayload(payload) {
    const env = (payload && payload.environment) || {};
    const cuts = Array.isArray(payload && payload.cuts) ? payload.cuts : [];
    const completed = Array.isArray(payload && payload.completedCuts) ? payload.completedCuts : [];

    const mapCutToItem = (c, isComp) => {
      const isFridge = isFridgeItem(c);
      const startW = Number(c.startingWeightGrams) || 0;
      const currW = resolveActualWeight(c);
      const minLoss = Number(c.targetMinLossPct ?? 30);
      const maxLoss = Number(c.targetMaxLossPct ?? 35);
      const silhouette = normalizeCutSilhouette(c.cutType || c.type, c.name);
      const zone = isFridge ? 'fridge' : (c.zone || 'curing');
      const stage = isFridge ? 'fridge' : 'chamber';
      const fermStart = c.fermentationStartedAt || (zone === 'fermentation' && c.startDate ? `${String(c.startDate).slice(0, 10)}T08:00:00` : '');
      const lastFermStart = c.lastFermentationStartedAt || fermStart || '';
      const rawGreenW = Number(c.greenWeightGrams) || 0;
      const effectiveGreenW = isFridge && currW > 0 ? currW : rawGreenW;

      return {
        id: c.id,
        name: c.name,
        stage,
        zone,
        cureMethod: c.cureMethod || 'eq_vacuum',
        readyDate: c.readyDate || '',
        greenWeightGrams: effectiveGreenW,
        brineWaterGrams: Number(c.brineWaterGrams) || 0,
        location: c.location || (isFridge
          ? 'EQ Fridge (2–4°C)'
          : zone === 'fermentation'
          ? 'Fermentation Chamber (20–24°C, 85–90% RH)'
          : 'Curing Chamber (10–15°C, 70–80% RH)'),
        cutType: silhouette,
        type: silhouette === 'tenderloin' ? 'tenderloin' : silhouette === 'salami' ? 'salami' : 'whole-muscle',
        startDate: c.startDate || '',
        chamberStartDate: c.chamberStartDate || (!isFridge ? (c.startDate || '') : ''),
        fermentationStartedAt: zone === 'fermentation' ? fermStart : '',
        lastFermentationStartedAt: lastFermStart,
        startWeight: startW,
        currentWeight: currW > 0 ? currW : effectiveGreenW,
        lastLogged: resolveLastDate(c),
        targetLossMin: minLoss,
        targetLossMax: maxLoss,
        idealLoss: +((minLoss + maxLoss) / 2).toFixed(2),
        status: isComp ? 'completed' : 'active',
        sheetStatus: isFridge ? normalizeFridgeStatus(c.status) : (c.status || (zone === 'fermentation' ? 'Fermenting' : 'Curing')),
        notes: c.notes || '',
        history: Array.isArray(c.history) ? JSON.parse(JSON.stringify(c.history)) : [],
      };
    };

    const items = [
      ...cuts.map((c) => mapCutToItem(c, false)),
      ...completed.map((c) => mapCutToItem(c, true)),
    ];

    return {
      curingTempRange: env.chamberTempRange || '10–15°C',
      curingHumidityRange: env.chamberHumidityRange || '70–80% RH',
      fermentTempRange: env.fermentationTempRange || '20–24°C',
      fermentHumidityRange: env.fermentationHumidityRange || '85–90% RH',
      syncedAt: (payload && payload.syncedAt) || formatLocalSyncStamp(),
      selectedId: items.find((i) => i.status === 'active' && !isFridgeItem(i))?.id || '',
      completedExpanded: true,
      fridgeSummaryExpanded: false,
      curingSummaryExpanded: false,
      fermentSummaryExpanded: false,
      items,
    };
  }

  let state = createEmptyState();
  let bridgeCfg = loadBridgeCfg();
  let pollTimer = null;
  let toastTimeout = null;
  let editingLogContext = null;
  let editingCutId = '';
  let editingFridgeCutId = '';
  let prepHangCutId = '';
  let pullingCutId = '';
  let pendingDeleteAction = null;

  function loadBridgeCfg() {
    try {
      const raw = localStorage.getItem(BRIDGE_CFG_KEY);
      if (raw) {
        return {
          bridgeUrl: '',
          remoteSheetUrl: '',
          bridgeConnected: false,
          pollSeconds: 0,
          autoPush: true,
          ...JSON.parse(raw),
        };
      }
    } catch (err) {
      console.error('Failed to read bridge config:', err);
    }
    return { bridgeUrl: '', remoteSheetUrl: '', bridgeConnected: false, pollSeconds: 0, autoPush: true };
  }

  function resolveSheetUrl() {
    const remote = String(bridgeCfg.remoteSheetUrl || '').trim();
    if (/^https?:\/\//i.test(remote)) return remote;
    return '';
  }

  function updateSheetLinkUi() {
    const badge = document.getElementById('sheet-sync-badge');
    if (!badge) return;
    const isLiveAndConnected = Boolean(bridgeCfg.bridgeUrl && bridgeCfg.bridgeConnected);
    const sheetUrl = resolveSheetUrl();

    if (isLiveAndConnected) {
      badge.textContent = sheetUrl ? 'SHEETS BRIDGE LIVE ↗' : 'SHEETS BRIDGE LIVE';
      if (sheetUrl) {
        badge.setAttribute('href', sheetUrl);
        badge.setAttribute('target', '_blank');
        badge.setAttribute('rel', 'noopener noreferrer');
        badge.setAttribute('role', 'button');
        badge.setAttribute('title', 'Open connected Google Sheet');
        badge.className = 'inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-600/25 hover:bg-emerald-500/35 active:bg-emerald-600/45 text-emerald-200 border border-emerald-400/50 font-semibold shadow-sm shadow-emerald-950/50 transition cursor-pointer underline-offset-2 hover:underline';
      } else {
        badge.removeAttribute('href');
        badge.removeAttribute('target');
        badge.removeAttribute('rel');
        badge.setAttribute('role', 'status');
        badge.removeAttribute('title');
        badge.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold transition';
      }
    } else {
      badge.textContent = 'SHEET BRIDGE READY';
      badge.removeAttribute('href');
      badge.removeAttribute('target');
      badge.removeAttribute('rel');
      badge.setAttribute('role', 'status');
      badge.removeAttribute('title');
      badge.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold transition';
    }
  }

  function saveBridgeCfg() {
    try {
      localStorage.setItem(BRIDGE_CFG_KEY, JSON.stringify(bridgeCfg));
    } catch (err) {
      console.error('Failed to write bridge config:', err);
    }
  }

  function serializeBridgePayload() {
    const activeItems = state.items.filter((i) => i.status !== 'completed');
    const doneItems = state.items.filter((i) => i.status === 'completed');

    const toSheetCut = (item, isComp) => {
      const isFridge = isFridgeItem(item);
      const hist = Array.isArray(item.history) ? [...item.history] : [];
      const silhouette = normalizeCutSilhouette(item.cutType || item.type, item.name);
      const latestW = getLatestCutWeight(item);
      return {
        id: item.id,
        name: item.name,
        cutType: silhouette,
        stage: isFridge ? 'fridge' : 'chamber',
        zone: isFridge ? 'fridge' : (item.zone || 'curing'),
        cureMethod: item.cureMethod || 'eq_vacuum',
        readyDate: item.readyDate || '',
        greenWeightGrams: isFridge ? (latestW || Number(item.greenWeightGrams) || 0) : (Number(item.greenWeightGrams) || 0),
        brineWaterGrams: Number(item.brineWaterGrams) || 0,
        location: item.location || (isFridge
          ? 'EQ Fridge (2–4°C)'
          : item.zone === 'fermentation'
          ? 'Fermentation Chamber (20–24°C, 85–90% RH)'
          : 'Curing Chamber (10–15°C, 70–80% RH)'),
        startDate: item.startDate || item.lastLogged || todayIsoDate(),
        chamberStartDate: item.chamberStartDate || (!isFridge ? (item.startDate || '') : ''),
        fermentationStartedAt: item.zone === 'fermentation' ? (item.fermentationStartedAt || '') : '',
        lastFermentationStartedAt: item.lastFermentationStartedAt || item.fermentationStartedAt || '',
        lastLogged: item.lastLogged || item.startDate || todayIsoDate(),
        status: isComp
          ? 'Completed'
          : (isFridge
            ? normalizeFridgeStatus(item.sheetStatus)
            : (item.sheetStatus || (item.zone === 'fermentation' ? 'Fermenting' : 'Curing'))),
        notes: item.notes || '',
        startingWeightGrams: Number(item.startWeight) || 0,
        currentWeight: latestW > 0 ? latestW : (Number(item.currentWeight) || 0),
        targetMinLossPct: Number(item.targetLossMin) || 30,
        targetMaxLossPct: Number(item.targetLossMax) || 35,
        history: hist,
        isCompleted: Boolean(isComp),
      };
    };

    return {
      sourceSkill: 'curing-chamber-dashboard',
      sheetTitle: 'Curing Chamber Tracker',
      syncedAt: state.syncedAt || formatLocalSyncStamp(),
      environment: {
        chamberTempRange: state.curingTempRange || '10–15°C',
        chamberHumidityRange: state.curingHumidityRange || '70–80% RH',
        fermentationTempRange: state.fermentTempRange || '20–24°C',
        fermentationHumidityRange: state.fermentHumidityRange || '85–90% RH',
        lastUpdated: state.syncedAt || formatLocalSyncStamp(),
      },
      cuts: activeItems.map((i) => toSheetCut(i, false)),
      completedCuts: doneItems.map((i) => toSheetCut(i, true)),
    };
  }

  function refreshPayloadPreview(msg) {
    const jsonArea = document.getElementById('payload-json-textarea');
    if (jsonArea) {
      jsonArea.value = JSON.stringify(serializeBridgePayload(), null, 2);
    }
    if (msg) showToast(msg);
  }

  function showToast(message) {
    const banner = document.getElementById('toast-banner');
    const msgEl = document.getElementById('toast-message');
    if (!banner || !msgEl) return;
    msgEl.textContent = message;
    banner.classList.remove('hidden');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      banner.classList.add('hidden');
    }, 4500);
  }

  function computeItemMetrics(item) {
    const start = Number(item.startWeight) || 1;
    const curr = getLatestCutWeight(item);
    const lostGrams = +(start - curr).toFixed(1);
    const lossPct = (lostGrams / start) * 100;
    const clampedLoss = Math.max(0, lossPct);

    const lossMin = Number(item.targetLossMin ?? 30);
    const lossMax = Number(item.targetLossMax ?? 35);
    const targetLossPct = +((lossMin + lossMax) / 2).toFixed(1);
    const targetWeight = +(start * (1 - targetLossPct / 100)).toFixed(1);

    const weightAtMaxLoss = +(start * (1 - lossMax / 100)).toFixed(1);
    const weightAtMinLoss = +(start * (1 - lossMin / 100)).toFixed(1);

    const remainingGrams = Math.max(0, +(curr - targetWeight).toFixed(1));
    const progressPct = Math.min(100, Math.max(0, (clampedLoss / Math.max(0.1, targetLossPct)) * 100));

    const sDate = parseIsoDateOnly(item.startDate);
    const lDate = parseIsoDateOnly(item.lastLogged || item.startDate);
    const elapsedDays = (sDate && lDate) ? Math.max(0, Math.round((lDate - sDate) / 86400000)) : 0;
    const ratePctPerDay = (elapsedDays >= 1 && lossPct > 0) ? (lossPct / elapsedDays) : 0;
    const remainingPct = Math.max(0, targetLossPct - lossPct);

    let estFinishText = 'Pending';
    let expectedFullDateText = 'Pending (>1d loss rate)';
    let estDaysLeft = null;

    if (remainingPct <= 0) {
      estFinishText = 'Ready';
      expectedFullDateText = lDate ? formatShortSlashedDate(lDate) : 'Target reached';
      estDaysLeft = 0;
    } else if (ratePctPerDay > 0 && lDate) {
      estDaysLeft = Math.max(1, Math.round(remainingPct / ratePctPerDay));
      const estDate = new Date(lDate.getFullYear(), lDate.getMonth(), lDate.getDate() + estDaysLeft);
      const shortDate = formatShortSlashedDate(estDate);
      expectedFullDateText = shortDate;
      estFinishText = `${shortDate} (~${estDaysLeft}d)`;
    }

    let statusColor = 'amber';
    let statusText = item.zone === 'fermentation' ? 'Fermenting' : 'Curing';
    if (clampedLoss >= lossMin && clampedLoss <= lossMax + 2) {
      statusColor = 'emerald';
      statusText = 'Target Window Ready';
    } else if (clampedLoss > lossMax + 2) {
      statusColor = 'rose';
      statusText = 'Over-Dried';
    } else if (item.zone !== 'fermentation' && clampedLoss > 0) {
      statusColor = 'sky';
      statusText = 'Curing';
    }

    return {
      lostGrams,
      lossPct,
      clampedLoss,
      lossMin,
      lossMax,
      targetLossPct,
      targetWeight,
      weightAtMaxLoss,
      weightAtMinLoss,
      remainingGrams,
      elapsedDays,
      ratePctPerDay,
      estDaysLeft,
      expectedFullDateText,
      estFinishText,
      progressPct,
      statusColor,
      statusText,
    };
  }

  function updateLossPreview(selectedItem) {
    const readout = document.getElementById('preview-loss-readout');
    const input = document.getElementById('new-weight-input');
    if (!readout || !input) return;

    const startW = selectedItem ? (Number(selectedItem.startWeight) || 0) : 0;
    const typedW = parseFloat(input.value);
    if (startW > 0 && !isNaN(typedW) && typedW > 0) {
      const lossG = +(startW - typedW).toFixed(1);
      const lossPct = +((lossG / startW) * 100).toFixed(1);
      readout.textContent = `${lossG.toFixed(1)}g (${lossPct.toFixed(1)}%)`;
    } else {
      readout.textContent = '0.0g (0.0%)';
    }
  }

  function updateModalTargetPreview() {
    const readout = document.getElementById('modal-midpoint-readout');
    const startW = parseFloat(document.getElementById('batch-start-weight')?.value);
    const minV = parseFloat(document.getElementById('batch-target-min')?.value);
    const maxV = parseFloat(document.getElementById('batch-target-max')?.value);
    if (!readout) return;

    if (!isNaN(minV) && !isNaN(maxV)) {
      const tgt = +((minV + maxV) / 2).toFixed(1);
      if (!isNaN(startW) && startW > 0) {
        const targetG = (startW * (1 - tgt / 100)).toFixed(1);
        const loG = (startW * (1 - Math.max(minV, maxV) / 100)).toFixed(1);
        const hiG = (startW * (1 - Math.min(minV, maxV) / 100)).toFixed(1);
        readout.textContent = `${tgt}% (${targetG}g) • Range ${loG}–${hiG}g`;
      } else {
        readout.textContent = `${tgt}% loss (range ${Math.min(minV, maxV)}–${Math.max(minV, maxV)}%)`;
      }
    }
  }

  function computeSaltCalculatorSummary() {
    const meatG = parseFloat(document.getElementById('calc-meat-g')?.value) || 0;
    const waterG = parseFloat(document.getElementById('calc-water-g')?.value) || 0;
    const saltPct = parseFloat(document.getElementById('calc-salt-pct')?.value) || 0;
    const curePct = parseFloat(document.getElementById('calc-cure-pct')?.value) || 0;
    const sugarPct = parseFloat(document.getElementById('calc-sugar-pct')?.value) || 0;
    const totalMass = meatG + waterG;

    if (meatG <= 0) {
      return { totalMass: 0, text: 'Enter meat (g) for equilibrium salt/cure grams' };
    }

    const saltG = +((totalMass * saltPct) / 100).toFixed(1);
    const cureG = +((totalMass * curePct) / 100).toFixed(2);
    const sugarG = +((totalMass * sugarPct) / 100).toFixed(1);
    const totalCureMixG = +(saltG + cureG + sugarG).toFixed(2);
    const baseLabel = waterG > 0 ? `${meatG}g meat + ${waterG}g water (${totalMass}g EQ base)` : `${meatG}g meat EQ`;
    return {
      totalMass,
      text: `${baseLabel}: Salt ${saltG.toFixed(1)}g (${saltPct}%) · Cure ${cureG.toFixed(2)}g (${curePct}%) · Sugar ${sugarG.toFixed(1)}g (${sugarPct}%) · Mix ${totalCureMixG.toFixed(2)}g`,
    };
  }

  function updateSaltCalculatorPreview() {
    const readout = document.getElementById('calc-salt-readout');
    if (!readout) return;
    readout.textContent = computeSaltCalculatorSummary().text;
  }

  function toggleAddModalStageFields() {
    const zone = document.getElementById('batch-zone')?.value || 'fridge';
    const fridgeBox = document.getElementById('modal-fridge-fields');
    const chamberBox = document.getElementById('modal-chamber-fields');
    const startWeightInput = document.getElementById('batch-start-weight');

    if (zone === 'fridge') {
      fridgeBox?.classList.remove('hidden');
      chamberBox?.classList.add('hidden');
      if (startWeightInput) {
        startWeightInput.required = false;
        startWeightInput.setCustomValidity('');
      }
    } else {
      fridgeBox?.classList.add('hidden');
      chamberBox?.classList.remove('hidden');
      if (startWeightInput) {
        startWeightInput.required = true;
        startWeightInput.setCustomValidity('');
      }
    }
  }

  function renderBridgeHeader() {
    const tsEl = document.getElementById('sheet-sync-timestamp');
    const statusEl = document.getElementById('bridge-status-text');
    const refBadge = document.getElementById('reference-date-badge');
    const jsonArea = document.getElementById('payload-json-textarea');

    if (tsEl) {
      tsEl.textContent = state.syncedAt ? `Synced: ${state.syncedAt}` : 'Synced: —';
    }
    if (refBadge) {
      refBadge.textContent = `Date: ${todayIsoDate()}`;
    }
    if (statusEl && !statusEl.dataset.customStatus) {
      statusEl.textContent = bridgeCfg.bridgeUrl
        ? `Endpoint configured (${bridgeCfg.pollSeconds || 0}s auto-pull)`
        : 'Set Apps Script URL in Bridge Config or click Add Cut';
    }
    updateSheetLinkUi();
    if (jsonArea) {
      jsonArea.value = JSON.stringify(serializeBridgePayload(), null, 2);
    }
  }

  function renderChamberRanges() {
    const curingTempEl = document.getElementById('curing-temp-range');
    const curingRhEl = document.getElementById('curing-rh-range');
    const fermentTempEl = document.getElementById('ferment-temp-range');
    const fermentRhEl = document.getElementById('ferment-rh-range');

    if (curingTempEl) curingTempEl.textContent = state.curingTempRange || '10–15°C';
    if (curingRhEl) curingRhEl.textContent = state.curingHumidityRange || '70–80% RH';
    if (fermentTempEl) fermentTempEl.textContent = state.fermentTempRange || '20–24°C';
    if (fermentRhEl) fermentRhEl.textContent = state.fermentHumidityRange || '85–90% RH';
  }

  function renderFridgeCutGraphic(item) {
    const dim = computeVisualDimensions(item);
    const w = Math.max(18, Math.min(48, Math.round(dim.widthPx * 0.72)));
    const h = Math.max(38, Math.min(64, Math.round(dim.heightPx * 0.72)));

    if (item.cureMethod === 'wet_brine') {
      return `
        <div class="brine-tank-frame mx-auto">
          <div class="${dim.cssClass} relative z-10 mt-3" style="width:${w}px;height:${Math.min(h, 52)}px;"></div>
          <div class="absolute inset-x-0 bottom-0 h-[62%] bg-sky-400/25 z-20 pointer-events-none"></div>
          <svg class="brine-wave-anim absolute inset-x-0 bottom-[56%] w-[108%] -left-[4%] h-4 z-20 pointer-events-none" viewBox="0 0 120 16" preserveAspectRatio="none">
            <path d="M0,8 C12,2 24,14 36,8 C48,2 60,14 72,8 C84,2 96,14 108,8 C114,5 117,6 120,8 L120,16 L0,16 Z" fill="rgba(56, 189, 248, 0.34)" />
            <path d="M0,8 C12,2 24,14 36,8 C48,2 60,14 72,8 C84,2 96,14 108,8 C114,5 117,6 120,8" fill="none" stroke="rgba(186, 230, 253, 0.9)" stroke-width="1.6" />
            <path d="M0,12 C15,7 27,15 42,11 C57,7 69,15 84,11 C99,7 111,14 120,11" fill="none" stroke="rgba(125, 211, 252, 0.55)" stroke-width="1.1" />
          </svg>
        </div>
      `;
    }

    if (item.cureMethod === 'dry_cure') {
      return `
        <div class="salt-container-frame mx-auto">
          <div class="${dim.cssClass} relative z-10 mt-1" style="width:${Math.max(24, w)}px;height:${Math.max(46, h)}px;"></div>
          <div class="salt-bed-fill"></div>
        </div>
      `;
    }

    return `
      <div class="vac-baggie-frame mx-auto">
        <div class="vac-baggie-seal"></div>
        <div class="relative w-full flex-1 flex items-center justify-center rounded-lg bg-sky-300/[0.04]">
          <div class="${dim.cssClass}" style="width:${w}px;height:${Math.min(h, 62)}px;"></div>
        </div>
      </div>
    `;
  }

  function ensureZoneSummaryElement(containerId, summaryId, fallbackBeforeId) {
    let el = document.getElementById(summaryId);
    if (el) return el;
    const rackContainer = document.getElementById(containerId);
    const beforeEl = fallbackBeforeId ? document.getElementById(fallbackBeforeId) : null;
    el = document.createElement('div');
    el.id = summaryId;
    el.className = 'mb-3 rounded-xl bg-slate-900/70 border border-slate-800/90 px-3 py-2 text-xs text-slate-300';
    if (beforeEl && beforeEl.parentNode) {
      beforeEl.parentNode.insertBefore(el, beforeEl);
    } else if (rackContainer && rackContainer.parentNode) {
      rackContainer.parentNode.insertBefore(el, rackContainer);
    }
    return el;
  }

  function renderFridgeZone(fridgeItems) {
    const banner = ensureZoneSummaryElement('fridge-shelf-container', 'fridge-summary-banner', 'fridge-shelf-container');
    const container = document.getElementById('fridge-shelf-container');
    if (!banner || !container) return;

    if (!fridgeItems.length) {
      banner.innerHTML = 'No cuts currently in the EQ Fridge &bull; Click <span class="text-amber-300">+ Add Cut</span> &rarr; <span class="text-sky-300">EQ Fridge (Equilibrium / Brine)</span> to start a batch.';
      container.innerHTML = `
        <div class="col-span-full my-auto text-center py-6 px-4">
          <p class="text-xs sm:text-sm font-medium text-slate-400">EQ fridge shelf is empty — add vacuum EQ cured, salt-cured, or wet-brined cuts here.</p>
        </div>
      `;
      return;
    }

    const enrichedFridge = fridgeItems.map((item) => {
      const sched = computeFridgeScheduleInfo(item);
      const readyObj = parseIsoDateOnly(item.readyDate);
      const sortKey = readyObj ? readyObj.getTime() : Number.POSITIVE_INFINITY;
      return { item, sched, sortKey };
    });

    enrichedFridge.sort((a, b) => {
      if (a.sortKey !== b.sortKey) return a.sortKey - b.sortKey;
      return a.item.name.localeCompare(b.item.name);
    });

    const previewLimit = 3;
    const hasMore = enrichedFridge.length > previewLimit;
    const expanded = Boolean(state.fridgeSummaryExpanded);
    const visibleEntries = (!hasMore || expanded) ? enrichedFridge : enrichedFridge.slice(0, previewLimit);

    const rowsHtml = visibleEntries
      .map(({ item, sched }) => {
        const latestW = getLatestCutWeight(item);
        const toneClass =
          sched.tone === 'emerald'
            ? 'text-emerald-300'
            : sched.tone === 'amber'
            ? 'text-amber-300'
            : 'text-sky-300';
        return `
          <div class="flex flex-wrap items-center justify-between gap-2 py-0.5">
            <span class="font-semibold text-white">${item.name} <span class="text-[11px] font-normal text-slate-400">[${formatCureMethodName(item.cureMethod)}${latestW > 0 ? ` • ${latestW.toLocaleString()}g` : ''}]</span></span>
            <span class="${toneClass}">${sched.countdownLabel}${item.readyDate ? ` &bull; ${item.readyDate}` : ''}</span>
          </div>
        `;
      })
      .join('');

    const toggleHtml = hasMore
      ? `<div class="mt-2 pt-1.5 border-t border-slate-800/80 flex items-center justify-between text-[11px]">
          <span class="text-slate-400 font-mono">Showing ${visibleEntries.length} of ${enrichedFridge.length} EQ fridge cuts (sorted by soonest)</span>
          <button type="button" data-summary-toggle="fridge" class="zone-summary-toggle font-mono text-sky-300 hover:text-sky-200 underline underline-offset-2 cursor-pointer">${expanded ? 'Show Less' : `Expand All (${enrichedFridge.length})`}</button>
        </div>`
      : '';

    banner.innerHTML = rowsHtml + toggleHtml;

    banner.querySelectorAll('.zone-summary-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.fridgeSummaryExpanded = !state.fridgeSummaryExpanded;
        renderFridgeZone(fridgeItems);
        enhanceCardsWithDragAndDrop();
      });
    });

    const cardEntries = fridgeItems.map((item) => {
      const sched = computeFridgeScheduleInfo(item);
      const readyObj = parseIsoDateOnly(item.readyDate);
      const sortKey = item.manualOrder ? null : (readyObj ? readyObj.getTime() : Number.POSITIVE_INFINITY);
      return { item, sched, sortKey };
    });
    if (cardEntries.some((entry) => entry.sortKey !== null)) {
      cardEntries.sort((a, b) => {
        if (a.sortKey === null && b.sortKey === null) return 0;
        if (a.sortKey === null) return 1;
        if (b.sortKey === null) return -1;
        if (a.sortKey !== b.sortKey) return a.sortKey - b.sortKey;
        return a.item.name.localeCompare(b.item.name);
      });
    }
    const sortedFridgeItems = cardEntries.map((entry) => entry.item);

    container.innerHTML = sortedFridgeItems
      .map((item) => {
        const sched = computeFridgeScheduleInfo(item);
        const isSelected = item.id === state.selectedId;
        const toneClass =
          sched.tone === 'emerald'
            ? 'text-emerald-300'
            : sched.tone === 'amber'
            ? 'text-amber-300'
            : 'text-sky-300';

        const selectedClasses = isSelected
          ? 'ring-2 ring-amber-400 bg-slate-900/90 border-amber-400/75 shadow-lg shadow-amber-950/50'
          : 'bg-slate-900/55 border-slate-800/85 hover:border-sky-500/50';

        const statusLabel = normalizeFridgeStatus(item.sheetStatus);
        const isMidCure = statusLabel === 'Mid-Cure EQ';
        const isPostCure = statusLabel === 'Post-Cure EQ';

        const pillClasses = isMidCure
          ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
          : isPostCure
          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
          : 'bg-sky-500/15 text-sky-300 border-sky-500/30';

        const latestW = getLatestCutWeight(item);
        const weightSummary = latestW > 0
          ? `${latestW.toLocaleString()}g`
          : '';

        return `
          <div
            role="button"
            tabindex="0"
            data-fridge-item-id="${item.id}"
            class="fridge-cut-card flex flex-col items-center rounded-2xl border p-2.5 sm:p-3 cursor-pointer select-none transition ${selectedClasses}"
            style="min-width: 124px; max-width: 158px;"
          >
            <div class="w-full flex items-center justify-between gap-1 mb-1">
              <span class="text-[9px] font-mono text-slate-500 truncate">${item.startDate || ''}</span>
              <button
                type="button"
                data-edit-fridge-id="${item.id}"
                class="fridge-edit-btn px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-800/90 hover:bg-sky-900/70 text-sky-300 border border-slate-700 hover:border-sky-500/40 transition cursor-pointer shrink-0"
              >
                Edit
              </button>
            </div>

            <div class="flex items-center justify-center py-0.5">
              ${renderFridgeCutGraphic(item)}
            </div>

            <div class="mt-2 text-center w-full space-y-1">
              <div class="text-xs font-semibold text-white truncate" title="${item.name}">${item.name}</div>
              <span class="inline-block text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded border ${pillClasses}">
                ${statusLabel}
              </span>
              ${weightSummary ? `<div class="text-[11px] font-mono font-bold text-amber-300 tabular-nums truncate">${weightSummary}</div>` : ''}
              <div class="text-[10px] font-mono ${toneClass} leading-tight">
                ${sched.countdownLabel}
              </div>
              <div class="text-[9px] font-mono text-slate-400 truncate">
                Target: ${item.readyDate || '—'}
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('.fridge-edit-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        openEditFridgeModal(btn.getAttribute('data-edit-fridge-id'));
      });
    });

    container.querySelectorAll('.fridge-cut-card').forEach((card) => {
      const selectFridgeHandler = () => {
        const id = card.getAttribute('data-fridge-item-id');
        state.selectedId = id;
        renderAll();
        jumpToWeightLogger();
      };
      card.addEventListener('click', selectFridgeHandler);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectFridgeHandler();
        }
      });
    });
  }

  function renderCuringSummary(curingItems) {
    const summaryEl = ensureZoneSummaryElement('curing-rack-container', 'curing-chamber-summary', 'curing-rack-container');
    if (!summaryEl) return;

    if (!curingItems.length) {
      summaryEl.innerHTML = 'No active cuts in the Curing Chamber &bull; Total Weights &mdash; Initial: <span class="font-mono text-white">[0g]</span> &bull; Current: <span class="font-mono text-amber-300">[0g]</span> &bull; Expected: <span class="font-mono text-emerald-300">[0g]</span>';
      return;
    }

    let totalInitialG = 0;
    let totalCurrentG = 0;
    let totalExpectedG = 0;

    const enrichedCuts = curingItems.map((item) => {
      const m = computeItemMetrics(item);
      const initW = Number(item.startWeight) || 0;
      const currW = getLatestCutWeight(item);
      totalInitialG += initW;
      totalCurrentG += currW;
      totalExpectedG += Number(m.targetWeight) || 0;

      const finishSortKey =
        typeof m.estDaysLeft === 'number' && !isNaN(m.estDaysLeft)
          ? m.estDaysLeft
          : Number.POSITIVE_INFINITY;

      return { item, m, currW, initW, finishSortKey };
    });

    enrichedCuts.sort((a, b) => {
      if (a.finishSortKey !== b.finishSortKey) return a.finishSortKey - b.finishSortKey;
      if (a.m.remainingGrams !== b.m.remainingGrams) return a.m.remainingGrams - b.m.remainingGrams;
      return a.item.name.localeCompare(b.item.name);
    });

    const totalsHeader = `
      <div class="flex flex-wrap items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-slate-800/80 font-mono text-[11px]">
        <span class="uppercase tracking-wider text-slate-400 font-semibold">Total Weights</span>
        <div class="flex flex-wrap items-center gap-3">
          <span>Initial: <strong class="text-white">[${(+totalInitialG.toFixed(1)).toLocaleString()}g]</strong></span>
          <span>Current: <strong class="text-amber-300">[${(+totalCurrentG.toFixed(1)).toLocaleString()}g]</strong></span>
          <span>Expected: <strong class="text-emerald-300">[${(+totalExpectedG.toFixed(1)).toLocaleString()}g]</strong></span>
        </div>
      </div>
    `;

    const previewLimit = 3;
    const hasMore = enrichedCuts.length > previewLimit;
    const expanded = Boolean(state.curingSummaryExpanded);
    const visibleEntries = (!hasMore || expanded) ? enrichedCuts : enrichedCuts.slice(0, previewLimit);

    const rowsHtml = visibleEntries
      .map(({ item, m, currW, initW }) => {
        const dateBadgeClass =
          m.estDaysLeft === 0
            ? 'text-emerald-300 font-semibold'
            : m.estDaysLeft !== null
            ? 'text-sky-300 font-semibold'
            : 'text-slate-400';
        return `
          <div class="flex flex-wrap items-center justify-between gap-2 py-0.5">
            <span class="font-semibold text-white">${item.name} <span class="text-[11px] font-normal text-slate-400">[${currW.toLocaleString()}g / ${initW.toLocaleString()}g]</span></span>
            <span class="font-mono text-[11px] text-slate-300">
              <span class="${dateBadgeClass}">${m.estFinishText}</span>
              <span class="text-slate-600 mx-1">&bull;</span>
              <span class="text-amber-300">${m.lossPct.toFixed(1)}%</span>
              <span class="text-slate-400">(target ${m.targetWeight}g)</span>
            </span>
          </div>
        `;
      })
      .join('');

    const toggleHtml = hasMore
      ? `<div class="mt-2 pt-1.5 border-t border-slate-800/80 flex items-center justify-between text-[11px]">
          <span class="text-slate-400 font-mono">Showing ${visibleEntries.length} of ${enrichedCuts.length} curing cuts (sorted by fastest finish)</span>
          <button type="button" data-summary-toggle="curing" class="zone-summary-toggle font-mono text-sky-300 hover:text-sky-200 underline underline-offset-2 cursor-pointer">${expanded ? 'Show Less' : `Expand All (${enrichedCuts.length})`}</button>
        </div>`
      : '';

    summaryEl.innerHTML = totalsHeader + rowsHtml + toggleHtml;

    summaryEl.querySelectorAll('.zone-summary-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.curingSummaryExpanded = !state.curingSummaryExpanded;
        renderCuringSummary(curingItems);
      });
    });
  }

  function renderFermentationSummary(fermentItems) {
    const summaryEl = ensureZoneSummaryElement('ferment-rack-container', 'fermentation-window-summary', 'ferment-rack-container');
    if (!summaryEl) return;

    if (!fermentItems.length) {
      summaryEl.innerHTML = 'No cuts currently in the Fermentation Chamber &bull; Target window: <span class="text-emerald-300">48&ndash;72 hours</span>.';
      return;
    }

    const enrichedFerment = fermentItems.map((item) => {
      const f = computeFermentationInfo(item);
      return { item, f };
    });

    const previewLimit = 3;
    const hasMore = enrichedFerment.length > previewLimit;
    const expanded = Boolean(state.fermentSummaryExpanded);
    const visibleEntries = (!hasMore || expanded) ? enrichedFerment : enrichedFerment.slice(0, previewLimit);

    const rowsHtml = visibleEntries
      .map(({ item, f }) => {
        const toneClass =
          f.tone === 'emerald'
            ? 'text-emerald-300'
            : f.tone === 'rose'
            ? 'text-rose-300'
            : 'text-sky-300';

        return `
          <div class="flex flex-wrap items-center justify-between gap-2 py-0.5">
            <span class="font-semibold text-white">${item.name}: <span class="${toneClass}">${f.badgeText}</span></span>
            <span class="text-[11px] text-slate-400">48h: ${f.window48hText} &bull; 72h: ${f.window72hText}</span>
          </div>
        `;
      })
      .join('');

    const toggleHtml = hasMore
      ? `<div class="mt-2 pt-1.5 border-t border-slate-800/80 flex items-center justify-between text-[11px]">
          <span class="text-slate-400 font-mono">Showing ${visibleEntries.length} of ${enrichedFerment.length} fermenting cuts</span>
          <button type="button" data-summary-toggle="ferment" class="zone-summary-toggle font-mono text-sky-300 hover:text-sky-200 underline underline-offset-2 cursor-pointer">${expanded ? 'Show Less' : `Expand All (${enrichedFerment.length})`}</button>
        </div>`
      : '';

    summaryEl.innerHTML = rowsHtml + toggleHtml;

    summaryEl.querySelectorAll('.zone-summary-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.fermentSummaryExpanded = !state.fermentSummaryExpanded;
        renderFermentationSummary(fermentItems);
      });
    });
  }

  function jumpToWeightLogger() {
    if (isMobileTabViewport()) {
      mobileLoggerPopupOpen = true;
      applyMobileLayoutState();
    } else {
      const section = document.getElementById('weight-logger-section');
      if (section) {
        section.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
    const weightInput = document.getElementById('new-weight-input');
    if (weightInput) {
      setTimeout(() => {
        try {
          weightInput.focus({ preventScroll: true });
        } catch (err) {
          weightInput.focus();
        }
      }, 260);
    }
  }

  function renderRackZone(containerId, zoneItems, emptyText) {
    const container = document.getElementById(containerId);
    if (!container) return;

    if (!zoneItems.length) {
      container.innerHTML = `
        <div class="my-auto w-full text-center py-8 px-4">
          <p class="text-xs sm:text-sm font-medium text-slate-400">${emptyText}</p>
        </div>
      `;
      return;
    }

    container.innerHTML = zoneItems
      .map((item) => {
        const m = computeItemMetrics(item);
        const dim = computeVisualDimensions(item);
        const isSelected = item.id === state.selectedId;
        const fermentInfo = computeFermentationInfo(item);
        const latestW = getLatestCutWeight(item);

        const ringStroke =
          m.statusColor === 'emerald'
            ? '#34d399'
            : m.statusColor === 'sky'
            ? '#38bdf8'
            : m.statusColor === 'rose'
            ? '#fb7185'
            : '#f59e0b';

        const selectedClasses = isSelected
          ? 'ring-2 ring-amber-400 bg-slate-900/90 border-amber-400/75 shadow-lg shadow-amber-950/50'
          : 'bg-slate-900/55 border-slate-800/85 hover:border-slate-600/80';

        const radius = 13;
        const circumference = 2 * Math.PI * radius;
        const dashOffset = circumference - (m.progressPct / 100) * circumference;

        const fermentBadgeMarkup = fermentInfo
          ? `<div class="mt-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono ${
              fermentInfo.tone === 'emerald'
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                : fermentInfo.tone === 'rose'
                ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                : 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
            }">${fermentInfo.badgeText}</div>`
          : '';

        return `
          <div
            role="button"
            tabindex="0"
            data-item-id="${item.id}"
            class="rack-item-card meat-hang flex flex-col items-center rounded-2xl border p-2.5 sm:p-3 cursor-pointer select-none transition ${selectedClasses}"
            style="min-width: 124px; max-width: 158px;"
          >
            <div class="w-full flex items-center justify-between gap-1 mb-1">
              <span class="text-[9px] font-mono text-slate-500 truncate">${item.startDate || ''}</span>
              <button
                type="button"
                data-edit-cut-id="${item.id}"
                class="card-edit-btn px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-800/90 hover:bg-sky-900/70 text-sky-300 border border-slate-700 hover:border-sky-500/40 transition cursor-pointer shrink-0"
              >
                Edit
              </button>
            </div>

            <div class="hanger-stack">
              <div class="hook-loop"></div>
              <div class="hook-line" style="height: ${dim.hookLinePx}px;"></div>
              <div class="cut-visual-wrap" style="min-height: ${dim.heightPx}px;">
                <div
                  class="${dim.cssClass}"
                  style="width: ${dim.widthPx}px; height: ${dim.heightPx}px;"
                  title="${item.name} [${latestW}g / ${item.startWeight}g]"
                ></div>
                <div class="absolute bottom-0.5 right-0.5 flex items-center justify-center">
                  <svg class="w-8 h-8 -rotate-90 drop-shadow" viewBox="0 0 32 32">
                    <circle cx="16" cy="16" r="${radius}" fill="rgba(11,14,20,0.82)" stroke="rgba(255,255,255,0.16)" stroke-width="2.5" />
                    <circle
                      cx="16"
                      cy="16"
                      r="${radius}"
                      fill="none"
                      stroke="${ringStroke}"
                      stroke-width="2.5"
                      stroke-linecap="round"
                      stroke-dasharray="${circumference.toFixed(1)}"
                      stroke-dashoffset="${dashOffset.toFixed(1)}"
                    />
                  </svg>
                  <span class="absolute text-[8px] font-mono font-bold text-white">${m.clampedLoss.toFixed(0)}%</span>
                </div>
              </div>
            </div>

            <div class="mt-2 text-center w-full">
              <div class="text-xs font-semibold text-white truncate" title="${item.name}">${item.name}</div>
              <div class="text-xs font-mono font-bold text-amber-300 mt-0.5 tabular-nums">
                [${Number(latestW).toLocaleString()}g / ${Number(item.startWeight).toLocaleString()}g]
              </div>
              <div class="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-amber-500/15 text-amber-200 border border-amber-500/25">
                ${m.lossPct.toFixed(1)}% loss
              </div>
              ${fermentBadgeMarkup}
              <div class="text-[10px] font-mono text-slate-400 mt-1">
                Range: ${m.lossMin}&ndash;${m.lossMax}% [${m.weightAtMaxLoss}g&ndash;${m.weightAtMinLoss}g]
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('.card-edit-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const cid = btn.getAttribute('data-edit-cut-id');
        openEditCutModal(cid);
      });
    });

    container.querySelectorAll('.rack-item-card').forEach((card) => {
      const selectHandler = () => {
        const id = card.getAttribute('data-item-id');
        state.selectedId = id;
        renderAll();
        jumpToWeightLogger();
      };
      card.addEventListener('click', selectHandler);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectHandler();
        }
      });
    });
  }

  function renderChamberRacks() {
    const activeItems = state.items.filter((i) => i.status === 'active');
    const fridgeItems = activeItems.filter((i) => isFridgeItem(i));
    const chamberItems = activeItems.filter((i) => !isFridgeItem(i));
    const curingItems = chamberItems.filter((i) => i.zone !== 'fermentation');
    const fermentItems = chamberItems.filter((i) => i.zone === 'fermentation');

    renderFridgeZone(fridgeItems);
    renderCuringSummary(curingItems);
    renderRackZone('curing-rack-container', curingItems, 'No active pieces in the Curing Chamber — hang an EQ fridge batch or add a cut.');
    renderFermentationSummary(fermentItems);
    renderRackZone('ferment-rack-container', fermentItems, 'No active pieces in the Fermentation Chamber.');
    ensureChamberBottomTrashZones();
    enhanceCardsWithDragAndDrop();
  }

  function openPrepHangModal(cutId) {
    const item = state.items.find((i) => i.id === cutId);
    if (!item) return;
    prepHangCutId = item.id;

    const latestW = getLatestCutWeight(item);
    document.getElementById('prep-hang-cut-title').textContent = item.name;
    document.getElementById('prep-hang-cut-meta').textContent =
      `${formatCureMethodName(item.cureMethod)} • Started ${item.startDate || '—'}${latestW > 0 ? ` • [${latestW}g]` : ''}`;
    document.getElementById('prep-hang-zone').value = 'curing';
    document.getElementById('prep-hang-shape').value = normalizeCutSilhouette(item.cutType || item.type, item.name);
    document.getElementById('prep-hang-weight').value = latestW > 0 ? latestW : '';
    document.getElementById('prep-hang-date').value = todayIsoDate();
    document.getElementById('prep-hang-target-min').value = item.targetLossMin || 30;
    document.getElementById('prep-hang-target-max').value = item.targetLossMax || 35;
    document.getElementById('prep-hang-notes').value = item.notes || '';

    const modal = document.getElementById('prep-hang-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.getElementById('prep-hang-weight').focus();
  }

  function closePrepHangModal() {
    prepHangCutId = '';
    const modal = document.getElementById('prep-hang-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.getElementById('prep-hang-form').reset();
  }

  function togglePullEqFields() {
    const mode = document.getElementById('pull-action-mode')?.value || 'finish_complete';
    const eqBox = document.getElementById('pull-eq-fields');
    if (!eqBox) return;
    if (mode === 'eq_mid_cure' || mode === 'eq_post_cure') {
      eqBox.classList.remove('hidden');
      const daysInput = document.getElementById('pull-eq-days');
      const targetInput = document.getElementById('pull-eq-target-date');
      if (daysInput && targetInput && !targetInput.value) {
        targetInput.value = formatOffsetIsoDate(Math.max(1, Number(daysInput.value) || 7));
      }
    } else {
      eqBox.classList.add('hidden');
    }
  }

  function openPullActionModal(item, defaultMode = 'finish_complete') {
    if (!item) return;
    pullingCutId = item.id;

    const latestW = getLatestCutWeight(item);
    const origW = Number(item.startWeight) || Number(item.greenWeightGrams) || 0;

    document.getElementById('pull-modal-cut-title').textContent = item.name;
    document.getElementById('pull-modal-cut-meta').textContent =
      `Latest: [${latestW > 0 ? `${latestW}g` : '—'}] • Original: [${origW > 0 ? `${origW}g` : '—'}] • History preserved`;
    document.getElementById('pull-action-mode').value = defaultMode;
    document.getElementById('pull-eq-days').value = '7';
    document.getElementById('pull-eq-target-date').value = formatOffsetIsoDate(7);
    document.getElementById('pull-action-notes').value = item.notes || '';
    togglePullEqFields();

    const modal = document.getElementById('pull-action-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.getElementById('pull-action-mode').focus();
  }

  function closePullActionModal() {
    pullingCutId = '';
    const modal = document.getElementById('pull-action-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.getElementById('pull-action-form').reset();
  }

  async function completeFridgeCutWithoutHanging(cutId) {
    const item = state.items.find((i) => i.id === cutId);
    if (!item) return;

    const latestW = getLatestCutWeight(item);
    if (latestW > 0) {
      item.currentWeight = latestW;
      item.greenWeightGrams = latestW;
    }

    item.status = 'completed';
    item.stage = 'fridge';
    item.zone = 'fridge';
    item.lastLogged = todayIsoDate();
    item.sheetStatus = 'Completed';
    state.completedExpanded = true;

    refreshPayloadPreview(`Completed "${item.name}" directly from EQ Fridge [${formatCureMethodName(item.cureMethod)}]`);
    renderAll();

    if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
      await pushToSheetBridge();
    }
  }

  function openEditFridgeModal(cutId) {
    const item = state.items.find((i) => i.id === cutId);
    if (!item) return;
    editingFridgeCutId = item.id;

    const latestW = getLatestCutWeight(item);
    document.getElementById('edit-fridge-name').value = item.name || '';
    document.getElementById('edit-fridge-method').value = item.cureMethod || 'eq_vacuum';
    document.getElementById('edit-fridge-shape').value = normalizeCutSilhouette(item.cutType || item.type, item.name);
    document.getElementById('edit-fridge-start-date').value = (item.startDate || todayIsoDate()).slice(0, 10);
    document.getElementById('edit-fridge-ready-date').value = (item.readyDate || formatOffsetIsoDate(7)).slice(0, 10);
    document.getElementById('edit-fridge-green-weight').value = latestW > 0 ? latestW : '';
    document.getElementById('edit-fridge-water-weight').value = Number(item.brineWaterGrams) > 0 ? item.brineWaterGrams : '';
    document.getElementById('edit-fridge-notes').value = item.notes || '';

    const modal = document.getElementById('edit-fridge-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.getElementById('edit-fridge-name').focus();
  }

  function closeEditFridgeModal() {
    editingFridgeCutId = '';
    const modal = document.getElementById('edit-fridge-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.getElementById('edit-fridge-form').reset();
  }

  async function transferSelectedCutChamber() {
    const activeItems = state.items.filter((i) => i.status === 'active' && !isFridgeItem(i));
    const item = activeItems.find((i) => i.id === state.selectedId) || activeItems[0];
    if (!item) return;

    const isCurrentlyFerment = item.zone === 'fermentation';
    if (isCurrentlyFerment) {
      if (item.fermentationStartedAt) {
        item.lastFermentationStartedAt = item.fermentationStartedAt;
      }
      item.zone = 'curing';
      item.fermentationStartedAt = '';
      item.location = `Curing Chamber (${state.curingTempRange || '10–15°C'}, ${state.curingHumidityRange || '70–80% RH'})`;
      item.sheetStatus = 'Curing';
      refreshPayloadPreview(`Moved "${item.name}" from Fermentation Chamber to Curing Chamber`);
    } else {
      const restoredStart = item.lastFermentationStartedAt || nowIsoTimestamp();
      item.zone = 'fermentation';
      item.fermentationStartedAt = restoredStart;
      item.lastFermentationStartedAt = restoredStart;
      item.location = `Fermentation Chamber (${state.fermentTempRange || '20–24°C'}, ${state.fermentHumidityRange || '85–90% RH'})`;
      item.sheetStatus = 'Fermenting';
      refreshPayloadPreview(`Moved "${item.name}" to Fermentation Chamber`);
    }

    renderAll();

    if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
      await pushToSheetBridge();
    }
  }

  function openEditCutModal(cutId) {
    const item = state.items.find((i) => i.id === cutId);
    if (!item) return;
    if (isFridgeItem(item)) {
      openEditFridgeModal(cutId);
      return;
    }
    editingCutId = item.id;

    document.getElementById('edit-cut-name').value = item.name || '';
    document.getElementById('edit-cut-shape').value = normalizeCutSilhouette(item.cutType || item.type, item.name);
    document.getElementById('edit-cut-start-weight').value = item.startWeight ?? '';
    document.getElementById('edit-cut-start-date').value = (item.startDate || todayIsoDate()).slice(0, 10);
    document.getElementById('edit-cut-target-min').value = item.targetLossMin ?? 30;
    document.getElementById('edit-cut-target-max').value = item.targetLossMax ?? 35;
    document.getElementById('edit-cut-notes').value = item.notes || '';

    const modal = document.getElementById('edit-cut-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.getElementById('edit-cut-name').focus();
  }

  function closeEditCutModal() {
    editingCutId = '';
    const modal = document.getElementById('edit-cut-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.getElementById('edit-cut-form').reset();
  }

  function openFermentDateModal(item) {
    if (!item) return;
    const modal = document.getElementById('ferment-date-modal');
    const label = document.getElementById('ferment-date-cut-label');
    const input = document.getElementById('modal-ferment-start-input');

    label.textContent = `Cut: ${item.name}`;
    input.value = toDatetimeLocalValue(
      item.fermentationStartedAt || item.lastFermentationStartedAt || item.startDate || nowIsoTimestamp()
    );
    input.dataset.cutId = item.id;

    modal.classList.remove('hidden');
    modal.classList.add('flex');
    input.focus();
  }

  function closeFermentDateModal() {
    const modal = document.getElementById('ferment-date-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.getElementById('ferment-date-form').reset();
  }

  function openEditLogModal(itemId, index) {
    const item = state.items.find((i) => i.id === itemId);
    if (!item || !Array.isArray(item.history) || !item.history[index]) return;

    const entry = item.history[index];
    editingLogContext = { itemId, index };

    document.getElementById('edit-log-weight').value = entry.weightGrams ?? '';
    document.getElementById('edit-log-date').value = (entry.date || item.startDate || todayIsoDate()).slice(0, 10);
    document.getElementById('edit-log-note').value = entry.note || '';

    const modal = document.getElementById('edit-log-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.getElementById('edit-log-weight').focus();
  }

  function closeEditLogModal() {
    editingLogContext = null;
    const modal = document.getElementById('edit-log-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.getElementById('edit-log-form').reset();
  }

  function openDeleteModal({ title, promptHtml, metaText, confirmLabel, onConfirm }) {
    pendingDeleteAction = onConfirm;
    document.getElementById('delete-modal-title').textContent = title;
    document.getElementById('delete-cut-prompt-text').innerHTML = promptHtml;
    document.getElementById('delete-cut-meta-text').textContent = metaText || '';
    document.getElementById('btn-confirm-delete-cut').textContent = confirmLabel || 'Delete';

    const modal = document.getElementById('delete-cut-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.getElementById('btn-confirm-delete-cut').focus();
  }

  function closeDeleteCutModal() {
    pendingDeleteAction = null;
    const modal = document.getElementById('delete-cut-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  function requestDeleteLogEntryModal(itemId, index) {
    const item = state.items.find((i) => i.id === itemId);
    if (!item || !Array.isArray(item.history) || !item.history[index]) return;

    const removed = item.history[index];
    const logDate = removed.date || 'no date';
    const noteSnippet = removed.note ? ` • "${removed.note}"` : '';

    openDeleteModal({
      title: 'Delete Weight Log Entry',
      promptHtml: `Remove the <span class="font-semibold text-white">[${removed.weightGrams}g]</span> weighing entry on <span class="font-mono text-amber-300">${logDate}</span> from <span class="font-semibold text-white">"${item.name}"</span>?`,
      metaText: `Cut: ${item.name} • Logged: [${removed.weightGrams}g] on ${logDate}${noteSnippet}`,
      confirmLabel: 'Delete Entry',
      onConfirm: async () => {
        item.history.splice(index, 1);
        recalculateCutFromHistory(item);
        refreshPayloadPreview(`Deleted log entry [${removed.weightGrams}g] from "${item.name}"`);
        renderAll();
        if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
          await pushToSheetBridge();
        }
      },
    });
  }

  function renderWeighingHistoryBox(selectedItem) {
    const titleEl = document.getElementById('weighing-history-title');
    const countEl = document.getElementById('weighing-history-count');
    const container = document.getElementById('weighing-history-container');

    if (!titleEl || !countEl || !container) return;

    if (!selectedItem) {
      titleEl.textContent = 'Weighing History';
      countEl.textContent = '0 logs';
      container.innerHTML = `<p class="text-slate-500">No hanging cut selected yet.</p>`;
      return;
    }

    titleEl.textContent = `Weighing History — ${selectedItem.name}`;
    const rawHistory = Array.isArray(selectedItem.history) ? selectedItem.history : [];
    const startW = Number(selectedItem.startWeight) || (rawHistory[0] ? Number(rawHistory[0].weightGrams) : 0) || 1;

    countEl.textContent = `${rawHistory.length} ${rawHistory.length === 1 ? 'log' : 'logs'}`;

    if (!rawHistory.length) {
      container.innerHTML = `<p class="text-slate-500">No weight log entries recorded yet for ${selectedItem.name}.</p>`;
      return;
    }

    const enriched = rawHistory
      .map((entry, idx) => {
        const w = Number(entry.weightGrams) || 0;
        const weightLossG = +(startW - w).toFixed(1);
        const lossFromStart = +((weightLossG / startW) * 100).toFixed(1);
        return {
          originalIndex: idx,
          date: entry.date || selectedItem.lastLogged || '—',
          weightGrams: w,
          weightLossG,
          lossFromStart,
          note: entry.note || '',
          isInitial: idx === 0,
        };
      })
      .reverse();

    container.innerHTML = enriched
      .map((row) => {
        const lossText = row.isInitial
          ? 'Initial [0.0g lost]'
          : `-[${row.weightLossG.toFixed(1)}g] lost`;
        const lossClass = row.isInitial
          ? 'text-slate-400'
          : row.weightLossG > 0
          ? 'text-emerald-300'
          : 'text-slate-400';

        return `
          <div class="rounded-xl bg-[#0b0e14] border border-slate-800/90 px-3 py-2 flex items-start justify-between gap-2.5">
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2 font-mono">
                <span class="text-slate-300 font-semibold">${row.date}</span>
                <span class="text-amber-300 font-bold">[${row.weightGrams.toLocaleString()}g]</span>
                <span class="text-[11px] ${lossClass}">${lossText}</span>
              </div>
              ${row.note ? `<div class="text-[11px] text-slate-400 truncate mt-0.5" title="${row.note}">${row.note}</div>` : ''}
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <span class="text-[11px] font-mono px-2 py-0.5 rounded-md bg-slate-900 text-slate-300 border border-slate-800">
                ${Math.max(0, row.lossFromStart).toFixed(1)}% loss
              </span>
              <button
                type="button"
                data-edit-index="${row.originalIndex}"
                class="edit-log-btn px-2 py-0.5 rounded-md text-[11px] font-mono bg-sky-950/60 hover:bg-sky-900/70 text-sky-300 border border-sky-500/35 transition cursor-pointer"
              >
                Edit
              </button>
              <button
                type="button"
                data-del-index="${row.originalIndex}"
                class="del-log-btn px-2 py-0.5 rounded-md text-[11px] font-mono bg-rose-950/50 hover:bg-rose-900/60 text-rose-300 border border-rose-500/35 transition cursor-pointer"
              >
                Del
              </button>
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('.edit-log-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-edit-index'));
        openEditLogModal(selectedItem.id, idx);
      });
    });

    container.querySelectorAll('.del-log-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-del-index'));
        requestDeleteLogEntryModal(selectedItem.id, idx);
      });
    });
  }

  function requestDeleteCutModal(cutId) {
    const target = state.items.find((i) => i.id === cutId);
    if (!target) return;

    const isFridge = isFridgeItem(target);
    const latestW = getLatestCutWeight(target);
    const logCount = Array.isArray(target.history) ? target.history.length : 0;
    const meta = isFridge
      ? `[${formatCureMethodName(target.cureMethod)}${latestW > 0 ? ` • ${latestW}g` : ''}] • Target ${target.readyDate || '—'}`
      : `[${latestW}g / ${target.startWeight}g] • ${logCount} weight log ${logCount === 1 ? 'entry' : 'entries'}`;

    openDeleteModal({
      title: 'Delete Cut',
      promptHtml: `Permanently remove <span class="font-semibold text-white">"${target.name}"</span> from your tracker?`,
      metaText: meta,
      confirmLabel: 'Delete Cut',
      onConfirm: async () => {
        const idx = state.items.findIndex((i) => i.id === cutId);
        if (idx === -1) return;
        state.items.splice(idx, 1);
        if (state.selectedId === cutId) {
          const nextActive = state.items.find((i) => i.status === 'active');
          state.selectedId = nextActive ? nextActive.id : '';
        }
        refreshPayloadPreview(`Deleted cut "${target.name}"`);
        renderAll();
        if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
          await pushToSheetBridge();
        }
      },
    });
  }

  function renderInspector() {
    const selectEl = document.getElementById('weight-item-select');
    const editCutBtn = document.getElementById('btn-edit-selected-cut');
    const deleteCutBtn = document.getElementById('btn-delete-selected-cut');
    const transferBtn = document.getElementById('btn-transfer-chamber');
    const completeBtn = document.getElementById('btn-mark-completed');
    const logSubmitBtn = document.getElementById('btn-log-weight-submit');
    const prepHangBtn = document.getElementById('btn-prep-hang-workbench');
    const weightInputsGroup = document.getElementById('chamber-weight-inputs-group');
    const weightInput = document.getElementById('new-weight-input');
    const badge = document.getElementById('selected-item-badge');

    const activeItems = state.items.filter((i) => i.status === 'active');

    if (!activeItems.length) {
      selectEl.innerHTML = `<option value="">No active cuts loaded (add a cut to EQ Fridge or chamber)</option>`;
      document.getElementById('inspector-details').innerHTML = `
        <p class="text-xs text-slate-400">Select an active cut from the <span class="font-mono text-sky-300">EQ Fridge</span> or <span class="font-mono text-emerald-300">Curing / Fermentation</span> rack to inspect details and manage actions.</p>
      `;
      if (weightInputsGroup) weightInputsGroup.classList.remove('hidden');
      if (logSubmitBtn) logSubmitBtn.classList.remove('hidden');
      if (prepHangBtn) {
        prepHangBtn.classList.add('hidden');
        prepHangBtn.dataset.cutId = '';
      }
      if (weightInput) weightInput.required = true;
      if (completeBtn) completeBtn.disabled = true;
      if (editCutBtn) editCutBtn.disabled = true;
      if (transferBtn) {
        transferBtn.classList.remove('hidden');
        transferBtn.disabled = true;
        transferBtn.textContent = 'Move to Fermentation';
      }
      if (deleteCutBtn) {
        deleteCutBtn.disabled = true;
        deleteCutBtn.dataset.cutId = '';
      }
      if (badge) {
        badge.textContent = 'Sheet-Driven';
        badge.className = 'text-xs font-mono px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700';
      }
      renderWeighingHistoryBox(null);
      updateLossPreview(null);
      return;
    }

    let selectedItem = activeItems.find((i) => i.id === state.selectedId);
    if (!selectedItem) {
      selectedItem = activeItems[0];
      state.selectedId = selectedItem.id;
    }

    const isFridgeSelected = isFridgeItem(selectedItem);
    const latestSelectedW = getLatestCutWeight(selectedItem);

    selectEl.innerHTML = activeItems
      .map((item) => {
        const w = getLatestCutWeight(item);
        let label = `${item.name} [${w}g / ${item.startWeight}g]`;
        if (isFridgeItem(item)) {
          const st = normalizeFridgeStatus(item.sheetStatus);
          const isMidOrPost = st === 'Mid-Cure EQ' || st === 'Post-Cure EQ';
          const tag = isMidOrPost ? st : formatCureMethodName(item.cureMethod);
          label = `${item.name} [${tag}${w > 0 ? ` • ${w}g` : ''}]`;
        }
        return `<option value="${item.id}" ${item.id === selectedItem.id ? 'selected' : ''}>${label}</option>`;
      })
      .join('');

    if (editCutBtn) editCutBtn.disabled = false;
    if (completeBtn) completeBtn.disabled = false;
    if (deleteCutBtn) {
      deleteCutBtn.disabled = false;
      deleteCutBtn.dataset.cutId = selectedItem.id;
    }

    if (isFridgeSelected) {
      const sched = computeFridgeScheduleInfo(selectedItem);
      const st = normalizeFridgeStatus(selectedItem.sheetStatus);
      const isMidCure = st === 'Mid-Cure EQ';
      const isPostCure = st === 'Post-Cure EQ';
      const isMidOrPost = isMidCure || isPostCure;
      const stageOrMethodText = isMidOrPost ? st : formatCureMethodName(selectedItem.cureMethod);
      const toneClass =
        sched.tone === 'emerald'
          ? 'text-emerald-300'
          : sched.tone === 'amber'
          ? 'text-amber-300'
          : 'text-sky-300';

      if (badge) {
        badge.textContent = stageOrMethodText;
        badge.className = isMidCure
          ? 'text-xs font-mono px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/35'
          : isPostCure
          ? 'text-xs font-mono px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
          : 'text-xs font-mono px-2.5 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30';
      }

      if (weightInputsGroup) weightInputsGroup.classList.add('hidden');
      if (logSubmitBtn) logSubmitBtn.classList.add('hidden');
      if (transferBtn) {
        transferBtn.classList.add('hidden');
        transferBtn.disabled = true;
      }
      if (prepHangBtn) {
        prepHangBtn.classList.remove('hidden');
        prepHangBtn.dataset.cutId = selectedItem.id;
      }
      if (weightInput) weightInput.required = false;

      const latestText = latestSelectedW > 0 ? `[${latestSelectedW.toLocaleString()}g]` : '[—]';
      const origText = Number(selectedItem.startWeight) > 0
        ? `[${Number(selectedItem.startWeight).toLocaleString()}g]`
        : (Number(selectedItem.greenWeightGrams) > 0 ? `[${Number(selectedItem.greenWeightGrams).toLocaleString()}g]` : '[—]');
      const brineText = Number(selectedItem.brineWaterGrams) > 0
        ? `[${Number(selectedItem.brineWaterGrams).toLocaleString()}g]`
        : '';

      document.getElementById('inspector-details').innerHTML = `
        <div class="grid grid-cols-3 gap-2.5 bg-[#0b0e14] border border-slate-800/90 rounded-xl p-3">
          <div>
            <div class="text-[11px] text-slate-400">Current Weight</div>
            <div class="text-sm sm:text-base font-bold font-mono text-amber-300 mt-0.5">${latestText}</div>
          </div>
          <div>
            <div class="text-[11px] text-slate-400">Start / Brine</div>
            <div class="text-xs sm:text-sm font-bold font-mono text-sky-300 mt-1">${origText}${brineText ? ` + ${brineText}` : ''}</div>
          </div>
          <div>
            <div class="text-[11px] text-slate-400">Countdown</div>
            <div class="text-xs sm:text-sm font-bold font-mono ${toneClass} mt-1">${sched.countdownLabel}</div>
          </div>
        </div>

        <div class="rounded-xl bg-slate-900/75 border border-slate-800/80 p-3 space-y-1.5 text-xs">
          <div class="flex justify-between gap-2">
            <span class="text-slate-400">${isMidOrPost ? 'Active Status:' : 'Cure Method:'}</span>
            <span class="font-mono ${isMidCure ? 'text-rose-300' : isPostCure ? 'text-emerald-300' : 'text-sky-300'} font-semibold">[${stageOrMethodText}${latestSelectedW > 0 ? ` • ${latestSelectedW.toLocaleString()}g` : ''}]</span>
          </div>
          <div class="flex justify-between gap-2">
            <span class="text-slate-400">Start Date:</span>
            <span class="font-mono text-slate-200">${selectedItem.startDate || '—'}</span>
          </div>
          <div class="flex justify-between gap-2">
            <span class="text-slate-400">Target Ready Date:</span>
            <span class="font-mono text-amber-300 font-semibold">${selectedItem.readyDate || '—'}</span>
          </div>
          <div class="flex justify-between gap-2">
            <span class="text-slate-400">Schedule Status:</span>
            <span class="font-mono ${toneClass} font-medium">${sched.countdownLabel}</span>
          </div>
          <div class="text-[11px] text-slate-400 pt-1 border-t border-slate-800/70">
            ${selectedItem.notes || 'No notes logged for this EQ fridge cut.'}
          </div>
        </div>
      `;

      renderWeighingHistoryBox(Array.isArray(selectedItem.history) && selectedItem.history.length ? selectedItem : null);
      updateLossPreview(null);
      return;
    }

    if (weightInputsGroup) weightInputsGroup.classList.remove('hidden');
    if (logSubmitBtn) logSubmitBtn.classList.remove('hidden');
    if (prepHangBtn) {
      prepHangBtn.classList.add('hidden');
      prepHangBtn.dataset.cutId = '';
    }
    if (weightInput) weightInput.required = true;

    if (transferBtn) {
      transferBtn.classList.remove('hidden');
      transferBtn.disabled = false;
      transferBtn.textContent = selectedItem.zone === 'fermentation'
        ? 'Move to Curing'
        : 'Move to Fermentation';
    }

    const m = computeItemMetrics(selectedItem);
    const fermentInfo = computeFermentationInfo(selectedItem);

    if (badge) {
      badge.textContent = m.statusText;
      if (m.statusColor === 'emerald') {
        badge.className = 'text-xs font-mono px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30';
      } else if (m.statusColor === 'sky') {
        badge.className = 'text-xs font-mono px-2.5 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30';
      } else if (m.statusColor === 'rose') {
        badge.className = 'text-xs font-mono px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30';
      } else {
        badge.className = 'text-xs font-mono px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30';
      }
    }

    const barColor =
      m.statusColor === 'emerald'
        ? 'bg-emerald-400'
        : m.statusColor === 'sky'
        ? 'bg-sky-400'
        : m.statusColor === 'rose'
        ? 'bg-rose-400'
        : 'bg-gradient-to-r from-amber-500 to-orange-400';

    const chamberLabel = selectedItem.zone === 'fermentation'
      ? 'Fermentation Chamber'
      : 'Curing Chamber';

    const fermentBlockHtml = fermentInfo
      ? `
        <div class="pt-2 border-t border-slate-800/70 space-y-2">
          <div class="flex justify-between gap-2">
            <span class="text-slate-400">Fermentation Elapsed:</span>
            <span class="font-mono ${
              fermentInfo.tone === 'emerald'
                ? 'text-emerald-300'
                : fermentInfo.tone === 'rose'
                ? 'text-rose-300'
                : 'text-sky-300'
            } font-semibold">${fermentInfo.badgeText}</span>
          </div>
          <div class="flex justify-between gap-2">
            <span class="text-slate-400">48h / 72h Target Window:</span>
            <span class="font-mono text-slate-200">${fermentInfo.window48hText} &ndash; ${fermentInfo.window72hText}</span>
          </div>
          <div class="text-[11px] font-mono ${
            fermentInfo.tone === 'emerald'
              ? 'text-emerald-300'
              : fermentInfo.tone === 'rose'
              ? 'text-rose-300'
              : 'text-sky-300'
          }">${fermentInfo.statusLabel}</div>
          <div class="pt-1">
            <button
              id="btn-open-ferment-date-modal"
              type="button"
              class="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-sky-300 border border-sky-500/35 transition cursor-pointer"
            >
              Edit Fermentation Start
            </button>
          </div>
        </div>
      `
      : '';

    document.getElementById('inspector-details').innerHTML = `
      <div class="grid grid-cols-3 gap-2.5 bg-[#0b0e14] border border-slate-800/90 rounded-xl p-3">
        <div>
          <div class="text-[11px] text-slate-400">Starting Weight</div>
          <div class="text-sm sm:text-base font-bold font-mono text-white mt-0.5">[${Number(selectedItem.startWeight).toLocaleString()}g]</div>
        </div>
        <div>
          <div class="text-[11px] text-slate-400">Current Weight</div>
          <div class="text-sm sm:text-base font-bold font-mono text-amber-400 mt-0.5">[${Number(latestSelectedW).toLocaleString()}g]</div>
        </div>
        <div>
          <div class="text-[11px] text-slate-400">Lost [${m.lostGrams}g]</div>
          <div class="text-sm sm:text-base font-bold font-mono text-white mt-0.5">${m.lossPct.toFixed(1)}%</div>
        </div>
      </div>

      <div>
        <div class="flex items-center justify-between text-xs mb-1.5">
          <span class="text-slate-400">Progress to Target ${m.targetLossPct.toFixed(1)}% [${m.targetWeight}g]</span>
          <span class="font-mono font-semibold text-amber-300">${m.progressPct.toFixed(0)}%</span>
        </div>
        <div class="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden border border-slate-700/60">
          <div class="h-full ${barColor} transition-all duration-300" style="width: ${m.progressPct.toFixed(1)}%"></div>
        </div>
      </div>

      <div class="rounded-xl bg-slate-900/75 border border-slate-800/80 p-3 space-y-1.5 text-xs">
        <div class="flex justify-between gap-2">
          <span class="text-slate-400">Active Chamber:</span>
          <span class="font-mono ${selectedItem.zone === 'fermentation' ? 'text-amber-300' : 'text-emerald-300'} font-semibold">${chamberLabel}</span>
        </div>
        <div class="flex justify-between gap-2">
          <span class="text-slate-400">Start Date:</span>
          <span class="font-mono text-slate-200">${selectedItem.startDate || '—'}</span>
        </div>
        ${fermentBlockHtml}
        <div class="flex justify-between gap-2">
          <span class="text-slate-400">Target Loss Range:</span>
          <span class="font-mono text-slate-200 font-medium">${m.lossMin}&ndash;${m.lossMax}% [${m.weightAtMaxLoss}g&ndash;${m.weightAtMinLoss}g]</span>
        </div>
        <div class="flex justify-between gap-2">
          <span class="text-slate-400">Target:</span>
          <span class="font-mono text-amber-300 font-semibold">${m.targetLossPct.toFixed(1)}% [${m.targetWeight}g]</span>
        </div>
        <div class="flex justify-between gap-2">
          <span class="text-slate-400">Remaining:</span>
          <span class="font-mono font-semibold ${m.remainingGrams === 0 ? 'text-emerald-400' : 'text-amber-300'}">
            ${m.remainingGrams === 0 ? '[0.0g] (Target reached)' : `[${m.remainingGrams.toFixed(1)}g]`}
          </span>
        </div>
        <div class="flex justify-between gap-2">
          <span class="text-slate-400">Expected Finish Date:</span>
          <span class="font-mono text-sky-300 font-medium">${m.expectedFullDateText}</span>
        </div>
        <div class="text-[11px] text-slate-400 pt-1 border-t border-slate-800/70">
          ${selectedItem.notes || ''}
        </div>
      </div>
    `;

    const openFermBtn = document.getElementById('btn-open-ferment-date-modal');
    if (openFermBtn) {
      openFermBtn.addEventListener('click', () => openFermentDateModal(selectedItem));
    }

    if (weightInput && document.activeElement !== weightInput) {
      weightInput.value = latestSelectedW;
    }

    updateLossPreview(selectedItem);
    renderWeighingHistoryBox(selectedItem);
  }

  function renderCompletedList() {
    const completed = state.items.filter((i) => i.status === 'completed');
    document.getElementById('completed-count-pill').textContent = String(completed.length);

    const listContainer = document.getElementById('completed-list-container');
    const chevron = document.getElementById('completed-chevron');
    if (state.completedExpanded) {
      listContainer.classList.remove('hidden');
      chevron.classList.add('rotate-180');
    } else {
      listContainer.classList.add('hidden');
      chevron.classList.remove('rotate-180');
    }

    if (!completed.length) {
      listContainer.innerHTML = `<p class="text-slate-500">No items marked as Pulled / Completed yet.</p>`;
      return;
    }

    listContainer.innerHTML = completed
      .map((item) => {
        const wasFridgeOnly = isFridgeItem(item);
        const latestW = getLatestCutWeight(item);
        const m = wasFridgeOnly ? null : computeItemMetrics(item);
        const subLine = wasFridgeOnly
          ? `[${formatCureMethodName(item.cureMethod)}${latestW > 0 ? ` • ${latestW}g` : ''}] • Pulled ${item.lastLogged || '—'} (No air-dry)`
          : `[${item.startWeight}g &rarr; ${latestW}g] (${m.lossPct.toFixed(1)}% loss)`;

        const eqButtonHtml = !wasFridgeOnly
          ? `<button
                type="button"
                data-pull-completed-id="${item.id}"
                class="pull-completed-btn px-2.5 py-1 rounded-lg text-[11px] font-mono bg-sky-950/60 hover:bg-sky-900/70 text-sky-300 border border-sky-500/35 cursor-pointer"
              >
                To EQ Fridge
              </button>`
          : '';

        return `
          <div class="flex items-center justify-between gap-2 rounded-xl bg-[#0b0e14] border border-slate-800 px-3 py-2.5">
            <div class="min-w-0">
              <div class="font-semibold text-white truncate">${item.name}</div>
              <div class="font-mono text-[11px] text-slate-400">
                ${subLine}
              </div>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-restore-id="${item.id}"
                class="restore-item-btn px-2.5 py-1 rounded-lg text-[11px] font-mono bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 cursor-pointer"
              >
                ${wasFridgeOnly ? 'To EQ Fridge' : 'Re-hang'}
              </button>
              ${eqButtonHtml}
              <button
                type="button"
                data-delete-completed-id="${item.id}"
                class="delete-completed-btn px-2.5 py-1 rounded-lg text-[11px] font-mono bg-rose-950/50 hover:bg-rose-900/60 text-rose-300 border border-rose-500/35 cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        `;
      })
      .join('');

    listContainer.querySelectorAll('.pull-completed-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-pull-completed-id');
        const target = state.items.find((i) => i.id === id);
        if (target) openPullActionModal(target, 'eq_post_cure');
      });
    });

    listContainer.querySelectorAll('.restore-item-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-restore-id');
        const target = state.items.find((i) => i.id === id);
        if (target) {
          target.status = 'active';
          const latestW = getLatestCutWeight(target);
          if (isFridgeItem(target)) {
            if (latestW > 0) {
              target.currentWeight = latestW;
              target.greenWeightGrams = latestW;
            }
            target.sheetStatus = normalizeFridgeStatus(target.sheetStatus);
            refreshPayloadPreview(`Returned "${target.name}" to EQ Fridge`);
          } else {
            if (latestW > 0) target.currentWeight = latestW;
            if (target.zone === 'fermentation' && !target.fermentationStartedAt) {
              target.fermentationStartedAt = target.lastFermentationStartedAt || nowIsoTimestamp();
            }
            state.selectedId = target.id;
            refreshPayloadPreview(`Returned "${target.name}" to active chamber`);
          }
          renderAll();
          if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
            await pushToSheetBridge();
          }
        }
      });
    });

    listContainer.querySelectorAll('.delete-completed-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-delete-completed-id');
        requestDeleteCutModal(id);
      });
    });
  }

  async function pushToSheetBridge() {
    const nowStamp = formatLocalSyncStamp();
    const payload = serializeBridgePayload();
    payload.syncedAt = nowStamp;
    state.syncedAt = nowStamp;
    refreshPayloadPreview();
    renderBridgeHeader();

    const statusEl = document.getElementById('bridge-status-text');
    if (!bridgeCfg.bridgeUrl) {
      if (statusEl) {
        statusEl.dataset.customStatus = '1';
        statusEl.textContent = 'No Apps Script Web App URL configured — open Bridge Config to add one.';
      }
      showToast('Add Apps Script Web App URL in Bridge Config to push to Google Sheet.');
      return;
    }

    try {
      const res = await fetch(bridgeCfg.bridgeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ payload }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const finalStamp = (data && data.syncedAt) ? data.syncedAt : formatLocalSyncStamp();
      const pushedUrl = String((data && data.sheetUrl) || (data.payload && data.payload.sheetUrl) || '').trim();
      bridgeCfg.bridgeConnected = true;
      if (/^https?:\/\//i.test(pushedUrl)) {
        bridgeCfg.remoteSheetUrl = pushedUrl;
      }
      saveBridgeCfg();
      state.syncedAt = finalStamp;
      refreshPayloadPreview();
      if (statusEl) {
        statusEl.dataset.customStatus = '1';
        statusEl.textContent = `Pushed to Google Sheet (${finalStamp}).`;
      }
      renderBridgeHeader();
      showToast(`Pushed to Google Sheet (${finalStamp}).`);
    } catch (err) {
      if (statusEl) {
        statusEl.dataset.customStatus = '1';
        statusEl.textContent = `Push failed (${err.message}).`;
      }
      showToast(`Push error: ${err.message}`);
    }
  }

  async function pullFromSheetBridge(silent, clearFirst = false) {
    const statusEl = document.getElementById('bridge-status-text');
    if (clearFirst) {
      state = createEmptyState();
      renderAll();
      refreshPayloadPreview();
    }

    if (!bridgeCfg.bridgeUrl) {
      if (!silent) {
        if (statusEl) {
          statusEl.dataset.customStatus = '1';
          statusEl.textContent = 'Cleared local state. Paste Apps Script Web App URL in Bridge Config to pull from Sheet.';
        }
        showToast('Cleared local state. Add Apps Script Web App URL in Bridge Config to pull from Sheet.');
      }
      return;
    }

    try {
      const bustUrl = bridgeCfg.bridgeUrl + (bridgeCfg.bridgeUrl.includes('?') ? '&' : '?') + '_t=' + Date.now();
      const res = await fetch(bustUrl, { method: 'GET', cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data || data.ok === false) {
        throw new Error((data && data.error) || 'Apps Script returned ok:false');
      }

      const pulledStamp = formatLocalSyncStamp();
      const detectedUrl = String((data && data.sheetUrl) || (data.payload && data.payload.sheetUrl) || '').trim();
      bridgeCfg.bridgeConnected = true;
      if (/^https?:\/\//i.test(detectedUrl)) {
        bridgeCfg.remoteSheetUrl = detectedUrl;
      }
      saveBridgeCfg();
      if (data.payload) {
        const incomingState = buildStateFromSheetPayload(data.payload);
        state.items = incomingState.items;
        state.curingTempRange = incomingState.curingTempRange;
        state.curingHumidityRange = incomingState.curingHumidityRange;
        state.fermentTempRange = incomingState.fermentTempRange;
        state.fermentHumidityRange = incomingState.fermentHumidityRange;
        if (!state.items.some((i) => i.id === state.selectedId && i.status === 'active')) {
          state.selectedId = state.items.find((i) => i.status === 'active')?.id || '';
        }
      }

      state.syncedAt = pulledStamp;
      refreshPayloadPreview();
      renderAll();

      if (!silent && statusEl) {
        statusEl.dataset.customStatus = '1';
        statusEl.textContent = `Pulled from Google Sheet (${pulledStamp}).`;
      }
      if (!silent) showToast(`Pulled from Google Sheet (${pulledStamp}).`);
    } catch (err) {
      if (!silent && statusEl) {
        statusEl.dataset.customStatus = '1';
        statusEl.textContent = `Pull failed (${err.message}). Check Web App access = Anyone & redeploy.`;
      }
      if (!silent) showToast(`Pull failed: ${err.message}`);
    }
  }

  function setupBridgePolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (bridgeCfg.bridgeUrl && Number(bridgeCfg.pollSeconds) > 0) {
      pollTimer = setInterval(() => {
        pullFromSheetBridge(true, false);
      }, Number(bridgeCfg.pollSeconds) * 1000);
    }
  }

  function renderAll() {
    renderBridgeHeader();
    renderChamberRanges();
    renderChamberRacks();
    renderInspector();
    renderCompletedList();
    applyMobileLayoutState();
  }

  function bindEvents() {
    window.addEventListener('resize', applyMobileLayoutState);

    document.querySelectorAll('#mobile-bottom-bar .mobile-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.getAttribute('data-mobile-tab');
        if (tab) setMobileTab(tab);
      });
    });

    const scriptTextarea = document.getElementById('apps-script-textarea');
    if (scriptTextarea) {
      scriptTextarea.value = 'Loading apps_script/Code.gs...';
      loadAppsScriptSource()
        .then((text) => {
          scriptTextarea.value = text;
        })
        .catch((err) => {
          scriptTextarea.value = `${APPS_SCRIPT_INSTRUCTIONS}// Failed to load ./apps_script/Code.gs (${err.message})`;
        });
    }

    document.getElementById('bridge-url-input').value = bridgeCfg.bridgeUrl || '';
    document.getElementById('bridge-poll-input').value = bridgeCfg.pollSeconds ?? 0;
    document.getElementById('auto-push-checkbox').checked = Boolean(bridgeCfg.autoPush);

    document.querySelectorAll('.quick-date-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('data-target-date');
        const mode = btn.getAttribute('data-quick-date');
        const el = document.getElementById(targetId);
        if (!el) return;
        el.value = mode === 'yesterday' ? formatOffsetIsoDate(-1) : todayIsoDate();
      });
    });

    document.querySelectorAll('.quick-dt-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-quick-datetime');
        const el = document.getElementById('modal-ferment-start-input');
        if (!el) return;
        el.value = toDatetimeLocalValue(nowIsoTimestamp(mode === 'minus24h' ? -24 : 0));
      });
    });

    document.getElementById('auto-push-checkbox').addEventListener('change', (e) => {
      bridgeCfg.autoPush = e.target.checked;
      saveBridgeCfg();
      showToast(bridgeCfg.autoPush ? 'Auto-Push on Log enabled.' : 'Auto-Push on Log disabled.');
    });

    document.getElementById('btn-toggle-bridge-panel').addEventListener('click', () => {
      document.getElementById('sheet-bridge-panel').classList.toggle('hidden');
    });

    document.getElementById('btn-save-bridge').addEventListener('click', async () => {
      const nextUrl = document.getElementById('bridge-url-input').value.trim();
      const urlChanged = nextUrl !== (bridgeCfg.bridgeUrl || '');
      bridgeCfg = {
        ...bridgeCfg,
        bridgeUrl: nextUrl,
        bridgeConnected: nextUrl ? (urlChanged ? false : Boolean(bridgeCfg.bridgeConnected)) : false,
        remoteSheetUrl: nextUrl ? (urlChanged ? '' : (bridgeCfg.remoteSheetUrl || '')) : '',
        pollSeconds: Math.max(0, parseInt(document.getElementById('bridge-poll-input').value, 10) || 0),
      };
      saveBridgeCfg();
      setupBridgePolling();
      const statusEl = document.getElementById('bridge-status-text');
      if (statusEl) {
        statusEl.dataset.customStatus = '1';
        statusEl.textContent = nextUrl ? 'Bridge settings saved — connecting...' : 'Bridge settings saved.';
      }
      renderBridgeHeader();
      document.getElementById('sheet-bridge-panel').classList.add('hidden');
      showToast('Saved Google Sheet Bridge configuration.');
      if (bridgeCfg.bridgeUrl) {
        await pullFromSheetBridge(false, false);
      }
    });

    const voiceAssistant =
      typeof createVoiceWeightAssistant === 'function'
        ? createVoiceWeightAssistant({
            getState: () => state,
            getBridgeCfg: () => bridgeCfg,
            getLatestCutWeight,
            isFridgeItem,
            moveCutToFridgeWithLatestWeight,
            todayIsoDate,
            formatOffsetIsoDate,
            nowIsoTimestamp,
            commitStateChange,
            showToast,
          })
        : null;

    const geminiKeyInput = document.getElementById('gemini-api-key-input');
    const geminiModelInput = document.getElementById('gemini-model-input');
    const voiceStatusEl = document.getElementById('voice-assistant-status');
    const voiceInputEl = document.getElementById('voice-command-input');
    const voicePttBtn = document.getElementById('btn-voice-ptt');
    const voicePttLabel = document.getElementById('btn-voice-ptt-label');
    const voiceFormEl = document.getElementById('voice-command-form');

    if (voiceAssistant) {
      const savedGemini = voiceAssistant.loadGeminiConfig();
      if (geminiKeyInput) geminiKeyInput.value = savedGemini.apiKey || '';
      if (geminiModelInput) geminiModelInput.value = savedGemini.model || 'gemini-2.5-flash';

      document.getElementById('btn-save-bridge')?.addEventListener('click', () => {
        voiceAssistant.saveGeminiConfig(
          geminiKeyInput ? geminiKeyInput.value : '',
          geminiModelInput ? geminiModelInput.value : 'gemini-2.5-flash'
        );
      });

      voicePttBtn?.addEventListener('click', () => {
        voiceAssistant.startPushToTalk({
          onTranscript: (text) => {
            if (voiceInputEl) voiceInputEl.value = text;
          },
          onStatusChange: (statusText) => {
            if (voiceStatusEl) voiceStatusEl.textContent = statusText;
            if (voicePttLabel) {
              voicePttLabel.textContent = statusText.startsWith('Listening') ? 'Stop' : 'Speak';
            }
          },
        });
      });

      voiceFormEl?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const cmd = voiceInputEl ? voiceInputEl.value.trim() : '';
        if (!cmd) {
          showToast('Speak or type a command first.');
          return;
        }
        if (voiceStatusEl) voiceStatusEl.textContent = 'Matching active cut with Gemini...';
        try {
          const outcome = await voiceAssistant.processVoiceCommand(cmd);
          if (voiceStatusEl) voiceStatusEl.textContent = outcome.message;
          if (outcome.ok && voiceInputEl) voiceInputEl.value = '';
        } catch (err) {
          if (voiceStatusEl) voiceStatusEl.textContent = `Error: ${err.message}`;
          showToast(err.message);
        }
      });
    }

    document.getElementById('btn-push-sheet').addEventListener('click', () => pushToSheetBridge());
    document.getElementById('btn-pull-sheet').addEventListener('click', () => pullFromSheetBridge(false, false));

    document.getElementById('btn-copy-apps-script').addEventListener('click', () => {
      navigator.clipboard?.writeText(document.getElementById('apps-script-textarea').value);
      showToast('Copied Apps Script Web App code.');
    });

    document.getElementById('btn-copy-payload-json').addEventListener('click', () => {
      navigator.clipboard?.writeText(document.getElementById('payload-json-textarea').value);
      showToast('Copied live bridge payload JSON.');
    });

    document.getElementById('btn-transfer-chamber').addEventListener('click', () => {
      transferSelectedCutChamber();
    });

    document.getElementById('btn-edit-selected-cut').addEventListener('click', () => {
      const activeItems = state.items.filter((i) => i.status === 'active');
      const selected = activeItems.find((i) => i.id === state.selectedId) || activeItems[0];
      if (selected) openEditCutModal(selected.id);
    });

    document.getElementById('btn-prep-hang-workbench').addEventListener('click', () => {
      const cutId = document.getElementById('btn-prep-hang-workbench').dataset.cutId || state.selectedId;
      if (cutId) openPrepHangModal(cutId);
    });

    const prepHangModal = document.getElementById('prep-hang-modal');
    document.getElementById('btn-close-prep-hang-modal').addEventListener('click', closePrepHangModal);
    document.getElementById('btn-cancel-prep-hang-modal').addEventListener('click', closePrepHangModal);
    prepHangModal.addEventListener('click', (e) => {
      if (e.target === prepHangModal) closePrepHangModal();
    });

    document.getElementById('prep-hang-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const item = state.items.find((i) => i.id === prepHangCutId);
      if (!item) {
        closePrepHangModal();
        return;
      }

      const destZone = document.getElementById('prep-hang-zone').value;
      const shape = normalizeCutSilhouette(document.getElementById('prep-hang-shape').value, item.name);
      const hangWeight = parseFloat(document.getElementById('prep-hang-weight').value);
      const hangDate = document.getElementById('prep-hang-date').value || todayIsoDate();
      const tMin = parseFloat(document.getElementById('prep-hang-target-min').value);
      const tMax = parseFloat(document.getElementById('prep-hang-target-max').value);
      const hangNotes = document.getElementById('prep-hang-notes').value.trim();

      if (isNaN(hangWeight) || hangWeight <= 0) {
        showToast('Please enter a valid post-cure hang weight in grams.');
        return;
      }

      const isFerment = destZone === 'fermentation';
      const startTs = hangDate === todayIsoDate() ? nowIsoTimestamp() : `${hangDate}T08:00:00`;
      const minPct = Math.min(tMin || 30, tMax || 35);
      const maxPct = Math.max(tMin || 30, tMax || 35);

      item.stage = 'chamber';
      item.zone = destZone;
      item.cutType = shape;
      item.type = shape === 'tenderloin' ? 'tenderloin' : shape === 'salami' ? 'salami' : 'whole-muscle';
      item.location = isFerment
        ? `Fermentation Chamber (${state.fermentTempRange || '20–24°C'}, ${state.fermentHumidityRange || '85–90% RH'})`
        : `Curing Chamber (${state.curingTempRange || '10–15°C'}, ${state.curingHumidityRange || '70–80% RH'})`;

      const hasExistingChamberHistory = Array.isArray(item.history) && item.history.length > 0 && Number(item.startWeight) > 0;
      if (!hasExistingChamberHistory) {
        item.startDate = hangDate;
        item.startWeight = hangWeight;
        item.history = [
          {
            id: 'w-' + Date.now(),
            date: hangDate,
            weightGrams: hangWeight,
            note: hangNotes || `Hung after ${formatCureMethodName(item.cureMethod)}`,
          },
        ];
        item.currentWeight = hangWeight;
        item.lastLogged = hangDate;
      } else {
        item.startDate = item.chamberStartDate || item.startDate || hangDate;
        item.currentWeight = hangWeight;
        item.lastLogged = hangDate;
      }
      item.chamberStartDate = item.startDate;
      item.targetLossMin = minPct;
      item.targetLossMax = maxPct;
      item.idealLoss = +((minPct + maxPct) / 2).toFixed(2);
      item.sheetStatus = isFerment ? 'Fermenting' : 'Curing';
      if (hangNotes) item.notes = hangNotes;

      if (isFerment) {
        item.fermentationStartedAt = startTs;
        item.lastFermentationStartedAt = startTs;
      } else {
        item.fermentationStartedAt = '';
      }

      state.selectedId = item.id;
      closePrepHangModal();
      refreshPayloadPreview(`Hung "${item.name}" [${hangWeight}g] in ${isFerment ? 'Fermentation' : 'Curing'} Chamber`);
      renderAll();

      if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
        await pushToSheetBridge();
      }
    });

    const pullModal = document.getElementById('pull-action-modal');
    document.getElementById('btn-close-pull-modal').addEventListener('click', closePullActionModal);
    document.getElementById('btn-cancel-pull-modal').addEventListener('click', closePullActionModal);
    pullModal.addEventListener('click', (e) => {
      if (e.target === pullModal) closePullActionModal();
    });

    document.getElementById('pull-action-mode').addEventListener('change', () => {
      togglePullEqFields();
      const days = parseInt(document.getElementById('pull-eq-days')?.value, 10) || 7;
      const targetInput = document.getElementById('pull-eq-target-date');
      if (targetInput) {
        targetInput.value = formatOffsetIsoDate(Math.max(1, days));
      }
    });

    document.getElementById('pull-eq-days').addEventListener('input', (e) => {
      const days = parseInt(e.target.value, 10) || 7;
      const targetInput = document.getElementById('pull-eq-target-date');
      if (targetInput) {
        targetInput.value = formatOffsetIsoDate(Math.max(1, days));
      }
    });

    document.getElementById('pull-action-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const item = state.items.find((i) => i.id === pullingCutId);
      if (!item) {
        closePullActionModal();
        return;
      }

      const mode = document.getElementById('pull-action-mode').value;
      const days = parseInt(document.getElementById('pull-eq-days').value, 10) || 7;
      const readyDate = document.getElementById('pull-eq-target-date').value || formatOffsetIsoDate(Math.max(1, days));
      const notes = document.getElementById('pull-action-notes').value.trim();
      const latestW = getLatestCutWeight(item);

      if (mode === 'eq_mid_cure' || mode === 'eq_post_cure') {
        moveCutToFridgeWithLatestWeight(item, { mode, days, readyDate, notes });
        state.selectedId = item.id;
        closePullActionModal();
        refreshPayloadPreview(`Pulled "${item.name}" [${latestW}g] to EQ Fridge until ${readyDate}`);
        renderAll();
      } else {
        if (latestW > 0) item.currentWeight = latestW;
        item.status = 'completed';
        item.lastLogged = todayIsoDate();
        item.sheetStatus = 'Completed';
        if (notes) item.notes = notes;
        state.completedExpanded = true;
        const nextActive = state.items.find((i) => i.status === 'active');
        state.selectedId = nextActive ? nextActive.id : '';
        closePullActionModal();
        refreshPayloadPreview(`Pulled & completed "${item.name}" [${latestW}g]`);
        renderAll();
      }

      if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
        await pushToSheetBridge();
      }
    });

    const editFridgeModal = document.getElementById('edit-fridge-modal');
    document.getElementById('btn-close-edit-fridge-modal').addEventListener('click', closeEditFridgeModal);
    document.getElementById('btn-cancel-edit-fridge-modal').addEventListener('click', closeEditFridgeModal);
    editFridgeModal.addEventListener('click', (e) => {
      if (e.target === editFridgeModal) closeEditFridgeModal();
    });

    document.getElementById('edit-fridge-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const item = state.items.find((i) => i.id === editingFridgeCutId);
      if (!item) {
        closeEditFridgeModal();
        return;
      }

      const nextName = document.getElementById('edit-fridge-name').value.trim();
      const nextMethod = document.getElementById('edit-fridge-method').value;
      const nextShape = normalizeCutSilhouette(document.getElementById('edit-fridge-shape').value, nextName);
      const nextStart = document.getElementById('edit-fridge-start-date').value || item.startDate || todayIsoDate();
      const nextReady = document.getElementById('edit-fridge-ready-date').value || item.readyDate || '';
      const nextMeatW = parseFloat(document.getElementById('edit-fridge-green-weight').value);
      const nextWaterW = parseFloat(document.getElementById('edit-fridge-water-weight').value);
      const nextNotes = document.getElementById('edit-fridge-notes').value.trim();

      if (nextName) item.name = nextName;
      item.cureMethod = nextMethod;
      item.cutType = nextShape;
      item.type = nextShape === 'tenderloin' ? 'tenderloin' : nextShape === 'salami' ? 'salami' : 'whole-muscle';
      item.startDate = nextStart;
      item.readyDate = nextReady;
      if (!isNaN(nextMeatW) && nextMeatW > 0) {
        item.greenWeightGrams = nextMeatW;
        item.currentWeight = nextMeatW;
      } else {
        item.greenWeightGrams = 0;
      }
      item.brineWaterGrams = !isNaN(nextWaterW) && nextWaterW > 0 ? nextWaterW : 0;
      item.notes = nextNotes;

      closeEditFridgeModal();
      refreshPayloadPreview(`Updated EQ fridge cut "${item.name}"`);
      renderAll();

      if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
        await pushToSheetBridge();
      }
    });

    const editCutModal = document.getElementById('edit-cut-modal');
    document.getElementById('btn-close-edit-cut-modal').addEventListener('click', closeEditCutModal);
    document.getElementById('btn-cancel-edit-cut-modal').addEventListener('click', closeEditCutModal);
    editCutModal.addEventListener('click', (e) => {
      if (e.target === editCutModal) closeEditCutModal();
    });

    document.getElementById('edit-cut-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const item = state.items.find((i) => i.id === editingCutId);
      if (!item) {
        closeEditCutModal();
        return;
      }

      const nextName = document.getElementById('edit-cut-name').value.trim();
      const nextShape = normalizeCutSilhouette(document.getElementById('edit-cut-shape').value, nextName);
      const nextStartWeight = parseFloat(document.getElementById('edit-cut-start-weight').value);
      const nextStartDate = document.getElementById('edit-cut-start-date').value;
      const nextMin = parseFloat(document.getElementById('edit-cut-target-min').value);
      const nextMax = parseFloat(document.getElementById('edit-cut-target-max').value);
      const nextNotes = document.getElementById('edit-cut-notes').value.trim();

      if (!nextName || isNaN(nextStartWeight) || nextStartWeight <= 0) return;

      item.name = nextName;
      item.cutType = nextShape;
      item.type = nextShape === 'tenderloin' ? 'tenderloin' : nextShape === 'salami' ? 'salami' : 'whole-muscle';
      item.startWeight = nextStartWeight;
      if (nextStartDate) {
        item.startDate = nextStartDate;
        if (item.zone === 'fermentation') {
          const prevTime = toDatetimeLocalValue(item.fermentationStartedAt || item.lastFermentationStartedAt);
          const timePart = prevTime ? prevTime.slice(10) : 'T08:00';
          item.fermentationStartedAt = `${nextStartDate}${timePart}:00`;
          item.lastFermentationStartedAt = item.fermentationStartedAt;
        }
      }
      if (!isNaN(nextMin) && !isNaN(nextMax)) {
        item.targetLossMin = Math.min(nextMin, nextMax);
        item.targetLossMax = Math.max(nextMin, nextMax);
        item.idealLoss = +((item.targetLossMin + item.targetLossMax) / 2).toFixed(2);
      }
      item.notes = nextNotes;
      recalculateCutFromHistory(item);

      closeEditCutModal();
      refreshPayloadPreview(`Updated cut "${item.name}"`);
      renderAll();

      if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
        await pushToSheetBridge();
      }
    });

    const fermModal = document.getElementById('ferment-date-modal');
    document.getElementById('btn-close-ferment-date-modal').addEventListener('click', closeFermentDateModal);
    document.getElementById('btn-cancel-ferment-date-modal').addEventListener('click', closeFermentDateModal);
    fermModal.addEventListener('click', (e) => {
      if (e.target === fermModal) closeFermentDateModal();
    });

    document.getElementById('ferment-date-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = document.getElementById('modal-ferment-start-input');
      const cutId = input.dataset.cutId;
      const rawVal = input.value;
      const item = state.items.find((i) => i.id === cutId);
      if (item && rawVal) {
        const fullIso = rawVal.length === 16 ? `${rawVal}:00` : rawVal;
        item.fermentationStartedAt = fullIso;
        item.lastFermentationStartedAt = fullIso;
        item.startDate = rawVal.slice(0, 10);
        refreshPayloadPreview(`Updated fermentation start time for "${item.name}"`);
        renderAll();
        closeFermentDateModal();
        if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
          await pushToSheetBridge();
        }
        return;
      }
      closeFermentDateModal();
    });

    document.getElementById('btn-delete-selected-cut').addEventListener('click', () => {
      const cutId = document.getElementById('btn-delete-selected-cut').dataset.cutId || state.selectedId;
      if (cutId) requestDeleteCutModal(cutId);
    });

    const delModal = document.getElementById('delete-cut-modal');
    document.getElementById('btn-close-delete-cut-modal').addEventListener('click', closeDeleteCutModal);
    document.getElementById('btn-cancel-delete-cut-modal').addEventListener('click', closeDeleteCutModal);
    delModal.addEventListener('click', (e) => {
      if (e.target === delModal) closeDeleteCutModal();
    });

    document.getElementById('btn-confirm-delete-cut').addEventListener('click', async () => {
      const action = pendingDeleteAction;
      const fallbackCutId = state.selectedId;
      closeDeleteCutModal();
      if (typeof action === 'function') {
        await action();
      } else if (fallbackCutId) {
        const idx = state.items.findIndex((i) => i.id === fallbackCutId);
        if (idx !== -1) {
          const removedCut = state.items[idx];
          state.items.splice(idx, 1);
          const nextActive = state.items.find((i) => i.status === 'active');
          state.selectedId = nextActive ? nextActive.id : '';
          await commitStateChange(`Deleted cut "${removedCut.name}"`);
        }
      }
    });

    document.getElementById('weight-item-select').addEventListener('change', (e) => {
      state.selectedId = e.target.value;
      renderInspector();
      renderChamberRacks();
    });

    document.getElementById('new-weight-input').addEventListener('input', () => {
      const activeItems = state.items.filter((i) => i.status === 'active' && !isFridgeItem(i));
      const selected = activeItems.find((i) => i.id === state.selectedId) || activeItems[0];
      updateLossPreview(selected);
    });

    document.getElementById('log-date-input').value = todayIsoDate();

    document.getElementById('weight-logger-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const activeItems = state.items.filter((i) => i.status === 'active' && !isFridgeItem(i));
      const selected = activeItems.find((i) => i.id === state.selectedId) || activeItems[0];
      if (!selected) return;

      const newWeight = parseFloat(document.getElementById('new-weight-input').value);
      const logDate = document.getElementById('log-date-input').value || todayIsoDate();
      const note = document.getElementById('log-note-input').value.trim();

      if (isNaN(newWeight) || newWeight <= 0) {
        showToast('Please enter a valid weight in grams.');
        return;
      }

      selected.currentWeight = newWeight;
      selected.lastLogged = logDate;
      if (!Array.isArray(selected.history)) selected.history = [];
      selected.history.push({
        id: 'w-' + Date.now(),
        date: logDate,
        weightGrams: newWeight,
        note: note || 'Logged weight update',
      });

      document.getElementById('log-note-input').value = '';
      mobileLoggerPopupOpen = false;
      refreshPayloadPreview(`Logged [${newWeight}g] for "${selected.name}" on ${logDate}`);
      renderAll();

      if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
        await pushToSheetBridge();
      }
    });

    document.getElementById('btn-mark-completed').addEventListener('click', async () => {
      const activeItems = state.items.filter((i) => i.status === 'active');
      const selected = activeItems.find((i) => i.id === state.selectedId) || activeItems[0];
      if (!selected) return;

      if (isFridgeItem(selected)) {
        await completeFridgeCutWithoutHanging(selected.id);
        return;
      }

      openPullActionModal(selected, 'finish_complete');
    });

    document.getElementById('toggle-completed-btn').addEventListener('click', () => {
      state.completedExpanded = !state.completedExpanded;
      renderCompletedList();
    });

    const editLogModal = document.getElementById('edit-log-modal');
    document.getElementById('btn-close-edit-log-modal').addEventListener('click', closeEditLogModal);
    document.getElementById('btn-cancel-edit-log-modal').addEventListener('click', closeEditLogModal);
    editLogModal.addEventListener('click', (e) => {
      if (e.target === editLogModal) closeEditLogModal();
    });

    document.getElementById('edit-log-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!editingLogContext) return;
      const { itemId, index } = editingLogContext;
      const item = state.items.find((i) => i.id === itemId);
      if (!item || !Array.isArray(item.history) || !item.history[index]) {
        closeEditLogModal();
        return;
      }

      const updatedWeight = parseFloat(document.getElementById('edit-log-weight').value);
      const updatedDate = document.getElementById('edit-log-date').value || item.startDate || todayIsoDate();
      const updatedNote = document.getElementById('edit-log-note').value.trim();

      if (isNaN(updatedWeight) || updatedWeight <= 0) {
        showToast('Please enter a valid weight in grams.');
        return;
      }

      item.history[index] = {
        ...item.history[index],
        weightGrams: updatedWeight,
        date: updatedDate,
        note: updatedNote,
      };

      recalculateCutFromHistory(item);
      closeEditLogModal();
      refreshPayloadPreview(`Updated log entry to [${updatedWeight}g] for "${item.name}"`);
      renderAll();

      if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
        await pushToSheetBridge();
      }
    });

    const addModal = document.getElementById('add-batch-modal');
    const zoneSelect = document.getElementById('batch-zone');
    const presetSelect = document.getElementById('batch-preset-select');

    document.getElementById('btn-open-add-modal').addEventListener('click', () => {
      const defaultZone = isMobileTabViewport() && MOBILE_CHAMBER_ORDER.includes(activeMobileTab)
        ? activeMobileTab
        : 'fridge';
      zoneSelect.value = defaultZone;
      document.getElementById('batch-cure-method').value = 'eq_vacuum';
      document.getElementById('batch-fridge-start-date').value = todayIsoDate();
      document.getElementById('batch-fridge-ready-date').value = formatOffsetIsoDate(7);
      document.getElementById('batch-start-date').value = todayIsoDate();
      document.getElementById('batch-target-min').value = 30;
      document.getElementById('batch-target-max').value = 35;
      document.getElementById('batch-start-weight').value = '';
      document.getElementById('calc-meat-g').value = '';
      document.getElementById('calc-water-g').value = '';
      document.getElementById('calc-salt-pct').value = '2.5';
      document.getElementById('calc-cure-pct').value = '0.25';
      document.getElementById('calc-sugar-pct').value = '0.5';
      if (presetSelect) presetSelect.value = '';
      document.getElementById('batch-name').value = '';
      toggleAddModalStageFields();
      updateModalTargetPreview();
      updateSaltCalculatorPreview();
      addModal.classList.remove('hidden');
      addModal.classList.add('flex');
      document.getElementById('batch-name').focus();
    });

    const closeAddModal = () => {
      addModal.classList.add('hidden');
      addModal.classList.remove('flex');
    };

    document.getElementById('btn-close-add-modal').addEventListener('click', closeAddModal);
    document.getElementById('btn-cancel-add-modal').addEventListener('click', closeAddModal);
    addModal.addEventListener('click', (e) => {
      if (e.target === addModal) closeAddModal();
    });

    zoneSelect.addEventListener('change', () => {
      toggleAddModalStageFields();
      if (zoneSelect.value === 'fermentation') {
        document.getElementById('batch-target-min').value = 30;
        document.getElementById('batch-target-max').value = 35;
      }
      updateModalTargetPreview();
    });

    if (presetSelect) {
      presetSelect.addEventListener('change', () => {
        const chosenName = presetSelect.value;
        const chosenOpt = presetSelect.options[presetSelect.selectedIndex];
        const mappedShape = chosenOpt ? chosenOpt.getAttribute('data-shape') : '';
        if (chosenName) {
          document.getElementById('batch-name').value = chosenName;
          if (mappedShape) {
            document.getElementById('batch-type').value = mappedShape;
          }
        }
      });
    }

    document.getElementById('btn-ready-plus-7d').addEventListener('click', () => {
      const startVal = document.getElementById('batch-fridge-start-date').value || todayIsoDate();
      const baseDate = parseIsoDateOnly(startVal) || new Date();
      baseDate.setDate(baseDate.getDate() + 7);
      document.getElementById('batch-fridge-ready-date').value =
        `${baseDate.getFullYear()}-${pad2(baseDate.getMonth() + 1)}-${pad2(baseDate.getDate())}`;
    });

    ['calc-meat-g', 'calc-water-g', 'calc-salt-pct', 'calc-cure-pct', 'calc-sugar-pct'].forEach((id) => {
      document.getElementById(id)?.addEventListener('input', () => {
        updateSaltCalculatorPreview();
        const meatVal = parseFloat(document.getElementById('calc-meat-g').value);
        const startWEl = document.getElementById('batch-start-weight');
        if (startWEl && !isNaN(meatVal) && meatVal > 0 && !startWEl.value) {
          startWEl.value = String(meatVal);
          updateModalTargetPreview();
        }
      });
    });

    document.getElementById('btn-append-calc-notes').addEventListener('click', () => {
      const summary = computeSaltCalculatorSummary();
      if (summary.totalMass <= 0) {
        showToast('Enter meat weight (g) first.');
        return;
      }
      const notesEl = document.getElementById('batch-notes');
      notesEl.value = notesEl.value.trim() ? `${notesEl.value.trim()} | ${summary.text}` : summary.text;
      showToast('Copied equilibrium salt/cure calculation to Notes.');
    });

    ['batch-start-weight', 'batch-target-min', 'batch-target-max'].forEach((id) => {
      document.getElementById(id).addEventListener('input', updateModalTargetPreview);
    });

    document.getElementById('add-batch-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const name = (document.getElementById('batch-name')?.value || '').trim();
        const zone = document.getElementById('batch-zone')?.value || 'fridge';
        const shape = normalizeCutSilhouette(document.getElementById('batch-type')?.value, name);
        const notes = (document.getElementById('batch-notes')?.value || '').trim();

        if (!name) {
          showToast('Please enter a cut name.');
          return;
        }

        if (zone === 'fridge') {
          const cureMethod = document.getElementById('batch-cure-method')?.value || 'eq_vacuum';
          const startDate = document.getElementById('batch-fridge-start-date')?.value || todayIsoDate();
          const readyDate = document.getElementById('batch-fridge-ready-date')?.value || formatOffsetIsoDate(7);
          const calcMeat = parseFloat(document.getElementById('calc-meat-g')?.value);
          const calcWater = parseFloat(document.getElementById('calc-water-g')?.value);
          const typedStartW = parseFloat(document.getElementById('batch-start-weight')?.value);
          const greenW = (!isNaN(calcMeat) && calcMeat > 0)
            ? calcMeat
            : ((!isNaN(typedStartW) && typedStartW > 0) ? typedStartW : 0);
          const brineW = (!isNaN(calcWater) && calcWater > 0) ? calcWater : 0;

          const newFridgeItem = {
            id: 'cut-' + Date.now(),
            name,
            stage: 'fridge',
            zone: 'fridge',
            cureMethod,
            readyDate,
            greenWeightGrams: greenW,
            brineWaterGrams: brineW,
            location: 'EQ Fridge (2–4°C)',
            cutType: shape,
            type: shape === 'tenderloin' ? 'tenderloin' : shape === 'salami' ? 'salami' : 'whole-muscle',
            startDate,
            fermentationStartedAt: '',
            lastFermentationStartedAt: '',
            startWeight: 0,
            currentWeight: greenW,
            lastLogged: startDate,
            targetLossMin: 30,
            targetLossMax: 35,
            idealLoss: 32.5,
            status: 'active',
            sheetStatus: 'Fridge Curing',
            notes: notes || `${formatCureMethodName(cureMethod)} in EQ fridge`,
            history: [],
          };

          state.items.push(newFridgeItem);
          state.selectedId = newFridgeItem.id;
          closeAddModal();
          document.getElementById('add-batch-form').reset();
          toggleAddModalStageFields();
          refreshPayloadPreview(`Added "${name}" to EQ Fridge [${formatCureMethodName(cureMethod)}]`);
          renderAll();

          if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
            await pushToSheetBridge();
          }
          return;
        }

        const startDate = document.getElementById('batch-start-date')?.value || todayIsoDate();
        const startWeight = parseFloat(document.getElementById('batch-start-weight')?.value);
        const tMin = parseFloat(document.getElementById('batch-target-min')?.value);
        const tMax = parseFloat(document.getElementById('batch-target-max')?.value);

        if (isNaN(startWeight) || startWeight <= 0) {
          showToast('Please enter a valid initial weight in grams.');
          return;
        }

        const isFerment = zone === 'fermentation';
        const fermStartIso = isFerment ? nowIsoTimestamp() : '';
        const minLoss = Math.min(tMin || 30, tMax || 35);
        const maxLoss = Math.max(tMin || 30, tMax || 35);

        const newItem = {
          id: 'cut-' + Date.now(),
          name,
          stage: 'chamber',
          zone,
          cureMethod: '',
          readyDate: '',
          greenWeightGrams: 0,
          brineWaterGrams: 0,
          location: isFerment
            ? `Fermentation Chamber (${state.fermentTempRange || '20–24°C'}, ${state.fermentHumidityRange || '85–90% RH'})`
            : `Curing Chamber (${state.curingTempRange || '10–15°C'}, ${state.curingHumidityRange || '70–80% RH'})`,
          cutType: shape,
          type: shape === 'tenderloin' ? 'tenderloin' : shape === 'salami' ? 'salami' : 'whole-muscle',
          startDate,
          fermentationStartedAt: fermStartIso,
          lastFermentationStartedAt: fermStartIso,
          startWeight,
          currentWeight: startWeight,
          lastLogged: startDate,
          targetLossMin: minLoss,
          targetLossMax: maxLoss,
          idealLoss: +((minLoss + maxLoss) / 2).toFixed(2),
          status: 'active',
          sheetStatus: isFerment ? 'Fermenting' : 'Curing',
          notes: notes || (isFerment ? 'Started in fermentation chamber (48–72h)' : 'Added to curing chamber'),
          history: [
            {
              id: 'w-' + Date.now(),
              date: startDate,
              weightGrams: startWeight,
              note: 'Initial weight logged',
            },
          ],
        };

        state.items.push(newItem);
        state.selectedId = newItem.id;

        closeAddModal();
        document.getElementById('add-batch-form').reset();
        toggleAddModalStageFields();
        refreshPayloadPreview(`Added "${name}" [${startWeight}g] to ${isFerment ? 'Fermentation' : 'Curing'} Chamber`);
        renderAll();

        if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
          await pushToSheetBridge();
        }
      } catch (err) {
        console.error('Add cut submit failed:', err);
        showToast(`Add Cut error: ${err.message}`);
      }
    });

    document.getElementById('btn-reset-defaults').addEventListener('click', () => {
      pullFromSheetBridge(false, true);
    });

    document.getElementById('toast-close').addEventListener('click', () => {
      document.getElementById('toast-banner').classList.add('hidden');
    });

    bindPointerDragListeners();
  }

  document.addEventListener('DOMContentLoaded', () => {
    bindEvents();
    renderAll();
    setupBridgePolling();
    if (bridgeCfg.bridgeUrl) {
      pullFromSheetBridge(true, false);
    }
  });
})(); || fromZone === 'fermentation') && targetZone === 'fridge') {
      openPullActionModal(item, 'eq_mid_cure');
    }
  }

  const TRASH_ICON_SVG = `
    <svg class="w-4 h-4 text-rose-400 pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M19 6l-1 14H6L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
    </svg>
  `;

  function ensureChamberBottomTrashZones() {
    const targets = [
      { containerId: 'fridge-shelf-container', zoneName: 'fridge' },
      { containerId: 'curing-rack-container', zoneName: 'curing' },
      { containerId: 'ferment-rack-container', zoneName: 'fermentation' },
    ];

    targets.forEach(({ containerId, zoneName }) => {
      const container = document.getElementById(containerId);
      if (!container || !container.parentNode) return;

      const dropId = `chamber-trash-zone-${zoneName}`;
      let dropEl = document.getElementById(dropId);
      if (!dropEl) {
        dropEl = document.createElement('div');
        dropEl.id = dropId;
        dropEl.setAttribute('data-chamber-trash-zone', zoneName);
        dropEl.setAttribute('aria-label', 'Delete cut');
        dropEl.className =
          'mt-2.5 h-9 w-full rounded-xl border border-rose-500/35 bg-rose-950/20 hover:bg-rose-950/35 flex items-center justify-center transition select-none';
        dropEl.innerHTML = TRASH_ICON_SVG;
        container.insertAdjacentElement('afterend', dropEl);
      }
    });
  }

  function getTrashDropElements() {
    ensureChamberBottomTrashZones();
    return Array.from(document.querySelectorAll('[data-chamber-trash-zone], #trash-drop-zone, #btn-delete-selected-cut'));
  }

  const ZONE_CONTAINERS = [
    { id: 'fridge-shelf-container', zone: 'fridge' },
    { id: 'curing-rack-container', zone: 'curing' },
    { id: 'ferment-rack-container', zone: 'fermentation' },
  ];

  let pointerDragState = null;
  let suppressCardClickUntil = 0;
  let pointerAutoScrollRafId = null;
  let activeMobileTab = 'fridge';
  let mobileLoggerPopupOpen = false;
  let edgeSwitchTimer = null;
  let pendingEdgeDir = 0;

  function isMobileTabViewport() {
    return window.innerWidth < 1024;
  }

  function applyMobileLayoutState() {
    const isMobile = isMobileTabViewport();
    document.body.classList.toggle('mobile-tab-mode', isMobile);

    const zonesColumn = document.querySelector('#app > div.grid > div.lg\\:col-span-7');
    const loggerSection = document.getElementById('weight-logger-section');
    const chamberSections = [
      { zone: 'fridge', el: document.querySelector('section[aria-label="Cold EQ Fridge Equilibrium Cure and Wet Brine"]') },
      { zone: 'curing', el: document.querySelector('section[aria-label="Curing Chamber"]') },
      { zone: 'fermentation', el: document.querySelector('section[aria-label="Fermentation Chamber"]') },
    ];

    if (zonesColumn) {
      zonesColumn.classList.toggle('mobile-zone-host', isMobile);
    }

    chamberSections.forEach(({ zone, el }) => {
      if (!el) return;
      el.classList.toggle('mobile-active-chamber', isMobile && activeMobileTab === zone);
    });

    if (loggerSection) {
      loggerSection.classList.toggle('mobile-popup-open', isMobile && mobileLoggerPopupOpen);
    }

    document.querySelectorAll('#mobile-bottom-bar .mobile-tab-btn').forEach((btn) => {
      const tab = btn.getAttribute('data-mobile-tab');
      const isSelected = tab === 'logger' ? mobileLoggerPopupOpen : (!mobileLoggerPopupOpen && activeMobileTab === tab);
      btn.classList.toggle('is-active', Boolean(isSelected));
    });
  }

  function setMobileTab(tabName) {
    if (tabName === 'logger') {
      mobileLoggerPopupOpen = !mobileLoggerPopupOpen;
    } else if (MOBILE_CHAMBER_ORDER.includes(tabName)) {
      activeMobileTab = tabName;
      mobileLoggerPopupOpen = false;
    }
    applyMobileLayoutState();
  }

  function switchChamberByEdgeDirection(dir) {
    const idx = MOBILE_CHAMBER_ORDER.indexOf(activeMobileTab);
    const baseIdx = idx === -1 ? 0 : idx;
    const nextIdx = (baseIdx + dir + MOBILE_CHAMBER_ORDER.length) % MOBILE_CHAMBER_ORDER.length;
    activeMobileTab = MOBILE_CHAMBER_ORDER[nextIdx];
    mobileLoggerPopupOpen = false;
    applyMobileLayoutState();
    renderChamberRacks();
  }

  function updateEdgeDragSwitch(clientX, cutId) {
    if (!isMobileTabViewport()) return;
    const vw = window.innerWidth || document.documentElement.clientWidth || 390;
    const edgeZonePx = 42;
    const leftEl = document.getElementById('edge-drop-left');
    const rightEl = document.getElementById('edge-drop-right');

    document.body.classList.add('is-dragging-cut');

    let dir = 0;
    if (clientX <= edgeZonePx) dir = -1;
    else if (clientX >= vw - edgeZonePx) dir = 1;

    leftEl?.classList.toggle('is-hot', dir === -1);
    rightEl?.classList.toggle('is-hot', dir === 1);

    document.querySelectorAll('#mobile-bottom-bar .mobile-tab-btn').forEach((btn) => {
      const tab = btn.getAttribute('data-mobile-tab');
      const idx = MOBILE_CHAMBER_ORDER.indexOf(activeMobileTab);
      const targetIdx = dir !== 0 ? (idx + dir + MOBILE_CHAMBER_ORDER.length) % MOBILE_CHAMBER_ORDER.length : -1;
      btn.classList.toggle('edge-target-hover', targetIdx !== -1 && tab === MOBILE_CHAMBER_ORDER[targetIdx]);
    });

    if (dir !== pendingEdgeDir) {
      pendingEdgeDir = dir;
      if (edgeSwitchTimer) {
        clearTimeout(edgeSwitchTimer);
        edgeSwitchTimer = null;
      }
      if (dir !== 0) {
        edgeSwitchTimer = setTimeout(() => {
          switchChamberByEdgeDirection(dir);
          if (pointerDragState && pointerDragState.active) {
            pointerDragState.placement = findDropPlacementAtPoint(
              pointerDragState.lastClientX,
              pointerDragState.lastClientY,
              cutId
            );
            updatePointerDropHighlights(pointerDragState.placement);
          }
        }, 420);
      }
    }
  }

  function clearEdgeDragSwitch() {
    pendingEdgeDir = 0;
    if (edgeSwitchTimer) {
      clearTimeout(edgeSwitchTimer);
      edgeSwitchTimer = null;
    }
    document.body.classList.remove('is-dragging-cut');
    document.getElementById('edge-drop-left')?.classList.remove('is-hot');
    document.getElementById('edge-drop-right')?.classList.remove('is-hot');
    document.querySelectorAll('#mobile-bottom-bar .mobile-tab-btn').forEach((btn) => {
      btn.classList.remove('edge-target-hover');
    });
  }

  function stopPointerAutoScroll() {
    if (pointerAutoScrollRafId !== null) {
      cancelAnimationFrame(pointerAutoScrollRafId);
      pointerAutoScrollRafId = null;
    }
  }

  function findDropPlacementAtPoint(clientX, clientY, draggedId) {
    const padTrash = 16;
    for (const trashEl of getTrashDropElements()) {
      const r = trashEl.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (
        clientX >= r.left - padTrash &&
        clientX <= r.right + padTrash &&
        clientY >= r.top - padTrash &&
        clientY <= r.bottom + padTrash
      ) {
        return {
          zone: 'trash',
          overTrash: true,
          trashEl,
          zoneEl: null,
          targetCard: null,
          targetCardId: '',
          insertAfter: true,
        };
      }
    }

    let matchedZone = null;
    for (const z of ZONE_CONTAINERS) {
      const el = document.getElementById(z.id);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const padY = 18;
      if (clientX >= r.left && clientX <= r.right && clientY >= r.top - padY && clientY <= r.bottom + padY) {
        matchedZone = { ...z, el, rect: r };
        break;
      }
    }

    if (!matchedZone) {
      return {
        zone: '',
        overTrash: false,
        trashEl: null,
        zoneEl: null,
        targetCard: null,
        targetCardId: '',
        insertAfter: true,
      };
    }

    const candidateCards = Array.from(
      matchedZone.el.querySelectorAll('.fridge-cut-card[data-fridge-item-id], .rack-item-card[data-item-id]')
    ).filter((c) => (c.getAttribute('data-fridge-item-id') || c.getAttribute('data-item-id')) !== draggedId);

    let bestCard = null;
    let bestCardId = '';
    let bestInsertAfter = true;
    let bestScore = Infinity;

    candidateCards.forEach((c) => {
      const r = c.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const dx = clientX - cx;
      const dy = clientY - cy;
      const score = Math.hypot(dx, dy * 1.45);
      if (score < bestScore) {
        bestScore = score;
        bestCard = c;
        bestCardId = c.getAttribute('data-fridge-item-id') || c.getAttribute('data-item-id') || '';
        bestInsertAfter = clientX >= cx;
      }
    });

    return {
      zone: matchedZone.zone,
      overTrash: false,
      trashEl: null,
      zoneEl: matchedZone.el,
      targetCard: bestCard,
      targetCardId: bestCardId,
      insertAfter: bestInsertAfter,
    };
  }

  function updatePointerDropHighlights(placement) {
    document.querySelectorAll('.drag-over-zone, .drag-over-before, .drag-over-after, .drag-over-trash').forEach((el) => {
      el.classList.remove('drag-over-zone', 'drag-over-before', 'drag-over-after', 'drag-over-trash');
    });

    if (placement && placement.overTrash && placement.trashEl) {
      placement.trashEl.classList.add('drag-over-trash');
      return;
    }

    if (placement && placement.zoneEl) {
      placement.zoneEl.classList.add('drag-over-zone');
    }
    if (placement && placement.targetCard) {
      placement.targetCard.classList.add(placement.insertAfter ? 'drag-over-after' : 'drag-over-before');
    }
  }

  function stepPointerAutoScroll() {
    if (!pointerDragState || !pointerDragState.active) {
      stopPointerAutoScroll();
      return;
    }

    const edgeThreshold = 84;
    const maxStep = 18;
    const vh = window.innerHeight || document.documentElement.clientHeight || 800;
    const y = pointerDragState.lastClientY;
    let deltaY = 0;

    if (y < edgeThreshold) {
      const ratio = (edgeThreshold - y) / edgeThreshold;
      deltaY = -Math.max(3, Math.round(ratio * maxStep));
    } else if (y > vh - edgeThreshold) {
      const ratio = (y - (vh - edgeThreshold)) / edgeThreshold;
      deltaY = Math.max(3, Math.round(ratio * maxStep));
    }

    if (deltaY !== 0) {
      const prevScrollY = window.scrollY;
      window.scrollBy({ top: deltaY, left: 0, behavior: 'auto' });
      const actualDelta = window.scrollY - prevScrollY;
      if (actualDelta !== 0) {
        const placement = findDropPlacementAtPoint(
          pointerDragState.lastClientX,
          pointerDragState.lastClientY,
          pointerDragState.cutId
        );
        pointerDragState.placement = placement;
        updatePointerDropHighlights(placement);
      }
    }

    pointerAutoScrollRafId = requestAnimationFrame(stepPointerAutoScroll);
  }

  function finishPointerDrag(commitDrop) {
    stopPointerAutoScroll();
    clearEdgeDragSwitch();
    const current = pointerDragState;
    pointerDragState = null;

    if (!current) return;

    if (current.cardEl) {
      current.cardEl.classList.remove('dragging-cut-card');
    }
    clearDragIndicators();

    if (current.active) {
      suppressCardClickUntil = Date.now() + 300;
      if (commitDrop && current.placement) {
        if (current.placement.overTrash) {
          requestDeleteCutModal(current.cutId);
        } else {
          const targetZone = current.placement.zone || (isMobileTabViewport() ? activeMobileTab : '');
          if (targetZone) {
            handleCardDrop(
              current.cutId,
              targetZone,
              current.placement.targetCardId,
              current.placement.insertAfter
            );
          }
        }
      }
    }
  }

  function enhanceCardsWithDragAndDrop() {
    const cardSelector = '.fridge-cut-card[data-fridge-item-id], .rack-item-card[data-item-id]';
    document.querySelectorAll(cardSelector).forEach((card) => {
      const cutId = card.getAttribute('data-fridge-item-id') || card.getAttribute('data-item-id');
      if (!cutId) return;

      card.setAttribute('draggable', 'false');
      card.style.touchAction = 'pan-y';

      card.addEventListener(
        'click',
        (e) => {
          if (Date.now() < suppressCardClickUntil) {
            e.preventDefault();
            e.stopPropagation();
          }
        },
        true
      );

      card.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        if (e.target.closest('button')) return;
        const item = state.items.find((i) => i.id === cutId);
        if (!item) return;

        pointerDragState = {
          pointerId: e.pointerId,
          cutId: item.id,
          cardEl: card,
          startX: e.clientX,
          startY: e.clientY,
          lastClientX: e.clientX,
          lastClientY: e.clientY,
          active: false,
          placement: null,
        };
      });
    });
  }

  function bindPointerDragListeners() {
    document.addEventListener('pointermove', (e) => {
      if (!pointerDragState || e.pointerId !== pointerDragState.pointerId) return;

      pointerDragState.lastClientX = e.clientX;
      pointerDragState.lastClientY = e.clientY;

      const movedDist = Math.hypot(e.clientX - pointerDragState.startX, e.clientY - pointerDragState.startY);
      if (!pointerDragState.active && movedDist >= 6) {
        pointerDragState.active = true;
        suppressCardClickUntil = Date.now() + 600;
        if (pointerDragState.cardEl) {
          pointerDragState.cardEl.classList.add('dragging-cut-card');
        }
        if (pointerAutoScrollRafId === null) {
          pointerAutoScrollRafId = requestAnimationFrame(stepPointerAutoScroll);
        }
      }

      if (!pointerDragState.active) return;

      if (e.cancelable) e.preventDefault();
      updateEdgeDragSwitch(e.clientX, pointerDragState.cutId);
      const placement = findDropPlacementAtPoint(e.clientX, e.clientY, pointerDragState.cutId);
      pointerDragState.placement = placement;
      updatePointerDropHighlights(placement);
    });

    document.addEventListener('pointerup', (e) => {
      if (!pointerDragState || e.pointerId !== pointerDragState.pointerId) return;
      finishPointerDrag(true);
    });

    document.addEventListener('pointercancel', (e) => {
      if (!pointerDragState || e.pointerId !== pointerDragState.pointerId) return;
      finishPointerDrag(false);
    });
  }

  function computeVisualDimensions(item) {
    const silhouette = normalizeCutSilhouette(item.cutType || item.type, item.name);
    const weightRef = Math.max(150, Number(item.startWeight || item.currentWeight || item.greenWeightGrams || 500));
    const weightNorm = Math.min(1, Math.max(0, (weightRef - 250) / 2250));
    const scale = 0.82 + weightNorm * 0.42;

    let widthPx = Math.round(44 * scale);
    let heightPx = Math.round(74 * scale);
    let cssClass = 'cut-coppa';

    if (silhouette === 'tenderloin') {
      cssClass = 'cut-tenderloin';
      widthPx = Math.round(18 * scale);
      heightPx = Math.round(84 * scale);
    } else if (silhouette === 'pork_leg') {
      cssClass = 'cut-pork-leg';
      widthPx = Math.round(58 * scale);
      heightPx = Math.round(86 * scale);
    } else if (silhouette === 'salami') {
      cssClass = 'cut-salami';
      widthPx = Math.round(24 * scale);
      heightPx = Math.round(78 * scale);
    } else if (silhouette === 'fish') {
      cssClass = 'cut-fish';
      widthPx = Math.round(52 * scale);
      heightPx = Math.round(64 * scale);
    }

    const hookLinePx = Math.max(8, Math.round(18 - (scale - 0.82) * 14));

    return {
      silhouette,
      cssClass,
      widthPx,
      heightPx,
      hookLinePx,
    };
  }

  function computeFridgeScheduleInfo(item) {
    const readyObj = parseIsoDateOnly(item.readyDate);
    const todayObj = parseIsoDateOnly(todayIsoDate());

    if (!readyObj || !todayObj) {
      return {
        daysRemaining: null,
        countdownLabel: 'EQ Active',
        tone: 'sky',
      };
    }

    const daysRemaining = Math.round((readyObj - todayObj) / 86400000);
    if (daysRemaining > 0) {
      return {
        daysRemaining,
        countdownLabel: `${daysRemaining}d left`,
        tone: 'sky',
      };
    }
    if (daysRemaining === 0) {
      return {
        daysRemaining: 0,
        countdownLabel: 'Ready today',
        tone: 'emerald',
      };
    }
    return {
      daysRemaining,
      countdownLabel: `+${Math.abs(daysRemaining)}d past`,
      tone: 'amber',
    };
  }

  function computeFermentationInfo(item) {
    if (item.zone !== 'fermentation') return null;
    const startObj = parseDateFlexible(item.fermentationStartedAt || item.lastFermentationStartedAt || item.startDate);
    if (!startObj) {
      return {
        elapsedHours: 0,
        window48hText: '—',
        window72hText: '—',
        badgeText: '0.0h / 48–72h',
        statusLabel: 'Awaiting start timestamp',
        tone: 'amber',
      };
    }

    const nowMs = Date.now();
    const elapsedHours = Math.max(0, (nowMs - startObj.getTime()) / 3600000);
    const date48 = new Date(startObj.getTime() + 48 * 3600000);
    const date72 = new Date(startObj.getTime() + 72 * 3600000);

    let badgeText = `${elapsedHours.toFixed(1)}h / 48–72h`;
    let statusLabel = `${Math.max(0, 48 - elapsedHours).toFixed(1)}h until 48h window`;
    let tone = 'sky';

    if (elapsedHours >= 48 && elapsedHours <= 72) {
      statusLabel = `In 48–72h window (${(72 - elapsedHours).toFixed(1)}h left before 72h)`;
      tone = 'emerald';
    } else if (elapsedHours > 72) {
      statusLabel = `Past 72h by ${(elapsedHours - 72).toFixed(1)}h — transfer to curing`;
      tone = 'rose';
    }

    return {
      elapsedHours,
      startedText: formatShortDateTime(startObj),
      window48hText: formatShortDateTime(date48),
      window72hText: formatShortDateTime(date72),
      badgeText,
      statusLabel,
      tone,
    };
  }

  function resolveActualWeight(cut) {
    if (Array.isArray(cut.history) && cut.history.length > 0) {
      const lastEntry = cut.history[cut.history.length - 1];
      const w = Number(lastEntry.weightGrams);
      if (!isNaN(w) && w > 0) return w;
    }
    if (typeof cut.currentWeight === 'number' && !isNaN(cut.currentWeight) && cut.currentWeight > 0) {
      return Number(cut.currentWeight);
    }
    return Number(cut.startingWeightGrams) || 0;
  }

  function resolveLastDate(cut) {
    if (Array.isArray(cut.history) && cut.history.length > 0) {
      const lastEntry = cut.history[cut.history.length - 1];
      if (lastEntry.date) return String(lastEntry.date).slice(0, 10);
    }
    return cut.startDate || '';
  }

  function recalculateCutFromHistory(item) {
    const hist = Array.isArray(item.history) ? item.history : [];
    if (hist.length > 0) {
      const lastEntry = hist[hist.length - 1];
      const w = Number(lastEntry.weightGrams);
      item.currentWeight = (!isNaN(w) && w > 0) ? w : (Number(item.startWeight) || 0);
      item.lastLogged = lastEntry.date ? String(lastEntry.date).slice(0, 10) : (item.startDate || '');
    } else {
      item.currentWeight = Number(item.startWeight) || 0;
      item.lastLogged = item.startDate || '';
    }
  }

  function moveCutToFridgeWithLatestWeight(item, { mode = 'eq_mid_cure', days = 7, readyDate = '', notes = '' } = {}) {
    if (!item) return;
    const latestWeight = getLatestCutWeight(item);
    const startStr = todayIsoDate();
    const computedReady = readyDate || formatOffsetIsoDate(Math.max(1, Number(days) || 7));

    if (item.zone === 'fermentation' && item.fermentationStartedAt) {
      item.lastFermentationStartedAt = item.fermentationStartedAt;
    }

    item.status = 'active';
    item.stage = 'fridge';
    item.zone = 'fridge';
    item.fermentationStartedAt = '';
    item.location = 'EQ Fridge (2–4°C)';
    item.sheetStatus = normalizeFridgeStatus(mode === 'eq_post_cure' ? 'Post-Cure EQ' : 'Mid-Cure EQ');
    item.startDate = startStr;
    item.lastLogged = startStr;
    item.readyDate = computedReady;

    if (latestWeight > 0) {
      item.currentWeight = latestWeight;
      item.greenWeightGrams = latestWeight;
    }

    if (notes) {
      item.notes = notes;
    }
  }

  function createEmptyState() {
    return {
      curingTempRange: '10–15°C',
      curingHumidityRange: '70–80% RH',
      fermentTempRange: '20–24°C',
      fermentHumidityRange: '85–90% RH',
      syncedAt: '',
      selectedId: '',
      completedExpanded: true,
      fridgeSummaryExpanded: false,
      curingSummaryExpanded: false,
      fermentSummaryExpanded: false,
      items: [],
    };
  }

  function buildStateFromSheetPayload(payload) {
    const env = (payload && payload.environment) || {};
    const cuts = Array.isArray(payload && payload.cuts) ? payload.cuts : [];
    const completed = Array.isArray(payload && payload.completedCuts) ? payload.completedCuts : [];

    const mapCutToItem = (c, isComp) => {
      const isFridge = isFridgeItem(c);
      const startW = Number(c.startingWeightGrams) || 0;
      const currW = resolveActualWeight(c);
      const minLoss = Number(c.targetMinLossPct ?? 30);
      const maxLoss = Number(c.targetMaxLossPct ?? 35);
      const silhouette = normalizeCutSilhouette(c.cutType || c.type, c.name);
      const zone = isFridge ? 'fridge' : (c.zone || 'curing');
      const stage = isFridge ? 'fridge' : 'chamber';
      const fermStart = c.fermentationStartedAt || (zone === 'fermentation' && c.startDate ? `${String(c.startDate).slice(0, 10)}T08:00:00` : '');
      const lastFermStart = c.lastFermentationStartedAt || fermStart || '';
      const rawGreenW = Number(c.greenWeightGrams) || 0;
      const effectiveGreenW = isFridge && currW > 0 ? currW : rawGreenW;

      return {
        id: c.id,
        name: c.name,
        stage,
        zone,
        cureMethod: c.cureMethod || 'eq_vacuum',
        readyDate: c.readyDate || '',
        greenWeightGrams: effectiveGreenW,
        brineWaterGrams: Number(c.brineWaterGrams) || 0,
        location: c.location || (isFridge
          ? 'EQ Fridge (2–4°C)'
          : zone === 'fermentation'
          ? 'Fermentation Chamber (20–24°C, 85–90% RH)'
          : 'Curing Chamber (10–15°C, 70–80% RH)'),
        cutType: silhouette,
        type: silhouette === 'tenderloin' ? 'tenderloin' : silhouette === 'salami' ? 'salami' : 'whole-muscle',
        startDate: c.startDate || '',
        chamberStartDate: c.chamberStartDate || (!isFridge ? (c.startDate || '') : ''),
        fermentationStartedAt: zone === 'fermentation' ? fermStart : '',
        lastFermentationStartedAt: lastFermStart,
        startWeight: startW,
        currentWeight: currW > 0 ? currW : effectiveGreenW,
        lastLogged: resolveLastDate(c),
        targetLossMin: minLoss,
        targetLossMax: maxLoss,
        idealLoss: +((minLoss + maxLoss) / 2).toFixed(2),
        status: isComp ? 'completed' : 'active',
        sheetStatus: isFridge ? normalizeFridgeStatus(c.status) : (c.status || (zone === 'fermentation' ? 'Fermenting' : 'Curing')),
        notes: c.notes || '',
        history: Array.isArray(c.history) ? JSON.parse(JSON.stringify(c.history)) : [],
      };
    };

    const items = [
      ...cuts.map((c) => mapCutToItem(c, false)),
      ...completed.map((c) => mapCutToItem(c, true)),
    ];

    return {
      curingTempRange: env.chamberTempRange || '10–15°C',
      curingHumidityRange: env.chamberHumidityRange || '70–80% RH',
      fermentTempRange: env.fermentationTempRange || '20–24°C',
      fermentHumidityRange: env.fermentationHumidityRange || '85–90% RH',
      syncedAt: (payload && payload.syncedAt) || formatLocalSyncStamp(),
      selectedId: items.find((i) => i.status === 'active' && !isFridgeItem(i))?.id || '',
      completedExpanded: true,
      fridgeSummaryExpanded: false,
      curingSummaryExpanded: false,
      fermentSummaryExpanded: false,
      items,
    };
  }

  let state = createEmptyState();
  let bridgeCfg = loadBridgeCfg();
  let pollTimer = null;
  let toastTimeout = null;
  let editingLogContext = null;
  let editingCutId = '';
  let editingFridgeCutId = '';
  let prepHangCutId = '';
  let pullingCutId = '';
  let pendingDeleteAction = null;

  function loadBridgeCfg() {
    try {
      const raw = localStorage.getItem(BRIDGE_CFG_KEY);
      if (raw) {
        return {
          bridgeUrl: '',
          remoteSheetUrl: '',
          bridgeConnected: false,
          pollSeconds: 0,
          autoPush: true,
          ...JSON.parse(raw),
        };
      }
    } catch (err) {
      console.error('Failed to read bridge config:', err);
    }
    return { bridgeUrl: '', remoteSheetUrl: '', bridgeConnected: false, pollSeconds: 0, autoPush: true };
  }

  function resolveSheetUrl() {
    const remote = String(bridgeCfg.remoteSheetUrl || '').trim();
    if (/^https?:\/\//i.test(remote)) return remote;
    return '';
  }

  function updateSheetLinkUi() {
    const badge = document.getElementById('sheet-sync-badge');
    if (!badge) return;
    const isLiveAndConnected = Boolean(bridgeCfg.bridgeUrl && bridgeCfg.bridgeConnected);
    const sheetUrl = resolveSheetUrl();

    if (isLiveAndConnected) {
      badge.textContent = sheetUrl ? 'SHEETS BRIDGE LIVE ↗' : 'SHEETS BRIDGE LIVE';
      if (sheetUrl) {
        badge.setAttribute('href', sheetUrl);
        badge.setAttribute('target', '_blank');
        badge.setAttribute('rel', 'noopener noreferrer');
        badge.setAttribute('role', 'button');
        badge.setAttribute('title', 'Open connected Google Sheet');
        badge.className = 'inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-600/25 hover:bg-emerald-500/35 active:bg-emerald-600/45 text-emerald-200 border border-emerald-400/50 font-semibold shadow-sm shadow-emerald-950/50 transition cursor-pointer underline-offset-2 hover:underline';
      } else {
        badge.removeAttribute('href');
        badge.removeAttribute('target');
        badge.removeAttribute('rel');
        badge.setAttribute('role', 'status');
        badge.removeAttribute('title');
        badge.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold transition';
      }
    } else {
      badge.textContent = 'SHEET BRIDGE READY';
      badge.removeAttribute('href');
      badge.removeAttribute('target');
      badge.removeAttribute('rel');
      badge.setAttribute('role', 'status');
      badge.removeAttribute('title');
      badge.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold transition';
    }
  }

  function saveBridgeCfg() {
    try {
      localStorage.setItem(BRIDGE_CFG_KEY, JSON.stringify(bridgeCfg));
    } catch (err) {
      console.error('Failed to write bridge config:', err);
    }
  }

  function serializeBridgePayload() {
    const activeItems = state.items.filter((i) => i.status !== 'completed');
    const doneItems = state.items.filter((i) => i.status === 'completed');

    const toSheetCut = (item, isComp) => {
      const isFridge = isFridgeItem(item);
      const hist = Array.isArray(item.history) ? [...item.history] : [];
      const silhouette = normalizeCutSilhouette(item.cutType || item.type, item.name);
      const latestW = getLatestCutWeight(item);
      return {
        id: item.id,
        name: item.name,
        cutType: silhouette,
        stage: isFridge ? 'fridge' : 'chamber',
        zone: isFridge ? 'fridge' : (item.zone || 'curing'),
        cureMethod: item.cureMethod || 'eq_vacuum',
        readyDate: item.readyDate || '',
        greenWeightGrams: isFridge ? (latestW || Number(item.greenWeightGrams) || 0) : (Number(item.greenWeightGrams) || 0),
        brineWaterGrams: Number(item.brineWaterGrams) || 0,
        location: item.location || (isFridge
          ? 'EQ Fridge (2–4°C)'
          : item.zone === 'fermentation'
          ? 'Fermentation Chamber (20–24°C, 85–90% RH)'
          : 'Curing Chamber (10–15°C, 70–80% RH)'),
        startDate: item.startDate || item.lastLogged || todayIsoDate(),
        chamberStartDate: item.chamberStartDate || (!isFridge ? (item.startDate || '') : ''),
        fermentationStartedAt: item.zone === 'fermentation' ? (item.fermentationStartedAt || '') : '',
        lastFermentationStartedAt: item.lastFermentationStartedAt || item.fermentationStartedAt || '',
        lastLogged: item.lastLogged || item.startDate || todayIsoDate(),
        status: isComp
          ? 'Completed'
          : (isFridge
            ? normalizeFridgeStatus(item.sheetStatus)
            : (item.sheetStatus || (item.zone === 'fermentation' ? 'Fermenting' : 'Curing'))),
        notes: item.notes || '',
        startingWeightGrams: Number(item.startWeight) || 0,
        currentWeight: latestW > 0 ? latestW : (Number(item.currentWeight) || 0),
        targetMinLossPct: Number(item.targetLossMin) || 30,
        targetMaxLossPct: Number(item.targetLossMax) || 35,
        history: hist,
        isCompleted: Boolean(isComp),
      };
    };

    return {
      sourceSkill: 'curing-chamber-dashboard',
      sheetTitle: 'Curing Chamber Tracker',
      syncedAt: state.syncedAt || formatLocalSyncStamp(),
      environment: {
        chamberTempRange: state.curingTempRange || '10–15°C',
        chamberHumidityRange: state.curingHumidityRange || '70–80% RH',
        fermentationTempRange: state.fermentTempRange || '20–24°C',
        fermentationHumidityRange: state.fermentHumidityRange || '85–90% RH',
        lastUpdated: state.syncedAt || formatLocalSyncStamp(),
      },
      cuts: activeItems.map((i) => toSheetCut(i, false)),
      completedCuts: doneItems.map((i) => toSheetCut(i, true)),
    };
  }

  function refreshPayloadPreview(msg) {
    const jsonArea = document.getElementById('payload-json-textarea');
    if (jsonArea) {
      jsonArea.value = JSON.stringify(serializeBridgePayload(), null, 2);
    }
    if (msg) showToast(msg);
  }

  function showToast(message) {
    const banner = document.getElementById('toast-banner');
    const msgEl = document.getElementById('toast-message');
    if (!banner || !msgEl) return;
    msgEl.textContent = message;
    banner.classList.remove('hidden');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      banner.classList.add('hidden');
    }, 4500);
  }

  function computeItemMetrics(item) {
    const start = Number(item.startWeight) || 1;
    const curr = getLatestCutWeight(item);
    const lostGrams = +(start - curr).toFixed(1);
    const lossPct = (lostGrams / start) * 100;
    const clampedLoss = Math.max(0, lossPct);

    const lossMin = Number(item.targetLossMin ?? 30);
    const lossMax = Number(item.targetLossMax ?? 35);
    const targetLossPct = +((lossMin + lossMax) / 2).toFixed(1);
    const targetWeight = +(start * (1 - targetLossPct / 100)).toFixed(1);

    const weightAtMaxLoss = +(start * (1 - lossMax / 100)).toFixed(1);
    const weightAtMinLoss = +(start * (1 - lossMin / 100)).toFixed(1);

    const remainingGrams = Math.max(0, +(curr - targetWeight).toFixed(1));
    const progressPct = Math.min(100, Math.max(0, (clampedLoss / Math.max(0.1, targetLossPct)) * 100));

    const sDate = parseIsoDateOnly(item.startDate);
    const lDate = parseIsoDateOnly(item.lastLogged || item.startDate);
    const elapsedDays = (sDate && lDate) ? Math.max(0, Math.round((lDate - sDate) / 86400000)) : 0;
    const ratePctPerDay = (elapsedDays >= 1 && lossPct > 0) ? (lossPct / elapsedDays) : 0;
    const remainingPct = Math.max(0, targetLossPct - lossPct);

    let estFinishText = 'Pending';
    let expectedFullDateText = 'Pending (>1d loss rate)';
    let estDaysLeft = null;

    if (remainingPct <= 0) {
      estFinishText = 'Ready';
      expectedFullDateText = lDate ? formatShortSlashedDate(lDate) : 'Target reached';
      estDaysLeft = 0;
    } else if (ratePctPerDay > 0 && lDate) {
      estDaysLeft = Math.max(1, Math.round(remainingPct / ratePctPerDay));
      const estDate = new Date(lDate.getFullYear(), lDate.getMonth(), lDate.getDate() + estDaysLeft);
      const shortDate = formatShortSlashedDate(estDate);
      expectedFullDateText = shortDate;
      estFinishText = `${shortDate} (~${estDaysLeft}d)`;
    }

    let statusColor = 'amber';
    let statusText = item.zone === 'fermentation' ? 'Fermenting' : 'Curing';
    if (clampedLoss >= lossMin && clampedLoss <= lossMax + 2) {
      statusColor = 'emerald';
      statusText = 'Target Window Ready';
    } else if (clampedLoss > lossMax + 2) {
      statusColor = 'rose';
      statusText = 'Over-Dried';
    } else if (item.zone !== 'fermentation' && clampedLoss > 0) {
      statusColor = 'sky';
      statusText = 'Curing';
    }

    return {
      lostGrams,
      lossPct,
      clampedLoss,
      lossMin,
      lossMax,
      targetLossPct,
      targetWeight,
      weightAtMaxLoss,
      weightAtMinLoss,
      remainingGrams,
      elapsedDays,
      ratePctPerDay,
      estDaysLeft,
      expectedFullDateText,
      estFinishText,
      progressPct,
      statusColor,
      statusText,
    };
  }

  function updateLossPreview(selectedItem) {
    const readout = document.getElementById('preview-loss-readout');
    const input = document.getElementById('new-weight-input');
    if (!readout || !input) return;

    const startW = selectedItem ? (Number(selectedItem.startWeight) || 0) : 0;
    const typedW = parseFloat(input.value);
    if (startW > 0 && !isNaN(typedW) && typedW > 0) {
      const lossG = +(startW - typedW).toFixed(1);
      const lossPct = +((lossG / startW) * 100).toFixed(1);
      readout.textContent = `${lossG.toFixed(1)}g (${lossPct.toFixed(1)}%)`;
    } else {
      readout.textContent = '0.0g (0.0%)';
    }
  }

  function updateModalTargetPreview() {
    const readout = document.getElementById('modal-midpoint-readout');
    const startW = parseFloat(document.getElementById('batch-start-weight')?.value);
    const minV = parseFloat(document.getElementById('batch-target-min')?.value);
    const maxV = parseFloat(document.getElementById('batch-target-max')?.value);
    if (!readout) return;

    if (!isNaN(minV) && !isNaN(maxV)) {
      const tgt = +((minV + maxV) / 2).toFixed(1);
      if (!isNaN(startW) && startW > 0) {
        const targetG = (startW * (1 - tgt / 100)).toFixed(1);
        const loG = (startW * (1 - Math.max(minV, maxV) / 100)).toFixed(1);
        const hiG = (startW * (1 - Math.min(minV, maxV) / 100)).toFixed(1);
        readout.textContent = `${tgt}% (${targetG}g) • Range ${loG}–${hiG}g`;
      } else {
        readout.textContent = `${tgt}% loss (range ${Math.min(minV, maxV)}–${Math.max(minV, maxV)}%)`;
      }
    }
  }

  function computeSaltCalculatorSummary() {
    const meatG = parseFloat(document.getElementById('calc-meat-g')?.value) || 0;
    const waterG = parseFloat(document.getElementById('calc-water-g')?.value) || 0;
    const saltPct = parseFloat(document.getElementById('calc-salt-pct')?.value) || 0;
    const curePct = parseFloat(document.getElementById('calc-cure-pct')?.value) || 0;
    const sugarPct = parseFloat(document.getElementById('calc-sugar-pct')?.value) || 0;
    const totalMass = meatG + waterG;

    if (meatG <= 0) {
      return { totalMass: 0, text: 'Enter meat (g) for equilibrium salt/cure grams' };
    }

    const saltG = +((totalMass * saltPct) / 100).toFixed(1);
    const cureG = +((totalMass * curePct) / 100).toFixed(2);
    const sugarG = +((totalMass * sugarPct) / 100).toFixed(1);
    const totalCureMixG = +(saltG + cureG + sugarG).toFixed(2);
    const baseLabel = waterG > 0 ? `${meatG}g meat + ${waterG}g water (${totalMass}g EQ base)` : `${meatG}g meat EQ`;
    return {
      totalMass,
      text: `${baseLabel}: Salt ${saltG.toFixed(1)}g (${saltPct}%) · Cure ${cureG.toFixed(2)}g (${curePct}%) · Sugar ${sugarG.toFixed(1)}g (${sugarPct}%) · Mix ${totalCureMixG.toFixed(2)}g`,
    };
  }

  function updateSaltCalculatorPreview() {
    const readout = document.getElementById('calc-salt-readout');
    if (!readout) return;
    readout.textContent = computeSaltCalculatorSummary().text;
  }

  function toggleAddModalStageFields() {
    const zone = document.getElementById('batch-zone')?.value || 'fridge';
    const fridgeBox = document.getElementById('modal-fridge-fields');
    const chamberBox = document.getElementById('modal-chamber-fields');
    const startWeightInput = document.getElementById('batch-start-weight');

    if (zone === 'fridge') {
      fridgeBox?.classList.remove('hidden');
      chamberBox?.classList.add('hidden');
      if (startWeightInput) {
        startWeightInput.required = false;
        startWeightInput.setCustomValidity('');
      }
    } else {
      fridgeBox?.classList.add('hidden');
      chamberBox?.classList.remove('hidden');
      if (startWeightInput) {
        startWeightInput.required = true;
        startWeightInput.setCustomValidity('');
      }
    }
  }

  function renderBridgeHeader() {
    const tsEl = document.getElementById('sheet-sync-timestamp');
    const statusEl = document.getElementById('bridge-status-text');
    const refBadge = document.getElementById('reference-date-badge');
    const jsonArea = document.getElementById('payload-json-textarea');

    if (tsEl) {
      tsEl.textContent = state.syncedAt ? `Synced: ${state.syncedAt}` : 'Synced: —';
    }
    if (refBadge) {
      refBadge.textContent = `Date: ${todayIsoDate()}`;
    }
    if (statusEl && !statusEl.dataset.customStatus) {
      statusEl.textContent = bridgeCfg.bridgeUrl
        ? `Endpoint configured (${bridgeCfg.pollSeconds || 0}s auto-pull)`
        : 'Set Apps Script URL in Bridge Config or click Add Cut';
    }
    updateSheetLinkUi();
    if (jsonArea) {
      jsonArea.value = JSON.stringify(serializeBridgePayload(), null, 2);
    }
  }

  function renderChamberRanges() {
    const curingTempEl = document.getElementById('curing-temp-range');
    const curingRhEl = document.getElementById('curing-rh-range');
    const fermentTempEl = document.getElementById('ferment-temp-range');
    const fermentRhEl = document.getElementById('ferment-rh-range');

    if (curingTempEl) curingTempEl.textContent = state.curingTempRange || '10–15°C';
    if (curingRhEl) curingRhEl.textContent = state.curingHumidityRange || '70–80% RH';
    if (fermentTempEl) fermentTempEl.textContent = state.fermentTempRange || '20–24°C';
    if (fermentRhEl) fermentRhEl.textContent = state.fermentHumidityRange || '85–90% RH';
  }

  function renderFridgeCutGraphic(item) {
    const dim = computeVisualDimensions(item);
    const w = Math.max(18, Math.min(48, Math.round(dim.widthPx * 0.72)));
    const h = Math.max(38, Math.min(64, Math.round(dim.heightPx * 0.72)));

    if (item.cureMethod === 'wet_brine') {
      return `
        <div class="brine-tank-frame mx-auto">
          <div class="${dim.cssClass} relative z-10 mt-3" style="width:${w}px;height:${Math.min(h, 52)}px;"></div>
          <div class="absolute inset-x-0 bottom-0 h-[62%] bg-sky-400/25 z-20 pointer-events-none"></div>
          <svg class="brine-wave-anim absolute inset-x-0 bottom-[56%] w-[108%] -left-[4%] h-4 z-20 pointer-events-none" viewBox="0 0 120 16" preserveAspectRatio="none">
            <path d="M0,8 C12,2 24,14 36,8 C48,2 60,14 72,8 C84,2 96,14 108,8 C114,5 117,6 120,8 L120,16 L0,16 Z" fill="rgba(56, 189, 248, 0.34)" />
            <path d="M0,8 C12,2 24,14 36,8 C48,2 60,14 72,8 C84,2 96,14 108,8 C114,5 117,6 120,8" fill="none" stroke="rgba(186, 230, 253, 0.9)" stroke-width="1.6" />
            <path d="M0,12 C15,7 27,15 42,11 C57,7 69,15 84,11 C99,7 111,14 120,11" fill="none" stroke="rgba(125, 211, 252, 0.55)" stroke-width="1.1" />
          </svg>
        </div>
      `;
    }

    if (item.cureMethod === 'dry_cure') {
      return `
        <div class="salt-container-frame mx-auto">
          <div class="${dim.cssClass} relative z-10 mt-1" style="width:${Math.max(24, w)}px;height:${Math.max(46, h)}px;"></div>
          <div class="salt-bed-fill"></div>
        </div>
      `;
    }

    return `
      <div class="vac-baggie-frame mx-auto">
        <div class="vac-baggie-seal"></div>
        <div class="relative w-full flex-1 flex items-center justify-center rounded-lg bg-sky-300/[0.04]">
          <div class="${dim.cssClass}" style="width:${w}px;height:${Math.min(h, 62)}px;"></div>
        </div>
      </div>
    `;
  }

  function ensureZoneSummaryElement(containerId, summaryId, fallbackBeforeId) {
    let el = document.getElementById(summaryId);
    if (el) return el;
    const rackContainer = document.getElementById(containerId);
    const beforeEl = fallbackBeforeId ? document.getElementById(fallbackBeforeId) : null;
    el = document.createElement('div');
    el.id = summaryId;
    el.className = 'mb-3 rounded-xl bg-slate-900/70 border border-slate-800/90 px-3 py-2 text-xs text-slate-300';
    if (beforeEl && beforeEl.parentNode) {
      beforeEl.parentNode.insertBefore(el, beforeEl);
    } else if (rackContainer && rackContainer.parentNode) {
      rackContainer.parentNode.insertBefore(el, rackContainer);
    }
    return el;
  }

  function renderFridgeZone(fridgeItems) {
    const banner = ensureZoneSummaryElement('fridge-shelf-container', 'fridge-summary-banner', 'fridge-shelf-container');
    const container = document.getElementById('fridge-shelf-container');
    if (!banner || !container) return;

    if (!fridgeItems.length) {
      banner.innerHTML = 'No cuts currently in the EQ Fridge &bull; Click <span class="text-amber-300">+ Add Cut</span> &rarr; <span class="text-sky-300">EQ Fridge (Equilibrium / Brine)</span> to start a batch.';
      container.innerHTML = `
        <div class="col-span-full my-auto text-center py-6 px-4">
          <p class="text-xs sm:text-sm font-medium text-slate-400">EQ fridge shelf is empty — add vacuum EQ cured, salt-cured, or wet-brined cuts here.</p>
        </div>
      `;
      return;
    }

    const enrichedFridge = fridgeItems.map((item) => {
      const sched = computeFridgeScheduleInfo(item);
      const readyObj = parseIsoDateOnly(item.readyDate);
      const sortKey = readyObj ? readyObj.getTime() : Number.POSITIVE_INFINITY;
      return { item, sched, sortKey };
    });

    enrichedFridge.sort((a, b) => {
      if (a.sortKey !== b.sortKey) return a.sortKey - b.sortKey;
      return a.item.name.localeCompare(b.item.name);
    });

    const previewLimit = 3;
    const hasMore = enrichedFridge.length > previewLimit;
    const expanded = Boolean(state.fridgeSummaryExpanded);
    const visibleEntries = (!hasMore || expanded) ? enrichedFridge : enrichedFridge.slice(0, previewLimit);

    const rowsHtml = visibleEntries
      .map(({ item, sched }) => {
        const latestW = getLatestCutWeight(item);
        const toneClass =
          sched.tone === 'emerald'
            ? 'text-emerald-300'
            : sched.tone === 'amber'
            ? 'text-amber-300'
            : 'text-sky-300';
        return `
          <div class="flex flex-wrap items-center justify-between gap-2 py-0.5">
            <span class="font-semibold text-white">${item.name} <span class="text-[11px] font-normal text-slate-400">[${formatCureMethodName(item.cureMethod)}${latestW > 0 ? ` • ${latestW.toLocaleString()}g` : ''}]</span></span>
            <span class="${toneClass}">${sched.countdownLabel}${item.readyDate ? ` &bull; ${item.readyDate}` : ''}</span>
          </div>
        `;
      })
      .join('');

    const toggleHtml = hasMore
      ? `<div class="mt-2 pt-1.5 border-t border-slate-800/80 flex items-center justify-between text-[11px]">
          <span class="text-slate-400 font-mono">Showing ${visibleEntries.length} of ${enrichedFridge.length} EQ fridge cuts (sorted by soonest)</span>
          <button type="button" data-summary-toggle="fridge" class="zone-summary-toggle font-mono text-sky-300 hover:text-sky-200 underline underline-offset-2 cursor-pointer">${expanded ? 'Show Less' : `Expand All (${enrichedFridge.length})`}</button>
        </div>`
      : '';

    banner.innerHTML = rowsHtml + toggleHtml;

    banner.querySelectorAll('.zone-summary-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.fridgeSummaryExpanded = !state.fridgeSummaryExpanded;
        renderFridgeZone(fridgeItems);
        enhanceCardsWithDragAndDrop();
      });
    });

    const cardEntries = fridgeItems.map((item) => {
      const sched = computeFridgeScheduleInfo(item);
      const readyObj = parseIsoDateOnly(item.readyDate);
      const sortKey = item.manualOrder ? null : (readyObj ? readyObj.getTime() : Number.POSITIVE_INFINITY);
      return { item, sched, sortKey };
    });
    if (cardEntries.some((entry) => entry.sortKey !== null)) {
      cardEntries.sort((a, b) => {
        if (a.sortKey === null && b.sortKey === null) return 0;
        if (a.sortKey === null) return 1;
        if (b.sortKey === null) return -1;
        if (a.sortKey !== b.sortKey) return a.sortKey - b.sortKey;
        return a.item.name.localeCompare(b.item.name);
      });
    }
    const sortedFridgeItems = cardEntries.map((entry) => entry.item);

    container.innerHTML = sortedFridgeItems
      .map((item) => {
        const sched = computeFridgeScheduleInfo(item);
        const isSelected = item.id === state.selectedId;
        const toneClass =
          sched.tone === 'emerald'
            ? 'text-emerald-300'
            : sched.tone === 'amber'
            ? 'text-amber-300'
            : 'text-sky-300';

        const selectedClasses = isSelected
          ? 'ring-2 ring-amber-400 bg-slate-900/90 border-amber-400/75 shadow-lg shadow-amber-950/50'
          : 'bg-slate-900/55 border-slate-800/85 hover:border-sky-500/50';

        const statusLabel = normalizeFridgeStatus(item.sheetStatus);
        const isMidCure = statusLabel === 'Mid-Cure EQ';
        const isPostCure = statusLabel === 'Post-Cure EQ';

        const pillClasses = isMidCure
          ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
          : isPostCure
          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
          : 'bg-sky-500/15 text-sky-300 border-sky-500/30';

        const latestW = getLatestCutWeight(item);
        const weightSummary = latestW > 0
          ? `${latestW.toLocaleString()}g`
          : '';

        return `
          <div
            role="button"
            tabindex="0"
            data-fridge-item-id="${item.id}"
            class="fridge-cut-card flex flex-col items-center rounded-2xl border p-2.5 sm:p-3 cursor-pointer select-none transition ${selectedClasses}"
            style="min-width: 124px; max-width: 158px;"
          >
            <div class="w-full flex items-center justify-between gap-1 mb-1">
              <span class="text-[9px] font-mono text-slate-500 truncate">${item.startDate || ''}</span>
              <button
                type="button"
                data-edit-fridge-id="${item.id}"
                class="fridge-edit-btn px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-800/90 hover:bg-sky-900/70 text-sky-300 border border-slate-700 hover:border-sky-500/40 transition cursor-pointer shrink-0"
              >
                Edit
              </button>
            </div>

            <div class="flex items-center justify-center py-0.5">
              ${renderFridgeCutGraphic(item)}
            </div>

            <div class="mt-2 text-center w-full space-y-1">
              <div class="text-xs font-semibold text-white truncate" title="${item.name}">${item.name}</div>
              <span class="inline-block text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded border ${pillClasses}">
                ${statusLabel}
              </span>
              ${weightSummary ? `<div class="text-[11px] font-mono font-bold text-amber-300 tabular-nums truncate">${weightSummary}</div>` : ''}
              <div class="text-[10px] font-mono ${toneClass} leading-tight">
                ${sched.countdownLabel}
              </div>
              <div class="text-[9px] font-mono text-slate-400 truncate">
                Target: ${item.readyDate || '—'}
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('.fridge-edit-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        openEditFridgeModal(btn.getAttribute('data-edit-fridge-id'));
      });
    });

    container.querySelectorAll('.fridge-cut-card').forEach((card) => {
      const selectFridgeHandler = () => {
        const id = card.getAttribute('data-fridge-item-id');
        state.selectedId = id;
        renderAll();
        jumpToWeightLogger();
      };
      card.addEventListener('click', selectFridgeHandler);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectFridgeHandler();
        }
      });
    });
  }

  function renderCuringSummary(curingItems) {
    const summaryEl = ensureZoneSummaryElement('curing-rack-container', 'curing-chamber-summary', 'curing-rack-container');
    if (!summaryEl) return;

    if (!curingItems.length) {
      summaryEl.innerHTML = 'No active cuts in the Curing Chamber &bull; Total Weights &mdash; Initial: <span class="font-mono text-white">[0g]</span> &bull; Current: <span class="font-mono text-amber-300">[0g]</span> &bull; Expected: <span class="font-mono text-emerald-300">[0g]</span>';
      return;
    }

    let totalInitialG = 0;
    let totalCurrentG = 0;
    let totalExpectedG = 0;

    const enrichedCuts = curingItems.map((item) => {
      const m = computeItemMetrics(item);
      const initW = Number(item.startWeight) || 0;
      const currW = getLatestCutWeight(item);
      totalInitialG += initW;
      totalCurrentG += currW;
      totalExpectedG += Number(m.targetWeight) || 0;

      const finishSortKey =
        typeof m.estDaysLeft === 'number' && !isNaN(m.estDaysLeft)
          ? m.estDaysLeft
          : Number.POSITIVE_INFINITY;

      return { item, m, currW, initW, finishSortKey };
    });

    enrichedCuts.sort((a, b) => {
      if (a.finishSortKey !== b.finishSortKey) return a.finishSortKey - b.finishSortKey;
      if (a.m.remainingGrams !== b.m.remainingGrams) return a.m.remainingGrams - b.m.remainingGrams;
      return a.item.name.localeCompare(b.item.name);
    });

    const totalsHeader = `
      <div class="flex flex-wrap items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-slate-800/80 font-mono text-[11px]">
        <span class="uppercase tracking-wider text-slate-400 font-semibold">Total Weights</span>
        <div class="flex flex-wrap items-center gap-3">
          <span>Initial: <strong class="text-white">[${(+totalInitialG.toFixed(1)).toLocaleString()}g]</strong></span>
          <span>Current: <strong class="text-amber-300">[${(+totalCurrentG.toFixed(1)).toLocaleString()}g]</strong></span>
          <span>Expected: <strong class="text-emerald-300">[${(+totalExpectedG.toFixed(1)).toLocaleString()}g]</strong></span>
        </div>
      </div>
    `;

    const previewLimit = 3;
    const hasMore = enrichedCuts.length > previewLimit;
    const expanded = Boolean(state.curingSummaryExpanded);
    const visibleEntries = (!hasMore || expanded) ? enrichedCuts : enrichedCuts.slice(0, previewLimit);

    const rowsHtml = visibleEntries
      .map(({ item, m, currW, initW }) => {
        const dateBadgeClass =
          m.estDaysLeft === 0
            ? 'text-emerald-300 font-semibold'
            : m.estDaysLeft !== null
            ? 'text-sky-300 font-semibold'
            : 'text-slate-400';
        return `
          <div class="flex flex-wrap items-center justify-between gap-2 py-0.5">
            <span class="font-semibold text-white">${item.name} <span class="text-[11px] font-normal text-slate-400">[${currW.toLocaleString()}g / ${initW.toLocaleString()}g]</span></span>
            <span class="font-mono text-[11px] text-slate-300">
              <span class="${dateBadgeClass}">${m.estFinishText}</span>
              <span class="text-slate-600 mx-1">&bull;</span>
              <span class="text-amber-300">${m.lossPct.toFixed(1)}%</span>
              <span class="text-slate-400">(target ${m.targetWeight}g)</span>
            </span>
          </div>
        `;
      })
      .join('');

    const toggleHtml = hasMore
      ? `<div class="mt-2 pt-1.5 border-t border-slate-800/80 flex items-center justify-between text-[11px]">
          <span class="text-slate-400 font-mono">Showing ${visibleEntries.length} of ${enrichedCuts.length} curing cuts (sorted by fastest finish)</span>
          <button type="button" data-summary-toggle="curing" class="zone-summary-toggle font-mono text-sky-300 hover:text-sky-200 underline underline-offset-2 cursor-pointer">${expanded ? 'Show Less' : `Expand All (${enrichedCuts.length})`}</button>
        </div>`
      : '';

    summaryEl.innerHTML = totalsHeader + rowsHtml + toggleHtml;

    summaryEl.querySelectorAll('.zone-summary-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.curingSummaryExpanded = !state.curingSummaryExpanded;
        renderCuringSummary(curingItems);
      });
    });
  }

  function renderFermentationSummary(fermentItems) {
    const summaryEl = ensureZoneSummaryElement('ferment-rack-container', 'fermentation-window-summary', 'ferment-rack-container');
    if (!summaryEl) return;

    if (!fermentItems.length) {
      summaryEl.innerHTML = 'No cuts currently in the Fermentation Chamber &bull; Target window: <span class="text-emerald-300">48&ndash;72 hours</span>.';
      return;
    }

    const enrichedFerment = fermentItems.map((item) => {
      const f = computeFermentationInfo(item);
      return { item, f };
    });

    const previewLimit = 3;
    const hasMore = enrichedFerment.length > previewLimit;
    const expanded = Boolean(state.fermentSummaryExpanded);
    const visibleEntries = (!hasMore || expanded) ? enrichedFerment : enrichedFerment.slice(0, previewLimit);

    const rowsHtml = visibleEntries
      .map(({ item, f }) => {
        const toneClass =
          f.tone === 'emerald'
            ? 'text-emerald-300'
            : f.tone === 'rose'
            ? 'text-rose-300'
            : 'text-sky-300';

        return `
          <div class="flex flex-wrap items-center justify-between gap-2 py-0.5">
            <span class="font-semibold text-white">${item.name}: <span class="${toneClass}">${f.badgeText}</span></span>
            <span class="text-[11px] text-slate-400">48h: ${f.window48hText} &bull; 72h: ${f.window72hText}</span>
          </div>
        `;
      })
      .join('');

    const toggleHtml = hasMore
      ? `<div class="mt-2 pt-1.5 border-t border-slate-800/80 flex items-center justify-between text-[11px]">
          <span class="text-slate-400 font-mono">Showing ${visibleEntries.length} of ${enrichedFerment.length} fermenting cuts</span>
          <button type="button" data-summary-toggle="ferment" class="zone-summary-toggle font-mono text-sky-300 hover:text-sky-200 underline underline-offset-2 cursor-pointer">${expanded ? 'Show Less' : `Expand All (${enrichedFerment.length})`}</button>
        </div>`
      : '';

    summaryEl.innerHTML = rowsHtml + toggleHtml;

    summaryEl.querySelectorAll('.zone-summary-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.fermentSummaryExpanded = !state.fermentSummaryExpanded;
        renderFermentationSummary(fermentItems);
      });
    });
  }

  function jumpToWeightLogger() {
    if (isMobileTabViewport()) {
      mobileLoggerPopupOpen = true;
      applyMobileLayoutState();
    } else {
      const section = document.getElementById('weight-logger-section');
      if (section) {
        section.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
    const weightInput = document.getElementById('new-weight-input');
    if (weightInput) {
      setTimeout(() => {
        try {
          weightInput.focus({ preventScroll: true });
        } catch (err) {
          weightInput.focus();
        }
      }, 260);
    }
  }

  function renderRackZone(containerId, zoneItems, emptyText) {
    const container = document.getElementById(containerId);
    if (!container) return;

    if (!zoneItems.length) {
      container.innerHTML = `
        <div class="my-auto w-full text-center py-8 px-4">
          <p class="text-xs sm:text-sm font-medium text-slate-400">${emptyText}</p>
        </div>
      `;
      return;
    }

    container.innerHTML = zoneItems
      .map((item) => {
        const m = computeItemMetrics(item);
        const dim = computeVisualDimensions(item);
        const isSelected = item.id === state.selectedId;
        const fermentInfo = computeFermentationInfo(item);
        const latestW = getLatestCutWeight(item);

        const ringStroke =
          m.statusColor === 'emerald'
            ? '#34d399'
            : m.statusColor === 'sky'
            ? '#38bdf8'
            : m.statusColor === 'rose'
            ? '#fb7185'
            : '#f59e0b';

        const selectedClasses = isSelected
          ? 'ring-2 ring-amber-400 bg-slate-900/90 border-amber-400/75 shadow-lg shadow-amber-950/50'
          : 'bg-slate-900/55 border-slate-800/85 hover:border-slate-600/80';

        const radius = 13;
        const circumference = 2 * Math.PI * radius;
        const dashOffset = circumference - (m.progressPct / 100) * circumference;

        const fermentBadgeMarkup = fermentInfo
          ? `<div class="mt-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono ${
              fermentInfo.tone === 'emerald'
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                : fermentInfo.tone === 'rose'
                ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                : 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
            }">${fermentInfo.badgeText}</div>`
          : '';

        return `
          <div
            role="button"
            tabindex="0"
            data-item-id="${item.id}"
            class="rack-item-card meat-hang flex flex-col items-center rounded-2xl border p-2.5 sm:p-3 cursor-pointer select-none transition ${selectedClasses}"
            style="min-width: 124px; max-width: 158px;"
          >
            <div class="w-full flex items-center justify-between gap-1 mb-1">
              <span class="text-[9px] font-mono text-slate-500 truncate">${item.startDate || ''}</span>
              <button
                type="button"
                data-edit-cut-id="${item.id}"
                class="card-edit-btn px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-800/90 hover:bg-sky-900/70 text-sky-300 border border-slate-700 hover:border-sky-500/40 transition cursor-pointer shrink-0"
              >
                Edit
              </button>
            </div>

            <div class="hanger-stack">
              <div class="hook-loop"></div>
              <div class="hook-line" style="height: ${dim.hookLinePx}px;"></div>
              <div class="cut-visual-wrap" style="min-height: ${dim.heightPx}px;">
                <div
                  class="${dim.cssClass}"
                  style="width: ${dim.widthPx}px; height: ${dim.heightPx}px;"
                  title="${item.name} [${latestW}g / ${item.startWeight}g]"
                ></div>
                <div class="absolute bottom-0.5 right-0.5 flex items-center justify-center">
                  <svg class="w-8 h-8 -rotate-90 drop-shadow" viewBox="0 0 32 32">
                    <circle cx="16" cy="16" r="${radius}" fill="rgba(11,14,20,0.82)" stroke="rgba(255,255,255,0.16)" stroke-width="2.5" />
                    <circle
                      cx="16"
                      cy="16"
                      r="${radius}"
                      fill="none"
                      stroke="${ringStroke}"
                      stroke-width="2.5"
                      stroke-linecap="round"
                      stroke-dasharray="${circumference.toFixed(1)}"
                      stroke-dashoffset="${dashOffset.toFixed(1)}"
                    />
                  </svg>
                  <span class="absolute text-[8px] font-mono font-bold text-white">${m.clampedLoss.toFixed(0)}%</span>
                </div>
              </div>
            </div>

            <div class="mt-2 text-center w-full">
              <div class="text-xs font-semibold text-white truncate" title="${item.name}">${item.name}</div>
              <div class="text-xs font-mono font-bold text-amber-300 mt-0.5 tabular-nums">
                [${Number(latestW).toLocaleString()}g / ${Number(item.startWeight).toLocaleString()}g]
              </div>
              <div class="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-amber-500/15 text-amber-200 border border-amber-500/25">
                ${m.lossPct.toFixed(1)}% loss
              </div>
              ${fermentBadgeMarkup}
              <div class="text-[10px] font-mono text-slate-400 mt-1">
                Range: ${m.lossMin}&ndash;${m.lossMax}% [${m.weightAtMaxLoss}g&ndash;${m.weightAtMinLoss}g]
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('.card-edit-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const cid = btn.getAttribute('data-edit-cut-id');
        openEditCutModal(cid);
      });
    });

    container.querySelectorAll('.rack-item-card').forEach((card) => {
      const selectHandler = () => {
        const id = card.getAttribute('data-item-id');
        state.selectedId = id;
        renderAll();
        jumpToWeightLogger();
      };
      card.addEventListener('click', selectHandler);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectHandler();
        }
      });
    });
  }

  function renderChamberRacks() {
    const activeItems = state.items.filter((i) => i.status === 'active');
    const fridgeItems = activeItems.filter((i) => isFridgeItem(i));
    const chamberItems = activeItems.filter((i) => !isFridgeItem(i));
    const curingItems = chamberItems.filter((i) => i.zone !== 'fermentation');
    const fermentItems = chamberItems.filter((i) => i.zone === 'fermentation');

    renderFridgeZone(fridgeItems);
    renderCuringSummary(curingItems);
    renderRackZone('curing-rack-container', curingItems, 'No active pieces in the Curing Chamber — hang an EQ fridge batch or add a cut.');
    renderFermentationSummary(fermentItems);
    renderRackZone('ferment-rack-container', fermentItems, 'No active pieces in the Fermentation Chamber.');
    ensureChamberBottomTrashZones();
    enhanceCardsWithDragAndDrop();
  }

  function openPrepHangModal(cutId) {
    const item = state.items.find((i) => i.id === cutId);
    if (!item) return;
    prepHangCutId = item.id;

    const latestW = getLatestCutWeight(item);
    document.getElementById('prep-hang-cut-title').textContent = item.name;
    document.getElementById('prep-hang-cut-meta').textContent =
      `${formatCureMethodName(item.cureMethod)} • Started ${item.startDate || '—'}${latestW > 0 ? ` • [${latestW}g]` : ''}`;
    document.getElementById('prep-hang-zone').value = 'curing';
    document.getElementById('prep-hang-shape').value = normalizeCutSilhouette(item.cutType || item.type, item.name);
    document.getElementById('prep-hang-weight').value = latestW > 0 ? latestW : '';
    document.getElementById('prep-hang-date').value = todayIsoDate();
    document.getElementById('prep-hang-target-min').value = item.targetLossMin || 30;
    document.getElementById('prep-hang-target-max').value = item.targetLossMax || 35;
    document.getElementById('prep-hang-notes').value = item.notes || '';

    const modal = document.getElementById('prep-hang-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.getElementById('prep-hang-weight').focus();
  }

  function closePrepHangModal() {
    prepHangCutId = '';
    const modal = document.getElementById('prep-hang-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.getElementById('prep-hang-form').reset();
  }

  function togglePullEqFields() {
    const mode = document.getElementById('pull-action-mode')?.value || 'finish_complete';
    const eqBox = document.getElementById('pull-eq-fields');
    if (!eqBox) return;
    if (mode === 'eq_mid_cure' || mode === 'eq_post_cure') {
      eqBox.classList.remove('hidden');
      const daysInput = document.getElementById('pull-eq-days');
      const targetInput = document.getElementById('pull-eq-target-date');
      if (daysInput && targetInput && !targetInput.value) {
        targetInput.value = formatOffsetIsoDate(Math.max(1, Number(daysInput.value) || 7));
      }
    } else {
      eqBox.classList.add('hidden');
    }
  }

  function openPullActionModal(item, defaultMode = 'finish_complete') {
    if (!item) return;
    pullingCutId = item.id;

    const latestW = getLatestCutWeight(item);
    const origW = Number(item.startWeight) || Number(item.greenWeightGrams) || 0;

    document.getElementById('pull-modal-cut-title').textContent = item.name;
    document.getElementById('pull-modal-cut-meta').textContent =
      `Latest: [${latestW > 0 ? `${latestW}g` : '—'}] • Original: [${origW > 0 ? `${origW}g` : '—'}] • History preserved`;
    document.getElementById('pull-action-mode').value = defaultMode;
    document.getElementById('pull-eq-days').value = '7';
    document.getElementById('pull-eq-target-date').value = formatOffsetIsoDate(7);
    document.getElementById('pull-action-notes').value = item.notes || '';
    togglePullEqFields();

    const modal = document.getElementById('pull-action-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.getElementById('pull-action-mode').focus();
  }

  function closePullActionModal() {
    pullingCutId = '';
    const modal = document.getElementById('pull-action-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.getElementById('pull-action-form').reset();
  }

  async function completeFridgeCutWithoutHanging(cutId) {
    const item = state.items.find((i) => i.id === cutId);
    if (!item) return;

    const latestW = getLatestCutWeight(item);
    if (latestW > 0) {
      item.currentWeight = latestW;
      item.greenWeightGrams = latestW;
    }

    item.status = 'completed';
    item.stage = 'fridge';
    item.zone = 'fridge';
    item.lastLogged = todayIsoDate();
    item.sheetStatus = 'Completed';
    state.completedExpanded = true;

    refreshPayloadPreview(`Completed "${item.name}" directly from EQ Fridge [${formatCureMethodName(item.cureMethod)}]`);
    renderAll();

    if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
      await pushToSheetBridge();
    }
  }

  function openEditFridgeModal(cutId) {
    const item = state.items.find((i) => i.id === cutId);
    if (!item) return;
    editingFridgeCutId = item.id;

    const latestW = getLatestCutWeight(item);
    document.getElementById('edit-fridge-name').value = item.name || '';
    document.getElementById('edit-fridge-method').value = item.cureMethod || 'eq_vacuum';
    document.getElementById('edit-fridge-shape').value = normalizeCutSilhouette(item.cutType || item.type, item.name);
    document.getElementById('edit-fridge-start-date').value = (item.startDate || todayIsoDate()).slice(0, 10);
    document.getElementById('edit-fridge-ready-date').value = (item.readyDate || formatOffsetIsoDate(7)).slice(0, 10);
    document.getElementById('edit-fridge-green-weight').value = latestW > 0 ? latestW : '';
    document.getElementById('edit-fridge-water-weight').value = Number(item.brineWaterGrams) > 0 ? item.brineWaterGrams : '';
    document.getElementById('edit-fridge-notes').value = item.notes || '';

    const modal = document.getElementById('edit-fridge-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.getElementById('edit-fridge-name').focus();
  }

  function closeEditFridgeModal() {
    editingFridgeCutId = '';
    const modal = document.getElementById('edit-fridge-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.getElementById('edit-fridge-form').reset();
  }

  async function transferSelectedCutChamber() {
    const activeItems = state.items.filter((i) => i.status === 'active' && !isFridgeItem(i));
    const item = activeItems.find((i) => i.id === state.selectedId) || activeItems[0];
    if (!item) return;

    const isCurrentlyFerment = item.zone === 'fermentation';
    if (isCurrentlyFerment) {
      if (item.fermentationStartedAt) {
        item.lastFermentationStartedAt = item.fermentationStartedAt;
      }
      item.zone = 'curing';
      item.fermentationStartedAt = '';
      item.location = `Curing Chamber (${state.curingTempRange || '10–15°C'}, ${state.curingHumidityRange || '70–80% RH'})`;
      item.sheetStatus = 'Curing';
      refreshPayloadPreview(`Moved "${item.name}" from Fermentation Chamber to Curing Chamber`);
    } else {
      const restoredStart = item.lastFermentationStartedAt || nowIsoTimestamp();
      item.zone = 'fermentation';
      item.fermentationStartedAt = restoredStart;
      item.lastFermentationStartedAt = restoredStart;
      item.location = `Fermentation Chamber (${state.fermentTempRange || '20–24°C'}, ${state.fermentHumidityRange || '85–90% RH'})`;
      item.sheetStatus = 'Fermenting';
      refreshPayloadPreview(`Moved "${item.name}" to Fermentation Chamber`);
    }

    renderAll();

    if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
      await pushToSheetBridge();
    }
  }

  function openEditCutModal(cutId) {
    const item = state.items.find((i) => i.id === cutId);
    if (!item) return;
    if (isFridgeItem(item)) {
      openEditFridgeModal(cutId);
      return;
    }
    editingCutId = item.id;

    document.getElementById('edit-cut-name').value = item.name || '';
    document.getElementById('edit-cut-shape').value = normalizeCutSilhouette(item.cutType || item.type, item.name);
    document.getElementById('edit-cut-start-weight').value = item.startWeight ?? '';
    document.getElementById('edit-cut-start-date').value = (item.startDate || todayIsoDate()).slice(0, 10);
    document.getElementById('edit-cut-target-min').value = item.targetLossMin ?? 30;
    document.getElementById('edit-cut-target-max').value = item.targetLossMax ?? 35;
    document.getElementById('edit-cut-notes').value = item.notes || '';

    const modal = document.getElementById('edit-cut-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.getElementById('edit-cut-name').focus();
  }

  function closeEditCutModal() {
    editingCutId = '';
    const modal = document.getElementById('edit-cut-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.getElementById('edit-cut-form').reset();
  }

  function openFermentDateModal(item) {
    if (!item) return;
    const modal = document.getElementById('ferment-date-modal');
    const label = document.getElementById('ferment-date-cut-label');
    const input = document.getElementById('modal-ferment-start-input');

    label.textContent = `Cut: ${item.name}`;
    input.value = toDatetimeLocalValue(
      item.fermentationStartedAt || item.lastFermentationStartedAt || item.startDate || nowIsoTimestamp()
    );
    input.dataset.cutId = item.id;

    modal.classList.remove('hidden');
    modal.classList.add('flex');
    input.focus();
  }

  function closeFermentDateModal() {
    const modal = document.getElementById('ferment-date-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.getElementById('ferment-date-form').reset();
  }

  function openEditLogModal(itemId, index) {
    const item = state.items.find((i) => i.id === itemId);
    if (!item || !Array.isArray(item.history) || !item.history[index]) return;

    const entry = item.history[index];
    editingLogContext = { itemId, index };

    document.getElementById('edit-log-weight').value = entry.weightGrams ?? '';
    document.getElementById('edit-log-date').value = (entry.date || item.startDate || todayIsoDate()).slice(0, 10);
    document.getElementById('edit-log-note').value = entry.note || '';

    const modal = document.getElementById('edit-log-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.getElementById('edit-log-weight').focus();
  }

  function closeEditLogModal() {
    editingLogContext = null;
    const modal = document.getElementById('edit-log-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.getElementById('edit-log-form').reset();
  }

  function openDeleteModal({ title, promptHtml, metaText, confirmLabel, onConfirm }) {
    pendingDeleteAction = onConfirm;
    document.getElementById('delete-modal-title').textContent = title;
    document.getElementById('delete-cut-prompt-text').innerHTML = promptHtml;
    document.getElementById('delete-cut-meta-text').textContent = metaText || '';
    document.getElementById('btn-confirm-delete-cut').textContent = confirmLabel || 'Delete';

    const modal = document.getElementById('delete-cut-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.getElementById('btn-confirm-delete-cut').focus();
  }

  function closeDeleteCutModal() {
    pendingDeleteAction = null;
    const modal = document.getElementById('delete-cut-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  function requestDeleteLogEntryModal(itemId, index) {
    const item = state.items.find((i) => i.id === itemId);
    if (!item || !Array.isArray(item.history) || !item.history[index]) return;

    const removed = item.history[index];
    const logDate = removed.date || 'no date';
    const noteSnippet = removed.note ? ` • "${removed.note}"` : '';

    openDeleteModal({
      title: 'Delete Weight Log Entry',
      promptHtml: `Remove the <span class="font-semibold text-white">[${removed.weightGrams}g]</span> weighing entry on <span class="font-mono text-amber-300">${logDate}</span> from <span class="font-semibold text-white">"${item.name}"</span>?`,
      metaText: `Cut: ${item.name} • Logged: [${removed.weightGrams}g] on ${logDate}${noteSnippet}`,
      confirmLabel: 'Delete Entry',
      onConfirm: async () => {
        item.history.splice(index, 1);
        recalculateCutFromHistory(item);
        refreshPayloadPreview(`Deleted log entry [${removed.weightGrams}g] from "${item.name}"`);
        renderAll();
        if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
          await pushToSheetBridge();
        }
      },
    });
  }

  function renderWeighingHistoryBox(selectedItem) {
    const titleEl = document.getElementById('weighing-history-title');
    const countEl = document.getElementById('weighing-history-count');
    const container = document.getElementById('weighing-history-container');

    if (!titleEl || !countEl || !container) return;

    if (!selectedItem) {
      titleEl.textContent = 'Weighing History';
      countEl.textContent = '0 logs';
      container.innerHTML = `<p class="text-slate-500">No hanging cut selected yet.</p>`;
      return;
    }

    titleEl.textContent = `Weighing History — ${selectedItem.name}`;
    const rawHistory = Array.isArray(selectedItem.history) ? selectedItem.history : [];
    const startW = Number(selectedItem.startWeight) || (rawHistory[0] ? Number(rawHistory[0].weightGrams) : 0) || 1;

    countEl.textContent = `${rawHistory.length} ${rawHistory.length === 1 ? 'log' : 'logs'}`;

    if (!rawHistory.length) {
      container.innerHTML = `<p class="text-slate-500">No weight log entries recorded yet for ${selectedItem.name}.</p>`;
      return;
    }

    const enriched = rawHistory
      .map((entry, idx) => {
        const w = Number(entry.weightGrams) || 0;
        const weightLossG = +(startW - w).toFixed(1);
        const lossFromStart = +((weightLossG / startW) * 100).toFixed(1);
        return {
          originalIndex: idx,
          date: entry.date || selectedItem.lastLogged || '—',
          weightGrams: w,
          weightLossG,
          lossFromStart,
          note: entry.note || '',
          isInitial: idx === 0,
        };
      })
      .reverse();

    container.innerHTML = enriched
      .map((row) => {
        const lossText = row.isInitial
          ? 'Initial [0.0g lost]'
          : `-[${row.weightLossG.toFixed(1)}g] lost`;
        const lossClass = row.isInitial
          ? 'text-slate-400'
          : row.weightLossG > 0
          ? 'text-emerald-300'
          : 'text-slate-400';

        return `
          <div class="rounded-xl bg-[#0b0e14] border border-slate-800/90 px-3 py-2 flex items-start justify-between gap-2.5">
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2 font-mono">
                <span class="text-slate-300 font-semibold">${row.date}</span>
                <span class="text-amber-300 font-bold">[${row.weightGrams.toLocaleString()}g]</span>
                <span class="text-[11px] ${lossClass}">${lossText}</span>
              </div>
              ${row.note ? `<div class="text-[11px] text-slate-400 truncate mt-0.5" title="${row.note}">${row.note}</div>` : ''}
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <span class="text-[11px] font-mono px-2 py-0.5 rounded-md bg-slate-900 text-slate-300 border border-slate-800">
                ${Math.max(0, row.lossFromStart).toFixed(1)}% loss
              </span>
              <button
                type="button"
                data-edit-index="${row.originalIndex}"
                class="edit-log-btn px-2 py-0.5 rounded-md text-[11px] font-mono bg-sky-950/60 hover:bg-sky-900/70 text-sky-300 border border-sky-500/35 transition cursor-pointer"
              >
                Edit
              </button>
              <button
                type="button"
                data-del-index="${row.originalIndex}"
                class="del-log-btn px-2 py-0.5 rounded-md text-[11px] font-mono bg-rose-950/50 hover:bg-rose-900/60 text-rose-300 border border-rose-500/35 transition cursor-pointer"
              >
                Del
              </button>
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('.edit-log-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-edit-index'));
        openEditLogModal(selectedItem.id, idx);
      });
    });

    container.querySelectorAll('.del-log-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-del-index'));
        requestDeleteLogEntryModal(selectedItem.id, idx);
      });
    });
  }

  function requestDeleteCutModal(cutId) {
    const target = state.items.find((i) => i.id === cutId);
    if (!target) return;

    const isFridge = isFridgeItem(target);
    const latestW = getLatestCutWeight(target);
    const logCount = Array.isArray(target.history) ? target.history.length : 0;
    const meta = isFridge
      ? `[${formatCureMethodName(target.cureMethod)}${latestW > 0 ? ` • ${latestW}g` : ''}] • Target ${target.readyDate || '—'}`
      : `[${latestW}g / ${target.startWeight}g] • ${logCount} weight log ${logCount === 1 ? 'entry' : 'entries'}`;

    openDeleteModal({
      title: 'Delete Cut',
      promptHtml: `Permanently remove <span class="font-semibold text-white">"${target.name}"</span> from your tracker?`,
      metaText: meta,
      confirmLabel: 'Delete Cut',
      onConfirm: async () => {
        const idx = state.items.findIndex((i) => i.id === cutId);
        if (idx === -1) return;
        state.items.splice(idx, 1);
        if (state.selectedId === cutId) {
          const nextActive = state.items.find((i) => i.status === 'active');
          state.selectedId = nextActive ? nextActive.id : '';
        }
        refreshPayloadPreview(`Deleted cut "${target.name}"`);
        renderAll();
        if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
          await pushToSheetBridge();
        }
      },
    });
  }

  function renderInspector() {
    const selectEl = document.getElementById('weight-item-select');
    const editCutBtn = document.getElementById('btn-edit-selected-cut');
    const deleteCutBtn = document.getElementById('btn-delete-selected-cut');
    const transferBtn = document.getElementById('btn-transfer-chamber');
    const completeBtn = document.getElementById('btn-mark-completed');
    const logSubmitBtn = document.getElementById('btn-log-weight-submit');
    const prepHangBtn = document.getElementById('btn-prep-hang-workbench');
    const weightInputsGroup = document.getElementById('chamber-weight-inputs-group');
    const weightInput = document.getElementById('new-weight-input');
    const badge = document.getElementById('selected-item-badge');

    const activeItems = state.items.filter((i) => i.status === 'active');

    if (!activeItems.length) {
      selectEl.innerHTML = `<option value="">No active cuts loaded (add a cut to EQ Fridge or chamber)</option>`;
      document.getElementById('inspector-details').innerHTML = `
        <p class="text-xs text-slate-400">Select an active cut from the <span class="font-mono text-sky-300">EQ Fridge</span> or <span class="font-mono text-emerald-300">Curing / Fermentation</span> rack to inspect details and manage actions.</p>
      `;
      if (weightInputsGroup) weightInputsGroup.classList.remove('hidden');
      if (logSubmitBtn) logSubmitBtn.classList.remove('hidden');
      if (prepHangBtn) {
        prepHangBtn.classList.add('hidden');
        prepHangBtn.dataset.cutId = '';
      }
      if (weightInput) weightInput.required = true;
      if (completeBtn) completeBtn.disabled = true;
      if (editCutBtn) editCutBtn.disabled = true;
      if (transferBtn) {
        transferBtn.classList.remove('hidden');
        transferBtn.disabled = true;
        transferBtn.textContent = 'Move to Fermentation';
      }
      if (deleteCutBtn) {
        deleteCutBtn.disabled = true;
        deleteCutBtn.dataset.cutId = '';
      }
      if (badge) {
        badge.textContent = 'Sheet-Driven';
        badge.className = 'text-xs font-mono px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700';
      }
      renderWeighingHistoryBox(null);
      updateLossPreview(null);
      return;
    }

    let selectedItem = activeItems.find((i) => i.id === state.selectedId);
    if (!selectedItem) {
      selectedItem = activeItems[0];
      state.selectedId = selectedItem.id;
    }

    const isFridgeSelected = isFridgeItem(selectedItem);
    const latestSelectedW = getLatestCutWeight(selectedItem);

    selectEl.innerHTML = activeItems
      .map((item) => {
        const w = getLatestCutWeight(item);
        let label = `${item.name} [${w}g / ${item.startWeight}g]`;
        if (isFridgeItem(item)) {
          const st = normalizeFridgeStatus(item.sheetStatus);
          const isMidOrPost = st === 'Mid-Cure EQ' || st === 'Post-Cure EQ';
          const tag = isMidOrPost ? st : formatCureMethodName(item.cureMethod);
          label = `${item.name} [${tag}${w > 0 ? ` • ${w}g` : ''}]`;
        }
        return `<option value="${item.id}" ${item.id === selectedItem.id ? 'selected' : ''}>${label}</option>`;
      })
      .join('');

    if (editCutBtn) editCutBtn.disabled = false;
    if (completeBtn) completeBtn.disabled = false;
    if (deleteCutBtn) {
      deleteCutBtn.disabled = false;
      deleteCutBtn.dataset.cutId = selectedItem.id;
    }

    if (isFridgeSelected) {
      const sched = computeFridgeScheduleInfo(selectedItem);
      const st = normalizeFridgeStatus(selectedItem.sheetStatus);
      const isMidCure = st === 'Mid-Cure EQ';
      const isPostCure = st === 'Post-Cure EQ';
      const isMidOrPost = isMidCure || isPostCure;
      const stageOrMethodText = isMidOrPost ? st : formatCureMethodName(selectedItem.cureMethod);
      const toneClass =
        sched.tone === 'emerald'
          ? 'text-emerald-300'
          : sched.tone === 'amber'
          ? 'text-amber-300'
          : 'text-sky-300';

      if (badge) {
        badge.textContent = stageOrMethodText;
        badge.className = isMidCure
          ? 'text-xs font-mono px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/35'
          : isPostCure
          ? 'text-xs font-mono px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
          : 'text-xs font-mono px-2.5 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30';
      }

      if (weightInputsGroup) weightInputsGroup.classList.add('hidden');
      if (logSubmitBtn) logSubmitBtn.classList.add('hidden');
      if (transferBtn) {
        transferBtn.classList.add('hidden');
        transferBtn.disabled = true;
      }
      if (prepHangBtn) {
        prepHangBtn.classList.remove('hidden');
        prepHangBtn.dataset.cutId = selectedItem.id;
      }
      if (weightInput) weightInput.required = false;

      const latestText = latestSelectedW > 0 ? `[${latestSelectedW.toLocaleString()}g]` : '[—]';
      const origText = Number(selectedItem.startWeight) > 0
        ? `[${Number(selectedItem.startWeight).toLocaleString()}g]`
        : (Number(selectedItem.greenWeightGrams) > 0 ? `[${Number(selectedItem.greenWeightGrams).toLocaleString()}g]` : '[—]');
      const brineText = Number(selectedItem.brineWaterGrams) > 0
        ? `[${Number(selectedItem.brineWaterGrams).toLocaleString()}g]`
        : '';

      document.getElementById('inspector-details').innerHTML = `
        <div class="grid grid-cols-3 gap-2.5 bg-[#0b0e14] border border-slate-800/90 rounded-xl p-3">
          <div>
            <div class="text-[11px] text-slate-400">Current Weight</div>
            <div class="text-sm sm:text-base font-bold font-mono text-amber-300 mt-0.5">${latestText}</div>
          </div>
          <div>
            <div class="text-[11px] text-slate-400">Start / Brine</div>
            <div class="text-xs sm:text-sm font-bold font-mono text-sky-300 mt-1">${origText}${brineText ? ` + ${brineText}` : ''}</div>
          </div>
          <div>
            <div class="text-[11px] text-slate-400">Countdown</div>
            <div class="text-xs sm:text-sm font-bold font-mono ${toneClass} mt-1">${sched.countdownLabel}</div>
          </div>
        </div>

        <div class="rounded-xl bg-slate-900/75 border border-slate-800/80 p-3 space-y-1.5 text-xs">
          <div class="flex justify-between gap-2">
            <span class="text-slate-400">${isMidOrPost ? 'Active Status:' : 'Cure Method:'}</span>
            <span class="font-mono ${isMidCure ? 'text-rose-300' : isPostCure ? 'text-emerald-300' : 'text-sky-300'} font-semibold">[${stageOrMethodText}${latestSelectedW > 0 ? ` • ${latestSelectedW.toLocaleString()}g` : ''}]</span>
          </div>
          <div class="flex justify-between gap-2">
            <span class="text-slate-400">Start Date:</span>
            <span class="font-mono text-slate-200">${selectedItem.startDate || '—'}</span>
          </div>
          <div class="flex justify-between gap-2">
            <span class="text-slate-400">Target Ready Date:</span>
            <span class="font-mono text-amber-300 font-semibold">${selectedItem.readyDate || '—'}</span>
          </div>
          <div class="flex justify-between gap-2">
            <span class="text-slate-400">Schedule Status:</span>
            <span class="font-mono ${toneClass} font-medium">${sched.countdownLabel}</span>
          </div>
          <div class="text-[11px] text-slate-400 pt-1 border-t border-slate-800/70">
            ${selectedItem.notes || 'No notes logged for this EQ fridge cut.'}
          </div>
        </div>
      `;

      renderWeighingHistoryBox(Array.isArray(selectedItem.history) && selectedItem.history.length ? selectedItem : null);
      updateLossPreview(null);
      return;
    }

    if (weightInputsGroup) weightInputsGroup.classList.remove('hidden');
    if (logSubmitBtn) logSubmitBtn.classList.remove('hidden');
    if (prepHangBtn) {
      prepHangBtn.classList.add('hidden');
      prepHangBtn.dataset.cutId = '';
    }
    if (weightInput) weightInput.required = true;

    if (transferBtn) {
      transferBtn.classList.remove('hidden');
      transferBtn.disabled = false;
      transferBtn.textContent = selectedItem.zone === 'fermentation'
        ? 'Move to Curing'
        : 'Move to Fermentation';
    }

    const m = computeItemMetrics(selectedItem);
    const fermentInfo = computeFermentationInfo(selectedItem);

    if (badge) {
      badge.textContent = m.statusText;
      if (m.statusColor === 'emerald') {
        badge.className = 'text-xs font-mono px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30';
      } else if (m.statusColor === 'sky') {
        badge.className = 'text-xs font-mono px-2.5 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30';
      } else if (m.statusColor === 'rose') {
        badge.className = 'text-xs font-mono px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30';
      } else {
        badge.className = 'text-xs font-mono px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30';
      }
    }

    const barColor =
      m.statusColor === 'emerald'
        ? 'bg-emerald-400'
        : m.statusColor === 'sky'
        ? 'bg-sky-400'
        : m.statusColor === 'rose'
        ? 'bg-rose-400'
        : 'bg-gradient-to-r from-amber-500 to-orange-400';

    const chamberLabel = selectedItem.zone === 'fermentation'
      ? 'Fermentation Chamber'
      : 'Curing Chamber';

    const fermentBlockHtml = fermentInfo
      ? `
        <div class="pt-2 border-t border-slate-800/70 space-y-2">
          <div class="flex justify-between gap-2">
            <span class="text-slate-400">Fermentation Elapsed:</span>
            <span class="font-mono ${
              fermentInfo.tone === 'emerald'
                ? 'text-emerald-300'
                : fermentInfo.tone === 'rose'
                ? 'text-rose-300'
                : 'text-sky-300'
            } font-semibold">${fermentInfo.badgeText}</span>
          </div>
          <div class="flex justify-between gap-2">
            <span class="text-slate-400">48h / 72h Target Window:</span>
            <span class="font-mono text-slate-200">${fermentInfo.window48hText} &ndash; ${fermentInfo.window72hText}</span>
          </div>
          <div class="text-[11px] font-mono ${
            fermentInfo.tone === 'emerald'
              ? 'text-emerald-300'
              : fermentInfo.tone === 'rose'
              ? 'text-rose-300'
              : 'text-sky-300'
          }">${fermentInfo.statusLabel}</div>
          <div class="pt-1">
            <button
              id="btn-open-ferment-date-modal"
              type="button"
              class="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-sky-300 border border-sky-500/35 transition cursor-pointer"
            >
              Edit Fermentation Start
            </button>
          </div>
        </div>
      `
      : '';

    document.getElementById('inspector-details').innerHTML = `
      <div class="grid grid-cols-3 gap-2.5 bg-[#0b0e14] border border-slate-800/90 rounded-xl p-3">
        <div>
          <div class="text-[11px] text-slate-400">Starting Weight</div>
          <div class="text-sm sm:text-base font-bold font-mono text-white mt-0.5">[${Number(selectedItem.startWeight).toLocaleString()}g]</div>
        </div>
        <div>
          <div class="text-[11px] text-slate-400">Current Weight</div>
          <div class="text-sm sm:text-base font-bold font-mono text-amber-400 mt-0.5">[${Number(latestSelectedW).toLocaleString()}g]</div>
        </div>
        <div>
          <div class="text-[11px] text-slate-400">Lost [${m.lostGrams}g]</div>
          <div class="text-sm sm:text-base font-bold font-mono text-white mt-0.5">${m.lossPct.toFixed(1)}%</div>
        </div>
      </div>

      <div>
        <div class="flex items-center justify-between text-xs mb-1.5">
          <span class="text-slate-400">Progress to Target ${m.targetLossPct.toFixed(1)}% [${m.targetWeight}g]</span>
          <span class="font-mono font-semibold text-amber-300">${m.progressPct.toFixed(0)}%</span>
        </div>
        <div class="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden border border-slate-700/60">
          <div class="h-full ${barColor} transition-all duration-300" style="width: ${m.progressPct.toFixed(1)}%"></div>
        </div>
      </div>

      <div class="rounded-xl bg-slate-900/75 border border-slate-800/80 p-3 space-y-1.5 text-xs">
        <div class="flex justify-between gap-2">
          <span class="text-slate-400">Active Chamber:</span>
          <span class="font-mono ${selectedItem.zone === 'fermentation' ? 'text-amber-300' : 'text-emerald-300'} font-semibold">${chamberLabel}</span>
        </div>
        <div class="flex justify-between gap-2">
          <span class="text-slate-400">Start Date:</span>
          <span class="font-mono text-slate-200">${selectedItem.startDate || '—'}</span>
        </div>
        ${fermentBlockHtml}
        <div class="flex justify-between gap-2">
          <span class="text-slate-400">Target Loss Range:</span>
          <span class="font-mono text-slate-200 font-medium">${m.lossMin}&ndash;${m.lossMax}% [${m.weightAtMaxLoss}g&ndash;${m.weightAtMinLoss}g]</span>
        </div>
        <div class="flex justify-between gap-2">
          <span class="text-slate-400">Target:</span>
          <span class="font-mono text-amber-300 font-semibold">${m.targetLossPct.toFixed(1)}% [${m.targetWeight}g]</span>
        </div>
        <div class="flex justify-between gap-2">
          <span class="text-slate-400">Remaining:</span>
          <span class="font-mono font-semibold ${m.remainingGrams === 0 ? 'text-emerald-400' : 'text-amber-300'}">
            ${m.remainingGrams === 0 ? '[0.0g] (Target reached)' : `[${m.remainingGrams.toFixed(1)}g]`}
          </span>
        </div>
        <div class="flex justify-between gap-2">
          <span class="text-slate-400">Expected Finish Date:</span>
          <span class="font-mono text-sky-300 font-medium">${m.expectedFullDateText}</span>
        </div>
        <div class="text-[11px] text-slate-400 pt-1 border-t border-slate-800/70">
          ${selectedItem.notes || ''}
        </div>
      </div>
    `;

    const openFermBtn = document.getElementById('btn-open-ferment-date-modal');
    if (openFermBtn) {
      openFermBtn.addEventListener('click', () => openFermentDateModal(selectedItem));
    }

    if (weightInput && document.activeElement !== weightInput) {
      weightInput.value = latestSelectedW;
    }

    updateLossPreview(selectedItem);
    renderWeighingHistoryBox(selectedItem);
  }

  function renderCompletedList() {
    const completed = state.items.filter((i) => i.status === 'completed');
    document.getElementById('completed-count-pill').textContent = String(completed.length);

    const listContainer = document.getElementById('completed-list-container');
    const chevron = document.getElementById('completed-chevron');
    if (state.completedExpanded) {
      listContainer.classList.remove('hidden');
      chevron.classList.add('rotate-180');
    } else {
      listContainer.classList.add('hidden');
      chevron.classList.remove('rotate-180');
    }

    if (!completed.length) {
      listContainer.innerHTML = `<p class="text-slate-500">No items marked as Pulled / Completed yet.</p>`;
      return;
    }

    listContainer.innerHTML = completed
      .map((item) => {
        const wasFridgeOnly = isFridgeItem(item);
        const latestW = getLatestCutWeight(item);
        const m = wasFridgeOnly ? null : computeItemMetrics(item);
        const subLine = wasFridgeOnly
          ? `[${formatCureMethodName(item.cureMethod)}${latestW > 0 ? ` • ${latestW}g` : ''}] • Pulled ${item.lastLogged || '—'} (No air-dry)`
          : `[${item.startWeight}g &rarr; ${latestW}g] (${m.lossPct.toFixed(1)}% loss)`;

        const eqButtonHtml = !wasFridgeOnly
          ? `<button
                type="button"
                data-pull-completed-id="${item.id}"
                class="pull-completed-btn px-2.5 py-1 rounded-lg text-[11px] font-mono bg-sky-950/60 hover:bg-sky-900/70 text-sky-300 border border-sky-500/35 cursor-pointer"
              >
                To EQ Fridge
              </button>`
          : '';

        return `
          <div class="flex items-center justify-between gap-2 rounded-xl bg-[#0b0e14] border border-slate-800 px-3 py-2.5">
            <div class="min-w-0">
              <div class="font-semibold text-white truncate">${item.name}</div>
              <div class="font-mono text-[11px] text-slate-400">
                ${subLine}
              </div>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-restore-id="${item.id}"
                class="restore-item-btn px-2.5 py-1 rounded-lg text-[11px] font-mono bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 cursor-pointer"
              >
                ${wasFridgeOnly ? 'To EQ Fridge' : 'Re-hang'}
              </button>
              ${eqButtonHtml}
              <button
                type="button"
                data-delete-completed-id="${item.id}"
                class="delete-completed-btn px-2.5 py-1 rounded-lg text-[11px] font-mono bg-rose-950/50 hover:bg-rose-900/60 text-rose-300 border border-rose-500/35 cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        `;
      })
      .join('');

    listContainer.querySelectorAll('.pull-completed-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-pull-completed-id');
        const target = state.items.find((i) => i.id === id);
        if (target) openPullActionModal(target, 'eq_post_cure');
      });
    });

    listContainer.querySelectorAll('.restore-item-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-restore-id');
        const target = state.items.find((i) => i.id === id);
        if (target) {
          target.status = 'active';
          const latestW = getLatestCutWeight(target);
          if (isFridgeItem(target)) {
            if (latestW > 0) {
              target.currentWeight = latestW;
              target.greenWeightGrams = latestW;
            }
            target.sheetStatus = normalizeFridgeStatus(target.sheetStatus);
            refreshPayloadPreview(`Returned "${target.name}" to EQ Fridge`);
          } else {
            if (latestW > 0) target.currentWeight = latestW;
            if (target.zone === 'fermentation' && !target.fermentationStartedAt) {
              target.fermentationStartedAt = target.lastFermentationStartedAt || nowIsoTimestamp();
            }
            state.selectedId = target.id;
            refreshPayloadPreview(`Returned "${target.name}" to active chamber`);
          }
          renderAll();
          if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
            await pushToSheetBridge();
          }
        }
      });
    });

    listContainer.querySelectorAll('.delete-completed-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-delete-completed-id');
        requestDeleteCutModal(id);
      });
    });
  }

  async function pushToSheetBridge() {
    const nowStamp = formatLocalSyncStamp();
    const payload = serializeBridgePayload();
    payload.syncedAt = nowStamp;
    state.syncedAt = nowStamp;
    refreshPayloadPreview();
    renderBridgeHeader();

    const statusEl = document.getElementById('bridge-status-text');
    if (!bridgeCfg.bridgeUrl) {
      if (statusEl) {
        statusEl.dataset.customStatus = '1';
        statusEl.textContent = 'No Apps Script Web App URL configured — open Bridge Config to add one.';
      }
      showToast('Add Apps Script Web App URL in Bridge Config to push to Google Sheet.');
      return;
    }

    try {
      const res = await fetch(bridgeCfg.bridgeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ payload }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const finalStamp = (data && data.syncedAt) ? data.syncedAt : formatLocalSyncStamp();
      const pushedUrl = String((data && data.sheetUrl) || (data.payload && data.payload.sheetUrl) || '').trim();
      bridgeCfg.bridgeConnected = true;
      if (/^https?:\/\//i.test(pushedUrl)) {
        bridgeCfg.remoteSheetUrl = pushedUrl;
      }
      saveBridgeCfg();
      state.syncedAt = finalStamp;
      refreshPayloadPreview();
      if (statusEl) {
        statusEl.dataset.customStatus = '1';
        statusEl.textContent = `Pushed to Google Sheet (${finalStamp}).`;
      }
      renderBridgeHeader();
      showToast(`Pushed to Google Sheet (${finalStamp}).`);
    } catch (err) {
      if (statusEl) {
        statusEl.dataset.customStatus = '1';
        statusEl.textContent = `Push failed (${err.message}).`;
      }
      showToast(`Push error: ${err.message}`);
    }
  }

  async function pullFromSheetBridge(silent, clearFirst = false) {
    const statusEl = document.getElementById('bridge-status-text');
    if (clearFirst) {
      state = createEmptyState();
      renderAll();
      refreshPayloadPreview();
    }

    if (!bridgeCfg.bridgeUrl) {
      if (!silent) {
        if (statusEl) {
          statusEl.dataset.customStatus = '1';
          statusEl.textContent = 'Cleared local state. Paste Apps Script Web App URL in Bridge Config to pull from Sheet.';
        }
        showToast('Cleared local state. Add Apps Script Web App URL in Bridge Config to pull from Sheet.');
      }
      return;
    }

    try {
      const bustUrl = bridgeCfg.bridgeUrl + (bridgeCfg.bridgeUrl.includes('?') ? '&' : '?') + '_t=' + Date.now();
      const res = await fetch(bustUrl, { method: 'GET', cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data || data.ok === false) {
        throw new Error((data && data.error) || 'Apps Script returned ok:false');
      }

      const pulledStamp = formatLocalSyncStamp();
      const detectedUrl = String((data && data.sheetUrl) || (data.payload && data.payload.sheetUrl) || '').trim();
      bridgeCfg.bridgeConnected = true;
      if (/^https?:\/\//i.test(detectedUrl)) {
        bridgeCfg.remoteSheetUrl = detectedUrl;
      }
      saveBridgeCfg();
      if (data.payload) {
        const incomingState = buildStateFromSheetPayload(data.payload);
        state.items = incomingState.items;
        state.curingTempRange = incomingState.curingTempRange;
        state.curingHumidityRange = incomingState.curingHumidityRange;
        state.fermentTempRange = incomingState.fermentTempRange;
        state.fermentHumidityRange = incomingState.fermentHumidityRange;
        if (!state.items.some((i) => i.id === state.selectedId && i.status === 'active')) {
          state.selectedId = state.items.find((i) => i.status === 'active')?.id || '';
        }
      }

      state.syncedAt = pulledStamp;
      refreshPayloadPreview();
      renderAll();

      if (!silent && statusEl) {
        statusEl.dataset.customStatus = '1';
        statusEl.textContent = `Pulled from Google Sheet (${pulledStamp}).`;
      }
      if (!silent) showToast(`Pulled from Google Sheet (${pulledStamp}).`);
    } catch (err) {
      if (!silent && statusEl) {
        statusEl.dataset.customStatus = '1';
        statusEl.textContent = `Pull failed (${err.message}). Check Web App access = Anyone & redeploy.`;
      }
      if (!silent) showToast(`Pull failed: ${err.message}`);
    }
  }

  function setupBridgePolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (bridgeCfg.bridgeUrl && Number(bridgeCfg.pollSeconds) > 0) {
      pollTimer = setInterval(() => {
        pullFromSheetBridge(true, false);
      }, Number(bridgeCfg.pollSeconds) * 1000);
    }
  }

  function renderAll() {
    renderBridgeHeader();
    renderChamberRanges();
    renderChamberRacks();
    renderInspector();
    renderCompletedList();
    applyMobileLayoutState();
  }

  function bindEvents() {
    window.addEventListener('resize', applyMobileLayoutState);

    document.querySelectorAll('#mobile-bottom-bar .mobile-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.getAttribute('data-mobile-tab');
        if (tab) setMobileTab(tab);
      });
    });

    const scriptTextarea = document.getElementById('apps-script-textarea');
    if (scriptTextarea) {
      scriptTextarea.value = 'Loading apps_script/Code.gs...';
      loadAppsScriptSource()
        .then((text) => {
          scriptTextarea.value = text;
        })
        .catch((err) => {
          scriptTextarea.value = `${APPS_SCRIPT_INSTRUCTIONS}// Failed to load ./apps_script/Code.gs (${err.message})`;
        });
    }

    document.getElementById('bridge-url-input').value = bridgeCfg.bridgeUrl || '';
    document.getElementById('bridge-poll-input').value = bridgeCfg.pollSeconds ?? 0;
    document.getElementById('auto-push-checkbox').checked = Boolean(bridgeCfg.autoPush);

    document.querySelectorAll('.quick-date-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('data-target-date');
        const mode = btn.getAttribute('data-quick-date');
        const el = document.getElementById(targetId);
        if (!el) return;
        el.value = mode === 'yesterday' ? formatOffsetIsoDate(-1) : todayIsoDate();
      });
    });

    document.querySelectorAll('.quick-dt-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-quick-datetime');
        const el = document.getElementById('modal-ferment-start-input');
        if (!el) return;
        el.value = toDatetimeLocalValue(nowIsoTimestamp(mode === 'minus24h' ? -24 : 0));
      });
    });

    document.getElementById('auto-push-checkbox').addEventListener('change', (e) => {
      bridgeCfg.autoPush = e.target.checked;
      saveBridgeCfg();
      showToast(bridgeCfg.autoPush ? 'Auto-Push on Log enabled.' : 'Auto-Push on Log disabled.');
    });

    document.getElementById('btn-toggle-bridge-panel').addEventListener('click', () => {
      document.getElementById('sheet-bridge-panel').classList.toggle('hidden');
    });

    document.getElementById('btn-save-bridge').addEventListener('click', async () => {
      const nextUrl = document.getElementById('bridge-url-input').value.trim();
      const urlChanged = nextUrl !== (bridgeCfg.bridgeUrl || '');
      bridgeCfg = {
        ...bridgeCfg,
        bridgeUrl: nextUrl,
        bridgeConnected: nextUrl ? (urlChanged ? false : Boolean(bridgeCfg.bridgeConnected)) : false,
        remoteSheetUrl: nextUrl ? (urlChanged ? '' : (bridgeCfg.remoteSheetUrl || '')) : '',
        pollSeconds: Math.max(0, parseInt(document.getElementById('bridge-poll-input').value, 10) || 0),
      };
      saveBridgeCfg();
      setupBridgePolling();
      const statusEl = document.getElementById('bridge-status-text');
      if (statusEl) {
        statusEl.dataset.customStatus = '1';
        statusEl.textContent = nextUrl ? 'Bridge settings saved — connecting...' : 'Bridge settings saved.';
      }
      renderBridgeHeader();
      document.getElementById('sheet-bridge-panel').classList.add('hidden');
      showToast('Saved Google Sheet Bridge configuration.');
      if (bridgeCfg.bridgeUrl) {
        await pullFromSheetBridge(false, false);
      }
    });

    const voiceAssistant =
      typeof createVoiceWeightAssistant === 'function'
        ? createVoiceWeightAssistant({
            getState: () => state,
            getBridgeCfg: () => bridgeCfg,
            getLatestCutWeight,
            isFridgeItem,
            moveCutToFridgeWithLatestWeight,
            todayIsoDate,
            formatOffsetIsoDate,
            nowIsoTimestamp,
            commitStateChange,
            showToast,
          })
        : null;

    const geminiKeyInput = document.getElementById('gemini-api-key-input');
    const geminiModelInput = document.getElementById('gemini-model-input');
    const voiceStatusEl = document.getElementById('voice-assistant-status');
    const voiceInputEl = document.getElementById('voice-command-input');
    const voicePttBtn = document.getElementById('btn-voice-ptt');
    const voicePttLabel = document.getElementById('btn-voice-ptt-label');
    const voiceFormEl = document.getElementById('voice-command-form');

    if (voiceAssistant) {
      const savedGemini = voiceAssistant.loadGeminiConfig();
      if (geminiKeyInput) geminiKeyInput.value = savedGemini.apiKey || '';
      if (geminiModelInput) geminiModelInput.value = savedGemini.model || 'gemini-2.5-flash';

      document.getElementById('btn-save-bridge')?.addEventListener('click', () => {
        voiceAssistant.saveGeminiConfig(
          geminiKeyInput ? geminiKeyInput.value : '',
          geminiModelInput ? geminiModelInput.value : 'gemini-2.5-flash'
        );
      });

      voicePttBtn?.addEventListener('click', () => {
        voiceAssistant.startPushToTalk({
          onTranscript: (text) => {
            if (voiceInputEl) voiceInputEl.value = text;
          },
          onStatusChange: (statusText) => {
            if (voiceStatusEl) voiceStatusEl.textContent = statusText;
            if (voicePttLabel) {
              voicePttLabel.textContent = statusText.startsWith('Listening') ? 'Stop' : 'Speak';
            }
          },
        });
      });

      voiceFormEl?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const cmd = voiceInputEl ? voiceInputEl.value.trim() : '';
        if (!cmd) {
          showToast('Speak or type a command first.');
          return;
        }
        if (voiceStatusEl) voiceStatusEl.textContent = 'Matching active cut with Gemini...';
        try {
          const outcome = await voiceAssistant.processVoiceCommand(cmd);
          if (voiceStatusEl) voiceStatusEl.textContent = outcome.message;
          if (outcome.ok && voiceInputEl) voiceInputEl.value = '';
        } catch (err) {
          if (voiceStatusEl) voiceStatusEl.textContent = `Error: ${err.message}`;
          showToast(err.message);
        }
      });
    }

    document.getElementById('btn-push-sheet').addEventListener('click', () => pushToSheetBridge());
    document.getElementById('btn-pull-sheet').addEventListener('click', () => pullFromSheetBridge(false, false));

    document.getElementById('btn-copy-apps-script').addEventListener('click', () => {
      navigator.clipboard?.writeText(document.getElementById('apps-script-textarea').value);
      showToast('Copied Apps Script Web App code.');
    });

    document.getElementById('btn-copy-payload-json').addEventListener('click', () => {
      navigator.clipboard?.writeText(document.getElementById('payload-json-textarea').value);
      showToast('Copied live bridge payload JSON.');
    });

    document.getElementById('btn-transfer-chamber').addEventListener('click', () => {
      transferSelectedCutChamber();
    });

    document.getElementById('btn-edit-selected-cut').addEventListener('click', () => {
      const activeItems = state.items.filter((i) => i.status === 'active');
      const selected = activeItems.find((i) => i.id === state.selectedId) || activeItems[0];
      if (selected) openEditCutModal(selected.id);
    });

    document.getElementById('btn-prep-hang-workbench').addEventListener('click', () => {
      const cutId = document.getElementById('btn-prep-hang-workbench').dataset.cutId || state.selectedId;
      if (cutId) openPrepHangModal(cutId);
    });

    const prepHangModal = document.getElementById('prep-hang-modal');
    document.getElementById('btn-close-prep-hang-modal').addEventListener('click', closePrepHangModal);
    document.getElementById('btn-cancel-prep-hang-modal').addEventListener('click', closePrepHangModal);
    prepHangModal.addEventListener('click', (e) => {
      if (e.target === prepHangModal) closePrepHangModal();
    });

    document.getElementById('prep-hang-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const item = state.items.find((i) => i.id === prepHangCutId);
      if (!item) {
        closePrepHangModal();
        return;
      }

      const destZone = document.getElementById('prep-hang-zone').value;
      const shape = normalizeCutSilhouette(document.getElementById('prep-hang-shape').value, item.name);
      const hangWeight = parseFloat(document.getElementById('prep-hang-weight').value);
      const hangDate = document.getElementById('prep-hang-date').value || todayIsoDate();
      const tMin = parseFloat(document.getElementById('prep-hang-target-min').value);
      const tMax = parseFloat(document.getElementById('prep-hang-target-max').value);
      const hangNotes = document.getElementById('prep-hang-notes').value.trim();

      if (isNaN(hangWeight) || hangWeight <= 0) {
        showToast('Please enter a valid post-cure hang weight in grams.');
        return;
      }

      const isFerment = destZone === 'fermentation';
      const startTs = hangDate === todayIsoDate() ? nowIsoTimestamp() : `${hangDate}T08:00:00`;
      const minPct = Math.min(tMin || 30, tMax || 35);
      const maxPct = Math.max(tMin || 30, tMax || 35);

      item.stage = 'chamber';
      item.zone = destZone;
      item.cutType = shape;
      item.type = shape === 'tenderloin' ? 'tenderloin' : shape === 'salami' ? 'salami' : 'whole-muscle';
      item.location = isFerment
        ? `Fermentation Chamber (${state.fermentTempRange || '20–24°C'}, ${state.fermentHumidityRange || '85–90% RH'})`
        : `Curing Chamber (${state.curingTempRange || '10–15°C'}, ${state.curingHumidityRange || '70–80% RH'})`;

      const hasExistingChamberHistory = Array.isArray(item.history) && item.history.length > 0 && Number(item.startWeight) > 0;
      if (!hasExistingChamberHistory) {
        item.startDate = hangDate;
        item.startWeight = hangWeight;
        item.history = [
          {
            id: 'w-' + Date.now(),
            date: hangDate,
            weightGrams: hangWeight,
            note: hangNotes || `Hung after ${formatCureMethodName(item.cureMethod)}`,
          },
        ];
        item.currentWeight = hangWeight;
        item.lastLogged = hangDate;
      } else {
        item.startDate = item.chamberStartDate || item.startDate || hangDate;
        item.currentWeight = hangWeight;
        item.lastLogged = hangDate;
      }
      item.chamberStartDate = item.startDate;
      item.targetLossMin = minPct;
      item.targetLossMax = maxPct;
      item.idealLoss = +((minPct + maxPct) / 2).toFixed(2);
      item.sheetStatus = isFerment ? 'Fermenting' : 'Curing';
      if (hangNotes) item.notes = hangNotes;

      if (isFerment) {
        item.fermentationStartedAt = startTs;
        item.lastFermentationStartedAt = startTs;
      } else {
        item.fermentationStartedAt = '';
      }

      state.selectedId = item.id;
      closePrepHangModal();
      refreshPayloadPreview(`Hung "${item.name}" [${hangWeight}g] in ${isFerment ? 'Fermentation' : 'Curing'} Chamber`);
      renderAll();

      if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
        await pushToSheetBridge();
      }
    });

    const pullModal = document.getElementById('pull-action-modal');
    document.getElementById('btn-close-pull-modal').addEventListener('click', closePullActionModal);
    document.getElementById('btn-cancel-pull-modal').addEventListener('click', closePullActionModal);
    pullModal.addEventListener('click', (e) => {
      if (e.target === pullModal) closePullActionModal();
    });

    document.getElementById('pull-action-mode').addEventListener('change', () => {
      togglePullEqFields();
      const days = parseInt(document.getElementById('pull-eq-days')?.value, 10) || 7;
      const targetInput = document.getElementById('pull-eq-target-date');
      if (targetInput) {
        targetInput.value = formatOffsetIsoDate(Math.max(1, days));
      }
    });

    document.getElementById('pull-eq-days').addEventListener('input', (e) => {
      const days = parseInt(e.target.value, 10) || 7;
      const targetInput = document.getElementById('pull-eq-target-date');
      if (targetInput) {
        targetInput.value = formatOffsetIsoDate(Math.max(1, days));
      }
    });

    document.getElementById('pull-action-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const item = state.items.find((i) => i.id === pullingCutId);
      if (!item) {
        closePullActionModal();
        return;
      }

      const mode = document.getElementById('pull-action-mode').value;
      const days = parseInt(document.getElementById('pull-eq-days').value, 10) || 7;
      const readyDate = document.getElementById('pull-eq-target-date').value || formatOffsetIsoDate(Math.max(1, days));
      const notes = document.getElementById('pull-action-notes').value.trim();
      const latestW = getLatestCutWeight(item);

      if (mode === 'eq_mid_cure' || mode === 'eq_post_cure') {
        moveCutToFridgeWithLatestWeight(item, { mode, days, readyDate, notes });
        state.selectedId = item.id;
        closePullActionModal();
        refreshPayloadPreview(`Pulled "${item.name}" [${latestW}g] to EQ Fridge until ${readyDate}`);
        renderAll();
      } else {
        if (latestW > 0) item.currentWeight = latestW;
        item.status = 'completed';
        item.lastLogged = todayIsoDate();
        item.sheetStatus = 'Completed';
        if (notes) item.notes = notes;
        state.completedExpanded = true;
        const nextActive = state.items.find((i) => i.status === 'active');
        state.selectedId = nextActive ? nextActive.id : '';
        closePullActionModal();
        refreshPayloadPreview(`Pulled & completed "${item.name}" [${latestW}g]`);
        renderAll();
      }

      if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
        await pushToSheetBridge();
      }
    });

    const editFridgeModal = document.getElementById('edit-fridge-modal');
    document.getElementById('btn-close-edit-fridge-modal').addEventListener('click', closeEditFridgeModal);
    document.getElementById('btn-cancel-edit-fridge-modal').addEventListener('click', closeEditFridgeModal);
    editFridgeModal.addEventListener('click', (e) => {
      if (e.target === editFridgeModal) closeEditFridgeModal();
    });

    document.getElementById('edit-fridge-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const item = state.items.find((i) => i.id === editingFridgeCutId);
      if (!item) {
        closeEditFridgeModal();
        return;
      }

      const nextName = document.getElementById('edit-fridge-name').value.trim();
      const nextMethod = document.getElementById('edit-fridge-method').value;
      const nextShape = normalizeCutSilhouette(document.getElementById('edit-fridge-shape').value, nextName);
      const nextStart = document.getElementById('edit-fridge-start-date').value || item.startDate || todayIsoDate();
      const nextReady = document.getElementById('edit-fridge-ready-date').value || item.readyDate || '';
      const nextMeatW = parseFloat(document.getElementById('edit-fridge-green-weight').value);
      const nextWaterW = parseFloat(document.getElementById('edit-fridge-water-weight').value);
      const nextNotes = document.getElementById('edit-fridge-notes').value.trim();

      if (nextName) item.name = nextName;
      item.cureMethod = nextMethod;
      item.cutType = nextShape;
      item.type = nextShape === 'tenderloin' ? 'tenderloin' : nextShape === 'salami' ? 'salami' : 'whole-muscle';
      item.startDate = nextStart;
      item.readyDate = nextReady;
      if (!isNaN(nextMeatW) && nextMeatW > 0) {
        item.greenWeightGrams = nextMeatW;
        item.currentWeight = nextMeatW;
      } else {
        item.greenWeightGrams = 0;
      }
      item.brineWaterGrams = !isNaN(nextWaterW) && nextWaterW > 0 ? nextWaterW : 0;
      item.notes = nextNotes;

      closeEditFridgeModal();
      refreshPayloadPreview(`Updated EQ fridge cut "${item.name}"`);
      renderAll();

      if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
        await pushToSheetBridge();
      }
    });

    const editCutModal = document.getElementById('edit-cut-modal');
    document.getElementById('btn-close-edit-cut-modal').addEventListener('click', closeEditCutModal);
    document.getElementById('btn-cancel-edit-cut-modal').addEventListener('click', closeEditCutModal);
    editCutModal.addEventListener('click', (e) => {
      if (e.target === editCutModal) closeEditCutModal();
    });

    document.getElementById('edit-cut-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const item = state.items.find((i) => i.id === editingCutId);
      if (!item) {
        closeEditCutModal();
        return;
      }

      const nextName = document.getElementById('edit-cut-name').value.trim();
      const nextShape = normalizeCutSilhouette(document.getElementById('edit-cut-shape').value, nextName);
      const nextStartWeight = parseFloat(document.getElementById('edit-cut-start-weight').value);
      const nextStartDate = document.getElementById('edit-cut-start-date').value;
      const nextMin = parseFloat(document.getElementById('edit-cut-target-min').value);
      const nextMax = parseFloat(document.getElementById('edit-cut-target-max').value);
      const nextNotes = document.getElementById('edit-cut-notes').value.trim();

      if (!nextName || isNaN(nextStartWeight) || nextStartWeight <= 0) return;

      item.name = nextName;
      item.cutType = nextShape;
      item.type = nextShape === 'tenderloin' ? 'tenderloin' : nextShape === 'salami' ? 'salami' : 'whole-muscle';
      item.startWeight = nextStartWeight;
      if (nextStartDate) {
        item.startDate = nextStartDate;
        if (item.zone === 'fermentation') {
          const prevTime = toDatetimeLocalValue(item.fermentationStartedAt || item.lastFermentationStartedAt);
          const timePart = prevTime ? prevTime.slice(10) : 'T08:00';
          item.fermentationStartedAt = `${nextStartDate}${timePart}:00`;
          item.lastFermentationStartedAt = item.fermentationStartedAt;
        }
      }
      if (!isNaN(nextMin) && !isNaN(nextMax)) {
        item.targetLossMin = Math.min(nextMin, nextMax);
        item.targetLossMax = Math.max(nextMin, nextMax);
        item.idealLoss = +((item.targetLossMin + item.targetLossMax) / 2).toFixed(2);
      }
      item.notes = nextNotes;
      recalculateCutFromHistory(item);

      closeEditCutModal();
      refreshPayloadPreview(`Updated cut "${item.name}"`);
      renderAll();

      if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
        await pushToSheetBridge();
      }
    });

    const fermModal = document.getElementById('ferment-date-modal');
    document.getElementById('btn-close-ferment-date-modal').addEventListener('click', closeFermentDateModal);
    document.getElementById('btn-cancel-ferment-date-modal').addEventListener('click', closeFermentDateModal);
    fermModal.addEventListener('click', (e) => {
      if (e.target === fermModal) closeFermentDateModal();
    });

    document.getElementById('ferment-date-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = document.getElementById('modal-ferment-start-input');
      const cutId = input.dataset.cutId;
      const rawVal = input.value;
      const item = state.items.find((i) => i.id === cutId);
      if (item && rawVal) {
        const fullIso = rawVal.length === 16 ? `${rawVal}:00` : rawVal;
        item.fermentationStartedAt = fullIso;
        item.lastFermentationStartedAt = fullIso;
        item.startDate = rawVal.slice(0, 10);
        refreshPayloadPreview(`Updated fermentation start time for "${item.name}"`);
        renderAll();
        closeFermentDateModal();
        if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
          await pushToSheetBridge();
        }
        return;
      }
      closeFermentDateModal();
    });

    document.getElementById('btn-delete-selected-cut').addEventListener('click', () => {
      const cutId = document.getElementById('btn-delete-selected-cut').dataset.cutId || state.selectedId;
      if (cutId) requestDeleteCutModal(cutId);
    });

    const delModal = document.getElementById('delete-cut-modal');
    document.getElementById('btn-close-delete-cut-modal').addEventListener('click', closeDeleteCutModal);
    document.getElementById('btn-cancel-delete-cut-modal').addEventListener('click', closeDeleteCutModal);
    delModal.addEventListener('click', (e) => {
      if (e.target === delModal) closeDeleteCutModal();
    });

    document.getElementById('btn-confirm-delete-cut').addEventListener('click', async () => {
      const action = pendingDeleteAction;
      const fallbackCutId = state.selectedId;
      closeDeleteCutModal();
      if (typeof action === 'function') {
        await action();
      } else if (fallbackCutId) {
        const idx = state.items.findIndex((i) => i.id === fallbackCutId);
        if (idx !== -1) {
          const removedCut = state.items[idx];
          state.items.splice(idx, 1);
          const nextActive = state.items.find((i) => i.status === 'active');
          state.selectedId = nextActive ? nextActive.id : '';
          await commitStateChange(`Deleted cut "${removedCut.name}"`);
        }
      }
    });

    document.getElementById('weight-item-select').addEventListener('change', (e) => {
      state.selectedId = e.target.value;
      renderInspector();
      renderChamberRacks();
    });

    document.getElementById('new-weight-input').addEventListener('input', () => {
      const activeItems = state.items.filter((i) => i.status === 'active' && !isFridgeItem(i));
      const selected = activeItems.find((i) => i.id === state.selectedId) || activeItems[0];
      updateLossPreview(selected);
    });

    document.getElementById('log-date-input').value = todayIsoDate();

    document.getElementById('weight-logger-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const activeItems = state.items.filter((i) => i.status === 'active' && !isFridgeItem(i));
      const selected = activeItems.find((i) => i.id === state.selectedId) || activeItems[0];
      if (!selected) return;

      const newWeight = parseFloat(document.getElementById('new-weight-input').value);
      const logDate = document.getElementById('log-date-input').value || todayIsoDate();
      const note = document.getElementById('log-note-input').value.trim();

      if (isNaN(newWeight) || newWeight <= 0) {
        showToast('Please enter a valid weight in grams.');
        return;
      }

      selected.currentWeight = newWeight;
      selected.lastLogged = logDate;
      if (!Array.isArray(selected.history)) selected.history = [];
      selected.history.push({
        id: 'w-' + Date.now(),
        date: logDate,
        weightGrams: newWeight,
        note: note || 'Logged weight update',
      });

      document.getElementById('log-note-input').value = '';
      mobileLoggerPopupOpen = false;
      refreshPayloadPreview(`Logged [${newWeight}g] for "${selected.name}" on ${logDate}`);
      renderAll();

      if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
        await pushToSheetBridge();
      }
    });

    document.getElementById('btn-mark-completed').addEventListener('click', async () => {
      const activeItems = state.items.filter((i) => i.status === 'active');
      const selected = activeItems.find((i) => i.id === state.selectedId) || activeItems[0];
      if (!selected) return;

      if (isFridgeItem(selected)) {
        await completeFridgeCutWithoutHanging(selected.id);
        return;
      }

      openPullActionModal(selected, 'finish_complete');
    });

    document.getElementById('toggle-completed-btn').addEventListener('click', () => {
      state.completedExpanded = !state.completedExpanded;
      renderCompletedList();
    });

    const editLogModal = document.getElementById('edit-log-modal');
    document.getElementById('btn-close-edit-log-modal').addEventListener('click', closeEditLogModal);
    document.getElementById('btn-cancel-edit-log-modal').addEventListener('click', closeEditLogModal);
    editLogModal.addEventListener('click', (e) => {
      if (e.target === editLogModal) closeEditLogModal();
    });

    document.getElementById('edit-log-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!editingLogContext) return;
      const { itemId, index } = editingLogContext;
      const item = state.items.find((i) => i.id === itemId);
      if (!item || !Array.isArray(item.history) || !item.history[index]) {
        closeEditLogModal();
        return;
      }

      const updatedWeight = parseFloat(document.getElementById('edit-log-weight').value);
      const updatedDate = document.getElementById('edit-log-date').value || item.startDate || todayIsoDate();
      const updatedNote = document.getElementById('edit-log-note').value.trim();

      if (isNaN(updatedWeight) || updatedWeight <= 0) {
        showToast('Please enter a valid weight in grams.');
        return;
      }

      item.history[index] = {
        ...item.history[index],
        weightGrams: updatedWeight,
        date: updatedDate,
        note: updatedNote,
      };

      recalculateCutFromHistory(item);
      closeEditLogModal();
      refreshPayloadPreview(`Updated log entry to [${updatedWeight}g] for "${item.name}"`);
      renderAll();

      if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
        await pushToSheetBridge();
      }
    });

    const addModal = document.getElementById('add-batch-modal');
    const zoneSelect = document.getElementById('batch-zone');
    const presetSelect = document.getElementById('batch-preset-select');

    document.getElementById('btn-open-add-modal').addEventListener('click', () => {
      const defaultZone = isMobileTabViewport() && MOBILE_CHAMBER_ORDER.includes(activeMobileTab)
        ? activeMobileTab
        : 'fridge';
      zoneSelect.value = defaultZone;
      document.getElementById('batch-cure-method').value = 'eq_vacuum';
      document.getElementById('batch-fridge-start-date').value = todayIsoDate();
      document.getElementById('batch-fridge-ready-date').value = formatOffsetIsoDate(7);
      document.getElementById('batch-start-date').value = todayIsoDate();
      document.getElementById('batch-target-min').value = 30;
      document.getElementById('batch-target-max').value = 35;
      document.getElementById('batch-start-weight').value = '';
      document.getElementById('calc-meat-g').value = '';
      document.getElementById('calc-water-g').value = '';
      document.getElementById('calc-salt-pct').value = '2.5';
      document.getElementById('calc-cure-pct').value = '0.25';
      document.getElementById('calc-sugar-pct').value = '0.5';
      if (presetSelect) presetSelect.value = '';
      document.getElementById('batch-name').value = '';
      toggleAddModalStageFields();
      updateModalTargetPreview();
      updateSaltCalculatorPreview();
      addModal.classList.remove('hidden');
      addModal.classList.add('flex');
      document.getElementById('batch-name').focus();
    });

    const closeAddModal = () => {
      addModal.classList.add('hidden');
      addModal.classList.remove('flex');
    };

    document.getElementById('btn-close-add-modal').addEventListener('click', closeAddModal);
    document.getElementById('btn-cancel-add-modal').addEventListener('click', closeAddModal);
    addModal.addEventListener('click', (e) => {
      if (e.target === addModal) closeAddModal();
    });

    zoneSelect.addEventListener('change', () => {
      toggleAddModalStageFields();
      if (zoneSelect.value === 'fermentation') {
        document.getElementById('batch-target-min').value = 30;
        document.getElementById('batch-target-max').value = 35;
      }
      updateModalTargetPreview();
    });

    if (presetSelect) {
      presetSelect.addEventListener('change', () => {
        const chosenName = presetSelect.value;
        const chosenOpt = presetSelect.options[presetSelect.selectedIndex];
        const mappedShape = chosenOpt ? chosenOpt.getAttribute('data-shape') : '';
        if (chosenName) {
          document.getElementById('batch-name').value = chosenName;
          if (mappedShape) {
            document.getElementById('batch-type').value = mappedShape;
          }
        }
      });
    }

    document.getElementById('btn-ready-plus-7d').addEventListener('click', () => {
      const startVal = document.getElementById('batch-fridge-start-date').value || todayIsoDate();
      const baseDate = parseIsoDateOnly(startVal) || new Date();
      baseDate.setDate(baseDate.getDate() + 7);
      document.getElementById('batch-fridge-ready-date').value =
        `${baseDate.getFullYear()}-${pad2(baseDate.getMonth() + 1)}-${pad2(baseDate.getDate())}`;
    });

    ['calc-meat-g', 'calc-water-g', 'calc-salt-pct', 'calc-cure-pct', 'calc-sugar-pct'].forEach((id) => {
      document.getElementById(id)?.addEventListener('input', () => {
        updateSaltCalculatorPreview();
        const meatVal = parseFloat(document.getElementById('calc-meat-g').value);
        const startWEl = document.getElementById('batch-start-weight');
        if (startWEl && !isNaN(meatVal) && meatVal > 0 && !startWEl.value) {
          startWEl.value = String(meatVal);
          updateModalTargetPreview();
        }
      });
    });

    document.getElementById('btn-append-calc-notes').addEventListener('click', () => {
      const summary = computeSaltCalculatorSummary();
      if (summary.totalMass <= 0) {
        showToast('Enter meat weight (g) first.');
        return;
      }
      const notesEl = document.getElementById('batch-notes');
      notesEl.value = notesEl.value.trim() ? `${notesEl.value.trim()} | ${summary.text}` : summary.text;
      showToast('Copied equilibrium salt/cure calculation to Notes.');
    });

    ['batch-start-weight', 'batch-target-min', 'batch-target-max'].forEach((id) => {
      document.getElementById(id).addEventListener('input', updateModalTargetPreview);
    });

    document.getElementById('add-batch-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const name = (document.getElementById('batch-name')?.value || '').trim();
        const zone = document.getElementById('batch-zone')?.value || 'fridge';
        const shape = normalizeCutSilhouette(document.getElementById('batch-type')?.value, name);
        const notes = (document.getElementById('batch-notes')?.value || '').trim();

        if (!name) {
          showToast('Please enter a cut name.');
          return;
        }

        if (zone === 'fridge') {
          const cureMethod = document.getElementById('batch-cure-method')?.value || 'eq_vacuum';
          const startDate = document.getElementById('batch-fridge-start-date')?.value || todayIsoDate();
          const readyDate = document.getElementById('batch-fridge-ready-date')?.value || formatOffsetIsoDate(7);
          const calcMeat = parseFloat(document.getElementById('calc-meat-g')?.value);
          const calcWater = parseFloat(document.getElementById('calc-water-g')?.value);
          const typedStartW = parseFloat(document.getElementById('batch-start-weight')?.value);
          const greenW = (!isNaN(calcMeat) && calcMeat > 0)
            ? calcMeat
            : ((!isNaN(typedStartW) && typedStartW > 0) ? typedStartW : 0);
          const brineW = (!isNaN(calcWater) && calcWater > 0) ? calcWater : 0;

          const newFridgeItem = {
            id: 'cut-' + Date.now(),
            name,
            stage: 'fridge',
            zone: 'fridge',
            cureMethod,
            readyDate,
            greenWeightGrams: greenW,
            brineWaterGrams: brineW,
            location: 'EQ Fridge (2–4°C)',
            cutType: shape,
            type: shape === 'tenderloin' ? 'tenderloin' : shape === 'salami' ? 'salami' : 'whole-muscle',
            startDate,
            fermentationStartedAt: '',
            lastFermentationStartedAt: '',
            startWeight: 0,
            currentWeight: greenW,
            lastLogged: startDate,
            targetLossMin: 30,
            targetLossMax: 35,
            idealLoss: 32.5,
            status: 'active',
            sheetStatus: 'Fridge Curing',
            notes: notes || `${formatCureMethodName(cureMethod)} in EQ fridge`,
            history: [],
          };

          state.items.push(newFridgeItem);
          state.selectedId = newFridgeItem.id;
          closeAddModal();
          document.getElementById('add-batch-form').reset();
          toggleAddModalStageFields();
          refreshPayloadPreview(`Added "${name}" to EQ Fridge [${formatCureMethodName(cureMethod)}]`);
          renderAll();

          if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
            await pushToSheetBridge();
          }
          return;
        }

        const startDate = document.getElementById('batch-start-date')?.value || todayIsoDate();
        const startWeight = parseFloat(document.getElementById('batch-start-weight')?.value);
        const tMin = parseFloat(document.getElementById('batch-target-min')?.value);
        const tMax = parseFloat(document.getElementById('batch-target-max')?.value);

        if (isNaN(startWeight) || startWeight <= 0) {
          showToast('Please enter a valid initial weight in grams.');
          return;
        }

        const isFerment = zone === 'fermentation';
        const fermStartIso = isFerment ? nowIsoTimestamp() : '';
        const minLoss = Math.min(tMin || 30, tMax || 35);
        const maxLoss = Math.max(tMin || 30, tMax || 35);

        const newItem = {
          id: 'cut-' + Date.now(),
          name,
          stage: 'chamber',
          zone,
          cureMethod: '',
          readyDate: '',
          greenWeightGrams: 0,
          brineWaterGrams: 0,
          location: isFerment
            ? `Fermentation Chamber (${state.fermentTempRange || '20–24°C'}, ${state.fermentHumidityRange || '85–90% RH'})`
            : `Curing Chamber (${state.curingTempRange || '10–15°C'}, ${state.curingHumidityRange || '70–80% RH'})`,
          cutType: shape,
          type: shape === 'tenderloin' ? 'tenderloin' : shape === 'salami' ? 'salami' : 'whole-muscle',
          startDate,
          fermentationStartedAt: fermStartIso,
          lastFermentationStartedAt: fermStartIso,
          startWeight,
          currentWeight: startWeight,
          lastLogged: startDate,
          targetLossMin: minLoss,
          targetLossMax: maxLoss,
          idealLoss: +((minLoss + maxLoss) / 2).toFixed(2),
          status: 'active',
          sheetStatus: isFerment ? 'Fermenting' : 'Curing',
          notes: notes || (isFerment ? 'Started in fermentation chamber (48–72h)' : 'Added to curing chamber'),
          history: [
            {
              id: 'w-' + Date.now(),
              date: startDate,
              weightGrams: startWeight,
              note: 'Initial weight logged',
            },
          ],
        };

        state.items.push(newItem);
        state.selectedId = newItem.id;

        closeAddModal();
        document.getElementById('add-batch-form').reset();
        toggleAddModalStageFields();
        refreshPayloadPreview(`Added "${name}" [${startWeight}g] to ${isFerment ? 'Fermentation' : 'Curing'} Chamber`);
        renderAll();

        if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
          await pushToSheetBridge();
        }
      } catch (err) {
        console.error('Add cut submit failed:', err);
        showToast(`Add Cut error: ${err.message}`);
      }
    });

    document.getElementById('btn-reset-defaults').addEventListener('click', () => {
      pullFromSheetBridge(false, true);
    });

    document.getElementById('toast-close').addEventListener('click', () => {
      document.getElementById('toast-banner').classList.add('hidden');
    });

    bindPointerDragListeners();
  }

  document.addEventListener('DOMContentLoaded', () => {
    bindEvents();
    renderAll();
    setupBridgePolling();
    if (bridgeCfg.bridgeUrl) {
      pullFromSheetBridge(true, false);
    }
  });
})();er';
      await commitStateChange(`Moved "${item.name}" to ${label}`);
      return;
    }

    if ((fromZone === 'curing' || fromZone === 'fermentation') && targetZone === 'fridge') {
      openPullActionModal(item, 'eq_mid_cure');
    }
  }

  const TRASH_ICON_SVG = `
    <svg class="w-4 h-4 text-rose-400 pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M19 6l-1 14H6L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
    </svg>
  `;

  function ensureChamberBottomTrashZones() {
    const targets = [
      { containerId: 'fridge-shelf-container', zoneName: 'fridge' },
      { containerId: 'curing-rack-container', zoneName: 'curing' },
      { containerId: 'ferment-rack-container', zoneName: 'fermentation' },
    ];

    targets.forEach(({ containerId, zoneName }) => {
      const container = document.getElementById(containerId);
      if (!container || !container.parentNode) return;

      const dropId = `chamber-trash-zone-${zoneName}`;
      let dropEl = document.getElementById(dropId);
      if (!dropEl) {
        dropEl = document.createElement('div');
        dropEl.id = dropId;
        dropEl.setAttribute('data-chamber-trash-zone', zoneName);
        dropEl.setAttribute('aria-label', 'Delete cut');
        dropEl.className =
          'mt-2.5 h-9 w-full rounded-xl border border-rose-500/35 bg-rose-950/20 hover:bg-rose-950/35 flex items-center justify-center transition select-none';
        dropEl.innerHTML = TRASH_ICON_SVG;
        container.insertAdjacentElement('afterend', dropEl);
      }
    });
  }

  function getTrashDropElements() {
    ensureChamberBottomTrashZones();
    return Array.from(document.querySelectorAll('[data-chamber-trash-zone], #trash-drop-zone, #btn-delete-selected-cut'));
  }

  const ZONE_CONTAINERS = [
    { id: 'fridge-shelf-container', zone: 'fridge' },
    { id: 'curing-rack-container', zone: 'curing' },
    { id: 'ferment-rack-container', zone: 'fermentation' },
  ];

  let pointerDragState = null;
  let suppressCardClickUntil = 0;
  let pointerAutoScrollRafId = null;

  function stopPointerAutoScroll() {
    if (pointerAutoScrollRafId !== null) {
      cancelAnimationFrame(pointerAutoScrollRafId);
      pointerAutoScrollRafId = null;
    }
  }

  function findDropPlacementAtPoint(clientX, clientY, draggedId) {
    const padTrash = 16;
    for (const trashEl of getTrashDropElements()) {
      const r = trashEl.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (
        clientX >= r.left - padTrash &&
        clientX <= r.right + padTrash &&
        clientY >= r.top - padTrash &&
        clientY <= r.bottom + padTrash
      ) {
        return {
          zone: 'trash',
          overTrash: true,
          trashEl,
          zoneEl: null,
          targetCard: null,
          targetCardId: '',
          insertAfter: true,
        };
      }
    }

    let matchedZone = null;
    for (const z of ZONE_CONTAINERS) {
      const el = document.getElementById(z.id);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      const padY = 18;
      if (clientX >= r.left && clientX <= r.right && clientY >= r.top - padY && clientY <= r.bottom + padY) {
        matchedZone = { ...z, el, rect: r };
        break;
      }
    }

    if (!matchedZone) {
      return {
        zone: '',
        overTrash: false,
        trashEl: null,
        zoneEl: null,
        targetCard: null,
        targetCardId: '',
        insertAfter: true,
      };
    }

    const candidateCards = Array.from(
      matchedZone.el.querySelectorAll('.fridge-cut-card[data-fridge-item-id], .rack-item-card[data-item-id]')
    ).filter((c) => (c.getAttribute('data-fridge-item-id') || c.getAttribute('data-item-id')) !== draggedId);

    let bestCard = null;
    let bestCardId = '';
    let bestInsertAfter = true;
    let bestScore = Infinity;

    candidateCards.forEach((c) => {
      const r = c.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const dx = clientX - cx;
      const dy = clientY - cy;
      const score = Math.hypot(dx, dy * 1.45);
      if (score < bestScore) {
        bestScore = score;
        bestCard = c;
        bestCardId = c.getAttribute('data-fridge-item-id') || c.getAttribute('data-item-id') || '';
        bestInsertAfter = clientX >= cx;
      }
    });

    return {
      zone: matchedZone.zone,
      overTrash: false,
      trashEl: null,
      zoneEl: matchedZone.el,
      targetCard: bestCard,
      targetCardId: bestCardId,
      insertAfter: bestInsertAfter,
    };
  }

  function updatePointerDropHighlights(placement) {
    document.querySelectorAll('.drag-over-zone, .drag-over-before, .drag-over-after, .drag-over-trash').forEach((el) => {
      el.classList.remove('drag-over-zone', 'drag-over-before', 'drag-over-after', 'drag-over-trash');
    });

    if (placement && placement.overTrash && placement.trashEl) {
      placement.trashEl.classList.add('drag-over-trash');
      return;
    }

    if (placement && placement.zoneEl) {
      placement.zoneEl.classList.add('drag-over-zone');
    }
    if (placement && placement.targetCard) {
      placement.targetCard.classList.add(placement.insertAfter ? 'drag-over-after' : 'drag-over-before');
    }
  }

  function stepPointerAutoScroll() {
    if (!pointerDragState || !pointerDragState.active) {
      stopPointerAutoScroll();
      return;
    }

    const edgeThreshold = 84;
    const maxStep = 18;
    const vh = window.innerHeight || document.documentElement.clientHeight || 800;
    const y = pointerDragState.lastClientY;
    let deltaY = 0;

    if (y < edgeThreshold) {
      const ratio = (edgeThreshold - y) / edgeThreshold;
      deltaY = -Math.max(3, Math.round(ratio * maxStep));
    } else if (y > vh - edgeThreshold) {
      const ratio = (y - (vh - edgeThreshold)) / edgeThreshold;
      deltaY = Math.max(3, Math.round(ratio * maxStep));
    }

    if (deltaY !== 0) {
      const prevScrollY = window.scrollY;
      window.scrollBy({ top: deltaY, left: 0, behavior: 'auto' });
      const actualDelta = window.scrollY - prevScrollY;
      if (actualDelta !== 0) {
        const placement = findDropPlacementAtPoint(
          pointerDragState.lastClientX,
          pointerDragState.lastClientY,
          pointerDragState.cutId
        );
        pointerDragState.placement = placement;
        updatePointerDropHighlights(placement);
      }
    }

    pointerAutoScrollRafId = requestAnimationFrame(stepPointerAutoScroll);
  }

  function finishPointerDrag(commitDrop) {
    stopPointerAutoScroll();
    const current = pointerDragState;
    pointerDragState = null;

    if (!current) return;

    if (current.cardEl) {
      current.cardEl.classList.remove('dragging-cut-card');
    }
    clearDragIndicators();

    if (current.active) {
      suppressCardClickUntil = Date.now() + 300;
      if (commitDrop && current.placement) {
        if (current.placement.overTrash) {
          requestDeleteCutModal(current.cutId);
        } else if (current.placement.zone) {
          handleCardDrop(
            current.cutId,
            current.placement.zone,
            current.placement.targetCardId,
            current.placement.insertAfter
          );
        }
      }
    }
  }

  function enhanceCardsWithDragAndDrop() {
    const cardSelector = '.fridge-cut-card[data-fridge-item-id], .rack-item-card[data-item-id]';
    document.querySelectorAll(cardSelector).forEach((card) => {
      const cutId = card.getAttribute('data-fridge-item-id') || card.getAttribute('data-item-id');
      if (!cutId) return;

      card.setAttribute('draggable', 'false');
      card.style.touchAction = 'pan-y';

      card.addEventListener(
        'click',
        (e) => {
          if (Date.now() < suppressCardClickUntil) {
            e.preventDefault();
            e.stopPropagation();
          }
        },
        true
      );

      card.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        if (e.target.closest('button')) return;
        const item = state.items.find((i) => i.id === cutId);
        if (!item) return;

        pointerDragState = {
          pointerId: e.pointerId,
          cutId: item.id,
          cardEl: card,
          startX: e.clientX,
          startY: e.clientY,
          lastClientX: e.clientX,
          lastClientY: e.clientY,
          active: false,
          placement: null,
        };
      });
    });
  }

  function bindPointerDragListeners() {
    document.addEventListener('pointermove', (e) => {
      if (!pointerDragState || e.pointerId !== pointerDragState.pointerId) return;

      pointerDragState.lastClientX = e.clientX;
      pointerDragState.lastClientY = e.clientY;

      const movedDist = Math.hypot(e.clientX - pointerDragState.startX, e.clientY - pointerDragState.startY);
      if (!pointerDragState.active && movedDist >= 6) {
        pointerDragState.active = true;
        suppressCardClickUntil = Date.now() + 600;
        if (pointerDragState.cardEl) {
          pointerDragState.cardEl.classList.add('dragging-cut-card');
        }
        if (pointerAutoScrollRafId === null) {
          pointerAutoScrollRafId = requestAnimationFrame(stepPointerAutoScroll);
        }
      }

      if (!pointerDragState.active) return;

      if (e.cancelable) e.preventDefault();
      const placement = findDropPlacementAtPoint(e.clientX, e.clientY, pointerDragState.cutId);
      pointerDragState.placement = placement;
      updatePointerDropHighlights(placement);
    });

    document.addEventListener('pointerup', (e) => {
      if (!pointerDragState || e.pointerId !== pointerDragState.pointerId) return;
      finishPointerDrag(true);
    });

    document.addEventListener('pointercancel', (e) => {
      if (!pointerDragState || e.pointerId !== pointerDragState.pointerId) return;
      finishPointerDrag(false);
    });
  }

  function computeVisualDimensions(item) {
    const silhouette = normalizeCutSilhouette(item.cutType || item.type, item.name);
    const weightRef = Math.max(150, Number(item.startWeight || item.currentWeight || item.greenWeightGrams || 500));
    const weightNorm = Math.min(1, Math.max(0, (weightRef - 250) / 2250));
    const scale = 0.82 + weightNorm * 0.42;

    let widthPx = Math.round(44 * scale);
    let heightPx = Math.round(74 * scale);
    let cssClass = 'cut-coppa';

    if (silhouette === 'tenderloin') {
      cssClass = 'cut-tenderloin';
      widthPx = Math.round(18 * scale);
      heightPx = Math.round(84 * scale);
    } else if (silhouette === 'pork_leg') {
      cssClass = 'cut-pork-leg';
      widthPx = Math.round(58 * scale);
      heightPx = Math.round(86 * scale);
    } else if (silhouette === 'salami') {
      cssClass = 'cut-salami';
      widthPx = Math.round(24 * scale);
      heightPx = Math.round(78 * scale);
    } else if (silhouette === 'fish') {
      cssClass = 'cut-fish';
      widthPx = Math.round(52 * scale);
      heightPx = Math.round(64 * scale);
    }

    const hookLinePx = Math.max(8, Math.round(18 - (scale - 0.82) * 14));

    return {
      silhouette,
      cssClass,
      widthPx,
      heightPx,
      hookLinePx,
    };
  }

  function computeFridgeScheduleInfo(item) {
    const readyObj = parseIsoDateOnly(item.readyDate);
    const todayObj = parseIsoDateOnly(todayIsoDate());

    if (!readyObj || !todayObj) {
      return {
        daysRemaining: null,
        countdownLabel: 'EQ Active',
        tone: 'sky',
      };
    }

    const daysRemaining = Math.round((readyObj - todayObj) / 86400000);
    if (daysRemaining > 0) {
      return {
        daysRemaining,
        countdownLabel: `${daysRemaining}d left`,
        tone: 'sky',
      };
    }
    if (daysRemaining === 0) {
      return {
        daysRemaining: 0,
        countdownLabel: 'Ready today',
        tone: 'emerald',
      };
    }
    return {
      daysRemaining,
      countdownLabel: `+${Math.abs(daysRemaining)}d past`,
      tone: 'amber',
    };
  }

  function computeFermentationInfo(item) {
    if (item.zone !== 'fermentation') return null;
    const startObj = parseDateFlexible(item.fermentationStartedAt || item.lastFermentationStartedAt || item.startDate);
    if (!startObj) {
      return {
        elapsedHours: 0,
        window48hText: '—',
        window72hText: '—',
        badgeText: '0.0h / 48–72h',
        statusLabel: 'Awaiting start timestamp',
        tone: 'amber',
      };
    }

    const nowMs = Date.now();
    const elapsedHours = Math.max(0, (nowMs - startObj.getTime()) / 3600000);
    const date48 = new Date(startObj.getTime() + 48 * 3600000);
    const date72 = new Date(startObj.getTime() + 72 * 3600000);

    let badgeText = `${elapsedHours.toFixed(1)}h / 48–72h`;
    let statusLabel = `${Math.max(0, 48 - elapsedHours).toFixed(1)}h until 48h window`;
    let tone = 'sky';

    if (elapsedHours >= 48 && elapsedHours <= 72) {
      statusLabel = `In 48–72h window (${(72 - elapsedHours).toFixed(1)}h left before 72h)`;
      tone = 'emerald';
    } else if (elapsedHours > 72) {
      statusLabel = `Past 72h by ${(elapsedHours - 72).toFixed(1)}h — transfer to curing`;
      tone = 'rose';
    }

    return {
      elapsedHours,
      startedText: formatShortDateTime(startObj),
      window48hText: formatShortDateTime(date48),
      window72hText: formatShortDateTime(date72),
      badgeText,
      statusLabel,
      tone,
    };
  }

  function resolveActualWeight(cut) {
    if (Array.isArray(cut.history) && cut.history.length > 0) {
      const lastEntry = cut.history[cut.history.length - 1];
      const w = Number(lastEntry.weightGrams);
      if (!isNaN(w) && w > 0) return w;
    }
    if (typeof cut.currentWeight === 'number' && !isNaN(cut.currentWeight) && cut.currentWeight > 0) {
      return Number(cut.currentWeight);
    }
    return Number(cut.startingWeightGrams) || 0;
  }

  function resolveLastDate(cut) {
    if (Array.isArray(cut.history) && cut.history.length > 0) {
      const lastEntry = cut.history[cut.history.length - 1];
      if (lastEntry.date) return String(lastEntry.date).slice(0, 10);
    }
    return cut.startDate || '';
  }

  function recalculateCutFromHistory(item) {
    const hist = Array.isArray(item.history) ? item.history : [];
    if (hist.length > 0) {
      const lastEntry = hist[hist.length - 1];
      const w = Number(lastEntry.weightGrams);
      item.currentWeight = (!isNaN(w) && w > 0) ? w : (Number(item.startWeight) || 0);
      item.lastLogged = lastEntry.date ? String(lastEntry.date).slice(0, 10) : (item.startDate || '');
    } else {
      item.currentWeight = Number(item.startWeight) || 0;
      item.lastLogged = item.startDate || '';
    }
  }

  function moveCutToFridgeWithLatestWeight(item, { mode = 'eq_mid_cure', days = 7, readyDate = '', notes = '' } = {}) {
    if (!item) return;
    const latestWeight = getLatestCutWeight(item);
    const startStr = todayIsoDate();
    const computedReady = readyDate || formatOffsetIsoDate(Math.max(1, Number(days) || 7));

    if (item.zone === 'fermentation' && item.fermentationStartedAt) {
      item.lastFermentationStartedAt = item.fermentationStartedAt;
    }

    item.status = 'active';
    item.stage = 'fridge';
    item.zone = 'fridge';
    item.fermentationStartedAt = '';
    item.location = 'EQ Fridge (2–4°C)';
    item.sheetStatus = normalizeFridgeStatus(mode === 'eq_post_cure' ? 'Post-Cure EQ' : 'Mid-Cure EQ');
    item.startDate = startStr;
    item.lastLogged = startStr;
    item.readyDate = computedReady;

    if (latestWeight > 0) {
      item.currentWeight = latestWeight;
      item.greenWeightGrams = latestWeight;
    }

    if (notes) {
      item.notes = notes;
    }
  }

  function createEmptyState() {
    return {
      curingTempRange: '10–15°C',
      curingHumidityRange: '70–80% RH',
      fermentTempRange: '20–24°C',
      fermentHumidityRange: '85–90% RH',
      syncedAt: '',
      selectedId: '',
      completedExpanded: true,
      fridgeSummaryExpanded: false,
      curingSummaryExpanded: false,
      fermentSummaryExpanded: false,
      items: [],
    };
  }

  function buildStateFromSheetPayload(payload) {
    const env = (payload && payload.environment) || {};
    const cuts = Array.isArray(payload && payload.cuts) ? payload.cuts : [];
    const completed = Array.isArray(payload && payload.completedCuts) ? payload.completedCuts : [];

    const mapCutToItem = (c, isComp) => {
      const isFridge = isFridgeItem(c);
      const startW = Number(c.startingWeightGrams) || 0;
      const currW = resolveActualWeight(c);
      const minLoss = Number(c.targetMinLossPct ?? 30);
      const maxLoss = Number(c.targetMaxLossPct ?? 35);
      const silhouette = normalizeCutSilhouette(c.cutType || c.type, c.name);
      const zone = isFridge ? 'fridge' : (c.zone || 'curing');
      const stage = isFridge ? 'fridge' : 'chamber';
      const fermStart = c.fermentationStartedAt || (zone === 'fermentation' && c.startDate ? `${String(c.startDate).slice(0, 10)}T08:00:00` : '');
      const lastFermStart = c.lastFermentationStartedAt || fermStart || '';
      const rawGreenW = Number(c.greenWeightGrams) || 0;
      const effectiveGreenW = isFridge && currW > 0 ? currW : rawGreenW;

      return {
        id: c.id,
        name: c.name,
        stage,
        zone,
        cureMethod: c.cureMethod || 'eq_vacuum',
        readyDate: c.readyDate || '',
        greenWeightGrams: effectiveGreenW,
        brineWaterGrams: Number(c.brineWaterGrams) || 0,
        location: c.location || (isFridge
          ? 'EQ Fridge (2–4°C)'
          : zone === 'fermentation'
          ? 'Fermentation Chamber (20–24°C, 85–90% RH)'
          : 'Curing Chamber (10–15°C, 70–80% RH)'),
        cutType: silhouette,
        type: silhouette === 'tenderloin' ? 'tenderloin' : silhouette === 'salami' ? 'salami' : 'whole-muscle',
        startDate: c.startDate || '',
        chamberStartDate: c.chamberStartDate || (!isFridge ? (c.startDate || '') : ''),
        fermentationStartedAt: zone === 'fermentation' ? fermStart : '',
        lastFermentationStartedAt: lastFermStart,
        startWeight: startW,
        currentWeight: currW > 0 ? currW : effectiveGreenW,
        lastLogged: resolveLastDate(c),
        targetLossMin: minLoss,
        targetLossMax: maxLoss,
        idealLoss: +((minLoss + maxLoss) / 2).toFixed(2),
        status: isComp ? 'completed' : 'active',
        sheetStatus: isFridge ? normalizeFridgeStatus(c.status) : (c.status || (zone === 'fermentation' ? 'Fermenting' : 'Curing')),
        notes: c.notes || '',
        history: Array.isArray(c.history) ? JSON.parse(JSON.stringify(c.history)) : [],
      };
    };

    const items = [
      ...cuts.map((c) => mapCutToItem(c, false)),
      ...completed.map((c) => mapCutToItem(c, true)),
    ];

    return {
      curingTempRange: env.chamberTempRange || '10–15°C',
      curingHumidityRange: env.chamberHumidityRange || '70–80% RH',
      fermentTempRange: env.fermentationTempRange || '20–24°C',
      fermentHumidityRange: env.fermentationHumidityRange || '85–90% RH',
      syncedAt: (payload && payload.syncedAt) || formatLocalSyncStamp(),
      selectedId: items.find((i) => i.status === 'active' && !isFridgeItem(i))?.id || '',
      completedExpanded: true,
      fridgeSummaryExpanded: false,
      curingSummaryExpanded: false,
      fermentSummaryExpanded: false,
      items,
    };
  }

  let state = createEmptyState();
  let bridgeCfg = loadBridgeCfg();
  let pollTimer = null;
  let toastTimeout = null;
  let editingLogContext = null;
  let editingCutId = '';
  let editingFridgeCutId = '';
  let prepHangCutId = '';
  let pullingCutId = '';
  let pendingDeleteAction = null;

  function loadBridgeCfg() {
    try {
      const raw = localStorage.getItem(BRIDGE_CFG_KEY);
      if (raw) {
        return {
          bridgeUrl: '',
          remoteSheetUrl: '',
          bridgeConnected: false,
          pollSeconds: 0,
          autoPush: true,
          ...JSON.parse(raw),
        };
      }
    } catch (err) {
      console.error('Failed to read bridge config:', err);
    }
    return { bridgeUrl: '', remoteSheetUrl: '', bridgeConnected: false, pollSeconds: 0, autoPush: true };
  }

  function resolveSheetUrl() {
    const remote = String(bridgeCfg.remoteSheetUrl || '').trim();
    if (/^https?:\/\//i.test(remote)) return remote;
    return '';
  }

  function updateSheetLinkUi() {
    const badge = document.getElementById('sheet-sync-badge');
    if (!badge) return;
    const isLiveAndConnected = Boolean(bridgeCfg.bridgeUrl && bridgeCfg.bridgeConnected);
    const sheetUrl = resolveSheetUrl();

    if (isLiveAndConnected) {
      badge.textContent = sheetUrl ? 'SHEETS BRIDGE LIVE ↗' : 'SHEETS BRIDGE LIVE';
      if (sheetUrl) {
        badge.setAttribute('href', sheetUrl);
        badge.setAttribute('target', '_blank');
        badge.setAttribute('rel', 'noopener noreferrer');
        badge.setAttribute('role', 'button');
        badge.setAttribute('title', 'Open connected Google Sheet');
        badge.className = 'inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-600/25 hover:bg-emerald-500/35 active:bg-emerald-600/45 text-emerald-200 border border-emerald-400/50 font-semibold shadow-sm shadow-emerald-950/50 transition cursor-pointer underline-offset-2 hover:underline';
      } else {
        badge.removeAttribute('href');
        badge.removeAttribute('target');
        badge.removeAttribute('rel');
        badge.setAttribute('role', 'status');
        badge.removeAttribute('title');
        badge.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold transition';
      }
    } else {
      badge.textContent = 'SHEET BRIDGE READY';
      badge.removeAttribute('href');
      badge.removeAttribute('target');
      badge.removeAttribute('rel');
      badge.setAttribute('role', 'status');
      badge.removeAttribute('title');
      badge.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold transition';
    }
  }

  function saveBridgeCfg() {
    try {
      localStorage.setItem(BRIDGE_CFG_KEY, JSON.stringify(bridgeCfg));
    } catch (err) {
      console.error('Failed to write bridge config:', err);
    }
  }

  function serializeBridgePayload() {
    const activeItems = state.items.filter((i) => i.status !== 'completed');
    const doneItems = state.items.filter((i) => i.status === 'completed');

    const toSheetCut = (item, isComp) => {
      const isFridge = isFridgeItem(item);
      const hist = Array.isArray(item.history) ? [...item.history] : [];
      const silhouette = normalizeCutSilhouette(item.cutType || item.type, item.name);
      const latestW = getLatestCutWeight(item);
      return {
        id: item.id,
        name: item.name,
        cutType: silhouette,
        stage: isFridge ? 'fridge' : 'chamber',
        zone: isFridge ? 'fridge' : (item.zone || 'curing'),
        cureMethod: item.cureMethod || 'eq_vacuum',
        readyDate: item.readyDate || '',
        greenWeightGrams: isFridge ? (latestW || Number(item.greenWeightGrams) || 0) : (Number(item.greenWeightGrams) || 0),
        brineWaterGrams: Number(item.brineWaterGrams) || 0,
        location: item.location || (isFridge
          ? 'EQ Fridge (2–4°C)'
          : item.zone === 'fermentation'
          ? 'Fermentation Chamber (20–24°C, 85–90% RH)'
          : 'Curing Chamber (10–15°C, 70–80% RH)'),
        startDate: item.startDate || item.lastLogged || todayIsoDate(),
        chamberStartDate: item.chamberStartDate || (!isFridge ? (item.startDate || '') : ''),
        fermentationStartedAt: item.zone === 'fermentation' ? (item.fermentationStartedAt || '') : '',
        lastFermentationStartedAt: item.lastFermentationStartedAt || item.fermentationStartedAt || '',
        lastLogged: item.lastLogged || item.startDate || todayIsoDate(),
        status: isComp
          ? 'Completed'
          : (isFridge
            ? normalizeFridgeStatus(item.sheetStatus)
            : (item.sheetStatus || (item.zone === 'fermentation' ? 'Fermenting' : 'Curing'))),
        notes: item.notes || '',
        startingWeightGrams: Number(item.startWeight) || 0,
        currentWeight: latestW > 0 ? latestW : (Number(item.currentWeight) || 0),
        targetMinLossPct: Number(item.targetLossMin) || 30,
        targetMaxLossPct: Number(item.targetLossMax) || 35,
        history: hist,
        isCompleted: Boolean(isComp),
      };
    };

    return {
      sourceSkill: 'curing-chamber-dashboard',
      sheetTitle: 'Curing Chamber Tracker',
      syncedAt: state.syncedAt || formatLocalSyncStamp(),
      environment: {
        chamberTempRange: state.curingTempRange || '10–15°C',
        chamberHumidityRange: state.curingHumidityRange || '70–80% RH',
        fermentationTempRange: state.fermentTempRange || '20–24°C',
        fermentationHumidityRange: state.fermentHumidityRange || '85–90% RH',
        lastUpdated: state.syncedAt || formatLocalSyncStamp(),
      },
      cuts: activeItems.map((i) => toSheetCut(i, false)),
      completedCuts: doneItems.map((i) => toSheetCut(i, true)),
    };
  }

  function refreshPayloadPreview(msg) {
    const jsonArea = document.getElementById('payload-json-textarea');
    if (jsonArea) {
      jsonArea.value = JSON.stringify(serializeBridgePayload(), null, 2);
    }
    if (msg) showToast(msg);
  }

  function showToast(message) {
    const banner = document.getElementById('toast-banner');
    const msgEl = document.getElementById('toast-message');
    if (!banner || !msgEl) return;
    msgEl.textContent = message;
    banner.classList.remove('hidden');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      banner.classList.add('hidden');
    }, 4500);
  }

  function computeItemMetrics(item) {
    const start = Number(item.startWeight) || 1;
    const curr = getLatestCutWeight(item);
    const lostGrams = +(start - curr).toFixed(1);
    const lossPct = (lostGrams / start) * 100;
    const clampedLoss = Math.max(0, lossPct);

    const lossMin = Number(item.targetLossMin ?? 30);
    const lossMax = Number(item.targetLossMax ?? 35);
    const targetLossPct = +((lossMin + lossMax) / 2).toFixed(1);
    const targetWeight = +(start * (1 - targetLossPct / 100)).toFixed(1);

    const weightAtMaxLoss = +(start * (1 - lossMax / 100)).toFixed(1);
    const weightAtMinLoss = +(start * (1 - lossMin / 100)).toFixed(1);

    const remainingGrams = Math.max(0, +(curr - targetWeight).toFixed(1));
    const progressPct = Math.min(100, Math.max(0, (clampedLoss / Math.max(0.1, targetLossPct)) * 100));

    const sDate = parseIsoDateOnly(item.startDate);
    const lDate = parseIsoDateOnly(item.lastLogged || item.startDate);
    const elapsedDays = (sDate && lDate) ? Math.max(0, Math.round((lDate - sDate) / 86400000)) : 0;
    const ratePctPerDay = (elapsedDays >= 1 && lossPct > 0) ? (lossPct / elapsedDays) : 0;
    const remainingPct = Math.max(0, targetLossPct - lossPct);

    let estFinishText = 'Pending';
    let expectedFullDateText = 'Pending (>1d loss rate)';
    let estDaysLeft = null;

    if (remainingPct <= 0) {
      estFinishText = 'Ready';
      expectedFullDateText = lDate ? formatShortSlashedDate(lDate) : 'Target reached';
      estDaysLeft = 0;
    } else if (ratePctPerDay > 0 && lDate) {
      estDaysLeft = Math.max(1, Math.round(remainingPct / ratePctPerDay));
      const estDate = new Date(lDate.getFullYear(), lDate.getMonth(), lDate.getDate() + estDaysLeft);
      const shortDate = formatShortSlashedDate(estDate);
      expectedFullDateText = shortDate;
      estFinishText = `${shortDate} (~${estDaysLeft}d)`;
    }

    let statusColor = 'amber';
    let statusText = item.zone === 'fermentation' ? 'Fermenting' : 'Curing';
    if (clampedLoss >= lossMin && clampedLoss <= lossMax + 2) {
      statusColor = 'emerald';
      statusText = 'Target Window Ready';
    } else if (clampedLoss > lossMax + 2) {
      statusColor = 'rose';
      statusText = 'Over-Dried';
    } else if (item.zone !== 'fermentation' && clampedLoss > 0) {
      statusColor = 'sky';
      statusText = 'Curing';
    }

    return {
      lostGrams,
      lossPct,
      clampedLoss,
      lossMin,
      lossMax,
      targetLossPct,
      targetWeight,
      weightAtMaxLoss,
      weightAtMinLoss,
      remainingGrams,
      elapsedDays,
      ratePctPerDay,
      estDaysLeft,
      expectedFullDateText,
      estFinishText,
      progressPct,
      statusColor,
      statusText,
    };
  }

  function updateLossPreview(selectedItem) {
    const readout = document.getElementById('preview-loss-readout');
    const input = document.getElementById('new-weight-input');
    if (!readout || !input) return;

    const startW = selectedItem ? (Number(selectedItem.startWeight) || 0) : 0;
    const typedW = parseFloat(input.value);
    if (startW > 0 && !isNaN(typedW) && typedW > 0) {
      const lossG = +(startW - typedW).toFixed(1);
      const lossPct = +((lossG / startW) * 100).toFixed(1);
      readout.textContent = `${lossG.toFixed(1)}g (${lossPct.toFixed(1)}%)`;
    } else {
      readout.textContent = '0.0g (0.0%)';
    }
  }

  function updateModalTargetPreview() {
    const readout = document.getElementById('modal-midpoint-readout');
    const startW = parseFloat(document.getElementById('batch-start-weight')?.value);
    const minV = parseFloat(document.getElementById('batch-target-min')?.value);
    const maxV = parseFloat(document.getElementById('batch-target-max')?.value);
    if (!readout) return;

    if (!isNaN(minV) && !isNaN(maxV)) {
      const tgt = +((minV + maxV) / 2).toFixed(1);
      if (!isNaN(startW) && startW > 0) {
        const targetG = (startW * (1 - tgt / 100)).toFixed(1);
        const loG = (startW * (1 - Math.max(minV, maxV) / 100)).toFixed(1);
        const hiG = (startW * (1 - Math.min(minV, maxV) / 100)).toFixed(1);
        readout.textContent = `${tgt}% (${targetG}g) • Range ${loG}–${hiG}g`;
      } else {
        readout.textContent = `${tgt}% loss (range ${Math.min(minV, maxV)}–${Math.max(minV, maxV)}%)`;
      }
    }
  }

  function computeSaltCalculatorSummary() {
    const meatG = parseFloat(document.getElementById('calc-meat-g')?.value) || 0;
    const waterG = parseFloat(document.getElementById('calc-water-g')?.value) || 0;
    const saltPct = parseFloat(document.getElementById('calc-salt-pct')?.value) || 0;
    const curePct = parseFloat(document.getElementById('calc-cure-pct')?.value) || 0;
    const sugarPct = parseFloat(document.getElementById('calc-sugar-pct')?.value) || 0;
    const totalMass = meatG + waterG;

    if (meatG <= 0) {
      return { totalMass: 0, text: 'Enter meat (g) for equilibrium salt/cure grams' };
    }

    const saltG = +((totalMass * saltPct) / 100).toFixed(1);
    const cureG = +((totalMass * curePct) / 100).toFixed(2);
    const sugarG = +((totalMass * sugarPct) / 100).toFixed(1);
    const totalCureMixG = +(saltG + cureG + sugarG).toFixed(2);
    const baseLabel = waterG > 0 ? `${meatG}g meat + ${waterG}g water (${totalMass}g EQ base)` : `${meatG}g meat EQ`;
    return {
      totalMass,
      text: `${baseLabel}: Salt ${saltG.toFixed(1)}g (${saltPct}%) · Cure ${cureG.toFixed(2)}g (${curePct}%) · Sugar ${sugarG.toFixed(1)}g (${sugarPct}%) · Mix ${totalCureMixG.toFixed(2)}g`,
    };
  }

  function updateSaltCalculatorPreview() {
    const readout = document.getElementById('calc-salt-readout');
    if (!readout) return;
    readout.textContent = computeSaltCalculatorSummary().text;
  }

  function toggleAddModalStageFields() {
    const zone = document.getElementById('batch-zone')?.value || 'fridge';
    const fridgeBox = document.getElementById('modal-fridge-fields');
    const chamberBox = document.getElementById('modal-chamber-fields');
    const startWeightInput = document.getElementById('batch-start-weight');

    if (zone === 'fridge') {
      fridgeBox?.classList.remove('hidden');
      chamberBox?.classList.add('hidden');
      if (startWeightInput) {
        startWeightInput.required = false;
        startWeightInput.setCustomValidity('');
      }
    } else {
      fridgeBox?.classList.add('hidden');
      chamberBox?.classList.remove('hidden');
      if (startWeightInput) {
        startWeightInput.required = true;
        startWeightInput.setCustomValidity('');
      }
    }
  }

  function renderBridgeHeader() {
    const tsEl = document.getElementById('sheet-sync-timestamp');
    const statusEl = document.getElementById('bridge-status-text');
    const refBadge = document.getElementById('reference-date-badge');
    const jsonArea = document.getElementById('payload-json-textarea');

    if (tsEl) {
      tsEl.textContent = state.syncedAt ? `Synced: ${state.syncedAt}` : 'Synced: —';
    }
    if (refBadge) {
      refBadge.textContent = `Date: ${todayIsoDate()}`;
    }
    if (statusEl && !statusEl.dataset.customStatus) {
      statusEl.textContent = bridgeCfg.bridgeUrl
        ? `Endpoint configured (${bridgeCfg.pollSeconds || 0}s auto-pull)`
        : 'Set Apps Script URL in Bridge Config or click Add Cut';
    }
    updateSheetLinkUi();
    if (jsonArea) {
      jsonArea.value = JSON.stringify(serializeBridgePayload(), null, 2);
    }
  }

  function renderChamberRanges() {
    const curingTempEl = document.getElementById('curing-temp-range');
    const curingRhEl = document.getElementById('curing-rh-range');
    const fermentTempEl = document.getElementById('ferment-temp-range');
    const fermentRhEl = document.getElementById('ferment-rh-range');

    if (curingTempEl) curingTempEl.textContent = state.curingTempRange || '10–15°C';
    if (curingRhEl) curingRhEl.textContent = state.curingHumidityRange || '70–80% RH';
    if (fermentTempEl) fermentTempEl.textContent = state.fermentTempRange || '20–24°C';
    if (fermentRhEl) fermentRhEl.textContent = state.fermentHumidityRange || '85–90% RH';
  }

  function renderFridgeCutGraphic(item) {
    const dim = computeVisualDimensions(item);
    const w = Math.max(18, Math.min(48, Math.round(dim.widthPx * 0.72)));
    const h = Math.max(38, Math.min(64, Math.round(dim.heightPx * 0.72)));

    if (item.cureMethod === 'wet_brine') {
      return `
        <div class="brine-tank-frame mx-auto">
          <div class="${dim.cssClass} relative z-10 mt-3" style="width:${w}px;height:${Math.min(h, 52)}px;"></div>
          <div class="absolute inset-x-0 bottom-0 h-[62%] bg-sky-400/25 z-20 pointer-events-none"></div>
          <svg class="brine-wave-anim absolute inset-x-0 bottom-[56%] w-[108%] -left-[4%] h-4 z-20 pointer-events-none" viewBox="0 0 120 16" preserveAspectRatio="none">
            <path d="M0,8 C12,2 24,14 36,8 C48,2 60,14 72,8 C84,2 96,14 108,8 C114,5 117,6 120,8 L120,16 L0,16 Z" fill="rgba(56, 189, 248, 0.34)" />
            <path d="M0,8 C12,2 24,14 36,8 C48,2 60,14 72,8 C84,2 96,14 108,8 C114,5 117,6 120,8" fill="none" stroke="rgba(186, 230, 253, 0.9)" stroke-width="1.6" />
            <path d="M0,12 C15,7 27,15 42,11 C57,7 69,15 84,11 C99,7 111,14 120,11" fill="none" stroke="rgba(125, 211, 252, 0.55)" stroke-width="1.1" />
          </svg>
        </div>
      `;
    }

    if (item.cureMethod === 'dry_cure') {
      return `
        <div class="salt-container-frame mx-auto">
          <div class="${dim.cssClass} relative z-10 mt-1" style="width:${Math.max(24, w)}px;height:${Math.max(46, h)}px;"></div>
          <div class="salt-bed-fill"></div>
        </div>
      `;
    }

    return `
      <div class="vac-baggie-frame mx-auto">
        <div class="vac-baggie-seal"></div>
        <div class="relative w-full flex-1 flex items-center justify-center rounded-lg bg-sky-300/[0.04]">
          <div class="${dim.cssClass}" style="width:${w}px;height:${Math.min(h, 62)}px;"></div>
        </div>
      </div>
    `;
  }

  function ensureZoneSummaryElement(containerId, summaryId, fallbackBeforeId) {
    let el = document.getElementById(summaryId);
    if (el) return el;
    const rackContainer = document.getElementById(containerId);
    const beforeEl = fallbackBeforeId ? document.getElementById(fallbackBeforeId) : null;
    el = document.createElement('div');
    el.id = summaryId;
    el.className = 'mb-3 rounded-xl bg-slate-900/70 border border-slate-800/90 px-3 py-2 text-xs text-slate-300';
    if (beforeEl && beforeEl.parentNode) {
      beforeEl.parentNode.insertBefore(el, beforeEl);
    } else if (rackContainer && rackContainer.parentNode) {
      rackContainer.parentNode.insertBefore(el, rackContainer);
    }
    return el;
  }

  function renderFridgeZone(fridgeItems) {
    const banner = ensureZoneSummaryElement('fridge-shelf-container', 'fridge-summary-banner', 'fridge-shelf-container');
    const container = document.getElementById('fridge-shelf-container');
    if (!banner || !container) return;

    if (!fridgeItems.length) {
      banner.innerHTML = 'No cuts currently in the EQ Fridge &bull; Click <span class="text-amber-300">+ Add Cut</span> &rarr; <span class="text-sky-300">EQ Fridge (Equilibrium / Brine)</span> to start a batch.';
      container.innerHTML = `
        <div class="col-span-full my-auto text-center py-6 px-4">
          <p class="text-xs sm:text-sm font-medium text-slate-400">EQ fridge shelf is empty — add vacuum EQ cured, salt-cured, or wet-brined cuts here.</p>
        </div>
      `;
      return;
    }

    // Fixed sort by least days remaining / earliest target ready date (independent of manual card drag order)
    const enrichedFridge = fridgeItems.map((item) => {
      const sched = computeFridgeScheduleInfo(item);
      const readyObj = parseIsoDateOnly(item.readyDate);
      const sortKey = readyObj ? readyObj.getTime() : Number.POSITIVE_INFINITY;
      return { item, sched, sortKey };
    });

    enrichedFridge.sort((a, b) => {
      if (a.sortKey !== b.sortKey) return a.sortKey - b.sortKey;
      return a.item.name.localeCompare(b.item.name);
    });

    const previewLimit = 3;
    const hasMore = enrichedFridge.length > previewLimit;
    const expanded = Boolean(state.fridgeSummaryExpanded);
    const visibleEntries = (!hasMore || expanded) ? enrichedFridge : enrichedFridge.slice(0, previewLimit);

    const rowsHtml = visibleEntries
      .map(({ item, sched }) => {
        const latestW = getLatestCutWeight(item);
        const toneClass =
          sched.tone === 'emerald'
            ? 'text-emerald-300'
            : sched.tone === 'amber'
            ? 'text-amber-300'
            : 'text-sky-300';
        return `
          <div class="flex flex-wrap items-center justify-between gap-2 py-0.5">
            <span class="font-semibold text-white">${item.name} <span class="text-[11px] font-normal text-slate-400">[${formatCureMethodName(item.cureMethod)}${latestW > 0 ? ` • ${latestW.toLocaleString()}g` : ''}]</span></span>
            <span class="${toneClass}">${sched.countdownLabel}${item.readyDate ? ` &bull; ${item.readyDate}` : ''}</span>
          </div>
        `;
      })
      .join('');

    const toggleHtml = hasMore
      ? `<div class="mt-2 pt-1.5 border-t border-slate-800/80 flex items-center justify-between text-[11px]">
          <span class="text-slate-400 font-mono">Showing ${visibleEntries.length} of ${enrichedFridge.length} EQ fridge cuts (sorted by soonest)</span>
          <button type="button" data-summary-toggle="fridge" class="zone-summary-toggle font-mono text-sky-300 hover:text-sky-200 underline underline-offset-2 cursor-pointer">${expanded ? 'Show Less' : `Expand All (${enrichedFridge.length})`}</button>
        </div>`
      : '';

    banner.innerHTML = rowsHtml + toggleHtml;

    banner.querySelectorAll('.zone-summary-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.fridgeSummaryExpanded = !state.fridgeSummaryExpanded;
        renderFridgeZone(fridgeItems);
        enhanceCardsWithDragAndDrop();
      });
    });

    // Keep card visual order reflecting user drag order (defaulting to soonest ready date when un-reordered)
    const cardEntries = fridgeItems.map((item) => {
      const sched = computeFridgeScheduleInfo(item);
      const readyObj = parseIsoDateOnly(item.readyDate);
      const sortKey = item.manualOrder ? null : (readyObj ? readyObj.getTime() : Number.POSITIVE_INFINITY);
      return { item, sched, sortKey };
    });
    if (cardEntries.some((entry) => entry.sortKey !== null)) {
      cardEntries.sort((a, b) => {
        if (a.sortKey === null && b.sortKey === null) return 0;
        if (a.sortKey === null) return 1;
        if (b.sortKey === null) return -1;
        if (a.sortKey !== b.sortKey) return a.sortKey - b.sortKey;
        return a.item.name.localeCompare(b.item.name);
      });
    }
    const sortedFridgeItems = cardEntries.map((entry) => entry.item);

    container.innerHTML = sortedFridgeItems
      .map((item) => {
        const sched = computeFridgeScheduleInfo(item);
        const isSelected = item.id === state.selectedId;
        const toneClass =
          sched.tone === 'emerald'
            ? 'text-emerald-300'
            : sched.tone === 'amber'
            ? 'text-amber-300'
            : 'text-sky-300';

        const selectedClasses = isSelected
          ? 'ring-2 ring-amber-400 bg-slate-900/90 border-amber-400/75 shadow-lg shadow-amber-950/50'
          : 'bg-slate-900/55 border-slate-800/85 hover:border-sky-500/50';

        const statusLabel = normalizeFridgeStatus(item.sheetStatus);
        const isMidCure = statusLabel === 'Mid-Cure EQ';
        const isPostCure = statusLabel === 'Post-Cure EQ';

        const pillClasses = isMidCure
          ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
          : isPostCure
          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
          : 'bg-sky-500/15 text-sky-300 border-sky-500/30';

        const latestW = getLatestCutWeight(item);
        const weightSummary = latestW > 0
          ? `${latestW.toLocaleString()}g`
          : '';

        return `
          <div
            role="button"
            tabindex="0"
            data-fridge-item-id="${item.id}"
            class="fridge-cut-card flex flex-col items-center rounded-2xl border p-2.5 sm:p-3 cursor-pointer select-none transition ${selectedClasses}"
            style="min-width: 124px; max-width: 158px;"
          >
            <div class="w-full flex items-center justify-between gap-1 mb-1">
              <span class="text-[9px] font-mono text-slate-500 truncate">${item.startDate || ''}</span>
              <button
                type="button"
                data-edit-fridge-id="${item.id}"
                class="fridge-edit-btn px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-800/90 hover:bg-sky-900/70 text-sky-300 border border-slate-700 hover:border-sky-500/40 transition cursor-pointer shrink-0"
              >
                Edit
              </button>
            </div>

            <div class="flex items-center justify-center py-0.5">
              ${renderFridgeCutGraphic(item)}
            </div>

            <div class="mt-2 text-center w-full space-y-1">
              <div class="text-xs font-semibold text-white truncate" title="${item.name}">${item.name}</div>
              <span class="inline-block text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded border ${pillClasses}">
                ${statusLabel}
              </span>
              ${weightSummary ? `<div class="text-[11px] font-mono font-bold text-amber-300 tabular-nums truncate">${weightSummary}</div>` : ''}
              <div class="text-[10px] font-mono ${toneClass} leading-tight">
                ${sched.countdownLabel}
              </div>
              <div class="text-[9px] font-mono text-slate-400 truncate">
                Target: ${item.readyDate || '—'}
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('.fridge-edit-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        openEditFridgeModal(btn.getAttribute('data-edit-fridge-id'));
      });
    });

    container.querySelectorAll('.fridge-cut-card').forEach((card) => {
      const selectFridgeHandler = () => {
        const id = card.getAttribute('data-fridge-item-id');
        state.selectedId = id;
        renderAll();
        jumpToWeightLogger();
      };
      card.addEventListener('click', selectFridgeHandler);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectFridgeHandler();
        }
      });
    });
  }

  function renderCuringSummary(curingItems) {
    const summaryEl = ensureZoneSummaryElement('curing-rack-container', 'curing-chamber-summary', 'curing-rack-container');
    if (!summaryEl) return;

    if (!curingItems.length) {
      summaryEl.innerHTML = 'No active cuts in the Curing Chamber &bull; Total Weights &mdash; Initial: <span class="font-mono text-white">[0g]</span> &bull; Current: <span class="font-mono text-amber-300">[0g]</span> &bull; Expected: <span class="font-mono text-emerald-300">[0g]</span>';
      return;
    }

    let totalInitialG = 0;
    let totalCurrentG = 0;
    let totalExpectedG = 0;

    const enrichedCuts = curingItems.map((item) => {
      const m = computeItemMetrics(item);
      const initW = Number(item.startWeight) || 0;
      const currW = getLatestCutWeight(item);
      totalInitialG += initW;
      totalCurrentG += currW;
      totalExpectedG += Number(m.targetWeight) || 0;

      // Fixed sort key: estimated days remaining ascending (0 = Ready first, positive days next, null/pending last)
      const finishSortKey =
        typeof m.estDaysLeft === 'number' && !isNaN(m.estDaysLeft)
          ? m.estDaysLeft
          : Number.POSITIVE_INFINITY;

      return { item, m, currW, initW, finishSortKey };
    });

    enrichedCuts.sort((a, b) => {
      if (a.finishSortKey !== b.finishSortKey) return a.finishSortKey - b.finishSortKey;
      if (a.m.remainingGrams !== b.m.remainingGrams) return a.m.remainingGrams - b.m.remainingGrams;
      return a.item.name.localeCompare(b.item.name);
    });

    const totalsHeader = `
      <div class="flex flex-wrap items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-slate-800/80 font-mono text-[11px]">
        <span class="uppercase tracking-wider text-slate-400 font-semibold">Total Weights</span>
        <div class="flex flex-wrap items-center gap-3">
          <span>Initial: <strong class="text-white">[${(+totalInitialG.toFixed(1)).toLocaleString()}g]</strong></span>
          <span>Current: <strong class="text-amber-300">[${(+totalCurrentG.toFixed(1)).toLocaleString()}g]</strong></span>
          <span>Expected: <strong class="text-emerald-300">[${(+totalExpectedG.toFixed(1)).toLocaleString()}g]</strong></span>
        </div>
      </div>
    `;

    const previewLimit = 3;
    const hasMore = enrichedCuts.length > previewLimit;
    const expanded = Boolean(state.curingSummaryExpanded);
    const visibleEntries = (!hasMore || expanded) ? enrichedCuts : enrichedCuts.slice(0, previewLimit);

    const rowsHtml = visibleEntries
      .map(({ item, m, currW, initW }) => {
        const dateBadgeClass =
          m.estDaysLeft === 0
            ? 'text-emerald-300 font-semibold'
            : m.estDaysLeft !== null
            ? 'text-sky-300 font-semibold'
            : 'text-slate-400';
        return `
          <div class="flex flex-wrap items-center justify-between gap-2 py-0.5">
            <span class="font-semibold text-white">${item.name} <span class="text-[11px] font-normal text-slate-400">[${currW.toLocaleString()}g / ${initW.toLocaleString()}g]</span></span>
            <span class="font-mono text-[11px] text-slate-300">
              <span class="${dateBadgeClass}">${m.estFinishText}</span>
              <span class="text-slate-600 mx-1">&bull;</span>
              <span class="text-amber-300">${m.lossPct.toFixed(1)}%</span>
              <span class="text-slate-400">(target ${m.targetWeight}g)</span>
            </span>
          </div>
        `;
      })
      .join('');

    const toggleHtml = hasMore
      ? `<div class="mt-2 pt-1.5 border-t border-slate-800/80 flex items-center justify-between text-[11px]">
          <span class="text-slate-400 font-mono">Showing ${visibleEntries.length} of ${enrichedCuts.length} curing cuts (sorted by fastest finish)</span>
          <button type="button" data-summary-toggle="curing" class="zone-summary-toggle font-mono text-sky-300 hover:text-sky-200 underline underline-offset-2 cursor-pointer">${expanded ? 'Show Less' : `Expand All (${enrichedCuts.length})`}</button>
        </div>`
      : '';

    summaryEl.innerHTML = totalsHeader + rowsHtml + toggleHtml;

    summaryEl.querySelectorAll('.zone-summary-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.curingSummaryExpanded = !state.curingSummaryExpanded;
        renderCuringSummary(curingItems);
      });
    });
  }

  function renderFermentationSummary(fermentItems) {
    const summaryEl = ensureZoneSummaryElement('ferment-rack-container', 'fermentation-window-summary', 'ferment-rack-container');
    if (!summaryEl) return;

    if (!fermentItems.length) {
      summaryEl.innerHTML = 'No cuts currently in the Fermentation Chamber &bull; Target window: <span class="text-emerald-300">48&ndash;72 hours</span>.';
      return;
    }

    const enrichedFerment = fermentItems.map((item) => {
      const f = computeFermentationInfo(item);
      return { item, f };
    });

    const previewLimit = 3;
    const hasMore = enrichedFerment.length > previewLimit;
    const expanded = Boolean(state.fermentSummaryExpanded);
    const visibleEntries = (!hasMore || expanded) ? enrichedFerment : enrichedFerment.slice(0, previewLimit);

    const rowsHtml = visibleEntries
      .map(({ item, f }) => {
        const toneClass =
          f.tone === 'emerald'
            ? 'text-emerald-300'
            : f.tone === 'rose'
            ? 'text-rose-300'
            : 'text-sky-300';

        return `
          <div class="flex flex-wrap items-center justify-between gap-2 py-0.5">
            <span class="font-semibold text-white">${item.name}: <span class="${toneClass}">${f.badgeText}</span></span>
            <span class="text-[11px] text-slate-400">48h: ${f.window48hText} &bull; 72h: ${f.window72hText}</span>
          </div>
        `;
      })
      .join('');

    const toggleHtml = hasMore
      ? `<div class="mt-2 pt-1.5 border-t border-slate-800/80 flex items-center justify-between text-[11px]">
          <span class="text-slate-400 font-mono">Showing ${visibleEntries.length} of ${enrichedFerment.length} fermenting cuts</span>
          <button type="button" data-summary-toggle="ferment" class="zone-summary-toggle font-mono text-sky-300 hover:text-sky-200 underline underline-offset-2 cursor-pointer">${expanded ? 'Show Less' : `Expand All (${enrichedFerment.length})`}</button>
        </div>`
      : '';

    summaryEl.innerHTML = rowsHtml + toggleHtml;

    summaryEl.querySelectorAll('.zone-summary-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.fermentSummaryExpanded = !state.fermentSummaryExpanded;
        renderFermentationSummary(fermentItems);
      });
    });
  }

  function jumpToWeightLogger() {
    const section = document.getElementById('weight-logger-section');
    if (section) {
      section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    const weightInput = document.getElementById('new-weight-input');
    if (weightInput) {
      setTimeout(() => {
        try {
          weightInput.focus({ preventScroll: true });
        } catch (err) {
          weightInput.focus();
        }
      }, 260);
    }
  }

  function renderRackZone(containerId, zoneItems, emptyText) {
    const container = document.getElementById(containerId);
    if (!container) return;

    if (!zoneItems.length) {
      container.innerHTML = `
        <div class="my-auto w-full text-center py-8 px-4">
          <p class="text-xs sm:text-sm font-medium text-slate-400">${emptyText}</p>
        </div>
      `;
      return;
    }

    container.innerHTML = zoneItems
      .map((item) => {
        const m = computeItemMetrics(item);
        const dim = computeVisualDimensions(item);
        const isSelected = item.id === state.selectedId;
        const fermentInfo = computeFermentationInfo(item);
        const latestW = getLatestCutWeight(item);

        const ringStroke =
          m.statusColor === 'emerald'
            ? '#34d399'
            : m.statusColor === 'sky'
            ? '#38bdf8'
            : m.statusColor === 'rose'
            ? '#fb7185'
            : '#f59e0b';

        const selectedClasses = isSelected
          ? 'ring-2 ring-amber-400 bg-slate-900/90 border-amber-400/75 shadow-lg shadow-amber-950/50'
          : 'bg-slate-900/55 border-slate-800/85 hover:border-slate-600/80';

        const radius = 13;
        const circumference = 2 * Math.PI * radius;
        const dashOffset = circumference - (m.progressPct / 100) * circumference;

        const fermentBadgeMarkup = fermentInfo
          ? `<div class="mt-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono ${
              fermentInfo.tone === 'emerald'
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                : fermentInfo.tone === 'rose'
                ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                : 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
            }">${fermentInfo.badgeText}</div>`
          : '';

        return `
          <div
            role="button"
            tabindex="0"
            data-item-id="${item.id}"
            class="rack-item-card meat-hang flex flex-col items-center rounded-2xl border p-2.5 sm:p-3 cursor-pointer select-none transition ${selectedClasses}"
            style="min-width: 124px; max-width: 158px;"
          >
            <div class="w-full flex items-center justify-between gap-1 mb-1">
              <span class="text-[9px] font-mono text-slate-500 truncate">${item.startDate || ''}</span>
              <button
                type="button"
                data-edit-cut-id="${item.id}"
                class="card-edit-btn px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-800/90 hover:bg-sky-900/70 text-sky-300 border border-slate-700 hover:border-sky-500/40 transition cursor-pointer shrink-0"
              >
                Edit
              </button>
            </div>

            <div class="hanger-stack">
              <div class="hook-loop"></div>
              <div class="hook-line" style="height: ${dim.hookLinePx}px;"></div>
              <div class="cut-visual-wrap" style="min-height: ${dim.heightPx}px;">
                <div
                  class="${dim.cssClass}"
                  style="width: ${dim.widthPx}px; height: ${dim.heightPx}px;"
                  title="${item.name} [${latestW}g / ${item.startWeight}g]"
                ></div>
                <div class="absolute bottom-0.5 right-0.5 flex items-center justify-center">
                  <svg class="w-8 h-8 -rotate-90 drop-shadow" viewBox="0 0 32 32">
                    <circle cx="16" cy="16" r="${radius}" fill="rgba(11,14,20,0.82)" stroke="rgba(255,255,255,0.16)" stroke-width="2.5" />
                    <circle
                      cx="16"
                      cy="16"
                      r="${radius}"
                      fill="none"
                      stroke="${ringStroke}"
                      stroke-width="2.5"
                      stroke-linecap="round"
                      stroke-dasharray="${circumference.toFixed(1)}"
                      stroke-dashoffset="${dashOffset.toFixed(1)}"
                    />
                  </svg>
                  <span class="absolute text-[8px] font-mono font-bold text-white">${m.clampedLoss.toFixed(0)}%</span>
                </div>
              </div>
            </div>

            <div class="mt-2 text-center w-full">
              <div class="text-xs font-semibold text-white truncate" title="${item.name}">${item.name}</div>
              <div class="text-xs font-mono font-bold text-amber-300 mt-0.5 tabular-nums">
                [${Number(latestW).toLocaleString()}g / ${Number(item.startWeight).toLocaleString()}g]
              </div>
              <div class="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-amber-500/15 text-amber-200 border border-amber-500/25">
                ${m.lossPct.toFixed(1)}% loss
              </div>
              ${fermentBadgeMarkup}
              <div class="text-[10px] font-mono text-slate-400 mt-1">
                Range: ${m.lossMin}&ndash;${m.lossMax}% [${m.weightAtMaxLoss}g&ndash;${m.weightAtMinLoss}g]
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('.card-edit-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const cid = btn.getAttribute('data-edit-cut-id');
        openEditCutModal(cid);
      });
    });

    container.querySelectorAll('.rack-item-card').forEach((card) => {
      const selectHandler = () => {
        const id = card.getAttribute('data-item-id');
        state.selectedId = id;
        renderAll();
        jumpToWeightLogger();
      };
      card.addEventListener('click', selectHandler);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectHandler();
        }
      });
    });
  }

  function renderChamberRacks() {
    const activeItems = state.items.filter((i) => i.status === 'active');
    const fridgeItems = activeItems.filter((i) => isFridgeItem(i));
    const chamberItems = activeItems.filter((i) => !isFridgeItem(i));
    const curingItems = chamberItems.filter((i) => i.zone !== 'fermentation');
    const fermentItems = chamberItems.filter((i) => i.zone === 'fermentation');

    renderFridgeZone(fridgeItems);
    renderCuringSummary(curingItems);
    renderRackZone('curing-rack-container', curingItems, 'No active pieces in the Curing Chamber — hang an EQ fridge batch or add a cut.');
    renderFermentationSummary(fermentItems);
    renderRackZone('ferment-rack-container', fermentItems, 'No active pieces in the Fermentation Chamber.');
    ensureChamberBottomTrashZones();
    enhanceCardsWithDragAndDrop();
  }

  function openPrepHangModal(cutId) {
    const item = state.items.find((i) => i.id === cutId);
    if (!item) return;
    prepHangCutId = item.id;

    const latestW = getLatestCutWeight(item);
    document.getElementById('prep-hang-cut-title').textContent = item.name;
    document.getElementById('prep-hang-cut-meta').textContent =
      `${formatCureMethodName(item.cureMethod)} • Started ${item.startDate || '—'}${latestW > 0 ? ` • [${latestW}g]` : ''}`;
    document.getElementById('prep-hang-zone').value = 'curing';
    document.getElementById('prep-hang-shape').value = normalizeCutSilhouette(item.cutType || item.type, item.name);
    document.getElementById('prep-hang-weight').value = latestW > 0 ? latestW : '';
    document.getElementById('prep-hang-date').value = todayIsoDate();
    document.getElementById('prep-hang-target-min').value = item.targetLossMin || 30;
    document.getElementById('prep-hang-target-max').value = item.targetLossMax || 35;
    document.getElementById('prep-hang-notes').value = item.notes || '';

    const modal = document.getElementById('prep-hang-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.getElementById('prep-hang-weight').focus();
  }

  function closePrepHangModal() {
    prepHangCutId = '';
    const modal = document.getElementById('prep-hang-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.getElementById('prep-hang-form').reset();
  }

  function togglePullEqFields() {
    const mode = document.getElementById('pull-action-mode')?.value || 'finish_complete';
    const eqBox = document.getElementById('pull-eq-fields');
    if (!eqBox) return;
    if (mode === 'eq_mid_cure' || mode === 'eq_post_cure') {
      eqBox.classList.remove('hidden');
      const daysInput = document.getElementById('pull-eq-days');
      const targetInput = document.getElementById('pull-eq-target-date');
      if (daysInput && targetInput && !targetInput.value) {
        targetInput.value = formatOffsetIsoDate(Math.max(1, Number(daysInput.value) || 7));
      }
    } else {
      eqBox.classList.add('hidden');
    }
  }

  function openPullActionModal(item, defaultMode = 'finish_complete') {
    if (!item) return;
    pullingCutId = item.id;

    const latestW = getLatestCutWeight(item);
    const origW = Number(item.startWeight) || Number(item.greenWeightGrams) || 0;

    document.getElementById('pull-modal-cut-title').textContent = item.name;
    document.getElementById('pull-modal-cut-meta').textContent =
      `Latest: [${latestW > 0 ? `${latestW}g` : '—'}] • Original: [${origW > 0 ? `${origW}g` : '—'}] • History preserved`;
    document.getElementById('pull-action-mode').value = defaultMode;
    document.getElementById('pull-eq-days').value = '7';
    document.getElementById('pull-eq-target-date').value = formatOffsetIsoDate(7);
    document.getElementById('pull-action-notes').value = item.notes || '';
    togglePullEqFields();

    const modal = document.getElementById('pull-action-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.getElementById('pull-action-mode').focus();
  }

  function closePullActionModal() {
    pullingCutId = '';
    const modal = document.getElementById('pull-action-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.getElementById('pull-action-form').reset();
  }

  async function completeFridgeCutWithoutHanging(cutId) {
    const item = state.items.find((i) => i.id === cutId);
    if (!item) return;

    const latestW = getLatestCutWeight(item);
    if (latestW > 0) {
      item.currentWeight = latestW;
      item.greenWeightGrams = latestW;
    }

    item.status = 'completed';
    item.stage = 'fridge';
    item.zone = 'fridge';
    item.lastLogged = todayIsoDate();
    item.sheetStatus = 'Completed';
    state.completedExpanded = true;

    refreshPayloadPreview(`Completed "${item.name}" directly from EQ Fridge [${formatCureMethodName(item.cureMethod)}]`);
    renderAll();

    if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
      await pushToSheetBridge();
    }
  }

  function openEditFridgeModal(cutId) {
    const item = state.items.find((i) => i.id === cutId);
    if (!item) return;
    editingFridgeCutId = item.id;

    const latestW = getLatestCutWeight(item);
    document.getElementById('edit-fridge-name').value = item.name || '';
    document.getElementById('edit-fridge-method').value = item.cureMethod || 'eq_vacuum';
    document.getElementById('edit-fridge-shape').value = normalizeCutSilhouette(item.cutType || item.type, item.name);
    document.getElementById('edit-fridge-start-date').value = (item.startDate || todayIsoDate()).slice(0, 10);
    document.getElementById('edit-fridge-ready-date').value = (item.readyDate || formatOffsetIsoDate(7)).slice(0, 10);
    document.getElementById('edit-fridge-green-weight').value = latestW > 0 ? latestW : '';
    document.getElementById('edit-fridge-water-weight').value = Number(item.brineWaterGrams) > 0 ? item.brineWaterGrams : '';
    document.getElementById('edit-fridge-notes').value = item.notes || '';

    const modal = document.getElementById('edit-fridge-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.getElementById('edit-fridge-name').focus();
  }

  function closeEditFridgeModal() {
    editingFridgeCutId = '';
    const modal = document.getElementById('edit-fridge-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.getElementById('edit-fridge-form').reset();
  }

  async function transferSelectedCutChamber() {
    const activeItems = state.items.filter((i) => i.status === 'active' && !isFridgeItem(i));
    const item = activeItems.find((i) => i.id === state.selectedId) || activeItems[0];
    if (!item) return;

    const isCurrentlyFerment = item.zone === 'fermentation';
    if (isCurrentlyFerment) {
      if (item.fermentationStartedAt) {
        item.lastFermentationStartedAt = item.fermentationStartedAt;
      }
      item.zone = 'curing';
      item.fermentationStartedAt = '';
      item.location = `Curing Chamber (${state.curingTempRange || '10–15°C'}, ${state.curingHumidityRange || '70–80% RH'})`;
      item.sheetStatus = 'Curing';
      refreshPayloadPreview(`Moved "${item.name}" from Fermentation Chamber to Curing Chamber`);
    } else {
      const restoredStart = item.lastFermentationStartedAt || nowIsoTimestamp();
      item.zone = 'fermentation';
      item.fermentationStartedAt = restoredStart;
      item.lastFermentationStartedAt = restoredStart;
      item.location = `Fermentation Chamber (${state.fermentTempRange || '20–24°C'}, ${state.fermentHumidityRange || '85–90% RH'})`;
      item.sheetStatus = 'Fermenting';
      refreshPayloadPreview(`Moved "${item.name}" to Fermentation Chamber`);
    }

    renderAll();

    if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
      await pushToSheetBridge();
    }
  }

  function openEditCutModal(cutId) {
    const item = state.items.find((i) => i.id === cutId);
    if (!item) return;
    if (isFridgeItem(item)) {
      openEditFridgeModal(cutId);
      return;
    }
    editingCutId = item.id;

    document.getElementById('edit-cut-name').value = item.name || '';
    document.getElementById('edit-cut-shape').value = normalizeCutSilhouette(item.cutType || item.type, item.name);
    document.getElementById('edit-cut-start-weight').value = item.startWeight ?? '';
    document.getElementById('edit-cut-start-date').value = (item.startDate || todayIsoDate()).slice(0, 10);
    document.getElementById('edit-cut-target-min').value = item.targetLossMin ?? 30;
    document.getElementById('edit-cut-target-max').value = item.targetLossMax ?? 35;
    document.getElementById('edit-cut-notes').value = item.notes || '';

    const modal = document.getElementById('edit-cut-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.getElementById('edit-cut-name').focus();
  }

  function closeEditCutModal() {
    editingCutId = '';
    const modal = document.getElementById('edit-cut-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.getElementById('edit-cut-form').reset();
  }

  function openFermentDateModal(item) {
    if (!item) return;
    const modal = document.getElementById('ferment-date-modal');
    const label = document.getElementById('ferment-date-cut-label');
    const input = document.getElementById('modal-ferment-start-input');

    label.textContent = `Cut: ${item.name}`;
    input.value = toDatetimeLocalValue(
      item.fermentationStartedAt || item.lastFermentationStartedAt || item.startDate || nowIsoTimestamp()
    );
    input.dataset.cutId = item.id;

    modal.classList.remove('hidden');
    modal.classList.add('flex');
    input.focus();
  }

  function closeFermentDateModal() {
    const modal = document.getElementById('ferment-date-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.getElementById('ferment-date-form').reset();
  }

  function openEditLogModal(itemId, index) {
    const item = state.items.find((i) => i.id === itemId);
    if (!item || !Array.isArray(item.history) || !item.history[index]) return;

    const entry = item.history[index];
    editingLogContext = { itemId, index };

    document.getElementById('edit-log-weight').value = entry.weightGrams ?? '';
    document.getElementById('edit-log-date').value = (entry.date || item.startDate || todayIsoDate()).slice(0, 10);
    document.getElementById('edit-log-note').value = entry.note || '';

    const modal = document.getElementById('edit-log-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.getElementById('edit-log-weight').focus();
  }

  function closeEditLogModal() {
    editingLogContext = null;
    const modal = document.getElementById('edit-log-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.getElementById('edit-log-form').reset();
  }

  function openDeleteModal({ title, promptHtml, metaText, confirmLabel, onConfirm }) {
    pendingDeleteAction = onConfirm;
    document.getElementById('delete-modal-title').textContent = title;
    document.getElementById('delete-cut-prompt-text').innerHTML = promptHtml;
    document.getElementById('delete-cut-meta-text').textContent = metaText || '';
    document.getElementById('btn-confirm-delete-cut').textContent = confirmLabel || 'Delete';

    const modal = document.getElementById('delete-cut-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.getElementById('btn-confirm-delete-cut').focus();
  }

  function closeDeleteCutModal() {
    pendingDeleteAction = null;
    const modal = document.getElementById('delete-cut-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  function requestDeleteLogEntryModal(itemId, index) {
    const item = state.items.find((i) => i.id === itemId);
    if (!item || !Array.isArray(item.history) || !item.history[index]) return;

    const removed = item.history[index];
    const logDate = removed.date || 'no date';
    const noteSnippet = removed.note ? ` • "${removed.note}"` : '';

    openDeleteModal({
      title: 'Delete Weight Log Entry',
      promptHtml: `Remove the <span class="font-semibold text-white">[${removed.weightGrams}g]</span> weighing entry on <span class="font-mono text-amber-300">${logDate}</span> from <span class="font-semibold text-white">"${item.name}"</span>?`,
      metaText: `Cut: ${item.name} • Logged: [${removed.weightGrams}g] on ${logDate}${noteSnippet}`,
      confirmLabel: 'Delete Entry',
      onConfirm: async () => {
        item.history.splice(index, 1);
        recalculateCutFromHistory(item);
        refreshPayloadPreview(`Deleted log entry [${removed.weightGrams}g] from "${item.name}"`);
        renderAll();
        if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
          await pushToSheetBridge();
        }
      },
    });
  }

  function renderWeighingHistoryBox(selectedItem) {
    const titleEl = document.getElementById('weighing-history-title');
    const countEl = document.getElementById('weighing-history-count');
    const container = document.getElementById('weighing-history-container');

    if (!titleEl || !countEl || !container) return;

    if (!selectedItem) {
      titleEl.textContent = 'Weighing History';
      countEl.textContent = '0 logs';
      container.innerHTML = `<p class="text-slate-500">No hanging cut selected yet.</p>`;
      return;
    }

    titleEl.textContent = `Weighing History — ${selectedItem.name}`;
    const rawHistory = Array.isArray(selectedItem.history) ? selectedItem.history : [];
    const startW = Number(selectedItem.startWeight) || (rawHistory[0] ? Number(rawHistory[0].weightGrams) : 0) || 1;

    countEl.textContent = `${rawHistory.length} ${rawHistory.length === 1 ? 'log' : 'logs'}`;

    if (!rawHistory.length) {
      container.innerHTML = `<p class="text-slate-500">No weight log entries recorded yet for ${selectedItem.name}.</p>`;
      return;
    }

    const enriched = rawHistory
      .map((entry, idx) => {
        const w = Number(entry.weightGrams) || 0;
        const weightLossG = +(startW - w).toFixed(1);
        const lossFromStart = +((weightLossG / startW) * 100).toFixed(1);
        return {
          originalIndex: idx,
          date: entry.date || selectedItem.lastLogged || '—',
          weightGrams: w,
          weightLossG,
          lossFromStart,
          note: entry.note || '',
          isInitial: idx === 0,
        };
      })
      .reverse();

    container.innerHTML = enriched
      .map((row) => {
        const lossText = row.isInitial
          ? 'Initial [0.0g lost]'
          : `-[${row.weightLossG.toFixed(1)}g] lost`;
        const lossClass = row.isInitial
          ? 'text-slate-400'
          : row.weightLossG > 0
          ? 'text-emerald-300'
          : 'text-slate-400';

        return `
          <div class="rounded-xl bg-[#0b0e14] border border-slate-800/90 px-3 py-2 flex items-start justify-between gap-2.5">
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2 font-mono">
                <span class="text-slate-300 font-semibold">${row.date}</span>
                <span class="text-amber-300 font-bold">[${row.weightGrams.toLocaleString()}g]</span>
                <span class="text-[11px] ${lossClass}">${lossText}</span>
              </div>
              ${row.note ? `<div class="text-[11px] text-slate-400 truncate mt-0.5" title="${row.note}">${row.note}</div>` : ''}
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <span class="text-[11px] font-mono px-2 py-0.5 rounded-md bg-slate-900 text-slate-300 border border-slate-800">
                ${Math.max(0, row.lossFromStart).toFixed(1)}% loss
              </span>
              <button
                type="button"
                data-edit-index="${row.originalIndex}"
                class="edit-log-btn px-2 py-0.5 rounded-md text-[11px] font-mono bg-sky-950/60 hover:bg-sky-900/70 text-sky-300 border border-sky-500/35 transition cursor-pointer"
              >
                Edit
              </button>
              <button
                type="button"
                data-del-index="${row.originalIndex}"
                class="del-log-btn px-2 py-0.5 rounded-md text-[11px] font-mono bg-rose-950/50 hover:bg-rose-900/60 text-rose-300 border border-rose-500/35 transition cursor-pointer"
              >
                Del
              </button>
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('.edit-log-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-edit-index'));
        openEditLogModal(selectedItem.id, idx);
      });
    });

    container.querySelectorAll('.del-log-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-del-index'));
        requestDeleteLogEntryModal(selectedItem.id, idx);
      });
    });
  }

  function requestDeleteCutModal(cutId) {
    const target = state.items.find((i) => i.id === cutId);
    if (!target) return;

    const isFridge = isFridgeItem(target);
    const latestW = getLatestCutWeight(target);
    const logCount = Array.isArray(target.history) ? target.history.length : 0;
    const meta = isFridge
      ? `[${formatCureMethodName(target.cureMethod)}${latestW > 0 ? ` • ${latestW}g` : ''}] • Target ${target.readyDate || '—'}`
      : `[${latestW}g / ${target.startWeight}g] • ${logCount} weight log ${logCount === 1 ? 'entry' : 'entries'}`;

    openDeleteModal({
      title: 'Delete Cut',
      promptHtml: `Permanently remove <span class="font-semibold text-white">"${target.name}"</span> from your tracker?`,
      metaText: meta,
      confirmLabel: 'Delete Cut',
      onConfirm: async () => {
        const idx = state.items.findIndex((i) => i.id === cutId);
        if (idx === -1) return;
        state.items.splice(idx, 1);
        if (state.selectedId === cutId) {
          const nextActive = state.items.find((i) => i.status === 'active');
          state.selectedId = nextActive ? nextActive.id : '';
        }
        refreshPayloadPreview(`Deleted cut "${target.name}"`);
        renderAll();
        if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
          await pushToSheetBridge();
        }
      },
    });
  }

  function renderInspector() {
    const selectEl = document.getElementById('weight-item-select');
    const editCutBtn = document.getElementById('btn-edit-selected-cut');
    const deleteCutBtn = document.getElementById('btn-delete-selected-cut');
    const transferBtn = document.getElementById('btn-transfer-chamber');
    const completeBtn = document.getElementById('btn-mark-completed');
    const logSubmitBtn = document.getElementById('btn-log-weight-submit');
    const prepHangBtn = document.getElementById('btn-prep-hang-workbench');
    const weightInputsGroup = document.getElementById('chamber-weight-inputs-group');
    const weightInput = document.getElementById('new-weight-input');
    const badge = document.getElementById('selected-item-badge');

    const activeItems = state.items.filter((i) => i.status === 'active');

    if (!activeItems.length) {
      selectEl.innerHTML = `<option value="">No active cuts loaded (add a cut to EQ Fridge or chamber)</option>`;
      document.getElementById('inspector-details').innerHTML = `
        <p class="text-xs text-slate-400">Select an active cut from the <span class="font-mono text-sky-300">EQ Fridge</span> or <span class="font-mono text-emerald-300">Curing / Fermentation</span> rack to inspect details and manage actions.</p>
      `;
      if (weightInputsGroup) weightInputsGroup.classList.remove('hidden');
      if (logSubmitBtn) logSubmitBtn.classList.remove('hidden');
      if (prepHangBtn) {
        prepHangBtn.classList.add('hidden');
        prepHangBtn.dataset.cutId = '';
      }
      if (weightInput) weightInput.required = true;
      if (completeBtn) completeBtn.disabled = true;
      if (editCutBtn) editCutBtn.disabled = true;
      if (transferBtn) {
        transferBtn.classList.remove('hidden');
        transferBtn.disabled = true;
        transferBtn.textContent = 'Move to Fermentation';
      }
      if (deleteCutBtn) {
        deleteCutBtn.disabled = true;
        deleteCutBtn.dataset.cutId = '';
      }
      if (badge) {
        badge.textContent = 'Sheet-Driven';
        badge.className = 'text-xs font-mono px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700';
      }
      renderWeighingHistoryBox(null);
      updateLossPreview(null);
      return;
    }

    let selectedItem = activeItems.find((i) => i.id === state.selectedId);
    if (!selectedItem) {
      selectedItem = activeItems[0];
      state.selectedId = selectedItem.id;
    }

    const isFridgeSelected = isFridgeItem(selectedItem);
    const latestSelectedW = getLatestCutWeight(selectedItem);

    selectEl.innerHTML = activeItems
      .map((item) => {
        const w = getLatestCutWeight(item);
        let label = `${item.name} [${w}g / ${item.startWeight}g]`;
        if (isFridgeItem(item)) {
          const st = normalizeFridgeStatus(item.sheetStatus);
          const isMidOrPost = st === 'Mid-Cure EQ' || st === 'Post-Cure EQ';
          const tag = isMidOrPost ? st : formatCureMethodName(item.cureMethod);
          label = `${item.name} [${tag}${w > 0 ? ` • ${w}g` : ''}]`;
        }
        return `<option value="${item.id}" ${item.id === selectedItem.id ? 'selected' : ''}>${label}</option>`;
      })
      .join('');

    if (editCutBtn) editCutBtn.disabled = false;
    if (completeBtn) completeBtn.disabled = false;
    if (deleteCutBtn) {
      deleteCutBtn.disabled = false;
      deleteCutBtn.dataset.cutId = selectedItem.id;
    }

    if (isFridgeSelected) {
      const sched = computeFridgeScheduleInfo(selectedItem);
      const st = normalizeFridgeStatus(selectedItem.sheetStatus);
      const isMidCure = st === 'Mid-Cure EQ';
      const isPostCure = st === 'Post-Cure EQ';
      const isMidOrPost = isMidCure || isPostCure;
      const stageOrMethodText = isMidOrPost ? st : formatCureMethodName(selectedItem.cureMethod);
      const toneClass =
        sched.tone === 'emerald'
          ? 'text-emerald-300'
          : sched.tone === 'amber'
          ? 'text-amber-300'
          : 'text-sky-300';

      if (badge) {
        badge.textContent = stageOrMethodText;
        badge.className = isMidCure
          ? 'text-xs font-mono px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/35'
          : isPostCure
          ? 'text-xs font-mono px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
          : 'text-xs font-mono px-2.5 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30';
      }

      if (weightInputsGroup) weightInputsGroup.classList.add('hidden');
      if (logSubmitBtn) logSubmitBtn.classList.add('hidden');
      if (transferBtn) {
        transferBtn.classList.add('hidden');
        transferBtn.disabled = true;
      }
      if (prepHangBtn) {
        prepHangBtn.classList.remove('hidden');
        prepHangBtn.dataset.cutId = selectedItem.id;
      }
      if (weightInput) weightInput.required = false;

      const latestText = latestSelectedW > 0 ? `[${latestSelectedW.toLocaleString()}g]` : '[—]';
      const origText = Number(selectedItem.startWeight) > 0
        ? `[${Number(selectedItem.startWeight).toLocaleString()}g]`
        : (Number(selectedItem.greenWeightGrams) > 0 ? `[${Number(selectedItem.greenWeightGrams).toLocaleString()}g]` : '[—]');
      const brineText = Number(selectedItem.brineWaterGrams) > 0
        ? `[${Number(selectedItem.brineWaterGrams).toLocaleString()}g]`
        : '';

      document.getElementById('inspector-details').innerHTML = `
        <div class="grid grid-cols-3 gap-2.5 bg-[#0b0e14] border border-slate-800/90 rounded-xl p-3">
          <div>
            <div class="text-[11px] text-slate-400">Current Weight</div>
            <div class="text-sm sm:text-base font-bold font-mono text-amber-300 mt-0.5">${latestText}</div>
          </div>
          <div>
            <div class="text-[11px] text-slate-400">Start / Brine</div>
            <div class="text-xs sm:text-sm font-bold font-mono text-sky-300 mt-1">${origText}${brineText ? ` + ${brineText}` : ''}</div>
          </div>
          <div>
            <div class="text-[11px] text-slate-400">Countdown</div>
            <div class="text-xs sm:text-sm font-bold font-mono ${toneClass} mt-1">${sched.countdownLabel}</div>
          </div>
        </div>

        <div class="rounded-xl bg-slate-900/75 border border-slate-800/80 p-3 space-y-1.5 text-xs">
          <div class="flex justify-between gap-2">
            <span class="text-slate-400">${isMidOrPost ? 'Active Status:' : 'Cure Method:'}</span>
            <span class="font-mono ${isMidCure ? 'text-rose-300' : isPostCure ? 'text-emerald-300' : 'text-sky-300'} font-semibold">[${stageOrMethodText}${latestSelectedW > 0 ? ` • ${latestSelectedW.toLocaleString()}g` : ''}]</span>
          </div>
          <div class="flex justify-between gap-2">
            <span class="text-slate-400">Start Date:</span>
            <span class="font-mono text-slate-200">${selectedItem.startDate || '—'}</span>
          </div>
          <div class="flex justify-between gap-2">
            <span class="text-slate-400">Target Ready Date:</span>
            <span class="font-mono text-amber-300 font-semibold">${selectedItem.readyDate || '—'}</span>
          </div>
          <div class="flex justify-between gap-2">
            <span class="text-slate-400">Schedule Status:</span>
            <span class="font-mono ${toneClass} font-medium">${sched.countdownLabel}</span>
          </div>
          <div class="text-[11px] text-slate-400 pt-1 border-t border-slate-800/70">
            ${selectedItem.notes || 'No notes logged for this EQ fridge cut.'}
          </div>
        </div>
      `;

      renderWeighingHistoryBox(Array.isArray(selectedItem.history) && selectedItem.history.length ? selectedItem : null);
      updateLossPreview(null);
      return;
    }

    if (weightInputsGroup) weightInputsGroup.classList.remove('hidden');
    if (logSubmitBtn) logSubmitBtn.classList.remove('hidden');
    if (prepHangBtn) {
      prepHangBtn.classList.add('hidden');
      prepHangBtn.dataset.cutId = '';
    }
    if (weightInput) weightInput.required = true;

    if (transferBtn) {
      transferBtn.classList.remove('hidden');
      transferBtn.disabled = false;
      transferBtn.textContent = selectedItem.zone === 'fermentation'
        ? 'Move to Curing'
        : 'Move to Fermentation';
    }

    const m = computeItemMetrics(selectedItem);
    const fermentInfo = computeFermentationInfo(selectedItem);

    if (badge) {
      badge.textContent = m.statusText;
      if (m.statusColor === 'emerald') {
        badge.className = 'text-xs font-mono px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30';
      } else if (m.statusColor === 'sky') {
        badge.className = 'text-xs font-mono px-2.5 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30';
      } else if (m.statusColor === 'rose') {
        badge.className = 'text-xs font-mono px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30';
      } else {
        badge.className = 'text-xs font-mono px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30';
      }
    }

    const barColor =
      m.statusColor === 'emerald'
        ? 'bg-emerald-400'
        : m.statusColor === 'sky'
        ? 'bg-sky-400'
        : m.statusColor === 'rose'
        ? 'bg-rose-400'
        : 'bg-gradient-to-r from-amber-500 to-orange-400';

    const chamberLabel = selectedItem.zone === 'fermentation'
      ? 'Fermentation Chamber'
      : 'Curing Chamber';

    const fermentBlockHtml = fermentInfo
      ? `
        <div class="pt-2 border-t border-slate-800/70 space-y-2">
          <div class="flex justify-between gap-2">
            <span class="text-slate-400">Fermentation Elapsed:</span>
            <span class="font-mono ${
              fermentInfo.tone === 'emerald'
                ? 'text-emerald-300'
                : fermentInfo.tone === 'rose'
                ? 'text-rose-300'
                : 'text-sky-300'
            } font-semibold">${fermentInfo.badgeText}</span>
          </div>
          <div class="flex justify-between gap-2">
            <span class="text-slate-400">48h / 72h Target Window:</span>
            <span class="font-mono text-slate-200">${fermentInfo.window48hText} &ndash; ${fermentInfo.window72hText}</span>
          </div>
          <div class="text-[11px] font-mono ${
            fermentInfo.tone === 'emerald'
              ? 'text-emerald-300'
              : fermentInfo.tone === 'rose'
              ? 'text-rose-300'
              : 'text-sky-300'
          }">${fermentInfo.statusLabel}</div>
          <div class="pt-1">
            <button
              id="btn-open-ferment-date-modal"
              type="button"
              class="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-sky-300 border border-sky-500/35 transition cursor-pointer"
            >
              Edit Fermentation Start
            </button>
          </div>
        </div>
      `
      : '';

    document.getElementById('inspector-details').innerHTML = `
      <div class="grid grid-cols-3 gap-2.5 bg-[#0b0e14] border border-slate-800/90 rounded-xl p-3">
        <div>
          <div class="text-[11px] text-slate-400">Starting Weight</div>
          <div class="text-sm sm:text-base font-bold font-mono text-white mt-0.5">[${Number(selectedItem.startWeight).toLocaleString()}g]</div>
        </div>
        <div>
          <div class="text-[11px] text-slate-400">Current Weight</div>
          <div class="text-sm sm:text-base font-bold font-mono text-amber-400 mt-0.5">[${Number(latestSelectedW).toLocaleString()}g]</div>
        </div>
        <div>
          <div class="text-[11px] text-slate-400">Lost [${m.lostGrams}g]</div>
          <div class="text-sm sm:text-base font-bold font-mono text-white mt-0.5">${m.lossPct.toFixed(1)}%</div>
        </div>
      </div>

      <div>
        <div class="flex items-center justify-between text-xs mb-1.5">
          <span class="text-slate-400">Progress to Target ${m.targetLossPct.toFixed(1)}% [${m.targetWeight}g]</span>
          <span class="font-mono font-semibold text-amber-300">${m.progressPct.toFixed(0)}%</span>
        </div>
        <div class="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden border border-slate-700/60">
          <div class="h-full ${barColor} transition-all duration-300" style="width: ${m.progressPct.toFixed(1)}%"></div>
        </div>
      </div>

      <div class="rounded-xl bg-slate-900/75 border border-slate-800/80 p-3 space-y-1.5 text-xs">
        <div class="flex justify-between gap-2">
          <span class="text-slate-400">Active Chamber:</span>
          <span class="font-mono ${selectedItem.zone === 'fermentation' ? 'text-amber-300' : 'text-emerald-300'} font-semibold">${chamberLabel}</span>
        </div>
        <div class="flex justify-between gap-2">
          <span class="text-slate-400">Start Date:</span>
          <span class="font-mono text-slate-200">${selectedItem.startDate || '—'}</span>
        </div>
        ${fermentBlockHtml}
        <div class="flex justify-between gap-2">
          <span class="text-slate-400">Target Loss Range:</span>
          <span class="font-mono text-slate-200 font-medium">${m.lossMin}&ndash;${m.lossMax}% [${m.weightAtMaxLoss}g&ndash;${m.weightAtMinLoss}g]</span>
        </div>
        <div class="flex justify-between gap-2">
          <span class="text-slate-400">Target:</span>
          <span class="font-mono text-amber-300 font-semibold">${m.targetLossPct.toFixed(1)}% [${m.targetWeight}g]</span>
        </div>
        <div class="flex justify-between gap-2">
          <span class="text-slate-400">Remaining:</span>
          <span class="font-mono font-semibold ${m.remainingGrams === 0 ? 'text-emerald-400' : 'text-amber-300'}">
            ${m.remainingGrams === 0 ? '[0.0g] (Target reached)' : `[${m.remainingGrams.toFixed(1)}g]`}
          </span>
        </div>
        <div class="flex justify-between gap-2">
          <span class="text-slate-400">Expected Finish Date:</span>
          <span class="font-mono text-sky-300 font-medium">${m.expectedFullDateText}</span>
        </div>
        <div class="text-[11px] text-slate-400 pt-1 border-t border-slate-800/70">
          ${selectedItem.notes || ''}
        </div>
      </div>
    `;

    const openFermBtn = document.getElementById('btn-open-ferment-date-modal');
    if (openFermBtn) {
      openFermBtn.addEventListener('click', () => openFermentDateModal(selectedItem));
    }

    if (weightInput && document.activeElement !== weightInput) {
      weightInput.value = latestSelectedW;
    }

    updateLossPreview(selectedItem);
    renderWeighingHistoryBox(selectedItem);
  }

  function renderCompletedList() {
    const completed = state.items.filter((i) => i.status === 'completed');
    document.getElementById('completed-count-pill').textContent = String(completed.length);

    const listContainer = document.getElementById('completed-list-container');
    const chevron = document.getElementById('completed-chevron');
    if (state.completedExpanded) {
      listContainer.classList.remove('hidden');
      chevron.classList.add('rotate-180');
    } else {
      listContainer.classList.add('hidden');
      chevron.classList.remove('rotate-180');
    }

    if (!completed.length) {
      listContainer.innerHTML = `<p class="text-slate-500">No items marked as Pulled / Completed yet.</p>`;
      return;
    }

    listContainer.innerHTML = completed
      .map((item) => {
        const wasFridgeOnly = isFridgeItem(item);
        const latestW = getLatestCutWeight(item);
        const m = wasFridgeOnly ? null : computeItemMetrics(item);
        const subLine = wasFridgeOnly
          ? `[${formatCureMethodName(item.cureMethod)}${latestW > 0 ? ` • ${latestW}g` : ''}] • Pulled ${item.lastLogged || '—'} (No air-dry)`
          : `[${item.startWeight}g &rarr; ${latestW}g] (${m.lossPct.toFixed(1)}% loss)`;

        const eqButtonHtml = !wasFridgeOnly
          ? `<button
                type="button"
                data-pull-completed-id="${item.id}"
                class="pull-completed-btn px-2.5 py-1 rounded-lg text-[11px] font-mono bg-sky-950/60 hover:bg-sky-900/70 text-sky-300 border border-sky-500/35 cursor-pointer"
              >
                To EQ Fridge
              </button>`
          : '';

        return `
          <div class="flex items-center justify-between gap-2 rounded-xl bg-[#0b0e14] border border-slate-800 px-3 py-2.5">
            <div class="min-w-0">
              <div class="font-semibold text-white truncate">${item.name}</div>
              <div class="font-mono text-[11px] text-slate-400">
                ${subLine}
              </div>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-restore-id="${item.id}"
                class="restore-item-btn px-2.5 py-1 rounded-lg text-[11px] font-mono bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 cursor-pointer"
              >
                ${wasFridgeOnly ? 'To EQ Fridge' : 'Re-hang'}
              </button>
              ${eqButtonHtml}
              <button
                type="button"
                data-delete-completed-id="${item.id}"
                class="delete-completed-btn px-2.5 py-1 rounded-lg text-[11px] font-mono bg-rose-950/50 hover:bg-rose-900/60 text-rose-300 border border-rose-500/35 cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        `;
      })
      .join('');

    listContainer.querySelectorAll('.pull-completed-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-pull-completed-id');
        const target = state.items.find((i) => i.id === id);
        if (target) openPullActionModal(target, 'eq_post_cure');
      });
    });

    listContainer.querySelectorAll('.restore-item-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-restore-id');
        const target = state.items.find((i) => i.id === id);
        if (target) {
          target.status = 'active';
          const latestW = getLatestCutWeight(target);
          if (isFridgeItem(target)) {
            if (latestW > 0) {
              target.currentWeight = latestW;
              target.greenWeightGrams = latestW;
            }
            target.sheetStatus = normalizeFridgeStatus(target.sheetStatus);
            refreshPayloadPreview(`Returned "${target.name}" to EQ Fridge`);
          } else {
            if (latestW > 0) target.currentWeight = latestW;
            if (target.zone === 'fermentation' && !target.fermentationStartedAt) {
              target.fermentationStartedAt = target.lastFermentationStartedAt || nowIsoTimestamp();
            }
            state.selectedId = target.id;
            refreshPayloadPreview(`Returned "${target.name}" to active chamber`);
          }
          renderAll();
          if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
            await pushToSheetBridge();
          }
        }
      });
    });

    listContainer.querySelectorAll('.delete-completed-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-delete-completed-id');
        requestDeleteCutModal(id);
      });
    });
  }

  async function pushToSheetBridge() {
    const nowStamp = formatLocalSyncStamp();
    const payload = serializeBridgePayload();
    payload.syncedAt = nowStamp;
    state.syncedAt = nowStamp;
    refreshPayloadPreview();
    renderBridgeHeader();

    const statusEl = document.getElementById('bridge-status-text');
    if (!bridgeCfg.bridgeUrl) {
      if (statusEl) {
        statusEl.dataset.customStatus = '1';
        statusEl.textContent = 'No Apps Script Web App URL configured — open Bridge Config to add one.';
      }
      showToast('Add Apps Script Web App URL in Bridge Config to push to Google Sheet.');
      return;
    }

    try {
      const res = await fetch(bridgeCfg.bridgeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ payload }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const finalStamp = (data && data.syncedAt) ? data.syncedAt : formatLocalSyncStamp();
      const pushedUrl = String((data && data.sheetUrl) || (data.payload && data.payload.sheetUrl) || '').trim();
      bridgeCfg.bridgeConnected = true;
      if (/^https?:\/\//i.test(pushedUrl)) {
        bridgeCfg.remoteSheetUrl = pushedUrl;
      }
      saveBridgeCfg();
      state.syncedAt = finalStamp;
      refreshPayloadPreview();
      if (statusEl) {
        statusEl.dataset.customStatus = '1';
        statusEl.textContent = `Pushed to Google Sheet (${finalStamp}).`;
      }
      renderBridgeHeader();
      showToast(`Pushed to Google Sheet (${finalStamp}).`);
    } catch (err) {
      if (statusEl) {
        statusEl.dataset.customStatus = '1';
        statusEl.textContent = `Push failed (${err.message}).`;
      }
      showToast(`Push error: ${err.message}`);
    }
  }

  async function pullFromSheetBridge(silent, clearFirst = false) {
    const statusEl = document.getElementById('bridge-status-text');
    if (clearFirst) {
      state = createEmptyState();
      renderAll();
      refreshPayloadPreview();
    }

    if (!bridgeCfg.bridgeUrl) {
      if (!silent) {
        if (statusEl) {
          statusEl.dataset.customStatus = '1';
          statusEl.textContent = 'Cleared local state. Paste Apps Script Web App URL in Bridge Config to pull from Sheet.';
        }
        showToast('Cleared local state. Add Apps Script Web App URL in Bridge Config to pull from Sheet.');
      }
      return;
    }

    try {
      const bustUrl = bridgeCfg.bridgeUrl + (bridgeCfg.bridgeUrl.includes('?') ? '&' : '?') + '_t=' + Date.now();
      const res = await fetch(bustUrl, { method: 'GET', cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data || data.ok === false) {
        throw new Error((data && data.error) || 'Apps Script returned ok:false');
      }

      const pulledStamp = formatLocalSyncStamp();
      const detectedUrl = String((data && data.sheetUrl) || (data.payload && data.payload.sheetUrl) || '').trim();
      bridgeCfg.bridgeConnected = true;
      if (/^https?:\/\//i.test(detectedUrl)) {
        bridgeCfg.remoteSheetUrl = detectedUrl;
      }
      saveBridgeCfg();
      if (data.payload) {
        const incomingState = buildStateFromSheetPayload(data.payload);
        state.items = incomingState.items;
        state.curingTempRange = incomingState.curingTempRange;
        state.curingHumidityRange = incomingState.curingHumidityRange;
        state.fermentTempRange = incomingState.fermentTempRange;
        state.fermentHumidityRange = incomingState.fermentHumidityRange;
        if (!state.items.some((i) => i.id === state.selectedId && i.status === 'active')) {
          state.selectedId = state.items.find((i) => i.status === 'active')?.id || '';
        }
      }

      state.syncedAt = pulledStamp;
      refreshPayloadPreview();
      renderAll();

      if (!silent && statusEl) {
        statusEl.dataset.customStatus = '1';
        statusEl.textContent = `Pulled from Google Sheet (${pulledStamp}).`;
      }
      if (!silent) showToast(`Pulled from Google Sheet (${pulledStamp}).`);
    } catch (err) {
      if (!silent && statusEl) {
        statusEl.dataset.customStatus = '1';
        statusEl.textContent = `Pull failed (${err.message}). Check Web App access = Anyone & redeploy.`;
      }
      if (!silent) showToast(`Pull failed: ${err.message}`);
    }
  }

  function setupBridgePolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (bridgeCfg.bridgeUrl && Number(bridgeCfg.pollSeconds) > 0) {
      pollTimer = setInterval(() => {
        pullFromSheetBridge(true, false);
      }, Number(bridgeCfg.pollSeconds) * 1000);
    }
  }

  function renderAll() {
    renderBridgeHeader();
    renderChamberRanges();
    renderChamberRacks();
    renderInspector();
    renderCompletedList();
  }

  function bindEvents() {
    const scriptTextarea = document.getElementById('apps-script-textarea');
    if (scriptTextarea) {
      scriptTextarea.value = 'Loading apps_script/Code.gs...';
      loadAppsScriptSource()
        .then((text) => {
          scriptTextarea.value = text;
        })
        .catch((err) => {
          scriptTextarea.value = `${APPS_SCRIPT_INSTRUCTIONS}// Failed to load ./apps_script/Code.gs (${err.message})`;
        });
    }

    document.getElementById('bridge-url-input').value = bridgeCfg.bridgeUrl || '';
    document.getElementById('bridge-poll-input').value = bridgeCfg.pollSeconds ?? 0;
    document.getElementById('auto-push-checkbox').checked = Boolean(bridgeCfg.autoPush);

    document.querySelectorAll('.quick-date-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('data-target-date');
        const mode = btn.getAttribute('data-quick-date');
        const el = document.getElementById(targetId);
        if (!el) return;
        el.value = mode === 'yesterday' ? formatOffsetIsoDate(-1) : todayIsoDate();
      });
    });

    document.querySelectorAll('.quick-dt-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-quick-datetime');
        const el = document.getElementById('modal-ferment-start-input');
        if (!el) return;
        el.value = toDatetimeLocalValue(nowIsoTimestamp(mode === 'minus24h' ? -24 : 0));
      });
    });

    document.getElementById('auto-push-checkbox').addEventListener('change', (e) => {
      bridgeCfg.autoPush = e.target.checked;
      saveBridgeCfg();
      showToast(bridgeCfg.autoPush ? 'Auto-Push on Log enabled.' : 'Auto-Push on Log disabled.');
    });

    document.getElementById('btn-toggle-bridge-panel').addEventListener('click', () => {
      document.getElementById('sheet-bridge-panel').classList.toggle('hidden');
    });

    document.getElementById('btn-save-bridge').addEventListener('click', async () => {
      const nextUrl = document.getElementById('bridge-url-input').value.trim();
      const urlChanged = nextUrl !== (bridgeCfg.bridgeUrl || '');
      bridgeCfg = {
        ...bridgeCfg,
        bridgeUrl: nextUrl,
        bridgeConnected: nextUrl ? (urlChanged ? false : Boolean(bridgeCfg.bridgeConnected)) : false,
        remoteSheetUrl: nextUrl ? (urlChanged ? '' : (bridgeCfg.remoteSheetUrl || '')) : '',
        pollSeconds: Math.max(0, parseInt(document.getElementById('bridge-poll-input').value, 10) || 0),
      };
      saveBridgeCfg();
      setupBridgePolling();
      const statusEl = document.getElementById('bridge-status-text');
      if (statusEl) {
        statusEl.dataset.customStatus = '1';
        statusEl.textContent = nextUrl ? 'Bridge settings saved — connecting...' : 'Bridge settings saved.';
      }
      renderBridgeHeader();
      document.getElementById('sheet-bridge-panel').classList.add('hidden');
      showToast('Saved Google Sheet Bridge configuration.');
      if (bridgeCfg.bridgeUrl) {
        await pullFromSheetBridge(false, false);
      }
    });

    const voiceAssistant =
      typeof createVoiceWeightAssistant === 'function'
        ? createVoiceWeightAssistant({
            getState: () => state,
            getBridgeCfg: () => bridgeCfg,
            getLatestCutWeight,
            isFridgeItem,
            moveCutToFridgeWithLatestWeight,
            todayIsoDate,
            formatOffsetIsoDate,
            nowIsoTimestamp,
            commitStateChange,
            showToast,
          })
        : null;

    const geminiKeyInput = document.getElementById('gemini-api-key-input');
    const geminiModelInput = document.getElementById('gemini-model-input');
    const voiceStatusEl = document.getElementById('voice-assistant-status');
    const voiceInputEl = document.getElementById('voice-command-input');
    const voicePttBtn = document.getElementById('btn-voice-ptt');
    const voicePttLabel = document.getElementById('btn-voice-ptt-label');
    const voiceFormEl = document.getElementById('voice-command-form');

    if (voiceAssistant) {
      const savedGemini = voiceAssistant.loadGeminiConfig();
      if (geminiKeyInput) geminiKeyInput.value = savedGemini.apiKey || '';
      if (geminiModelInput) geminiModelInput.value = savedGemini.model || 'gemini-2.5-flash';

      document.getElementById('btn-save-bridge')?.addEventListener('click', () => {
        voiceAssistant.saveGeminiConfig(
          geminiKeyInput ? geminiKeyInput.value : '',
          geminiModelInput ? geminiModelInput.value : 'gemini-2.5-flash'
        );
      });

      voicePttBtn?.addEventListener('click', () => {
        voiceAssistant.startPushToTalk({
          onTranscript: (text) => {
            if (voiceInputEl) voiceInputEl.value = text;
          },
          onStatusChange: (statusText) => {
            if (voiceStatusEl) voiceStatusEl.textContent = statusText;
            if (voicePttLabel) {
              voicePttLabel.textContent = statusText.startsWith('Listening') ? 'Stop' : 'Speak';
            }
          },
        });
      });

      voiceFormEl?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const cmd = voiceInputEl ? voiceInputEl.value.trim() : '';
        if (!cmd) {
          showToast('Speak or type a command first.');
          return;
        }
        if (voiceStatusEl) voiceStatusEl.textContent = 'Matching active cut with Gemini...';
        try {
          const outcome = await voiceAssistant.processVoiceCommand(cmd);
          if (voiceStatusEl) voiceStatusEl.textContent = outcome.message;
          if (outcome.ok && voiceInputEl) voiceInputEl.value = '';
        } catch (err) {
          if (voiceStatusEl) voiceStatusEl.textContent = `Error: ${err.message}`;
          showToast(err.message);
        }
      });
    }

    document.getElementById('btn-push-sheet').addEventListener('click', () => pushToSheetBridge());
    document.getElementById('btn-pull-sheet').addEventListener('click', () => pullFromSheetBridge(false, false));

    document.getElementById('btn-copy-apps-script').addEventListener('click', () => {
      navigator.clipboard?.writeText(document.getElementById('apps-script-textarea').value);
      showToast('Copied Apps Script Web App code.');
    });

    document.getElementById('btn-copy-payload-json').addEventListener('click', () => {
      navigator.clipboard?.writeText(document.getElementById('payload-json-textarea').value);
      showToast('Copied live bridge payload JSON.');
    });

    document.getElementById('btn-transfer-chamber').addEventListener('click', () => {
      transferSelectedCutChamber();
    });

    document.getElementById('btn-edit-selected-cut').addEventListener('click', () => {
      const activeItems = state.items.filter((i) => i.status === 'active');
      const selected = activeItems.find((i) => i.id === state.selectedId) || activeItems[0];
      if (selected) openEditCutModal(selected.id);
    });

    document.getElementById('btn-prep-hang-workbench').addEventListener('click', () => {
      const cutId = document.getElementById('btn-prep-hang-workbench').dataset.cutId || state.selectedId;
      if (cutId) openPrepHangModal(cutId);
    });

    const prepHangModal = document.getElementById('prep-hang-modal');
    document.getElementById('btn-close-prep-hang-modal').addEventListener('click', closePrepHangModal);
    document.getElementById('btn-cancel-prep-hang-modal').addEventListener('click', closePrepHangModal);
    prepHangModal.addEventListener('click', (e) => {
      if (e.target === prepHangModal) closePrepHangModal();
    });

    document.getElementById('prep-hang-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const item = state.items.find((i) => i.id === prepHangCutId);
      if (!item) {
        closePrepHangModal();
        return;
      }

      const destZone = document.getElementById('prep-hang-zone').value;
      const shape = normalizeCutSilhouette(document.getElementById('prep-hang-shape').value, item.name);
      const hangWeight = parseFloat(document.getElementById('prep-hang-weight').value);
      const hangDate = document.getElementById('prep-hang-date').value || todayIsoDate();
      const tMin = parseFloat(document.getElementById('prep-hang-target-min').value);
      const tMax = parseFloat(document.getElementById('prep-hang-target-max').value);
      const hangNotes = document.getElementById('prep-hang-notes').value.trim();

      if (isNaN(hangWeight) || hangWeight <= 0) {
        showToast('Please enter a valid post-cure hang weight in grams.');
        return;
      }

      const isFerment = destZone === 'fermentation';
      const startTs = hangDate === todayIsoDate() ? nowIsoTimestamp() : `${hangDate}T08:00:00`;
      const minPct = Math.min(tMin || 30, tMax || 35);
      const maxPct = Math.max(tMin || 30, tMax || 35);

      item.stage = 'chamber';
      item.zone = destZone;
      item.cutType = shape;
      item.type = shape === 'tenderloin' ? 'tenderloin' : shape === 'salami' ? 'salami' : 'whole-muscle';
      item.location = isFerment
        ? `Fermentation Chamber (${state.fermentTempRange || '20–24°C'}, ${state.fermentHumidityRange || '85–90% RH'})`
        : `Curing Chamber (${state.curingTempRange || '10–15°C'}, ${state.curingHumidityRange || '70–80% RH'})`;

      const hasExistingChamberHistory = Array.isArray(item.history) && item.history.length > 0 && Number(item.startWeight) > 0;
      if (!hasExistingChamberHistory) {
        item.startDate = hangDate;
        item.startWeight = hangWeight;
        item.history = [
          {
            id: 'w-' + Date.now(),
            date: hangDate,
            weightGrams: hangWeight,
            note: hangNotes || `Hung after ${formatCureMethodName(item.cureMethod)}`,
          },
        ];
        item.currentWeight = hangWeight;
        item.lastLogged = hangDate;
      } else {
        item.startDate = item.chamberStartDate || item.startDate || hangDate;
        item.currentWeight = hangWeight;
        item.lastLogged = hangDate;
      }
      item.chamberStartDate = item.startDate;
      item.targetLossMin = minPct;
      item.targetLossMax = maxPct;
      item.idealLoss = +((minPct + maxPct) / 2).toFixed(2);
      item.sheetStatus = isFerment ? 'Fermenting' : 'Curing';
      if (hangNotes) item.notes = hangNotes;

      if (isFerment) {
        item.fermentationStartedAt = startTs;
        item.lastFermentationStartedAt = startTs;
      } else {
        item.fermentationStartedAt = '';
      }

      state.selectedId = item.id;
      closePrepHangModal();
      refreshPayloadPreview(`Hung "${item.name}" [${hangWeight}g] in ${isFerment ? 'Fermentation' : 'Curing'} Chamber`);
      renderAll();

      if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
        await pushToSheetBridge();
      }
    });

    const pullModal = document.getElementById('pull-action-modal');
    document.getElementById('btn-close-pull-modal').addEventListener('click', closePullActionModal);
    document.getElementById('btn-cancel-pull-modal').addEventListener('click', closePullActionModal);
    pullModal.addEventListener('click', (e) => {
      if (e.target === pullModal) closePullActionModal();
    });

    document.getElementById('pull-action-mode').addEventListener('change', () => {
      togglePullEqFields();
      const days = parseInt(document.getElementById('pull-eq-days')?.value, 10) || 7;
      const targetInput = document.getElementById('pull-eq-target-date');
      if (targetInput) {
        targetInput.value = formatOffsetIsoDate(Math.max(1, days));
      }
    });

    document.getElementById('pull-eq-days').addEventListener('input', (e) => {
      const days = parseInt(e.target.value, 10) || 7;
      const targetInput = document.getElementById('pull-eq-target-date');
      if (targetInput) {
        targetInput.value = formatOffsetIsoDate(Math.max(1, days));
      }
    });

    document.getElementById('pull-action-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const item = state.items.find((i) => i.id === pullingCutId);
      if (!item) {
        closePullActionModal();
        return;
      }

      const mode = document.getElementById('pull-action-mode').value;
      const days = parseInt(document.getElementById('pull-eq-days').value, 10) || 7;
      const readyDate = document.getElementById('pull-eq-target-date').value || formatOffsetIsoDate(Math.max(1, days));
      const notes = document.getElementById('pull-action-notes').value.trim();
      const latestW = getLatestCutWeight(item);

      if (mode === 'eq_mid_cure' || mode === 'eq_post_cure') {
        moveCutToFridgeWithLatestWeight(item, { mode, days, readyDate, notes });
        state.selectedId = item.id;
        closePullActionModal();
        refreshPayloadPreview(`Pulled "${item.name}" [${latestW}g] to EQ Fridge until ${readyDate}`);
        renderAll();
      } else {
        if (latestW > 0) item.currentWeight = latestW;
        item.status = 'completed';
        item.lastLogged = todayIsoDate();
        item.sheetStatus = 'Completed';
        if (notes) item.notes = notes;
        state.completedExpanded = true;
        const nextActive = state.items.find((i) => i.status === 'active');
        state.selectedId = nextActive ? nextActive.id : '';
        closePullActionModal();
        refreshPayloadPreview(`Pulled & completed "${item.name}" [${latestW}g]`);
        renderAll();
      }

      if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
        await pushToSheetBridge();
      }
    });

    const editFridgeModal = document.getElementById('edit-fridge-modal');
    document.getElementById('btn-close-edit-fridge-modal').addEventListener('click', closeEditFridgeModal);
    document.getElementById('btn-cancel-edit-fridge-modal').addEventListener('click', closeEditFridgeModal);
    editFridgeModal.addEventListener('click', (e) => {
      if (e.target === editFridgeModal) closeEditFridgeModal();
    });

    document.getElementById('edit-fridge-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const item = state.items.find((i) => i.id === editingFridgeCutId);
      if (!item) {
        closeEditFridgeModal();
        return;
      }

      const nextName = document.getElementById('edit-fridge-name').value.trim();
      const nextMethod = document.getElementById('edit-fridge-method').value;
      const nextShape = normalizeCutSilhouette(document.getElementById('edit-fridge-shape').value, nextName);
      const nextStart = document.getElementById('edit-fridge-start-date').value || item.startDate || todayIsoDate();
      const nextReady = document.getElementById('edit-fridge-ready-date').value || item.readyDate || '';
      const nextMeatW = parseFloat(document.getElementById('edit-fridge-green-weight').value);
      const nextWaterW = parseFloat(document.getElementById('edit-fridge-water-weight').value);
      const nextNotes = document.getElementById('edit-fridge-notes').value.trim();

      if (nextName) item.name = nextName;
      item.cureMethod = nextMethod;
      item.cutType = nextShape;
      item.type = nextShape === 'tenderloin' ? 'tenderloin' : nextShape === 'salami' ? 'salami' : 'whole-muscle';
      item.startDate = nextStart;
      item.readyDate = nextReady;
      if (!isNaN(nextMeatW) && nextMeatW > 0) {
        item.greenWeightGrams = nextMeatW;
        item.currentWeight = nextMeatW;
      } else {
        item.greenWeightGrams = 0;
      }
      item.brineWaterGrams = !isNaN(nextWaterW) && nextWaterW > 0 ? nextWaterW : 0;
      item.notes = nextNotes;

      closeEditFridgeModal();
      refreshPayloadPreview(`Updated EQ fridge cut "${item.name}"`);
      renderAll();

      if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
        await pushToSheetBridge();
      }
    });

    const editCutModal = document.getElementById('edit-cut-modal');
    document.getElementById('btn-close-edit-cut-modal').addEventListener('click', closeEditCutModal);
    document.getElementById('btn-cancel-edit-cut-modal').addEventListener('click', closeEditCutModal);
    editCutModal.addEventListener('click', (e) => {
      if (e.target === editCutModal) closeEditCutModal();
    });

    document.getElementById('edit-cut-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const item = state.items.find((i) => i.id === editingCutId);
      if (!item) {
        closeEditCutModal();
        return;
      }

      const nextName = document.getElementById('edit-cut-name').value.trim();
      const nextShape = normalizeCutSilhouette(document.getElementById('edit-cut-shape').value, nextName);
      const nextStartWeight = parseFloat(document.getElementById('edit-cut-start-weight').value);
      const nextStartDate = document.getElementById('edit-cut-start-date').value;
      const nextMin = parseFloat(document.getElementById('edit-cut-target-min').value);
      const nextMax = parseFloat(document.getElementById('edit-cut-target-max').value);
      const nextNotes = document.getElementById('edit-cut-notes').value.trim();

      if (!nextName || isNaN(nextStartWeight) || nextStartWeight <= 0) return;

      item.name = nextName;
      item.cutType = nextShape;
      item.type = nextShape === 'tenderloin' ? 'tenderloin' : nextShape === 'salami' ? 'salami' : 'whole-muscle';
      item.startWeight = nextStartWeight;
      if (nextStartDate) {
        item.startDate = nextStartDate;
        if (item.zone === 'fermentation') {
          const prevTime = toDatetimeLocalValue(item.fermentationStartedAt || item.lastFermentationStartedAt);
          const timePart = prevTime ? prevTime.slice(10) : 'T08:00';
          item.fermentationStartedAt = `${nextStartDate}${timePart}:00`;
          item.lastFermentationStartedAt = item.fermentationStartedAt;
        }
      }
      if (!isNaN(nextMin) && !isNaN(nextMax)) {
        item.targetLossMin = Math.min(nextMin, nextMax);
        item.targetLossMax = Math.max(nextMin, nextMax);
        item.idealLoss = +((item.targetLossMin + item.targetLossMax) / 2).toFixed(2);
      }
      item.notes = nextNotes;
      recalculateCutFromHistory(item);

      closeEditCutModal();
      refreshPayloadPreview(`Updated cut "${item.name}"`);
      renderAll();

      if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
        await pushToSheetBridge();
      }
    });

    const fermModal = document.getElementById('ferment-date-modal');
    document.getElementById('btn-close-ferment-date-modal').addEventListener('click', closeFermentDateModal);
    document.getElementById('btn-cancel-ferment-date-modal').addEventListener('click', closeFermentDateModal);
    fermModal.addEventListener('click', (e) => {
      if (e.target === fermModal) closeFermentDateModal();
    });

    document.getElementById('ferment-date-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = document.getElementById('modal-ferment-start-input');
      const cutId = input.dataset.cutId;
      const rawVal = input.value;
      const item = state.items.find((i) => i.id === cutId);
      if (item && rawVal) {
        const fullIso = rawVal.length === 16 ? `${rawVal}:00` : rawVal;
        item.fermentationStartedAt = fullIso;
        item.lastFermentationStartedAt = fullIso;
        item.startDate = rawVal.slice(0, 10);
        refreshPayloadPreview(`Updated fermentation start time for "${item.name}"`);
        renderAll();
        closeFermentDateModal();
        if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
          await pushToSheetBridge();
        }
        return;
      }
      closeFermentDateModal();
    });

    document.getElementById('btn-delete-selected-cut').addEventListener('click', () => {
      const cutId = document.getElementById('btn-delete-selected-cut').dataset.cutId || state.selectedId;
      if (cutId) requestDeleteCutModal(cutId);
    });

    const delModal = document.getElementById('delete-cut-modal');
    document.getElementById('btn-close-delete-cut-modal').addEventListener('click', closeDeleteCutModal);
    document.getElementById('btn-cancel-delete-cut-modal').addEventListener('click', closeDeleteCutModal);
    delModal.addEventListener('click', (e) => {
      if (e.target === delModal) closeDeleteCutModal();
    });

    document.getElementById('btn-confirm-delete-cut').addEventListener('click', async () => {
      const action = pendingDeleteAction;
      const fallbackCutId = state.selectedId;
      closeDeleteCutModal();
      if (typeof action === 'function') {
        await action();
      } else if (fallbackCutId) {
        const idx = state.items.findIndex((i) => i.id === fallbackCutId);
        if (idx !== -1) {
          const removedCut = state.items[idx];
          state.items.splice(idx, 1);
          const nextActive = state.items.find((i) => i.status === 'active');
          state.selectedId = nextActive ? nextActive.id : '';
          await commitStateChange(`Deleted cut "${removedCut.name}"`);
        }
      }
    });

    document.getElementById('weight-item-select').addEventListener('change', (e) => {
      state.selectedId = e.target.value;
      renderInspector();
      renderChamberRacks();
    });

    document.getElementById('new-weight-input').addEventListener('input', () => {
      const activeItems = state.items.filter((i) => i.status === 'active' && !isFridgeItem(i));
      const selected = activeItems.find((i) => i.id === state.selectedId) || activeItems[0];
      updateLossPreview(selected);
    });

    document.getElementById('log-date-input').value = todayIsoDate();

    document.getElementById('weight-logger-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const activeItems = state.items.filter((i) => i.status === 'active' && !isFridgeItem(i));
      const selected = activeItems.find((i) => i.id === state.selectedId) || activeItems[0];
      if (!selected) return;

      const newWeight = parseFloat(document.getElementById('new-weight-input').value);
      const logDate = document.getElementById('log-date-input').value || todayIsoDate();
      const note = document.getElementById('log-note-input').value.trim();

      if (isNaN(newWeight) || newWeight <= 0) {
        showToast('Please enter a valid weight in grams.');
        return;
      }

      selected.currentWeight = newWeight;
      selected.lastLogged = logDate;
      if (!Array.isArray(selected.history)) selected.history = [];
      selected.history.push({
        id: 'w-' + Date.now(),
        date: logDate,
        weightGrams: newWeight,
        note: note || 'Logged weight update',
      });

      document.getElementById('log-note-input').value = '';
      refreshPayloadPreview(`Logged [${newWeight}g] for "${selected.name}" on ${logDate}`);
      renderAll();

      if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
        await pushToSheetBridge();
      }
    });

    document.getElementById('btn-mark-completed').addEventListener('click', async () => {
      const activeItems = state.items.filter((i) => i.status === 'active');
      const selected = activeItems.find((i) => i.id === state.selectedId) || activeItems[0];
      if (!selected) return;

      if (isFridgeItem(selected)) {
        await completeFridgeCutWithoutHanging(selected.id);
        return;
      }

      openPullActionModal(selected, 'finish_complete');
    });

    document.getElementById('toggle-completed-btn').addEventListener('click', () => {
      state.completedExpanded = !state.completedExpanded;
      renderCompletedList();
    });

    const editLogModal = document.getElementById('edit-log-modal');
    document.getElementById('btn-close-edit-log-modal').addEventListener('click', closeEditLogModal);
    document.getElementById('btn-cancel-edit-log-modal').addEventListener('click', closeEditLogModal);
    editLogModal.addEventListener('click', (e) => {
      if (e.target === editLogModal) closeEditLogModal();
    });

    document.getElementById('edit-log-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!editingLogContext) return;
      const { itemId, index } = editingLogContext;
      const item = state.items.find((i) => i.id === itemId);
      if (!item || !Array.isArray(item.history) || !item.history[index]) {
        closeEditLogModal();
        return;
      }

      const updatedWeight = parseFloat(document.getElementById('edit-log-weight').value);
      const updatedDate = document.getElementById('edit-log-date').value || item.startDate || todayIsoDate();
      const updatedNote = document.getElementById('edit-log-note').value.trim();

      if (isNaN(updatedWeight) || updatedWeight <= 0) {
        showToast('Please enter a valid weight in grams.');
        return;
      }

      item.history[index] = {
        ...item.history[index],
        weightGrams: updatedWeight,
        date: updatedDate,
        note: updatedNote,
      };

      recalculateCutFromHistory(item);
      closeEditLogModal();
      refreshPayloadPreview(`Updated log entry to [${updatedWeight}g] for "${item.name}"`);
      renderAll();

      if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
        await pushToSheetBridge();
      }
    });

    const addModal = document.getElementById('add-batch-modal');
    const zoneSelect = document.getElementById('batch-zone');
    const presetSelect = document.getElementById('batch-preset-select');

    document.getElementById('btn-open-add-modal').addEventListener('click', () => {
      zoneSelect.value = 'fridge';
      document.getElementById('batch-cure-method').value = 'eq_vacuum';
      document.getElementById('batch-fridge-start-date').value = todayIsoDate();
      document.getElementById('batch-fridge-ready-date').value = formatOffsetIsoDate(7);
      document.getElementById('batch-start-date').value = todayIsoDate();
      document.getElementById('batch-target-min').value = 30;
      document.getElementById('batch-target-max').value = 35;
      document.getElementById('batch-start-weight').value = '';
      document.getElementById('calc-meat-g').value = '';
      document.getElementById('calc-water-g').value = '';
      document.getElementById('calc-salt-pct').value = '2.5';
      document.getElementById('calc-cure-pct').value = '0.25';
      document.getElementById('calc-sugar-pct').value = '0.5';
      if (presetSelect) presetSelect.value = '';
      document.getElementById('batch-name').value = '';
      toggleAddModalStageFields();
      updateModalTargetPreview();
      updateSaltCalculatorPreview();
      addModal.classList.remove('hidden');
      addModal.classList.add('flex');
      document.getElementById('batch-name').focus();
    });

    const closeAddModal = () => {
      addModal.classList.add('hidden');
      addModal.classList.remove('flex');
    };

    document.getElementById('btn-close-add-modal').addEventListener('click', closeAddModal);
    document.getElementById('btn-cancel-add-modal').addEventListener('click', closeAddModal);
    addModal.addEventListener('click', (e) => {
      if (e.target === addModal) closeAddModal();
    });

    zoneSelect.addEventListener('change', () => {
      toggleAddModalStageFields();
      if (zoneSelect.value === 'fermentation') {
        document.getElementById('batch-target-min').value = 30;
        document.getElementById('batch-target-max').value = 35;
      }
      updateModalTargetPreview();
    });

    if (presetSelect) {
      presetSelect.addEventListener('change', () => {
        const chosenName = presetSelect.value;
        const chosenOpt = presetSelect.options[presetSelect.selectedIndex];
        const mappedShape = chosenOpt ? chosenOpt.getAttribute('data-shape') : '';
        if (chosenName) {
          document.getElementById('batch-name').value = chosenName;
          if (mappedShape) {
            document.getElementById('batch-type').value = mappedShape;
          }
        }
      });
    }

    document.getElementById('btn-ready-plus-7d').addEventListener('click', () => {
      const startVal = document.getElementById('batch-fridge-start-date').value || todayIsoDate();
      const baseDate = parseIsoDateOnly(startVal) || new Date();
      baseDate.setDate(baseDate.getDate() + 7);
      document.getElementById('batch-fridge-ready-date').value =
        `${baseDate.getFullYear()}-${pad2(baseDate.getMonth() + 1)}-${pad2(baseDate.getDate())}`;
    });

    ['calc-meat-g', 'calc-water-g', 'calc-salt-pct', 'calc-cure-pct', 'calc-sugar-pct'].forEach((id) => {
      document.getElementById(id)?.addEventListener('input', () => {
        updateSaltCalculatorPreview();
        const meatVal = parseFloat(document.getElementById('calc-meat-g').value);
        const startWEl = document.getElementById('batch-start-weight');
        if (startWEl && !isNaN(meatVal) && meatVal > 0 && !startWEl.value) {
          startWEl.value = String(meatVal);
          updateModalTargetPreview();
        }
      });
    });

    document.getElementById('btn-append-calc-notes').addEventListener('click', () => {
      const summary = computeSaltCalculatorSummary();
      if (summary.totalMass <= 0) {
        showToast('Enter meat weight (g) first.');
        return;
      }
      const notesEl = document.getElementById('batch-notes');
      notesEl.value = notesEl.value.trim() ? `${notesEl.value.trim()} | ${summary.text}` : summary.text;
      showToast('Copied equilibrium salt/cure calculation to Notes.');
    });

    ['batch-start-weight', 'batch-target-min', 'batch-target-max'].forEach((id) => {
      document.getElementById(id).addEventListener('input', updateModalTargetPreview);
    });

    document.getElementById('add-batch-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const name = (document.getElementById('batch-name')?.value || '').trim();
        const zone = document.getElementById('batch-zone')?.value || 'fridge';
        const shape = normalizeCutSilhouette(document.getElementById('batch-type')?.value, name);
        const notes = (document.getElementById('batch-notes')?.value || '').trim();

        if (!name) {
          showToast('Please enter a cut name.');
          return;
        }

        if (zone === 'fridge') {
          const cureMethod = document.getElementById('batch-cure-method')?.value || 'eq_vacuum';
          const startDate = document.getElementById('batch-fridge-start-date')?.value || todayIsoDate();
          const readyDate = document.getElementById('batch-fridge-ready-date')?.value || formatOffsetIsoDate(7);
          const calcMeat = parseFloat(document.getElementById('calc-meat-g')?.value);
          const calcWater = parseFloat(document.getElementById('calc-water-g')?.value);
          const typedStartW = parseFloat(document.getElementById('batch-start-weight')?.value);
          const greenW = (!isNaN(calcMeat) && calcMeat > 0)
            ? calcMeat
            : ((!isNaN(typedStartW) && typedStartW > 0) ? typedStartW : 0);
          const brineW = (!isNaN(calcWater) && calcWater > 0) ? calcWater : 0;

          const newFridgeItem = {
            id: 'cut-' + Date.now(),
            name,
            stage: 'fridge',
            zone: 'fridge',
            cureMethod,
            readyDate,
            greenWeightGrams: greenW,
            brineWaterGrams: brineW,
            location: 'EQ Fridge (2–4°C)',
            cutType: shape,
            type: shape === 'tenderloin' ? 'tenderloin' : shape === 'salami' ? 'salami' : 'whole-muscle',
            startDate,
            fermentationStartedAt: '',
            lastFermentationStartedAt: '',
            startWeight: 0,
            currentWeight: greenW,
            lastLogged: startDate,
            targetLossMin: 30,
            targetLossMax: 35,
            idealLoss: 32.5,
            status: 'active',
            sheetStatus: 'Fridge Curing',
            notes: notes || `${formatCureMethodName(cureMethod)} in EQ fridge`,
            history: [],
          };

          state.items.push(newFridgeItem);
          state.selectedId = newFridgeItem.id;
          closeAddModal();
          document.getElementById('add-batch-form').reset();
          toggleAddModalStageFields();
          refreshPayloadPreview(`Added "${name}" to EQ Fridge [${formatCureMethodName(cureMethod)}]`);
          renderAll();

          if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
            await pushToSheetBridge();
          }
          return;
        }

        const startDate = document.getElementById('batch-start-date')?.value || todayIsoDate();
        const startWeight = parseFloat(document.getElementById('batch-start-weight')?.value);
        const tMin = parseFloat(document.getElementById('batch-target-min')?.value);
        const tMax = parseFloat(document.getElementById('batch-target-max')?.value);

        if (isNaN(startWeight) || startWeight <= 0) {
          showToast('Please enter a valid initial weight in grams.');
          return;
        }

        const isFerment = zone === 'fermentation';
        const fermStartIso = isFerment ? nowIsoTimestamp() : '';
        const minLoss = Math.min(tMin || 30, tMax || 35);
        const maxLoss = Math.max(tMin || 30, tMax || 35);

        const newItem = {
          id: 'cut-' + Date.now(),
          name,
          stage: 'chamber',
          zone,
          cureMethod: '',
          readyDate: '',
          greenWeightGrams: 0,
          brineWaterGrams: 0,
          location: isFerment
            ? `Fermentation Chamber (${state.fermentTempRange || '20–24°C'}, ${state.fermentHumidityRange || '85–90% RH'})`
            : `Curing Chamber (${state.curingTempRange || '10–15°C'}, ${state.curingHumidityRange || '70–80% RH'})`,
          cutType: shape,
          type: shape === 'tenderloin' ? 'tenderloin' : shape === 'salami' ? 'salami' : 'whole-muscle',
          startDate,
          fermentationStartedAt: fermStartIso,
          lastFermentationStartedAt: fermStartIso,
          startWeight,
          currentWeight: startWeight,
          lastLogged: startDate,
          targetLossMin: minLoss,
          targetLossMax: maxLoss,
          idealLoss: +((minLoss + maxLoss) / 2).toFixed(2),
          status: 'active',
          sheetStatus: isFerment ? 'Fermenting' : 'Curing',
          notes: notes || (isFerment ? 'Started in fermentation chamber (48–72h)' : 'Added to curing chamber'),
          history: [
            {
              id: 'w-' + Date.now(),
              date: startDate,
              weightGrams: startWeight,
              note: 'Initial weight logged',
            },
          ],
        };

        state.items.push(newItem);
        state.selectedId = newItem.id;

        closeAddModal();
        document.getElementById('add-batch-form').reset();
        toggleAddModalStageFields();
        refreshPayloadPreview(`Added "${name}" [${startWeight}g] to ${isFerment ? 'Fermentation' : 'Curing'} Chamber`);
        renderAll();

        if (bridgeCfg.autoPush && bridgeCfg.bridgeUrl) {
          await pushToSheetBridge();
        }
      } catch (err) {
        console.error('Add cut submit failed:', err);
        showToast(`Add Cut error: ${err.message}`);
      }
    });

    document.getElementById('btn-reset-defaults').addEventListener('click', () => {
      pullFromSheetBridge(false, true);
    });

    document.getElementById('toast-close').addEventListener('click', () => {
      document.getElementById('toast-banner').classList.add('hidden');
    });

    bindPointerDragListeners();
  }

  document.addEventListener('DOMContentLoaded', () => {
    bindEvents();
    renderAll();
    setupBridgePolling();
    if (bridgeCfg.bridgeUrl) {
      pullFromSheetBridge(true, false);
    }
  });
})();
