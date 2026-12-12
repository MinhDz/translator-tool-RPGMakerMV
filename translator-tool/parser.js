const fs = require('fs');
const path = require('path');

// Files in www/data that do not contain translatable dialogue/text or are binary/compressed
const IGNORED_FILES = new Set([
  'Stamp.json',
  'Animations.json',
  'Tilesets.json',
  'MapInfos.json',
  'TrpParticles.json',
  'TrpParticleGroups.json'
]);

// Known character names that sometimes appear on line 0 without a trailing colon or <...> tag
const DEFAULT_KNOWN_SPEAKERS = new Set([
  'kirito', 'asuna', 'inoda', 'lisbeth', 'liz', 'klein', 'suguha', 'leafa',
  'sinon', 'alice', 'yui', 'kyoko', 'hebishima', 'fukushi', 'yotsuda',
  'woman', 'man', 'girl', 'boy', 'female voice', 'male voice',
  'sleazy male voice', 'seductive female voice', "mature woman's voice",
  "lisbeth's voice", 'barely audible voice', 'female announcer',
  'indistinct female voice', 'old and lewd male voice', '???'
]);

// Regex matching RPG Maker MV & Drill/YEP window control codes inside dialogue text
const INLINE_CONTROL_CODE_REGEX = /\\(?:c|C|v|V|i|I|w|W|fn|FN|fs|FS|px|PX|py|PY|n|N|nc|NC|npc|NPC|dDMS|dDCOG)\s*(?:\\?\[[^\]]*\]|<[^>]*>)|\\(?:dac|dal|dar|DAC|DAL|DAR|fi|fb|FI|FB|\{|\}|\||\.|\!|\^|>|<|\$|\\)/g;

/**
 * Extract all inline control codes from a piece of text so we can display and validate them
 */
function extractControlCodes(text) {
  if (!text || typeof text !== 'string') return [];
  const matches = text.match(INLINE_CONTROL_CODE_REGEX);
  if (!matches) return [];
  // Normalize accidental escaped brackets like \c\[210] -> \c[210]
  return matches.map(m => m.replace(/\\\[/g, '['));
}

/**
 * Repairs control codes that machine translators (like Google Translate) often mangle by inserting spaces
 * e.g. "\ c [ 18 ]" -> "\c[18]", "\ v [ 79 ]" -> "\v[79]", "\ {" -> "\{", "\ fi" -> "\fi"
 */
function repairMangledControlCodes(text) {
  if (!text || typeof text !== 'string') return '';
  let res = text;
  // Fix "\ c [ 18 ]" or "\ V [ 79 ]" or "\ fn [ OFont ]"
  res = res.replace(/\\\s*(c|C|v|V|i|I|w|W|fn|FN|fs|FS|px|PX|py|PY|dDMS|dDCOG)\s*\\?\s*\[\s*([^\]]*?)\s*\]/g, (_, cmd, arg) => {
    const cleanCmd = cmd.length <= 2 ? cmd.toLowerCase() : cmd;
    return `\\${cleanCmd}[${arg.trim()}]`;
  });
  // Fix "\ {" "\ }" "\ |" "\ ." "\ !" "\ ^" "\ >" "\ <"
  res = res.replace(/\\\s*(\{|\}|\||\.|\!|\^|>|<)/g, '\\$1');
  // Fix "\ fi", "\ fb", "\ dac", "\ dal", "\ dar"
  res = res.replace(/\\\s*(fi|fb|dac|dal|dar)\b/gi, (_, cmd) => `\\${cmd.toLowerCase()}`);
  return res;
}

/**
 * Extract or apply translations for Drill_SceneSelfplateA, B, K, L inside www/js/plugins.js
 * Virtual file names:
 * - Drill_SceneSelfplateA.json
 * - Drill_SceneSelfplateB.json
 * - Drill_SceneSelfplateK.json
 * - Drill_SceneSelfplateL.json
 */
const SELFPLATE_VIRTUAL_FILES = {
  'Drill_SceneSelfplateA.json': { pluginName: 'Drill_SceneSelfplateA', label: 'Menu Perk (SelfplateA)' },
  'Drill_SceneSelfplateB.json': { pluginName: 'Drill_SceneSelfplateB', label: 'Menu Status (SelfplateB)' },
  'Drill_SceneSelfplateK.json': { pluginName: 'Drill_SceneSelfplateK', label: 'Menu Nhật ký (SelfplateK)' },
  'Drill_SceneSelfplateL.json': { pluginName: 'Drill_SceneSelfplateL', label: 'Menu Tin nhắn (SelfplateL)' }
};

function unwrapDrillQuotedDesc(rawDesc) {
  if (typeof rawDesc !== 'string') return { clean: '', hadTrailingNewlineOutside: false };
  let s = rawDesc.trim();
  if (s.startsWith('"')) s = s.slice(1);
  if (s.endsWith('"')) s = s.slice(0, -1);
  s = s.replace(/\\\\/g, '\\');
  return s;
}

function wrapDrillQuotedDesc(cleanDesc) {
  return `"${cleanDesc}"`;
}

