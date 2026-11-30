// Push-to-Talk Speech-to-Text + Text-to-Speech + Local Command Parser + Gemini Fallback
function createVoiceWeightAssistant({
  getState,
  getBridgeCfg,
  getLatestCutWeight,
  isFridgeItem,
  moveCutToFridgeWithLatestWeight,
  todayIsoDate,
  formatOffsetIsoDate,
  nowIsoTimestamp,
  commitStateChange,
  showToast,
}) {
  const GEMINI_KEY_STORAGE = 'curing_chamber_gemini_api_key_v1';
  const GEMINI_MODEL_STORAGE = 'curing_chamber_gemini_model_v1';
  const TTS_ENABLED_STORAGE = 'curing_chamber_voice_tts_enabled_v1';
  const AI_ONLY_STORAGE = 'curing_chamber_voice_ai_only_v1';
  const AI_FALLBACK_STORAGE = 'curing_chamber_voice_ai_fallback_v1';
  const DEFAULT_MODEL = 'gemini-2.5-flash';

  let recognition = null;
  let isListening = false;
  let manualStopRequested = false;
  let silenceTimer = null;
  let finalizedTranscript = '';
  let latestTranscript = '';
  let activeCallbacks = { onTranscript: null, onStatusChange: null };
  let pendingConfirmation = null;
  let pendingSlot = null;

  function isSpeechOutputEnabled() {
    const saved = localStorage.getItem(TTS_ENABLED_STORAGE);
    return saved === null ? true : saved === 'true';
  }

  function setSpeechOutputEnabled(enabled) {
    localStorage.setItem(TTS_ENABLED_STORAGE, enabled ? 'true' : 'false');
    if (!enabled && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  function isAiOnly() {
    return localStorage.getItem(AI_ONLY_STORAGE) === 'true';
  }

  function setAiOnly(enabled) {
    localStorage.setItem(AI_ONLY_STORAGE, enabled ? 'true' : 'false');
  }

  function isAiFallbackEnabled() {
    return localStorage.getItem(AI_FALLBACK_STORAGE) === 'true';
  }

  function setAiFallbackEnabled(enabled) {
    localStorage.setItem(AI_FALLBACK_STORAGE, enabled ? 'true' : 'false');
  }

  function speak(text, { force = false } = {}) {
    const clean = String(text || '').trim();
    if (!clean) return;
    if (!force && !isSpeechOutputEnabled()) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(clean);
      utterance.lang = 'en-US';
      utterance.rate = 1.02;
      utterance.pitch = 1.0;
      window.speechSynthesis.speak(utterance);
    } catch (err) {
      console.warn('Speech synthesis error:', err);
    }
  }

  function loadGeminiConfig() {
    return {
      apiKey: (localStorage.getItem(GEMINI_KEY_STORAGE) || '').trim(),
      model: (localStorage.getItem(GEMINI_MODEL_STORAGE) || DEFAULT_MODEL).trim() || DEFAULT_MODEL,
    };
  }

  function saveGeminiConfig(apiKey, model) {
    if (typeof apiKey === 'string') {
      localStorage.setItem(GEMINI_KEY_STORAGE, apiKey.trim());
    }
    if (typeof model === 'string') {
      localStorage.setItem(GEMINI_MODEL_STORAGE, (model.trim() || DEFAULT_MODEL));
    }
  }

  function getActiveCutCandidates() {
    const state = getState();
    return (state.items || [])
      .filter((item) => item && item.status === 'active')
      .map((item) => {
        const fridge = typeof isFridgeItem === 'function'
          ? isFridgeItem(item)
          : (item.stage === 'fridge' || item.zone === 'fridge');
        return {
          id: item.id,
          name: item.name,
          stage: fridge ? 'fridge' : 'chamber',
          zone: fridge ? 'fridge' : (item.zone || 'curing'),
          cureMethod: item.cureMethod || '',
          startWeightGrams: Number(item.startWeight) || 0,
          greenWeightGrams: Number(item.greenWeightGrams) || 0,
          currentWeightGrams: Number(getLatestCutWeight(item)) || 0,
          readyDate: item.readyDate || '',
          lastLogged: item.lastLogged || item.startDate || '',
        };
      });
  }

  function getSelectedActiveCut(candidates) {
    const state = typeof getState === 'function' ? getState() : null;
    const selectedId = state?.selectedId;
    if (!selectedId || !Array.isArray(candidates)) return null;
    return candidates.find((c) => c.id === selectedId) || null;
  }

  function buildToolsDeclaration() {
    return [
      {
        functionDeclarations: [
          {
            name: 'create_cut',
            description:
              'Creates a new active charcuterie cut with a name and optional starting weight in grams, cure method, and zone.',
            parameters: {
              type: 'OBJECT',
              properties: {
                name: {
                  type: 'STRING',
                  description: 'Name of the new cut (e.g., Pork Tenderloin, Coppa, Salami, Salmon).',
                },
                startWeightGrams: {
                  type: 'NUMBER',
                  description: 'Starting weight in grams.',
                },
                cureMethod: {
                  type: 'STRING',
                  description: 'Cure method code such as dry_cure, wet_brine, or eq_vacuum.',
                },
                targetZone: {
                  type: 'STRING',
                  enum: ['curing', 'fermentation', 'fridge'],
                  description: 'Initial zone: curing, fermentation, or fridge.',
                },
                days: {
                  type: 'NUMBER',
                  description: 'Optional EQ fridge days when targetZone is fridge.',
                },
              },
              required: ['name'],
            },
          },
          {
            name: 'delete_weight_log',
            description:
              'Removes a specific weight log entry or the most recent weight log entry for an active cut.',
            parameters: {
              type: 'OBJECT',
              properties: {
                cutId: {
                  type: 'STRING',
                  description: 'Exact id of the matching active cut from the provided candidates.',
                },
                weightGrams: {
                  type: 'NUMBER',
                  description: 'Optional specific weight in grams of the log entry to remove.',
                },
              },
              required: ['cutId'],
            },
          },
          {
            name: 'log_cut_weight',
            description:
              'Logs a new weight measurement in grams for an active cut in the curing or fermentation chamber.',
            parameters: {
              type: 'OBJECT',
              properties: {
                cutId: {
                  type: 'STRING',
                  description: 'Exact id of the matching active cut from the provided candidates.',
                },
                weightGrams: {
                  type: 'NUMBER',
                  description: 'New measured weight in grams (must be greater than 0).',
                },
                date: {
                  type: 'STRING',
                  description: 'ISO date YYYY-MM-DD for the weighing. Defaults to today if omitted.',
                },
                note: {
                  type: 'STRING',
                  description: 'Optional short note from the user command.',
                },
              },
              required: ['cutId', 'weightGrams'],
            },
          },
          {
            name: 'move_cut_zone',
            description:
              'Moves an active cut between curing chamber, fermentation chamber, or EQ fridge.',
            parameters: {
              type: 'OBJECT',
              properties: {
                cutId: {
                  type: 'STRING',
                  description: 'Exact id of the matching active cut from the provided candidates.',
                },
                targetZone: {
                  type: 'STRING',
                  enum: ['curing', 'fermentation', 'fridge'],
                  description: 'Destination zone: curing chamber, fermentation chamber, or fridge.',
                },
                hangWeightGrams: {
                  type: 'NUMBER',
                  description: 'Optional weight in grams when hanging an EQ fridge cut into curing or fermentation.',
                },
                days: {
                  type: 'NUMBER',
                  description: 'Number of days in EQ fridge when moving to fridge (defaults to 7).',
                },
                note: {
                  type: 'STRING',
                  description: 'Optional note for the transition.',
                },
              },
              required: ['cutId', 'targetZone'],
            },
          },
          {
            name: 'edit_cut_details',
            description:
              'Updates cut metadata such as name, notes, target loss range, or startWeightGrams.',
            parameters: {
              type: 'OBJECT',
              properties: {
                cutId: {
                  type: 'STRING',
                  description: 'Exact id of the matching active cut from the provided candidates.',
                },
                name: {
                  type: 'STRING',
                  description: 'Updated name for the cut.',
                },
                notes: {
                  type: 'STRING',
                  description: 'Updated notes text for the cut.',
                },
                targetMinLossPct: {
                  type: 'NUMBER',
                  description: 'Updated minimum target weight loss percentage.',
                },
                targetMaxLossPct: {
                  type: 'NUMBER',
                  description: 'Updated maximum target weight loss percentage.',
                },
                startWeightGrams: {
                  type: 'NUMBER',
                  description: 'Updated starting weight in grams (requires manual confirmation).',
                },
              },
              required: ['cutId'],
            },
          },
          {
            name: 'select_cut',
            description:
              'Selects an active cut in the inspector and scrolls to the weight logger.',
            parameters: {
              type: 'OBJECT',
              properties: {
                cutId: {
                  type: 'STRING',
                  description: 'Exact id of the matching active cut from the provided candidates.',
                },
              },
              required: ['cutId'],
            },
          },
          {
            name: 'request_delete_cut',
            description:
              'Opens the manual delete confirmation modal for an active cut so the user can manually confirm deletion.',
            parameters: {
              type: 'OBJECT',
              properties: {
                cutId: {
                  type: 'STRING',
                  description: 'Exact id of the matching active cut from the provided candidates.',
                },
              },
              required: ['cutId'],
            },
          },
        ],
      },
    ];
  }

  function findActiveCutById(cutId) {
    const state = getState();
    const id = String(cutId || '').trim();
    if (!id) return null;
    return (state.items || []).find((item) => item && item.id === id && item.status === 'active') || null;
  }

  function singularizeWord(w) {
    if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
    if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
    return w;
  }

  const STT_ALIASES = {
    copper: 'coppa',
    copa: 'coppa',
    kopa: 'coppa',
    copas: 'coppa',
    coppas: 'coppa',
    tenderline: 'tenderloin',
    'tender line': 'tenderloin',
  };

  function normalizeTextForMatch(raw, { applySttAliases = true } = {}) {
    let cleaned = String(raw || '')
      .toLowerCase()
      .replace(/['’]s\b/g, '')
      .replace(/[^a-z0-9\s-]/g, ' ');

    if (applySttAliases) {
      for (const [alias, canonical] of Object.entries(STT_ALIASES)) {
        const pattern = new RegExp(`\\b${alias.replace(/\s+/g, '\\s+')}\\b`, 'gi');
        cleaned = cleaned.replace(pattern, canonical);
      }
    }

    return cleaned
      .split(/\s+/)
      .filter(Boolean)
      .map(singularizeWord)
      .join(' ')
      .trim();
  }

  function normalizeCureMethodCode(rawCure, hasVacuum = false) {
    const s = String(rawCure || '').trim().toLowerCase();
    if (!s && !hasVacuum) return '';
    if (s === 'wet_brine' || /\b(?:brine|wet\s*cur(?:e|ing)?)\b/.test(s)) {
      return 'wet_brine';
    }
    if (s === 'dry_cure' || /\b(?:dry\s*salt(?:\s*cur(?:e|ing)?)?|dry\s*cur(?:e|ing)?|dry)\b/.test(s)) {
      return 'dry_cure';
    }
    if (s === 'eq_vacuum' || /\b(?:eq|equilibrium|vacuum)\b/.test(s) || hasVacuum) {
      return 'eq_vacuum';
    }
    return '';
  }

  function isSalamiCutName(nameText) {
    return /\b(?:salami|salumi|saucisson|chorizo|soppressata|nduja|n'duja|pepperoni|fuet|cacciatore)\b/i.test(
      String(nameText || '')
    );
  }

  function resolveDefaultZoneForCut({
    explicitZone = '',
    cureMethod = '',
    hasVacuum = false,
    startWeightGrams = 0,
    cutName = '',
  }) {
    if (explicitZone) return explicitZone;
    const w = Number(startWeightGrams) || 0;
    const hasFridgeCureMethod = Boolean(normalizeCureMethodCode(cureMethod, hasVacuum));
    if (hasFridgeCureMethod || hasVacuum || w <= 0) {
      return 'fridge';
    }
    return isSalamiCutName(cutName) ? 'fermentation' : 'curing';
  }

  function matchActiveCutLocally(rawText, candidates) {
    if (!Array.isArray(candidates) || !candidates.length) return null;

    const rawLower = String(rawText || '').toLowerCase();
    const idExplicitMatch = rawLower.match(/(?:cut\s*id|id|#)\s*[:=]?\s*([a-z0-9_-]+)/i);
    if (idExplicitMatch) {
      const token = idExplicitMatch[1].toLowerCase();
      const byExplicit = candidates.find(
        (c) => String(c.id).toLowerCase() === token || String(c.id).toLowerCase().endsWith(token)
      );
      if (byExplicit) return { cut: byExplicit, ambiguous: false, viaId: true };
    }

    const bySubstringId = candidates.find((c) => {
      const cid = String(c.id || '').toLowerCase();
      return cid.length >= 4 && rawLower.includes(cid);
    });
    if (bySubstringId) return { cut: bySubstringId, ambiguous: false, viaId: true };

    const normCmd = normalizeTextForMatch(rawText);
    const cmdWords = new Set(normCmd.split(' ').filter((w) => w.length >= 2));
    const wantsStartWeight = /\b(?:start|started|starting|initial|green)\b/i.test(rawLower);
    const wantsCurrentWeight = /\b(?:current|currently|now|weighs|latest)\b/i.test(rawLower);

    const scored = candidates.map((c) => {
      const normName = normalizeTextForMatch(c.name);
      const nameWords = normName.split(' ').filter((w) => w.length >= 2);
      let score = 0;

      if (normName && normCmd.includes(normName)) {
        score += 100 + normName.length;
      }

      for (const nw of nameWords) {
        if (cmdWords.has(nw)) {
          score += 20;
        } else if (nw.length >= 3 && normCmd.includes(nw)) {
          score += 10;
        }
      }

      const nums = Array.from(rawLower.matchAll(/\b(\d{2,5}(?:\.\d+)?)\b/g)).map((m) => Number(m[1]));
      for (const n of nums) {
        if (!n || isNaN(n)) continue;
        const matchesStart =
          Math.abs((Number(c.startWeightGrams) || 0) - n) < 0.5 ||
          Math.abs((Number(c.greenWeightGrams) || 0) - n) < 0.5;
        const matchesCurrent = Math.abs((Number(c.currentWeightGrams) || 0) - n) < 0.5;

        if (matchesStart && matchesCurrent) {
          score += 65;
        } else if (matchesStart) {
          score += wantsStartWeight ? 85 : wantsCurrentWeight ? 40 : 60;
        } else if (matchesCurrent) {
          score += wantsCurrentWeight ? 85 : wantsStartWeight ? 35 : 60;
        }
      }

      if (/\bin\s+(?:the\s+)?(?:eq\s*)?fridge\b/i.test(rawLower) && c.zone === 'fridge') {
        score += 30;
      }
      if (/\bin\s+(?:the\s+)?curing(?:\s*chamber)?\b/i.test(rawLower) && c.zone === 'curing') {
        score += 30;
      }
      if (/\bin\s+(?:the\s+)?fermentation(?:\s*chamber)?\b/i.test(rawLower) && c.zone === 'fermentation') {
        score += 30;
      }

      return { cut: c, score };
    });

    scored.sort((a, b) => b.score - a.score);
    if (!scored[0] || scored[0].score <= 0) return null;

    const topScore = scored[0].score;
    const topMatches = scored.filter((s) => s.score === topScore);
    if (topMatches.length > 1) {
      return { cut: null, ambiguous: true, matches: topMatches.map((m) => m.cut) };
    }

    return { cut: scored[0].cut, ambiguous: false, viaId: false };
  }

  function parseCreateCutLocally(rawText) {
    let body = String(rawText || '')
      .replace(/^\s*(?:create|add|new)\s+(?:a\s+|new\s+)?(?:cut\s+)?(?:called\s+|named\s+)?/i, '')
      .replace(/['’]s\b/gi, '')
      .trim();

    if (!body) return null;

    let explicitZone = '';
    const zoneMatch = body.match(
      /\b(?:in|to|into)\s+(?:the\s+)?(curing(?:\s*chamber)?|fermentation(?:\s*chamber)?|ferment|eq\s*fridge|fridge)\b/i
    );
    if (zoneMatch) {
      const zr = String(zoneMatch[1] || zoneMatch[0] || '').toLowerCase();
      if (/ferment/.test(zr)) explicitZone = 'fermentation';
      else if (/fridge/.test(zr)) explicitZone = 'fridge';
      else explicitZone = 'curing';
      body = body.replace(zoneMatch[0], ' ').trim();
    }

    const daysMatch = body.match(/\b(?:for\s+)?(\d+)\s*days?\b/i);
    const days = daysMatch ? Math.max(1, parseInt(daysMatch[1], 10) || 7) : 7;
    if (daysMatch) {
      body = body.replace(daysMatch[0], ' ').trim();
    }

    const hasVacuum = /\bvacuum\b/i.test(body);
    if (hasVacuum) {
      body = body.replace(/\b(?:in\s+(?:a\s+)?)?vacuum\b/gi, ' ').trim();
    }

    let cureMethod = '';
    const cureMatch = body.match(
      /\b(?:wet\s*brine|wet\s*cur(?:e|ing)|cure\s*brine|brine|dry\s*salt(?:\s*cur(?:e|ing))?|dry\s*cur(?:e|ing)|equilibrium(?:\s*cur(?:e|ing))?|eq\s*cur(?:e|ing)|eq|dry)\b/i
    );
    if (cureMatch) {
      const cr = String(cureMatch[1] || cureMatch[0] || '').toLowerCase();
      cureMethod = normalizeCureMethodCode(cr, hasVacuum);
      body = body.replace(cureMatch[0], ' ').trim();
    } else if (hasVacuum) {
      cureMethod = 'eq_vacuum';
    }

    let startWeightGrams = 0;
    const weightMatch = body.match(
      /\b(?:starting\s+weight|start\s+weight|weighing|weight|at)\s+(\d+(?:\.\d+)?)\s*(?:g|gr|gram|grams)?\b|\b(\d+(?:\.\d+)?)\s*(?:g|gr|gram|grams)\b/i
    );
    if (weightMatch) {
      startWeightGrams = Number(weightMatch[1] || weightMatch[2]) || 0;
      body = body.replace(weightMatch[0], ' ').trim();
    }

    const cleanNameRaw = body
      .replace(/\b(?:starting\s+weight|start\s+weight|weighing|weight|at|in|to|into|from|for|cure|salt)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const normalizedName = normalizeTextForMatch(cleanNameRaw, { applySttAliases: true });
    if (!normalizedName) return null;

    const titleName = normalizedName
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');

    const targetZone = resolveDefaultZoneForCut({
      explicitZone,
      cureMethod,
      hasVacuum,
      startWeightGrams,
      cutName: titleName,
    });

    return {
      fnCall: {
        name: 'create_cut',
        args: {
          name: titleName,
          startWeightGrams,
          cureMethod,
          hasVacuum,
          targetZone,
          days,
        },
      },
    };
  }

  function parseLocalCommand(rawText, candidates) {
    const text = String(rawText || '').trim();
    const lower = text.toLowerCase();

    if (/^\s*(?:create|new)\b/i.test(lower)) {
      const created = parseCreateCutLocally(text);
      if (created) return created;
      return { errorMessage: 'Specify cut name, try again.' };
    }

    const matched = matchActiveCutLocally(text, candidates);
    const selectedFallback = !matched ? getSelectedActiveCut(candidates) : null;
    const effectiveMatched =
      matched ||
      (selectedFallback ? { cut: selectedFallback, ambiguous: false, viaSelected: true } : null);

    const offsetFn = typeof formatOffsetIsoDate === 'function' ? formatOffsetIsoDate : todayIsoDate;
    const logDate = /\byesterday\b/i.test(lower) ? offsetFn(-1) : todayIsoDate();

    const daysMatch = lower.match(/\b(?:for\s+)?(\d+)\s*days?\b/i);
    const parsedDays = daysMatch ? Math.max(1, parseInt(daysMatch[1], 10) || 7) : 7;

    const verbMatches = Array.from(
      lower.matchAll(
        /\b(?:is|to|at|log|logged|weighs|weight|now)(?:\s+(?:now|currently|to|at))?\s+(\d+(?:\.\d+)?)\s*(?:g|gr|gram|grams)?\b/gi
      )
    );
    const lastVerbMatch = verbMatches.length ? verbMatches[verbMatches.length - 1] : null;

    const unitMatches = Array.from(
      lower.matchAll(/\b(\d+(?:\.\d+)?)\s*(?:g|gr|gram|grams)\b/gi)
    );
    const lastUnitMatch = unitMatches.length ? unitMatches[unitMatches.length - 1] : null;

    const hasExplicitLogCue = Boolean(lastVerbMatch || lastUnitMatch);
    const bareNumberMatches = Array.from(
      lower.matchAll(/(?:^|\s)(\d{2,5}(?:\.\d+)?)(?!\s*days?)(?=\s|$)/gi)
    );
    const lastBareNumberMatch = bareNumberMatches.length
      ? bareNumberMatches[bareNumberMatches.length - 1]
      : null;

    const weightGrams = hasExplicitLogCue
      ? Number((lastVerbMatch || lastUnitMatch)[1])
      : !matched && lastBareNumberMatch
      ? Number(lastBareNumberMatch[1])
      : NaN;

    const isLogDelete =
      /\b(?:undo|delete|remove)\b/i.test(lower) &&
      (/\b(?:log|entry|weighing|last|previous|recent)\b/i.test(lower) ||
        (!isNaN(weightGrams) && weightGrams > 0 && !/\bcut\b/i.test(lower)));

    if (isLogDelete) {
      if (effectiveMatched?.cut) {
        return {
          fnCall: {
            name: 'delete_weight_log',
            args: {
              cutId: effectiveMatched.cut.id,
              weightGrams: !isNaN(weightGrams) && weightGrams > 0 ? weightGrams : undefined,
            },
          },
        };
      }
      return {
        errorMessage: matched?.ambiguous
          ? "Didn't recognize which cut, specify weight or try again."
          : "Didn't recognize cut, try again.",
      };
    }

    if (/\b(?:delete|remove)\b/i.test(lower)) {
      if (matched?.cut) {
        return { fnCall: { name: 'request_delete_cut', args: { cutId: matched.cut.id } } };
      }
      return {
        errorMessage: matched?.ambiguous
          ? "Didn't recognize which cut, specify weight or try again."
          : "Didn't recognize cut, try again.",
      };
    }

    let targetZone = '';
    if (/\b(?:fermentation|ferment)\b/i.test(lower)) {
      targetZone = 'fermentation';
    } else if (/\b(?:eq\s*fridge|fridge)\b/i.test(lower)) {
      targetZone = 'fridge';
    } else if (/\b(?:curing(?:\s*chamber)?|hang)\b/i.test(lower)) {
      targetZone = 'curing';
    }

    if (targetZone) {
      if (effectiveMatched?.cut) {
        const args = {
          cutId: effectiveMatched.cut.id,
          targetZone,
        };
        if (targetZone === 'fridge') {
          args.days = parsedDays;
          if (!isNaN(weightGrams) && weightGrams > 0 && !daysMatch) {
            args.note = `Ref #${weightGrams}`;
          }
        } else if (!isNaN(weightGrams) && weightGrams > 0) {
          args.hangWeightGrams = weightGrams;
        }
        return { fnCall: { name: 'move_cut_zone', args } };
      }
      return {
        slot: {
          type: 'move_cut_zone',
          targetZone,
          days: parsedDays,
          hangWeightGrams: !isNaN(weightGrams) && weightGrams > 0 ? weightGrams : undefined,
        },
        errorMessage: matched?.ambiguous
          ? "Didn't recognize which cut, specify weight or try again."
          : "Didn't recognize cut, try again.",
      };
    }

    if (/^\s*add\b/i.test(lower) && !matched?.cut) {
      const created = parseCreateCutLocally(text);
      if (created) return created;
      return { errorMessage: 'Specify cut name, try again.' };
    }

    if (/^\s*(?:select|inspect|show|focus|open)\b/i.test(lower) && isNaN(weightGrams)) {
      if (matched?.cut) {
        return { fnCall: { name: 'select_cut', args: { cutId: matched.cut.id } } };
      }
      return {
        errorMessage: matched?.ambiguous
          ? "Didn't recognize which cut, specify weight or try again."
          : "Didn't recognize cut, try again.",
      };
    }

    if (!isNaN(weightGrams) && weightGrams > 0) {
      if (effectiveMatched?.cut) {
        return {
          fnCall: {
            name: 'log_cut_weight',
            args: {
              cutId: effectiveMatched.cut.id,
              weightGrams,
              date: logDate,
            },
          },
        };
      }
      return {
        slot: {
          type: 'log_cut_weight',
          weightGrams,
          date: logDate,
        },
        errorMessage: matched?.ambiguous
          ? "Didn't recognize which cut, specify weight and cut."
          : "Didn't recognize cut, specify weight.",
      };
    }

    if (matched?.cut) {
      return {
        fnCall: {
          name: 'select_cut',
          args: { cutId: matched.cut.id },
        },
      };
    }

    if (matched?.ambiguous) {
      return { errorMessage: "Didn't recognize which cut, specify weight or try again." };
    }

    return null;
  }

  function formatCureMethodDisplay(code) {
    if (code === 'wet_brine') return 'Wet Brine';
    if (code === 'dry_cure') return 'Dry Salt Cure';
    if (code === 'eq_vacuum') return 'EQ Vacuum';
    return '';
  }

  function applyCreateCut(args) {
    const state = getState();
    const name = String(args?.name || '').trim();
    const startWeight = Math.max(0, Number(args?.startWeightGrams) || 0);
    if (!name) {
      return { ok: false, error: 'Specify cut name, try again.' };
    }

    const today = todayIsoDate();
    const offsetFn = typeof formatOffsetIsoDate === 'function' ? formatOffsetIsoDate : () => today;
    const nowFn = typeof nowIsoTimestamp === 'function' ? nowIsoTimestamp : () => `${today}T08:00:00`;
    const requestedZone = String(args?.targetZone || '').toLowerCase();
    const validExplicitZone =
      requestedZone === 'fermentation' || requestedZone === 'curing' || requestedZone === 'fridge'
        ? requestedZone
        : '';

    const rawCure = String(args?.cureMethod || '').trim();
    const hasVacuum = Boolean(args?.hasVacuum) || /\bvacuum\b/i.test(rawCure);
    const cureMethod = normalizeCureMethodCode(rawCure, hasVacuum);
    const targetZone = resolveDefaultZoneForCut({
      explicitZone: validExplicitZone,
      cureMethod,
      hasVacuum,
      startWeightGrams: startWeight,
      cutName: name,
    });
    const days = Math.max(1, parseInt(args?.days, 10) || 7);

    if (!Array.isArray(state.items)) state.items = [];

    const newItem = {
      id: 'cut-' + Date.now(),
      name: String(name || ''),
      cureMethod: String(cureMethod || ''),
      status: 'active',
      stage: targetZone === 'fridge' ? 'fridge' : 'chamber',
      zone: String(targetZone || 'fridge'),
      startDate: String(today || ''),
      chamberStartDate: targetZone === 'fridge' ? '' : String(today || ''),
      lastLogged: String(today || ''),
      startWeight: targetZone === 'fridge' ? 0 : Number(startWeight) || 0,
      greenWeightGrams: targetZone === 'fridge' ? Number(startWeight) || 0 : 0,
      currentWeight: Number(startWeight) || 0,
      targetLossMin: 30,
      targetLossMax: 35,
      idealLoss: 32.5,
      sheetStatus:
        targetZone === 'fridge'
          ? 'Fridge Curing'
          : targetZone === 'fermentation'
          ? 'Fermenting'
          : 'Curing',
      location:
        targetZone === 'fridge'
          ? 'EQ Fridge (2–4°C)'
          : targetZone === 'fermentation'
          ? `Fermentation Chamber (${state.fermentTempRange || '20–24°C'}, ${state.fermentHumidityRange || '85–90% RH'})`
          : `Curing Chamber (${state.curingTempRange || '10–15°C'}, ${state.curingHumidityRange || '70–80% RH'})`,
      readyDate: targetZone === 'fridge' ? String(offsetFn(days) || '') : '',
      fermentationStartedAt: targetZone === 'fermentation' ? String(nowFn() || '') : '',
      notes: '',
      history:
        targetZone !== 'fridge' && startWeight > 0
          ? [
              {
                id: 'w-' + Date.now(),
                date: String(today || ''),
                weightGrams: Number(startWeight) || 0,
                note: 'Initial weight via voice command',
              },
            ]
          : [],
    };

    state.items.push(newItem);
    state.selectedId = newItem.id;
    const cureLabel = formatCureMethodDisplay(cureMethod);
    const curePart = cureLabel ? ` (${cureLabel})` : '';
    const weightPart = startWeight > 0 ? ` at ${startWeight} grams` : '';
    const zonePart =
      targetZone === 'fridge'
        ? ' in EQ Fridge'
        : targetZone === 'fermentation'
        ? ' in Fermentation Chamber'
        : ' in Curing Chamber';
    return {
      ok: true,
      message: `Created ${name}${curePart}${weightPart}${zonePart}`,
    };
  }

  function applyDeleteWeightLog(target, args) {
    const state = getState();
    const history = Array.isArray(target.history) ? target.history : [];
    if (!history.length) {
      return { ok: false, error: `No weight logs for ${target.name}.` };
    }

    const specificW = Number(args?.weightGrams);
    let idx = -1;

    if (!isNaN(specificW) && specificW > 0) {
      for (let i = history.length - 1; i >= 0; i -= 1) {
        if (Math.abs((Number(history[i]?.weightGrams) || 0) - specificW) < 0.5) {
          idx = i;
          break;
        }
      }
    } else {
      idx = history.length - 1;
    }

    if (idx < 0) {
      return { ok: false, error: `No ${specificW}g log found for ${target.name}.` };
    }

    const [removed] = history.splice(idx, 1);
    const removedWeight = Number(removed?.weightGrams) || 0;

    if (history.length > 0) {
      const lastEntry = history[history.length - 1];
      target.currentWeight = Number(lastEntry.weightGrams) || Number(target.startWeight) || 0;
      target.lastLogged = lastEntry.date || target.lastLogged || todayIsoDate();
    } else {
      target.currentWeight = Number(target.startWeight) || 0;
      target.lastLogged = target.startDate || todayIsoDate();
    }

    state.selectedId = target.id;
    return {
      ok: true,
      message: `Removed ${removedWeight} gram log from ${target.name}`,
    };
  }

  function executeLogCutWeight(args) {
    const state = getState();
    const weightGrams = Number(args?.weightGrams);
    const target = findActiveCutById(args?.cutId);
    if (!target || isNaN(weightGrams) || weightGrams <= 0) {
      return { ok: false, error: 'Could not match active cut or valid weightGrams.' };
    }

    const logDate = /^\d{4}-\d{2}-\d{2}$/.test(String(args?.date || '').trim())
      ? String(args.date).trim()
      : todayIsoDate();
    const note = String(args?.note || '').trim();

    target.currentWeight = weightGrams;
    target.lastLogged = logDate;
    if (!Array.isArray(target.history)) {
      target.history = [];
    }
    target.history.push({
      id: 'w-' + Date.now(),
      date: logDate,
      weightGrams,
      note: note || 'Logged via voice command',
    });

    state.selectedId = target.id;
    return {
      ok: true,
      message: `Logged ${weightGrams} grams for ${target.name}`,
    };
  }

  function applyMoveCutZone(target, args) {
    const state = getState();
    const targetZone = String(args?.targetZone || '').trim().toLowerCase();
    const note = String(args?.note || '').trim();
    const today = todayIsoDate();
    const offsetFn = typeof formatOffsetIsoDate === 'function' ? formatOffsetIsoDate : () => today;
    const nowFn = typeof nowIsoTimestamp === 'function'
      ? nowIsoTimestamp
      : () => `${today}T08:00:00`;

    if (targetZone === 'fridge') {
      const days = Math.max(1, parseInt(args?.days, 10) || 7);
      const readyDate = offsetFn(days);
      if (typeof moveCutToFridgeWithLatestWeight === 'function') {
        moveCutToFridgeWithLatestWeight(target, {
          mode: 'eq_mid_cure',
          days,
          readyDate,
          notes: note || target.notes || '',
        });
      } else {
        const latestW = Number(getLatestCutWeight(target)) || 0;
        if (target.zone === 'fermentation' && target.fermentationStartedAt) {
          target.lastFermentationStartedAt = target.fermentationStartedAt;
        }
        target.status = 'active';
        target.stage = 'fridge';
        target.zone = 'fridge';
        target.fermentationStartedAt = '';
        target.location = 'EQ Fridge (2–4°C)';
        target.sheetStatus = 'Mid-Cure EQ';
        target.startDate = today;
        target.lastLogged = today;
        target.readyDate = readyDate;
        if (latestW > 0) {
          target.currentWeight = latestW;
          target.greenWeightGrams = latestW;
        }
        if (note) target.notes = note;
      }
      state.selectedId = target.id;
      return {
        ok: true,
        message: `Moved ${target.name} to EQ Fridge for ${days} ${days === 1 ? 'day' : 'days'} until ${readyDate}`,
      };
    }

    if (targetZone === 'curing' || targetZone === 'fermentation') {
      const isFerment = targetZone === 'fermentation';
      const wasFridge = typeof isFridgeItem === 'function'
        ? isFridgeItem(target)
        : (target.stage === 'fridge' || target.zone === 'fridge');

      if (wasFridge) {
        const latestW = Number(getLatestCutWeight(target)) || 0;
        const hangWeight = Number(args?.hangWeightGrams) > 0 ? Number(args.hangWeightGrams) : latestW;
        if (!hangWeight || hangWeight <= 0) {
          return {
            ok: false,
            error: `Specify a hang weight in grams to move ${target.name} from EQ Fridge to ${targetZone}.`,
          };
        }
        const hasHistory = Array.isArray(target.history) && target.history.length > 0 && Number(target.startWeight) > 0;
        target.stage = 'chamber';
        target.zone = targetZone;
        target.startDate = today;
        target.chamberStartDate = today;
        target.lastLogged = today;
        target.currentWeight = hangWeight;
        target.sheetStatus = isFerment ? 'Fermenting' : 'Curing';
        target.location = isFerment
          ? `Fermentation Chamber (${state.fermentTempRange || '20–24°C'}, ${state.fermentHumidityRange || '85–90% RH'})`
          : `Curing Chamber (${state.curingTempRange || '10–15°C'}, ${state.curingHumidityRange || '70–80% RH'})`;
        if (!hasHistory) {
          target.startWeight = hangWeight;
          target.history = [
            {
              id: 'w-' + Date.now(),
              date: today,
              weightGrams: hangWeight,
              note: note || 'Hung from EQ Fridge via voice command',
            },
          ];
        }
        if (isFerment) {
          const ts = nowFn();
          target.fermentationStartedAt = ts;
          target.lastFermentationStartedAt = ts;
        } else {
          target.fermentationStartedAt = '';
        }
        if (note) target.notes = note;
      } else {
        if (!isFerment && target.zone === 'fermentation' && target.fermentationStartedAt) {
          target.lastFermentationStartedAt = target.fermentationStartedAt;
        }
        target.stage = 'chamber';
        target.zone = targetZone;
        target.sheetStatus = isFerment ? 'Fermenting' : 'Curing';
        target.location = isFerment
          ? `Fermentation Chamber (${state.fermentTempRange || '20–24°C'}, ${state.fermentHumidityRange || '85–90% RH'})`
          : `Curing Chamber (${state.curingTempRange || '10–15°C'}, ${state.curingHumidityRange || '70–80% RH'})`;
        if (isFerment) {
          const ts = target.lastFermentationStartedAt || nowFn();
          target.fermentationStartedAt = ts;
          target.lastFermentationStartedAt = ts;
        } else {
          target.fermentationStartedAt = '';
        }
        if (note) target.notes = note;
      }

      state.selectedId = target.id;
      return {
        ok: true,
        message: `Moved ${target.name} to ${isFerment ? 'Fermentation Chamber' : 'Curing Chamber'}`,
      };
    }

    return { ok: false, error: `Unsupported target zone "${targetZone}".` };
  }

  function applyEditCutDetails(target, args) {
    const state = getState();
    let changed = false;

    if (typeof args?.name === 'string' && args.name.trim()) {
      target.name = args.name.trim();
      changed = true;
    }
    if (typeof args?.notes === 'string') {
      target.notes = args.notes.trim();
      changed = true;
    }
    const minVal = Number(args?.targetMinLossPct);
    const maxVal = Number(args?.targetMaxLossPct);
    if (!isNaN(minVal) && !isNaN(maxVal) && minVal > 0 && maxVal >= minVal) {
      target.targetLossMin = minVal;
      target.targetLossMax = maxVal;
      target.idealLoss = +((minVal + maxVal) / 2).toFixed(2);
      changed = true;
    }
    const nextStartW = Number(args?.startWeightGrams);
    if (!isNaN(nextStartW) && nextStartW > 0) {
      target.startWeight = nextStartW;
      changed = true;
    }

    if (!changed) {
      return { ok: false, error: 'No valid cut fields provided to update.' };
    }

    state.selectedId = target.id;
    return {
      ok: true,
      message: `Updated ${target.name}`,
    };
  }

  function openDeleteConfirmationModalForCut(target) {
    const delModal = document.getElementById('delete-cut-modal');
    const confirmBtn = document.getElementById('btn-confirm-delete-cut');
    const titleEl = document.getElementById('delete-modal-title');
    const promptEl = document.getElementById('delete-cut-prompt-text');
    const metaEl = document.getElementById('delete-cut-meta-text');

    if (!delModal || !confirmBtn) {
      return { ok: false, error: 'Delete confirmation modal is not available in the page.' };
    }

    const state = getState();
    state.selectedId = target.id;
    if (typeof commitStateChange === 'function') {
      commitStateChange();
    }

    const latestW = Number(getLatestCutWeight(target)) || 0;
    const logCount = Array.isArray(target.history) ? target.history.length : 0;

    if (titleEl) titleEl.textContent = 'Delete Cut';
    if (promptEl) {
      promptEl.innerHTML = `Permanently remove <span class="font-semibold text-white">"${target.name}"</span> from your tracker?`;
    }
    if (metaEl) {
      metaEl.textContent = `Start: ${target.startWeight || 0}g • Latest: ${latestW}g • ${logCount} weight log ${logCount === 1 ? 'entry' : 'entries'}`;
    }
    confirmBtn.textContent = 'Delete Cut';

    delModal.classList.remove('hidden');
    delModal.classList.add('flex');
    confirmBtn.focus();

    return {
      ok: true,
      message: `Opened delete confirmation for ${target.name}`,
    };
  }

  function isAffirmativeReply(text) {
    return /^(yes|yeah|yep|yup|confirm|confirmed|do it|go ahead|move it|update it|sure|ok|okay)[.!]?$/i.test(
      text.trim()
    );
  }

  function isNegativeReply(text) {
    return /^(no|nope|cancel|stop|never mind|nevermind|don't|do not)[.!]?$/i.test(text.trim());
  }

  async function runPendingConfirmation() {
    const pending = pendingConfirmation;
    pendingConfirmation = null;
    if (!pending) {
      const msg = 'No pending action to confirm.';
      speak(msg);
      return { ok: false, message: msg };
    }

    if (pending.type === 'create_cut') {
      const result = applyCreateCut(pending.args);
      if (!result.ok) {
        showToast?.(result.error);
        speak(result.error);
        return { ok: false, message: result.error };
      }
      await commitStateChange(`${result.message} [Local]`);
      speak(result.message);
      return { ok: true, message: `${result.message} [Local]`, result };
    }

    const target = findActiveCutById(pending.cutId);
    if (!target) {
      const msg = 'Target active cut no longer exists.';
      speak(msg);
      return { ok: false, message: msg };
    }

    const result = pending.type === 'move_cut_zone'
      ? applyMoveCutZone(target, pending.args)
      : pending.type === 'delete_weight_log'
      ? applyDeleteWeightLog(target, pending.args)
      : applyEditCutDetails(target, pending.args);

    if (!result.ok) {
      showToast?.(result.error);
      speak(result.error);
      return { ok: false, message: result.error };
    }

    await commitStateChange(`${result.message} [Local]`);
    speak(result.message);
    return { ok: true, message: `${result.message} [Local]`, result };
  }

  async function dispatchFunctionCall(fnCall, sourceTag = 'Local') {
    const name = String(fnCall?.name || '').trim();
    const args = fnCall?.args || {};

    if (name === 'create_cut') {
      const execResult = applyCreateCut(args);
      if (!execResult.ok) {
        showToast?.(execResult.error);
        speak(execResult.error);
        return { ok: false, message: execResult.error };
      }
      await commitStateChange(`${execResult.message} [${sourceTag}]`);
      speak(execResult.message);
      return { ok: true, message: `${execResult.message} [${sourceTag}]`, result: execResult };
    }

    if (name === 'delete_weight_log') {
      const target = findActiveCutById(args?.cutId);
      if (!target) {
        const err = "Didn't recognize cut, try again.";
        showToast?.(err);
        speak(err);
        return { ok: false, message: err };
      }
      const history = Array.isArray(target.history) ? target.history : [];
      if (!history.length) {
        const err = 'No weight logs to remove.';
        showToast?.(err);
        speak(err);
        return { ok: false, message: err };
      }
      const specificW = Number(args?.weightGrams);
      const labelWeight = !isNaN(specificW) && specificW > 0
        ? `${specificW} gram log`
        : `${Number(history[history.length - 1]?.weightGrams) || ''} gram log`;
      pendingConfirmation = {
        type: 'delete_weight_log',
        cutId: target.id,
        args,
      };
      const promptMsg = `Remove ${labelWeight} from ${target.name}? Say yes to confirm.`;
      showToast?.(`${promptMsg} [${sourceTag}]`);
      speak(promptMsg);
      return { ok: false, awaitingConfirmation: true, message: `${promptMsg} [${sourceTag}]` };
    }

    if (name === 'log_cut_weight') {
      const execResult = executeLogCutWeight(args);
      if (!execResult.ok) {
        showToast?.(execResult.error);
        speak(execResult.error);
        return { ok: false, message: execResult.error };
      }
      await commitStateChange(`${execResult.message} [${sourceTag}]`);
      speak(execResult.message);
      return { ok: true, message: `${execResult.message} [${sourceTag}]`, result: execResult };
    }

    if (name === 'select_cut') {
      const target = findActiveCutById(args?.cutId);
      if (!target) {
        const err = "Didn't recognize cut, try again.";
        showToast?.(err);
        speak(err);
        return { ok: false, message: err };
      }
      const state = getState();
      state.selectedId = target.id;
      const msg = `Selected ${target.name}`;
      await commitStateChange(`${msg} [${sourceTag}]`);
      speak(msg);
      return { ok: true, message: `${msg} [${sourceTag}]` };
    }

    if (name === 'request_delete_cut') {
      const target = findActiveCutById(args?.cutId);
      if (!target) {
        const err = "Didn't recognize cut, try again.";
        showToast?.(err);
        speak(err);
        return { ok: false, message: err };
      }
      const opened = openDeleteConfirmationModalForCut(target);
      if (!opened.ok) {
        showToast?.(opened.error);
        speak(opened.error);
      } else {
        speak(`Confirm deleting ${target.name} on screen.`);
      }
      return opened;
    }

    if (name === 'move_cut_zone') {
      const target = findActiveCutById(args?.cutId);
      const targetZone = String(args?.targetZone || '').trim().toLowerCase();
      if (!target || !targetZone) {
        const err = "Didn't recognize cut, try again.";
        showToast?.(err);
        speak(err);
        return { ok: false, message: err };
      }
      const daysText = targetZone === 'fridge'
        ? ` for ${Math.max(1, parseInt(args?.days, 10) || 7)} days`
        : '';
      const zoneLabel = targetZone === 'fridge'
        ? 'EQ Fridge'
        : targetZone === 'fermentation'
        ? 'Fermentation Chamber'
        : 'Curing Chamber';
      pendingConfirmation = {
        type: 'move_cut_zone',
        cutId: target.id,
        args,
      };
      const promptMsg = `Move ${target.name} to ${zoneLabel}${daysText}? Say yes to confirm.`;
      showToast?.(`${promptMsg} [${sourceTag}]`);
      speak(promptMsg);
      return { ok: false, awaitingConfirmation: true, message: `${promptMsg} [${sourceTag}]` };
    }

    if (name === 'edit_cut_details') {
      const target = findActiveCutById(args?.cutId);
      if (!target) {
        const err = "Didn't recognize cut, try again.";
        showToast?.(err);
        speak(err);
        return { ok: false, message: err };
      }
      const nextStartW = Number(args?.startWeightGrams);
      if (!isNaN(nextStartW) && nextStartW > 0) {
        pendingConfirmation = {
          type: 'edit_cut_details',
          cutId: target.id,
          args,
        };
        const promptMsg = `Change starting weight of ${target.name} to ${nextStartW} grams? Say yes to confirm.`;
        showToast?.(`${promptMsg} [${sourceTag}]`);
        speak(promptMsg);
        return { ok: false, awaitingConfirmation: true, message: `${promptMsg} [${sourceTag}]` };
      }

      const execResult = applyEditCutDetails(target, args);
      if (!execResult.ok) {
        showToast?.(execResult.error);
        speak(execResult.error);
        return { ok: false, message: execResult.error };
      }
      await commitStateChange(`${execResult.message} [${sourceTag}]`);
      speak(execResult.message);
      return { ok: true, message: `${execResult.message} [${sourceTag}]`, result: execResult };
    }

    return { ok: false, message: `Unsupported action "${name}".` };
  }

  async function processVoiceCommand(transcript) {
    const cleanText = String(transcript || '').trim();
    if (!cleanText) return { ok: false, message: 'Empty transcript.' };

    if (pendingConfirmation) {
      if (isAffirmativeReply(cleanText)) {
        return await runPendingConfirmation();
      }
      if (isNegativeReply(cleanText)) {
        pendingConfirmation = null;
        const msg = 'Cancelled.';
        showToast?.(msg);
        speak(msg);
        return { ok: false, message: msg };
      }
      pendingConfirmation = null;
    }

    const candidates = getActiveCutCandidates();

    if (pendingSlot && candidates.length && !isAiOnly() && !/^\s*create\b/i.test(cleanText)) {
      const matchedFollowUp = matchActiveCutLocally(cleanText, candidates);
      const activeSlot = pendingSlot;
      pendingSlot = null;

      if (matchedFollowUp?.cut) {
        if (activeSlot.type === 'log_cut_weight') {
          return await dispatchFunctionCall(
            {
              name: 'log_cut_weight',
              args: {
                cutId: matchedFollowUp.cut.id,
                weightGrams: activeSlot.weightGrams,
                date: activeSlot.date || todayIsoDate(),
              },
            },
            'Local'
          );
        }
        if (activeSlot.type === 'move_cut_zone') {
          return await dispatchFunctionCall(
            {
              name: 'move_cut_zone',
              args: {
                cutId: matchedFollowUp.cut.id,
                targetZone: activeSlot.targetZone,
                days: activeSlot.days,
                hangWeightGrams: activeSlot.hangWeightGrams,
              },
            },
            'Local'
          );
        }
      }
    }

    const localRes = !isAiOnly() ? parseLocalCommand(cleanText, candidates) : null;
    if (localRes?.fnCall) {
      pendingSlot = null;
      return await dispatchFunctionCall(localRes.fnCall, 'Local');
    }

    if (localRes?.slot) {
      pendingSlot = localRes.slot;
    }

    if (!candidates.length) {
      const msg = 'No active cuts.';
      showToast?.(msg);
      speak(msg);
      return { ok: false, message: msg };
    }

    const fallbackMsg = localRes?.errorMessage || "Didn't recognize cut, try again.";
    if (!isAiOnly() && !isAiFallbackEnabled()) {
      showToast?.(`${fallbackMsg} [Local]`);
      speak(fallbackMsg);
      return { ok: false, message: `${fallbackMsg} [Local]` };
    }

    const { apiKey, model } = loadGeminiConfig();
    if (!apiKey) {
      showToast?.(`${fallbackMsg} [Local]`);
      speak(fallbackMsg);
      return { ok: false, message: `${fallbackMsg} [Local]` };
    }

    const systemInstruction = [
      'You are a charcuterie curing tracker assistant.',
      'Match the user spoken request against ONLY the provided active cuts list (never completed cuts) unless creating a new cut.',
      'Disambiguate using cut name, starting weight (startWeightGrams or greenWeightGrams), zone, or cureMethod.',
      'If multiple active cuts match ambiguously and the user did not specify enough to distinguish them, do NOT guess—ask a brief clarifying question in plain text.',
      'Available tools: create_cut, delete_weight_log, log_cut_weight, move_cut_zone, edit_cut_details, select_cut, and request_delete_cut.',
      `Today ISO date: ${todayIsoDate()}.`,
    ].join(' ');

    const promptText = [
      `Active cuts (JSON): ${JSON.stringify(candidates)}`,
      `User command: "${cleanText}"`,
    ].join('\n');

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: 'user', parts: [{ text: promptText }] }],
        tools: buildToolsDeclaration(),
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      if (res.status === 429 || /quota|resource_exhausted/i.test(errText)) {
        showToast?.(`${fallbackMsg} [Local]`);
        speak(fallbackMsg);
        return { ok: false, message: `${fallbackMsg} [Local]` };
      }
      throw new Error(`Gemini HTTP ${res.status}: ${errText.slice(0, 200)}`);
    }

    const data = await res.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const fnPart = parts.find((p) => p && p.functionCall);

    if (fnPart && fnPart.functionCall) {
      return await dispatchFunctionCall(fnPart.functionCall, 'AI');
    }

    const replyText =
      parts
        .map((p) => p.text)
        .filter(Boolean)
        .join(' ')
        .trim() || "Didn't recognize, try again.";

    showToast?.(replyText);
    speak(replyText);
    return { ok: false, message: replyText };
  }

  function clearSilenceTimer() {
    if (silenceTimer) {
      clearTimeout(silenceTimer);
      silenceTimer = null;
    }
  }

  function finalizeAndSubmitTranscript() {
    clearSilenceTimer();
    const textToSend = (latestTranscript || finalizedTranscript).trim();
    finalizedTranscript = '';
    latestTranscript = '';
    isListening = false;
    manualStopRequested = false;

    if (recognition) {
      try {
        recognition.stop();
      } catch (_) {}
      recognition = null;
    }

    activeCallbacks.onStatusChange?.('Ready');

    if (!textToSend) {
      return;
    }

    activeCallbacks.onStatusChange?.(`Heard: "${textToSend}" — running command...`);
    processVoiceCommand(textToSend)
      .then((outcome) => {
        activeCallbacks.onStatusChange?.(outcome?.message || 'Done');
      })
      .catch((err) => {
        console.error('Voice error stack:', err);
        const errMsg = err && err.message ? err.message : String(err || 'Unknown error');
        activeCallbacks.onStatusChange?.(`Error: ${errMsg}`);
        showToast?.(errMsg);
        speak(`Error: ${errMsg}`);
      });
  }

  function scheduleSilenceSubmit(delayMs = 1350) {
    clearSilenceTimer();
    silenceTimer = setTimeout(() => {
      if (!latestTranscript.trim() && !finalizedTranscript.trim()) return;
      finalizeAndSubmitTranscript();
    }, delayMs);
  }

  function createRecognitionInstance() {
    const SpeechRecognitionCtor =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) return null;

    const rec = new SpeechRecognitionCtor();
    rec.lang = 'en-US';
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      isListening = true;
      activeCallbacks.onStatusChange?.('Listening... (pauses wait ~1.3s, or click Stop)');
    };

    rec.onresult = (event) => {
      let sessionFinal = '';
      let sessionInterim = '';

      for (let i = event.resultIndex || 0; i < event.results.length; i += 1) {
        const alt = event.results[i]?.[0]?.transcript || '';
        if (event.results[i].isFinal) {
          sessionFinal += `${alt} `;
        } else {
          sessionInterim += `${alt} `;
        }
      }

      if (sessionFinal.trim()) {
        finalizedTranscript = `${finalizedTranscript} ${sessionFinal}`.trim();
      }

      latestTranscript = `${finalizedTranscript} ${sessionInterim}`.trim();
      if (latestTranscript) {
        activeCallbacks.onTranscript?.(latestTranscript);
        scheduleSilenceSubmit(1350);
      }
    };

    rec.onerror = (event) => {
      if (event.error === 'no-speech' && !manualStopRequested && isListening) {
        return;
      }
      if (event.error === 'aborted' && manualStopRequested) {
        return;
      }
      clearSilenceTimer();
      isListening = false;
      manualStopRequested = false;
      activeCallbacks.onStatusChange?.(`Mic error: ${event.error}`);
    };

    rec.onend = () => {
      if (manualStopRequested) {
        finalizeAndSubmitTranscript();
        return;
      }

      if (isListening) {
        try {
          recognition = createRecognitionInstance();
          recognition?.start();
          return;
        } catch (_) {}
      }

      if (latestTranscript.trim() || finalizedTranscript.trim()) {
        finalizeAndSubmitTranscript();
      } else {
        isListening = false;
        activeCallbacks.onStatusChange?.('Ready');
      }
    };

    return rec;
  }

  function startPushToTalk({ onTranscript, onStatusChange }) {
    const SpeechRecognitionCtor =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognitionCtor) {
      const msg = 'SpeechRecognition is not supported in this browser/WebView; type your command instead.';
      onStatusChange?.(msg);
      showToast?.(msg);
      return;
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }

    activeCallbacks = { onTranscript, onStatusChange };

    if (isListening) {
      manualStopRequested = true;
      clearSilenceTimer();
      try {
        recognition?.stop();
      } catch (_) {}
      finalizeAndSubmitTranscript();
      return;
    }

    manualStopRequested = false;
    finalizedTranscript = '';
    latestTranscript = '';
    clearSilenceTimer();

    recognition = createRecognitionInstance();
    if (!recognition) return;

    try {
      recognition.start();
    } catch (err) {
      isListening = false;
      onStatusChange?.(`Mic error: ${err.message}`);
    }
  }

  return {
    loadGeminiConfig,
    saveGeminiConfig,
    processVoiceCommand,
    startPushToTalk,
    speak,
    isSpeechOutputEnabled,
    setSpeechOutputEnabled,
    isAiOnly,
    setAiOnly,
    isAiFallbackEnabled,
    setAiFallbackEnabled,
  };
}