function processSelfplatePlugin(virtualFileName, pluginsArray, mode = 'extract', translationsMap = null) {
  const cfg = SELFPLATE_VIRTUAL_FILES[virtualFileName];
  if (!cfg || !Array.isArray(pluginsArray)) return { entries: [], pluginsArray };

  const { pluginName, label } = cfg;
  const entries = [];

  // Find active plugin object (or first matching) for extraction, and all matching for apply
  const matchingPlugins = pluginsArray.filter(p => p && p.name === pluginName && p.status === true);
  if (matchingPlugins.length === 0) {
    const fallback = pluginsArray.find(p => p && p.name === pluginName);
    if (fallback) matchingPlugins.push(fallback);
  }
  if (matchingPlugins.length === 0) return { entries: [], pluginsArray };

  const primaryPlugin = matchingPlugins[0];
  const params = primaryPlugin.parameters || {};

  // Helper to apply parameter updates to all active instances of this plugin in plugins.js
  const setParamOnAll = (key, val) => {
    for (const mp of pluginsArray) {
      if (mp && mp.name === pluginName && (mp.status === true || mp === primaryPlugin)) {
        mp.parameters[key] = val;
      }
    }
  };

  // Locked option terms (if non-empty and contains words)
  if (typeof params['用语-锁定的选项名'] === 'string' && /[a-zA-Z]{2,}/.test(params['用语-锁定的选项名'])) {
    const id = `${pluginName}_locked_title`;
    const rawVal = params['用语-锁定的选项名'];
    if (mode === 'extract') {
      entries.push({
        id,
        type: 'other',
        context: `${label} [Tên mục bị khóa]`,
        speaker: '',
        originalText: rawVal,
        rawPreview: rawVal,
        controlCodes: extractControlCodes(rawVal)
      });
    } else if (translationsMap?.[id]?.translatedText?.trim()) {
      setParamOnAll('用语-锁定的选项名', repairMangledControlCodes(translationsMap[id].translatedText));
    }
  }

  if (typeof params['用语-锁定的选项内容'] === 'string' && /[a-zA-Z]{2,}/.test(params['用语-锁定的选项内容'])) {
    const id = `${pluginName}_locked_desc`;
    const cleanVal = unwrapDrillQuotedDesc(params['用语-锁定的选项内容']);
    if (mode === 'extract') {
      entries.push({
        id,
        type: 'other',
        context: `${label} [Nội dung bị khóa]`,
        speaker: '',
        originalText: cleanVal,
        rawPreview: params['用语-锁定的选项内容'],
        controlCodes: extractControlCodes(cleanVal)
      });
    } else if (translationsMap?.[id]?.translatedText?.trim()) {
      setParamOnAll('用语-锁定的选项内容', wrapDrillQuotedDesc(repairMangledControlCodes(translationsMap[id].translatedText)));
    }
  }

  // Sort 内容-N keys numerically
  const contentKeys = Object.keys(params)
    .filter(k => /^内容-\d+$/.test(k) && params[k])
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  for (const key of contentKeys) {
    let obj;
    try {
      obj = JSON.parse(params[key]);
    } catch (e) {
      continue;
    }
    let objModified = false;

    // Special case: Drill_SceneSelfplateB (Status Panel with lines separated by literal \n)
    if (pluginName === 'Drill_SceneSelfplateB') {
      const rawDesc = obj['描述内容'] || '';
      // Unwrap outer quotes but keep literal \n split
      let inner = rawDesc.trim();
      if (inner.startsWith('"')) inner = inner.slice(1);
      if (inner.endsWith('"')) inner = inner.slice(0, -1);
      const rawLines = inner.split('\\n');
      const newRawLines = [...rawLines];

      for (let lIdx = 0; lIdx < rawLines.length; lIdx++) {
        const lineFixed = rawLines[lIdx].replace(/\\\\/g, '\\');
        if (!lineFixed.trim() || !/[a-zA-Z]{2,}/.test(lineFixed)) continue;

        // Separate leading coordinate codes (\px[...]\py[...]\fi\fs[...]\c[...])
        const mCoord = lineFixed.match(/^((?:\\(?:px|py|fs|c|i)\[-?\d+\]|\\(?:fi|fb|dac|dal|dar)|\s)+)([\s\S]+)$/i);
        const linePrefix = mCoord ? mCoord[1] : '';
        const cleanLine = mCoord ? mCoord[2] : lineFixed;
        const entryId = `${pluginName}_${key}_line_${lIdx}`;

        if (mode === 'extract') {
          entries.push({
            id: entryId,
            type: 'other',
            context: `${label} [Dòng #${lIdx + 1}]`,
            speaker: '',
            choicePrefix: linePrefix,
            originalText: cleanLine,
            rawPreview: lineFixed,
            controlCodes: extractControlCodes(cleanLine)
          });
        } else if (translationsMap?.[entryId]?.translatedText?.trim()) {
          const rebuilt = (linePrefix + repairMangledControlCodes(translationsMap[entryId].translatedText))
            .replace(/\\/g, '\\\\');
          newRawLines[lIdx] = rebuilt;
          objModified = true;
        }
      }

      if (mode === 'apply' && objModified) {
        obj['描述内容'] = `"${newRawLines.join('\\n')}"`;
        setParamOnAll(key, JSON.stringify(obj));
      }
      continue;
    }

    // 1. Option Title (选项名) for SelfplateA, K, L
    const rawTitle = (obj['选项名'] || '').replace(/\\\\/g, '\\');
    if (rawTitle.trim() && rawTitle !== '未命名选项') {
      // Detect leading layout/date/icon prefix to protect it
      let titlePrefix = '';
      let cleanTitle = rawTitle;

      const mL = rawTitle.match(/^(\s*\\\}\d+\/\d+\s*(?:\\\{)+\s*\\i\[\d+\]\s*(?:\\\})+)(.*)$/i);
      const mK = !mL ? rawTitle.match(/^(\s*\\py\[\d+\]\\\}\s*\d+\/\d+\s*)(.*)$/i) : null;
      const mA = (!mL && !mK) ? rawTitle.match(/^(\s*(?:\\py\[\d+\])?(?:\\c\[\d+\])+)(.*)$/i) : null;

      if (mL) { titlePrefix = mL[1]; cleanTitle = mL[2]; }
      else if (mK) { titlePrefix = mK[1]; cleanTitle = mK[2]; }
      else if (mA) { titlePrefix = mA[1]; cleanTitle = mA[2]; }

      const titleId = `${pluginName}_${key}_title`;
      if (mode === 'extract') {
        entries.push({
          id: titleId,
          type: 'choice',
          context: `${label} [${key} - Tên mục]`,
          speaker: '',
          choicePrefix: titlePrefix,
          originalText: cleanTitle,
          rawPreview: rawTitle,
          controlCodes: extractControlCodes(cleanTitle)
        });
      } else if (translationsMap?.[titleId]?.translatedText?.trim()) {
        obj['选项名'] = titlePrefix + repairMangledControlCodes(translationsMap[titleId].translatedText);
        objModified = true;
      }
    }

    // 2. Description Body (描述内容)
    const cleanDesc = unwrapDrillQuotedDesc(obj['描述内容'] || '');
    if (!cleanDesc.trim() || cleanDesc.trim() === '没有描述') {
      if (mode === 'apply' && objModified) setParamOnAll(key, JSON.stringify(obj));
      continue;
    }

    // Special case: Drill_SceneSelfplateL (Phone Chat Log with <Speaker> bubbles & \dimg[N] image spacing)
    if (pluginName === 'Drill_SceneSelfplateL') {
      const descLines = cleanDesc.split(/\r?\n/);
      const outputLines = [];
      let lIdx = 0;

      while (lIdx < descLines.length) {
        const line = descLines[lIdx];
        const trimmed = line.trim();

        // Keep blank lines and pure image lines (\dimg[N] or <Speaker> \dimg[N]) untouched
        if (!trimmed || /^(?:<[^>]+>\s*)?\\dimg\[\d+\]$/i.test(trimmed)) {
          if (mode === 'apply') outputLines.push(line);
          lIdx++;
          continue;
        }

        // Timestamp header line e.g. \dac\}5/27 21:30 Wednesday\{
        const tsMatch = line.match(/^(\s*\\dac\\\}\s*)(.*?)(\\\{\s*)$/i);
        if (tsMatch) {
          const tsId = `${pluginName}_${key}_ts_${lIdx}`;
          if (mode === 'extract') {
            entries.push({
              id: tsId,
              type: 'other',
              context: `${label} [${key} - Thời gian]`,
              speaker: '',
              choicePrefix: tsMatch[1],
              originalText: tsMatch[2],
              rawPreview: line,
              controlCodes: extractControlCodes(tsMatch[2])
            });
          } else {
            const tr = translationsMap?.[tsId];
            if (tr && tr.translatedText && tr.translatedText.trim()) {
              outputLines.push(`${tsMatch[1]}${repairMangledControlCodes(tr.translatedText)}${tsMatch[3]}`);
              objModified = true;
            } else {
              outputLines.push(line);
            }
          }
          lIdx++;
          continue;
        }

        // Chat message line starting with <Speaker> Text... (plus any following continuation lines)
        const chatMatch = line.match(/^(\s*<)([^>]+)(>\s*)(.*)$/);
        if (chatMatch) {
          const startLineIdx = lIdx;
          const spkPrefix = chatMatch[1];
          const speaker = chatMatch[2].trim();
          const spkSuffix = chatMatch[3];
          const msgLines = [chatMatch[4]];
          const rawBlockLines = [line];

          let nextIdx = lIdx + 1;
          while (nextIdx < descLines.length) {
            const nl = descLines[nextIdx];
            const nt = nl.trim();
            if (!nt || /^<[^>]+>/.test(nt) || /\\dimg\[\d+\]/i.test(nt) || /^\\dac\\\}/i.test(nt)) {
              break;
            }
            msgLines.push(nl.replace(/^\s+/, ''));
            rawBlockLines.push(nl);
            nextIdx++;
          }

          const msgId = `${pluginName}_${key}_msg_${startLineIdx}`;
          const origMsgText = msgLines.join('\n');

          if (mode === 'extract') {
            entries.push({
              id: msgId,
              type: 'dialogue',
              context: `${label} [${key} - Tin nhắn #${startLineIdx}]`,
              speaker,
              originalText: origMsgText,
              rawPreview: rawBlockLines.join('\n'),
              controlCodes: extractControlCodes(origMsgText)
            });
          } else {
            const tr = translationsMap?.[msgId];
            const spkToUse = (tr?.translatedSpeaker && tr.translatedSpeaker.trim()) ? tr.translatedSpeaker.trim() : speaker;
            if ((tr && tr.translatedText && tr.translatedText.trim()) || spkToUse !== speaker) {
              const bodyToUse = (tr && tr.translatedText && tr.translatedText.trim())
                ? repairMangledControlCodes(tr.translatedText)
                : origMsgText;
              const splitBody = bodyToUse.split(/\r?\n/);
              outputLines.push(`${spkPrefix}${spkToUse}${spkSuffix}${splitBody[0] || ''}`);
              for (let b = 1; b < splitBody.length; b++) {
                outputLines.push(` ${splitBody[b]}`);
              }
              objModified = true;
            } else {
              outputLines.push(...rawBlockLines);
            }
          }

          lIdx = nextIdx;
          continue;
        }

        // Any other standalone non-empty line in SelfplateL
        const otherId = `${pluginName}_${key}_line_${lIdx}`;
        if (mode === 'extract') {
          entries.push({
            id: otherId,
            type: 'dialogue',
            context: `${label} [${key} - Dòng #${lIdx}]`,
            speaker: '',
            originalText: line.trim(),
            rawPreview: line,
            controlCodes: extractControlCodes(line)
          });
        } else {
          const tr = translationsMap?.[otherId];
          if (tr && tr.translatedText && tr.translatedText.trim()) {
            outputLines.push(` ${repairMangledControlCodes(tr.translatedText)}`);
            objModified = true;
          } else {
            outputLines.push(line);
          }
        }
        lIdx++;
      }

      if (mode === 'apply' && objModified) {
        obj['描述内容'] = wrapDrillQuotedDesc(outputLines.join('\n'));
        setParamOnAll(key, JSON.stringify(obj));
      }
      continue;
    }

    // Standard multi-line description for Drill_SceneSelfplateA and Drill_SceneSelfplateK
    const descId = `${pluginName}_${key}_desc`;
    if (mode === 'extract') {
      entries.push({
        id: descId,
        type: 'dialogue',
        context: `${label} [${key} - Nội dung mô tả]`,
        speaker: '',
        originalText: cleanDesc,
        rawPreview: cleanDesc,
        controlCodes: extractControlCodes(cleanDesc)
      });
    } else {
      const tr = translationsMap?.[descId];
      if (tr && tr.translatedText && tr.translatedText.trim()) {
        obj['描述内容'] = wrapDrillQuotedDesc(repairMangledControlCodes(tr.translatedText));
        objModified = true;
      }
      if (objModified) {
        setParamOnAll(key, JSON.stringify(obj));
      }
    }
  }

  return { entries, pluginsArray };
}

/**
 * Strip leading line-level alignment / formatting prefix like "\dac " from a single 401 line
 * Returns { linePrefix, cleanLine }
 */
function splitLinePrefix(line) {
  if (typeof line !== 'string') return { linePrefix: '', cleanLine: '' };
  // Match leading whitespace + \dac / \dal / \dar (and optional trailing spaces)
  // Note: We only strip \dac/\dal/\dar as structural line prefix, keeping inline color/size codes visible
  // so the translator knows where colors/sizes start and end, OR we can keep them safe.
  const m = line.match(/^(\s*\\(?:dac|dal|dar)\s*)(.*)$/i);
  if (m) {
    // Normalize linePrefix: if it has \dac, store canonical "\dac "
    const rawPrefix = m[1];
    const rest = m[2];
    return {
      linePrefix: rawPrefix,
      cleanLine: rest
    };
  }
  return { linePrefix: '', cleanLine: line };
}

/**
 * Reconstruct a 401 line from its saved linePrefix and translated cleanLine,
 * guaranteeing that \dac is never fused with a following letter (which breaks Drill_DialogTextAlign.js)
 * and never duplicated on the same line.
 */
function joinLinePrefix(linePrefix, translatedLine) {
  let clean = repairMangledControlCodes(translatedLine || '');
  // If linePrefix already has \dac, remove any accidental leading \dac typed by user
  if (/\\(?:dac|dal|dar)/i.test(linePrefix)) {
    clean = clean.replace(/^\s*\\(?:dac|dal|dar)\s*/i, '');
  }
  if (!linePrefix) return clean;
  // Ensure if linePrefix ends with \dac (no trailing space) and clean starts with an ASCII letter/number, add a space
  if (/\\(?:dac|dal|dar)$/i.test(linePrefix) && /^[a-zA-Z0-9]/.test(clean)) {
    return linePrefix + ' ' + clean;
  }
  return linePrefix + clean;
}

/**
 * Analyze a 101/401 block's lines[0..N-1] to detect character speaker name vs dialogue body.
 */
function parseDialogueBlock(lines, knownSpeakers = DEFAULT_KNOWN_SPEAKERS) {
  if (!Array.isArray(lines) || lines.length === 0) {
    return null;
  }

  const l0 = lines[0] || '';
  let speaker = '';
  let speakerMeta = null;
  let bodyRawLines = [];

  // Pattern 1: Tag-based speaker on line 0: \nc<Name>, \npc<Name>, \n<Name>, \dc<Name>, \dac<Name>, \nс<Name> (also handles unclosed \nc<Name at EOL)
  const tagMatch = l0.match(/^(\s*(?:\\dac\s*)?(?:VIMC\[\d+\]\s*)?"?\\(?:nc|npc|n|dc|dac|nс)<(?:\\c\[\d+\])?)([^>]+?)((?:\\c\[\d+\])?>(?:\\c\[\d+\])?:?\s*|:?\s*)$/i);
  if (tagMatch) {
    speaker = tagMatch[2].trim();
    const suffix = tagMatch[3].includes('>') ? tagMatch[3] : '>' + tagMatch[3];
    speakerMeta = {
      mode: 'standalone_line0',
      prefix: tagMatch[1],
      suffix: suffix
    };
    bodyRawLines = lines.slice(1);
  } else {
    // Check inline tag on line 0 followed by dialogue text on the same line 0
    const inlineTagMatch = l0.match(/^(\s*(?:\\dac\s*)?\\(?:nc|npc|n|dc|dac|nс)<)([^>]+)(>:?\s*)(.+)$/i);
    if (inlineTagMatch) {
      speaker = inlineTagMatch[2].trim();
      speakerMeta = {
        mode: 'inline_line0',
        prefix: inlineTagMatch[1],
        suffix: inlineTagMatch[3]
      };
      bodyRawLines = [inlineTagMatch[4], ...lines.slice(1)];
    }
  }

  // Pattern 2: Multi-line block where line 0 is a speaker name inside the message box
  if (!speakerMeta && lines.length >= 2 && l0.trim() !== '') {
    // 2a: Colon at end of line 0 (e.g. "\dac Asuna:", "\dac \c[6]Male Voice\c[0]:", "\dac \c[6]Male Voice:\c[0]", "\dac\}Female Voice:\{")
    const colonMatch = l0.match(/^(\s*(?:\\dac\s*)?(?:\\[\{\}]\s*)*(?:\\(?:c|fn)\\?\[[^\]]+\]\s*)*)([^:\\<>]{1,42}?)(:(?:\s*(?:\\(?:c|fn|dac)\\?\[?[^\]]*\]?|\\[\{\}]|\)))*\s*|(?:\s*(?:\\c\\?\[\d+\]|\\[\{\}]))+:\s*(?:\\[\{\}])*\s*)$/i);
    if (colonMatch) {
      const candidateName = colonMatch[2].trim();
      // Exclude lines that are obviously sentences rather than names
      if (candidateName && candidateName.split(/\s+/).length <= 6 && !/^(note|warning|tip|location|current|things)\b/i.test(candidateName)) {
        speaker = candidateName;
        speakerMeta = {
          mode: 'standalone_line0',
          prefix: colonMatch[1],
          suffix: colonMatch[3]
        };
        bodyRawLines = lines.slice(1);
      }
    }

    // 2b: Bracketed title/speaker on line 0: e.g. "\dac【Shonen Manga】", "\dac [TV Narrator]"
    if (!speakerMeta) {
      const bracketMatch = l0.match(/^(\s*(?:\\dac\s*)?(?:\\c\[\d+\]\s*)?([【\[]))([^】\]]{1,40})(([】\]])(?:\s*\\dac)?\s*)$/i);
      if (bracketMatch) {
        speaker = bracketMatch[3].trim();
        speakerMeta = {
          mode: 'standalone_line0',
          prefix: bracketMatch[1],
          suffix: bracketMatch[4]
        };
        bodyRawLines = lines.slice(1);
      }
    }

    // 2c: Un-coloned short known character name on line 0: e.g. "\dac Woman", "\dac Hebishima", "\dac Asuna  ", "\dac Kirito"
    if (!speakerMeta) {
      const plainMatch = l0.match(/^(\s*(?:\\dac\s*)?(?:\\c\[\d+\]\s*)?)([A-Za-z\?'’\s\-]{2,32}?)(\s*(?:\\c\[\d+\])?\s*)$/i);
      if (plainMatch) {
        const candidate = plainMatch[2].trim();
        const lower = candidate.toLowerCase();
        if (knownSpeakers.has(lower) || /\bvoice$/i.test(candidate)) {
          speaker = candidate;
          speakerMeta = {
            mode: 'standalone_line0',
            prefix: plainMatch[1],
            suffix: plainMatch[3]
          };
          bodyRawLines = lines.slice(1);
        }
      }
    }
  }

  // Pattern 3: Narration / system message without speaker
  if (!speakerMeta) {
    // Notice some narration blocks have an empty line 0 ("") and actual text on line 1!
    // We preserve leading/trailing empty lines in metadata so the vertical position in the message window stays identical!
    let leadingEmptyCount = 0;
    while (leadingEmptyCount < lines.length && lines[leadingEmptyCount] === '') {
      leadingEmptyCount++;
    }
    let trailingEmptyCount = 0;
    while (
      trailingEmptyCount < lines.length - leadingEmptyCount &&
      lines[lines.length - 1 - trailingEmptyCount] === ''
    ) {
      trailingEmptyCount++;
    }
    speakerMeta = {
      mode: 'none',
      leadingEmptyCount,
      trailingEmptyCount
    };
    bodyRawLines = lines.slice(leadingEmptyCount, lines.length - trailingEmptyCount);
  } else {
    // Also track trailing empty lines after speaker dialogue
    let trailingEmptyCount = 0;
    while (trailingEmptyCount < bodyRawLines.length && bodyRawLines[bodyRawLines.length - 1 - trailingEmptyCount] === '') {
      trailingEmptyCount++;
    }
    if (trailingEmptyCount > 0 && trailingEmptyCount < bodyRawLines.length) {
      speakerMeta.trailingEmptyCount = trailingEmptyCount;
      bodyRawLines = bodyRawLines.slice(0, bodyRawLines.length - trailingEmptyCount);
    } else {
      speakerMeta.trailingEmptyCount = 0;
    }
  }

  // Extract per-line prefixes (\dac, etc.) from bodyRawLines
  const linePrefixes = [];
  const cleanBodyLines = [];
  for (const bl of bodyRawLines) {
    const { linePrefix, cleanLine } = splitLinePrefix(bl);
    linePrefixes.push(linePrefix);
    cleanBodyLines.push(cleanLine);
  }

  const originalText = cleanBodyLines.join('\n');
  if (!speaker && originalText.trim() === '') {
    return null; // Completely blank 101/401 block
  }

  return {
    speaker,
    speakerMeta,
    linePrefixes,
    cleanBodyLines,
    originalText,
    rawLines: lines,
    controlCodes: extractControlCodes(originalText)
  };
}

/**
 * Reconstruct the array of 401 line strings from a parsed dialogue entry and its translation
 */
function reconstructDialogueLines(parsed, translatedText, translatedSpeaker, options = {}) {
  const speakerToUse = (translatedSpeaker && translatedSpeaker.trim()) ? translatedSpeaker.trim() : parsed.speaker;
  const hasTranslation = typeof translatedText === 'string' && translatedText.trim() !== '';

  if (!hasTranslation && (!translatedSpeaker || translatedSpeaker.trim() === '' || translatedSpeaker.trim() === parsed.speaker)) {
    return parsed.rawLines;
  }

  const textToUse = hasTranslation ? translatedText : parsed.originalText;
  let splitLines = textToUse.split(/\r?\n/);

  // Auto-wrap if the original had multiple lines (or if a single translated line is very long) and the user only wrote 1 line without manual \n
  const defaultPrefix = parsed.linePrefixes.find(p => p.trim() !== '') || parsed.linePrefixes[0] || '';
  if (splitLines.length === 1 && parsed.cleanBodyLines.length > 1 && splitLines[0].length > 52 && options.autoWrap !== false) {
    splitLines = smartWrapText(splitLines[0], parsed.cleanBodyLines.length, 58);
  }

  const reconstructedBody = splitLines.map((lineText, idx) => {
    const prefix = idx < parsed.linePrefixes.length ? parsed.linePrefixes[idx] : defaultPrefix;
    return joinLinePrefix(prefix, lineText);
  });

  const resultLines = [];
  const meta = parsed.speakerMeta;

  if (meta.mode === 'standalone_line0') {
    resultLines.push(`${meta.prefix}${speakerToUse}${meta.suffix}`);
    resultLines.push(...reconstructedBody);
  } else if (meta.mode === 'inline_line0') {
    const firstBody = reconstructedBody[0] || '';
    resultLines.push(`${meta.prefix}${speakerToUse}${meta.suffix}${firstBody}`);
    if (reconstructedBody.length > 1) {
      resultLines.push(...reconstructedBody.slice(1));
    }
  } else {
    for (let i = 0; i < (meta.leadingEmptyCount || 0); i++) {
      resultLines.push('');
    }
    resultLines.push(...reconstructedBody);
  }

  for (let i = 0; i < (meta.trailingEmptyCount || 0); i++) {
    resultLines.push('');
  }

  return resultLines;
}

/**
 * Smart word-wrapper that keeps RPG Maker control codes intact when splitting a long translated sentence
 */
function smartWrapText(text, targetLineCount = 2, maxCharsPerLine = 58) {
  const words = text.split(/\s+/);
  if (words.length <= 3) return [text];
  const totalLen = text.length;
  const idealLen = Math.max(maxCharsPerLine, Math.ceil(totalLen / Math.max(2, targetLineCount)));

  const lines = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w;
    } else if ((current.length + 1 + w.length) <= idealLen || lines.length >= targetLineCount - 1) {
      current += ' ' + w;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Parse a choice string (from code 102) to separate conditional/control prefix from translatable choice label
 * e.g. "if(s[133])\c[210]Why am I here?" -> { choicePrefix: "if(s[133])\c[210]", cleanChoice: "Why am I here?" }
 * e.g. "\dac Take a peek..." -> { choicePrefix: "\dac ", cleanChoice: "Take a peek..." }
 */
function parseChoiceString(rawChoice) {
  if (typeof rawChoice !== 'string') return { choicePrefix: '', cleanChoice: '' };
  const m = rawChoice.match(/^(\s*(?:if\s*\([^)]+\)\s*)?(?:\\dDCOG\[[^\]]+\]\s*)?(?:\\(?:dac|dal|dar)\s*)?)(.*)$/i);
  if (m && m[1]) {
    return {
      choicePrefix: m[1],
      cleanChoice: m[2]
    };
  }
  return {
    choicePrefix: '',
    cleanChoice: rawChoice
  };
}

function reconstructChoiceString(choicePrefix, translatedChoice) {
  let clean = repairMangledControlCodes(translatedChoice || '');
  if (/\\(?:dac|dal|dar)/i.test(choicePrefix)) {
    clean = clean.replace(/^\s*\\(?:dac|dal|dar)\s*/i, '');
  }
  if (choicePrefix && /\\(?:dac|dal|dar)$/i.test(choicePrefix) && /^[a-zA-Z0-9]/.test(clean)) {
    return choicePrefix + ' ' + clean;
  }
  return (choicePrefix || '') + clean;
}

/**
 * First pass on an event command list to gather any speaker names in <...> or Name: format
 */
function collectSpeakersFromList(list, knownSpeakers) {
  if (!Array.isArray(list)) return;
  for (let i = 0; i < list.length; i++) {
    const cmd = list[i];
    if (cmd && cmd.code === 401 && typeof cmd.parameters?.[0] === 'string') {
      const s = cmd.parameters[0];
      const mTag = s.match(/\\(?:nc|npc|n|dc|dac|nс)<(?:\\c\[\d+\])?([^>\\]+)(?:\\c\[\d+\])?>/i);
      if (mTag && mTag[1].trim().length <= 35) {
        knownSpeakers.add(mTag[1].trim().toLowerCase());
      }
    }
  }
}

/**
 * Walk an event command list (in MapXXX.json, CommonEvents.json, or Troops.json)
 * Can both EXTRACT entries and APPLY translations in a single deterministic structure.
 */
function processEventList(list, contextPrefix, contextLabel, knownSpeakers, mode = 'extract', translationsMap = null, options = {}) {
  if (!Array.isArray(list)) return { entries: [], newList: list };
  const entries = [];
  const newList = mode === 'apply' ? [] : null;

  let i = 0;
  while (i < list.length) {
    const cmd = list[i];
    if (!cmd) {
      if (mode === 'apply') newList.push(cmd);
      i++;
      continue;
    }

    // 1. Show Text (101 + consecutive 401s)
    if (cmd.code === 101) {
      const startCmdIdx = i;
      const cmd401s = [];
      let j = i + 1;
      while (j < list.length && list[j] && list[j].code === 401) {
        cmd401s.push(list[j]);
        j++;
      }
      const rawLines = cmd401s.map(c => (c.parameters && typeof c.parameters[0] === 'string') ? c.parameters[0] : '');
      const parsed = parseDialogueBlock(rawLines, knownSpeakers);

      if (parsed) {
        const entryId = `${contextPrefix}_c${startCmdIdx}_dlg`;
        if (mode === 'extract') {
          entries.push({
            id: entryId,
            type: 'dialogue',
            context: contextLabel,
            cmdIndex: startCmdIdx,
            speaker: parsed.speaker,
            originalText: parsed.originalText,
            rawPreview: rawLines.join('\n'),
            linePrefixes: parsed.linePrefixes,
            speakerMode: parsed.speakerMeta.mode,
            controlCodes: parsed.controlCodes
          });
        } else if (mode === 'apply') {
          newList.push(cmd);
          const tr = translationsMap ? translationsMap[entryId] : null;
          const newLines = tr
            ? reconstructDialogueLines(parsed, tr.translatedText, tr.translatedSpeaker, options)
            : rawLines;
          const indent = cmd401s[0] ? cmd401s[0].indent : cmd.indent;
          for (const nl of newLines) {
            newList.push({
              code: 401,
              indent: indent,
              parameters: [nl]
            });
          }
        }
      } else if (mode === 'apply') {
        newList.push(cmd);
        for (const c401 of cmd401s) newList.push(c401);
      }

      i = j;
      continue;
    }

    // 2. Show Choices (102 + matching 402 branches)
    if (cmd.code === 102 && Array.isArray(cmd.parameters?.[0])) {
      const startCmdIdx = i;
      const choices = cmd.parameters[0];
      const updatedChoices = [...choices];

      for (let cIdx = 0; cIdx < choices.length; cIdx++) {
        const rawChoice = choices[cIdx];
        const { choicePrefix, cleanChoice } = parseChoiceString(rawChoice);
        const entryId = `${contextPrefix}_c${startCmdIdx}_ch_${cIdx}`;

        if (mode === 'extract') {
          entries.push({
            id: entryId,
            type: 'choice',
            context: `${contextLabel} [Lựa chọn #${cIdx + 1}]`,
            cmdIndex: startCmdIdx,
            choiceIndex: cIdx,
            speaker: '',
            choicePrefix: choicePrefix,
            originalText: cleanChoice,
            rawPreview: rawChoice,
            controlCodes: extractControlCodes(cleanChoice)
          });
        } else if (mode === 'apply') {
          const tr = translationsMap ? translationsMap[entryId] : null;
          if (tr && typeof tr.translatedText === 'string' && tr.translatedText.trim() !== '') {
            const newChoiceStr = reconstructChoiceString(choicePrefix, tr.translatedText);
            updatedChoices[cIdx] = newChoiceStr;

            // Also update matching code 402 at the same indent before matching 404
            const targetIndent = cmd.indent;
            for (let k = startCmdIdx + 1; k < list.length; k++) {
              const branchCmd = list[k];
              if (!branchCmd) continue;
              if (branchCmd.indent === targetIndent && branchCmd.code === 404) {
                break;
              }
              if (
                branchCmd.indent === targetIndent &&
                branchCmd.code === 402 &&
                Array.isArray(branchCmd.parameters) &&
                branchCmd.parameters[0] === cIdx
              ) {
                branchCmd.parameters[1] = newChoiceStr;
                break;
              }
            }
          }
        }
      }

      if (mode === 'apply') {
        const clonedCmd = JSON.parse(JSON.stringify(cmd));
        clonedCmd.parameters[0] = updatedChoices;
        newList.push(clonedCmd);
      }
      i++;
      continue;
    }

    // 3. Show Scrolling Text (105 + consecutive 405s)
    if (cmd.code === 105) {
      const startCmdIdx = i;
      const cmd405s = [];
      let j = i + 1;
      while (j < list.length && list[j] && list[j].code === 405) {
        cmd405s.push(list[j]);
        j++;
      }
      const rawLines = cmd405s.map(c => c.parameters?.[0] || '');
      const originalText = rawLines.join('\n');
      if (originalText.trim() !== '') {
        const entryId = `${contextPrefix}_c${startCmdIdx}_scroll`;
        if (mode === 'extract') {
          entries.push({
            id: entryId,
            type: 'dialogue',
            context: `${contextLabel} [Cuộn chữ]`,
            cmdIndex: startCmdIdx,
            speaker: '',
            originalText,
            rawPreview: originalText,
            controlCodes: extractControlCodes(originalText)
          });
        } else if (mode === 'apply') {
          newList.push(cmd);
          const tr = translationsMap ? translationsMap[entryId] : null;
          const linesToUse = (tr && tr.translatedText && tr.translatedText.trim() !== '')
            ? repairMangledControlCodes(tr.translatedText).split(/\r?\n/)
            : rawLines;
          const indent = cmd405s[0] ? cmd405s[0].indent : cmd.indent;
          for (const nl of linesToUse) {
            newList.push({ code: 405, indent, parameters: [nl] });
          }
        }
      } else if (mode === 'apply') {
        newList.push(cmd);
        for (const c405 of cmd405s) newList.push(c405);
      }
      i = j;
      continue;
    }

    // 4. Control Variables (122) setting a string literal with words
    if (
      cmd.code === 122 &&
      Array.isArray(cmd.parameters) &&
      cmd.parameters[3] === 4 &&
      typeof cmd.parameters[4] === 'string'
    ) {
      const rawVal = cmd.parameters[4];
      const strMatch = rawVal.match(/^(['"])([\s\S]*)\1$/);
      if (strMatch && /[a-zA-Z]{2,}/.test(strMatch[2])) {
        const quoteChar = strMatch[1];
        const innerText = strMatch[2];
        const entryId = `${contextPrefix}_c${i}_var${cmd.parameters[0]}`;
        if (mode === 'extract') {
          entries.push({
            id: entryId,
            type: 'other',
            context: `${contextLabel} [Biến #${cmd.parameters[0]}]`,
            cmdIndex: i,
            speaker: '',
            originalText: innerText,
            rawPreview: rawVal,
            controlCodes: extractControlCodes(innerText)
          });
        } else if (mode === 'apply') {
          const clonedCmd = JSON.parse(JSON.stringify(cmd));
          const tr = translationsMap ? translationsMap[entryId] : null;
          if (tr && typeof tr.translatedText === 'string' && tr.translatedText.trim() !== '') {
            // Strip raw newlines inside code 122 script string literals so eval() never throws SyntaxError
            const singleLine = repairMangledControlCodes(tr.translatedText).replace(/\r?\n+/g, ' ').trim();
            const fixed = singleLine.replace(new RegExp(quoteChar, 'g'), `\\${quoteChar}`);
            clonedCmd.parameters[4] = `${quoteChar}${fixed}${quoteChar}`;
          }
          newList.push(clonedCmd);
          i++;
          continue;
        }
      }
    }

    // 5. Plugin Command (356) containing floating text e.g. >地图临时漂浮文字 : ... : 文本[...]
    if (cmd.code === 356 && typeof cmd.parameters?.[0] === 'string') {
      const pStr = cmd.parameters[0];
      const floatMatch = pStr.match(/^(>.*?:\s*文本\[)([\s\S]+)(\]\s*)$/);
      if (floatMatch && /[a-zA-Z]{2,}/.test(floatMatch[2])) {
        const entryId = `${contextPrefix}_c${i}_plug`;
        if (mode === 'extract') {
          entries.push({
            id: entryId,
            type: 'other',
            context: `${contextLabel} [Chữ nổi]`,
            cmdIndex: i,
            speaker: '',
            originalText: floatMatch[2],
            rawPreview: pStr,
            controlCodes: extractControlCodes(floatMatch[2])
          });
        } else if (mode === 'apply') {
          const clonedCmd = JSON.parse(JSON.stringify(cmd));
          const tr = translationsMap ? translationsMap[entryId] : null;
          if (tr && typeof tr.translatedText === 'string' && tr.translatedText.trim() !== '') {
            clonedCmd.parameters[0] = `${floatMatch[1]}${repairMangledControlCodes(tr.translatedText)}${floatMatch[3]}`;
          }
          newList.push(clonedCmd);
          i++;
          continue;
        }
      }
    }

    if (mode === 'apply') {
      newList.push(cmd);
    }
    i++;
  }

  return { entries, newList };
}

/**
 * Parse or apply translations to any RPG Maker MV JSON file
 */
function processGameJson(fileName, data, mode = 'extract', translationsMap = null, options = {}) {
  const entries = [];
  const knownSpeakers = new Set(DEFAULT_KNOWN_SPEAKERS);

  // 1. CommonEvents.json
  if (fileName === 'CommonEvents.json' && Array.isArray(data)) {
    data.forEach(ce => ce && collectSpeakersFromList(ce.list, knownSpeakers));
    for (let idx = 0; idx < data.length; idx++) {
      const ce = data[idx];
      if (!ce || !Array.isArray(ce.list)) continue;
      const label = `CommonEvent #${ce.id || idx}${ce.name ? ` (${ce.name})` : ''}`;
      const res = processEventList(ce.list, `ce_${ce.id || idx}`, label, knownSpeakers, mode, translationsMap, options);
      if (mode === 'extract') {
        entries.push(...res.entries);
      } else {
        ce.list = res.newList;
      }
    }
    return { entries, data };
  }

  // 2. Troops.json
  if (fileName === 'Troops.json' && Array.isArray(data)) {
    data.forEach(tr => tr && Array.isArray(tr.pages) && tr.pages.forEach(p => p && collectSpeakersFromList(p.list, knownSpeakers)));
    for (let tIdx = 0; tIdx < data.length; tIdx++) {
      const troop = data[tIdx];
      if (!troop) continue;
      if (typeof troop.name === 'string' && troop.name.trim() !== '') {
        const nameId = `troop_${troop.id || tIdx}_name`;
        if (mode === 'extract') {
          entries.push({
            id: nameId,
            type: 'other',
            context: `Troop #${troop.id || tIdx} [Tên nhóm quái]`,
            speaker: '',
            originalText: troop.name,
            rawPreview: troop.name,
            controlCodes: extractControlCodes(troop.name)
          });
        } else if (translationsMap?.[nameId]?.translatedText?.trim()) {
          troop.name = repairMangledControlCodes(translationsMap[nameId].translatedText);
        }
      }
      if (Array.isArray(troop.pages)) {
        for (let pIdx = 0; pIdx < troop.pages.length; pIdx++) {
          const page = troop.pages[pIdx];
          if (!page || !Array.isArray(page.list)) continue;
          const label = `Troop #${troop.id || tIdx} - Trang ${pIdx + 1}`;
          const res = processEventList(page.list, `tr_${troop.id || tIdx}_p${pIdx}`, label, knownSpeakers, mode, translationsMap, options);
          if (mode === 'extract') entries.push(...res.entries);
          else page.list = res.newList;
        }
      }
    }
    return { entries, data };
  }

  // 3. MapXXX.json
  if (/^Map\d+\.json$/i.test(fileName) && data && typeof data === 'object') {
    if (typeof data.displayName === 'string' && data.displayName.trim() !== '') {
      const dnId = `map_display_name`;
      if (mode === 'extract') {
        entries.push({
          id: dnId,
          type: 'other',
          context: `${fileName} [Tên hiển thị Map]`,
          speaker: '',
          originalText: data.displayName,
          rawPreview: data.displayName,
          controlCodes: extractControlCodes(data.displayName)
        });
      } else if (translationsMap?.[dnId]?.translatedText?.trim()) {
        data.displayName = repairMangledControlCodes(translationsMap[dnId].translatedText);
      }
    }

    if (Array.isArray(data.events)) {
      data.events.forEach(ev => ev && Array.isArray(ev.pages) && ev.pages.forEach(p => p && collectSpeakersFromList(p.list, knownSpeakers)));
      for (let eIdx = 0; eIdx < data.events.length; eIdx++) {
        const ev = data.events[eIdx];
        if (!ev || !Array.isArray(ev.pages)) continue;
        for (let pIdx = 0; pIdx < ev.pages.length; pIdx++) {
          const page = ev.pages[pIdx];
          if (!page || !Array.isArray(page.list)) continue;
          const label = `Event #${ev.id || eIdx}${ev.name ? ` (${ev.name})` : ''} - Trang ${pIdx + 1}`;
          const res = processEventList(page.list, `ev_${ev.id || eIdx}_p${pIdx}`, label, knownSpeakers, mode, translationsMap, options);
          if (mode === 'extract') entries.push(...res.entries);
          else page.list = res.newList;
        }
      }
    }
    return { entries, data };
  }

  // 4. Database Array Files (Actors, Classes, Skills, Items, Weapons, Armors, Enemies, States)
  const DB_FIELDS = ['name', 'nickname', 'description', 'profile', 'message1', 'message2', 'message3', 'message4'];
  if (Array.isArray(data) && ['Actors.json', 'Classes.json', 'Skills.json', 'Items.json', 'Weapons.json', 'Armors.json', 'Enemies.json', 'States.json'].includes(fileName)) {
    for (let idx = 0; idx < data.length; idx++) {
      const item = data[idx];
      if (!item || typeof item !== 'object') continue;
      for (const field of DB_FIELDS) {
        if (typeof item[field] === 'string' && item[field].trim() !== '') {
          const entryId = `db_${item.id || idx}_${field}`;
          if (mode === 'extract') {
            entries.push({
              id: entryId,
              type: 'other',
              context: `#${item.id || idx} [${field}]`,
              speaker: '',
              originalText: item[field],
              rawPreview: item[field],
              controlCodes: extractControlCodes(item[field])
            });
          } else if (translationsMap?.[entryId]?.translatedText?.trim()) {
            item[field] = repairMangledControlCodes(translationsMap[entryId].translatedText);
          }
        }
      }
    }
    return { entries, data };
  }

  // 5. System.json
  if (fileName === 'System.json' && data && typeof data === 'object') {
    const sysScalarFields = ['gameTitle', 'currencyUnit'];
    for (const f of sysScalarFields) {
      if (typeof data[f] === 'string' && data[f].trim() !== '') {
        const entryId = `sys_${f}`;
        if (mode === 'extract') {
          entries.push({
            id: entryId,
            type: 'other',
            context: `System [${f}]`,
            speaker: '',
            originalText: data[f],
            rawPreview: data[f],
            controlCodes: extractControlCodes(data[f])
          });
        } else if (translationsMap?.[entryId]?.translatedText?.trim()) {
          data[f] = repairMangledControlCodes(translationsMap[entryId].translatedText);
        }
      }
    }

    const sysArrayFields = ['armorTypes', 'elements', 'equipTypes', 'skillTypes', 'weaponTypes'];
    for (const af of sysArrayFields) {
      if (Array.isArray(data[af])) {
        for (let i = 0; i < data[af].length; i++) {
          if (typeof data[af][i] === 'string' && data[af][i].trim() !== '') {
            const entryId = `sys_${af}_${i}`;
            if (mode === 'extract') {
              entries.push({
                id: entryId,
                type: 'other',
                context: `System [${af} #${i}]`,
                speaker: '',
                originalText: data[af][i],
                rawPreview: data[af][i],
                controlCodes: extractControlCodes(data[af][i])
              });
            } else if (translationsMap?.[entryId]?.translatedText?.trim()) {
              data[af][i] = repairMangledControlCodes(translationsMap[entryId].translatedText);
            }
          }
        }
      }
    }

    if (data.terms && typeof data.terms === 'object') {
      for (const termCat of ['basic', 'commands', 'params']) {
        if (Array.isArray(data.terms[termCat])) {
          for (let i = 0; i < data.terms[termCat].length; i++) {
            const val = data.terms[termCat][i];
            if (typeof val === 'string' && val.trim() !== '') {
              const entryId = `sys_terms_${termCat}_${i}`;
              if (mode === 'extract') {
                entries.push({
                  id: entryId,
                  type: 'other',
                  context: `System [terms.${termCat} #${i}]`,
                  speaker: '',
                  originalText: val,
                  rawPreview: val,
                  controlCodes: extractControlCodes(val)
                });
              } else if (translationsMap?.[entryId]?.translatedText?.trim()) {
                data.terms[termCat][i] = repairMangledControlCodes(translationsMap[entryId].translatedText);
              }
            }
          }
        }
      }
      if (data.terms.messages && typeof data.terms.messages === 'object') {
        for (const [mKey, mVal] of Object.entries(data.terms.messages)) {
          if (typeof mVal === 'string' && mVal.trim() !== '') {
            const entryId = `sys_terms_msg_${mKey}`;
            if (mode === 'extract') {
              entries.push({
                id: entryId,
                type: 'other',
                context: `System [terms.messages.${mKey}]`,
                speaker: '',
                originalText: mVal,
                rawPreview: mVal,
                controlCodes: extractControlCodes(mVal)
              });
            } else if (translationsMap?.[entryId]?.translatedText?.trim()) {
              data.terms.messages[mKey] = repairMangledControlCodes(translationsMap[entryId].translatedText);
            }
          }
        }
      }
    }
    return { entries, data };
  }

  return { entries, data };
}

/**
 * Format entries to .txt for external translation (Google Translate, DeepL, GitHub tools)
 * Supports:
 * - format: 'tagged' ([@0001] Text...) or 'plain' (1 line per entry)
 * - protectCodes: true (replaces \c[18], \v[79] with {#0}, {#1} so translators don't touch them) or false
 * - joinMultiline: true (joins multi-line dialogue with ' <br> ' or ' // ' so Google Translate translates full sentences!)
 */
function exportEntriesToTxt(entries, options = {}) {
  const {
    format = 'tagged',
    protectCodes = true,
    lineBreakToken = ' // ',
    onlyUntranslated = false,
    filterType = 'all'
  } = options;

  const lines = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (filterType !== 'all' && e.type !== filterType) continue;
    if (onlyUntranslated && e.translatedText && e.translatedText.trim() !== '') continue;

    // Replace newlines within a single dialogue block with lineBreakToken so 1 dialogue box = 1 full sentence line
    let text = e.originalText.replace(/\r?\n/g, lineBreakToken);

    if (protectCodes) {
      let tokenIdx = 0;
      text = text.replace(INLINE_CONTROL_CODE_REGEX, () => `{#${tokenIdx++}}`);
    }

    if (format === 'plain') {
      lines.push(text);
    } else {
      const num = String(i + 1).padStart(4, '0');
      lines.push(`[@${num}] ${text}`);
    }
  }
  return lines.join('\n');
}

/**
 * Import translated .txt content back and match against entries, automatically restoring protected control codes
 * and repairing any mangled RPG Maker escape sequences.
 */
function importTranslationsFromTxt(entries, txtContent, options = {}) {
  const {
    lineBreakToken = '//',
    onlyUntranslated = false,
    filterType = 'all'
  } = options;

  const updatedMap = {};
  let matchedCount = 0;

  // Determine whether the input uses [@0001] or [+0001] tags (Google Translate often turns @ into +)
  const hasIdTags = /\[\s*[\+@#\*＠＋]\s*\d+\s*\]/.test(txtContent);

  const restoreEntryText = (entry, rawTranslated) => {
    let t = rawTranslated.trim();
    if (!t) return '';

    // Restore {#0}, {#1} (even if Google Translate added spaces like "{ # 0 }")
    const codes = extractControlCodes(entry.originalText);
    t = t.replace(/\{\s*#\s*(\d+)\s*\}/g, (full, idxStr) => {
      const idx = parseInt(idxStr, 10);
      return idx >= 0 && idx < codes.length ? codes[idx] : full;
    });

    // Convert lineBreakToken (" // " or "<br>") back to "\n"
    if (lineBreakToken === '//') {
      t = t.replace(/\s*\/\/\s*/g, '\n');
    } else if (lineBreakToken) {
      const escaped = lineBreakToken.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      t = t.replace(new RegExp(`\\s*${escaped}\\s*`, 'gi'), '\n');
    }
    t = t.replace(/\s*<br\s*\/?>\s*/gi, '\n');

    return repairMangledControlCodes(t);
  };

  if (hasIdTags) {
    // Parse by [@NNNN] or [+NNNN] blocks (handles multi-line or single-line tagged output)
    const regex = /\[\s*[\+@#\*＠＋]\s*(\d+)\s*\]([\s\S]*?)(?=\[\s*[\+@#\*＠＋]\s*\d+\s*\]|$)/g;
    let m;
    while ((m = regex.exec(txtContent)) !== null) {
      const idx = parseInt(m[1], 10) - 1;
      const rawBody = m[2];
      if (idx >= 0 && idx < entries.length) {
        const entry = entries[idx];
        const restored = restoreEntryText(entry, rawBody);
        if (restored) {
          updatedMap[entry.id] = {
            translatedText: restored,
            translatedSpeaker: entry.translatedSpeaker || ''
          };
          matchedCount++;
        }
      }
    }
  } else {
    // Plain line-by-line matching against target entries
    const targetEntries = entries.filter(e => {
      if (filterType !== 'all' && e.type !== filterType) return false;
      if (onlyUntranslated && e.translatedText && e.translatedText.trim() !== '') return false;
      return true;
    });
    const rawLines = txtContent.split(/\r?\n/);
    const limit = Math.min(targetEntries.length, rawLines.length);
    for (let i = 0; i < limit; i++) {
      const entry = targetEntries[i];
      const restored = restoreEntryText(entry, rawLines[i]);
      if (restored) {
        updatedMap[entry.id] = {
          translatedText: restored,
          translatedSpeaker: entry.translatedSpeaker || ''
        };
        matchedCount++;
      }
    }
  }

  return { updatedMap, matchedCount };
}

/**
 * Repair common Google Translate control-code corruptions found in legacy translated folders
 * e.g. "\i[90]" translated to "[90]", "\Tôi[90]", "À tôi[90]", "Ồ [90]"
 * or bare "}" where original had "\}" or "\{"
 */
function normalizeLegacyTranslationLine(origClean, transClean) {
  let res = repairMangledControlCodes(transClean || '');

  // 1. Fix broken \i[90] or \I[90]
  if (/\\i\\?\[90\]/i.test(origClean) && !/\\i\[90\]/i.test(res)) {
    const iconMatch = origClean.match(/\\i\\?\[90\]/i);
    const iconCode = iconMatch ? iconMatch[0].replace(/\\\[/, '[') : '\\i[90]';
    if (/(?:\\?\s*(?:Tôi|tôi|Ồ|À tôi)\s*)?\[\s*90\s*\]/.test(res)) {
      res = res.replace(/(?:\\?\s*(?:Tôi|tôi|Ồ|À tôi)\s*)?\[\s*90\s*\]/g, iconCode);
    } else {
      res = res.trimEnd() + ' ' + iconCode;
    }
  }

  // 2. Fix bare "}" where original had "\}" or "\{"
  if (/\\[\{\}]/.test(origClean)) {
    res = res.replace(/(^|[^\\])\}(\\c\[\d+\])/g, '$1\\}$2');
    res = res.replace(/\s+\}$/, ' \\{');
    if (/^\\}/.test(origClean) && !/^\\}/.test(res)) {
      res = '\\}' + res.replace(/^\}\s*/, '');
    }
    if (/\\{\s*$/.test(origClean) && !/\\{\s*$/.test(res)) {
      res = res.replace(/[\{\}]\s*$/, '').trimEnd() + ' \\{';
    }
  }

  // 3. If origClean starts with \c[N] (e.g. \c[210]) and translation lost it
  const leadColor = origClean.match(/^(\\c\\?\[\d+\])/i);
  if (leadColor) {
    const normColor = leadColor[1].replace(/\\\[/, '[');
    if (!res.toLowerCase().startsWith(normColor.toLowerCase())) {
      res = normColor + res;
    }
  }

  return res;
}

module.exports = {
  IGNORED_FILES,
  DEFAULT_KNOWN_SPEAKERS,
  SELFPLATE_VIRTUAL_FILES,
  extractControlCodes,
  repairMangledControlCodes,
  normalizeLegacyTranslationLine,
  parseDialogueBlock,
  reconstructDialogueLines,
  parseChoiceString,
  reconstructChoiceString,
  processGameJson,
  processSelfplatePlugin,
  exportEntriesToTxt,
  importTranslationsFromTxt
};
