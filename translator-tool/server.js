const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');
const parser = require('./parser.js');
const docFormats = require('./doc_formats.js');

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3456;
const DEFAULT_DATA_DIR = path.resolve(__dirname, '..', 'www', 'data');
const WORKSPACE_DIR = path.resolve(__dirname, 'workspace');
const TRANSLATIONS_DIR = path.join(WORKSPACE_DIR, 'translations');
const BACKUPS_DIR = path.join(WORKSPACE_DIR, 'backups');
const UPLOADED_DIR = path.join(WORKSPACE_DIR, 'uploaded');
const SPEAKERS_FILE = path.join(WORKSPACE_DIR, 'speakers.json');
const CONFIG_FILE = path.join(WORKSPACE_DIR, 'config.json');

// Ensure workspace directories exist
for (const d of [WORKSPACE_DIR, TRANSLATIONS_DIR, BACKUPS_DIR, UPLOADED_DIR]) {
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
}

let currentDataDir = DEFAULT_DATA_DIR;
if (fs.existsSync(CONFIG_FILE)) {
  try {
    const cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    if (cfg.dataDir && fs.existsSync(cfg.dataDir)) {
      currentDataDir = cfg.dataDir;
    }
  } catch (e) {}
}

// Global speaker dictionary: { [originalSpeaker]: translatedSpeaker }
let speakerDict = {};
if (fs.existsSync(SPEAKERS_FILE)) {
  try {
    speakerDict = JSON.parse(fs.readFileSync(SPEAKERS_FILE, 'utf8'));
  } catch (e) {
    speakerDict = {};
  }
}

function saveSpeakerDict() {
  fs.writeFileSync(SPEAKERS_FILE, JSON.stringify(speakerDict, null, 2), 'utf8');
}

// In-memory cache of parsed entries per file: Map<fileName, { entries, summary, mtime }>
const fileCache = new Map();

function getFileCategory(fileName) {
  if (parser.SELFPLATE_VIRTUAL_FILES[fileName]) return 'Menu';
  if (fileName === 'CommonEvents.json') return 'CommonEvents';
  if (/^Map\d+\.json$/i.test(fileName)) return 'Map';
  if (fileName === 'System.json') return 'System';
  if (fileName === 'Troops.json') return 'Battle';
  return 'Database';
}

function getPluginsJsPath() {
  const candidate = path.resolve(currentDataDir, '..', 'js', 'plugins.js');
  if (fs.existsSync(candidate)) return candidate;
  const fallback = path.resolve(__dirname, '..', 'www', 'js', 'plugins.js');
  return fs.existsSync(fallback) ? fallback : null;
}

function parsePluginsJsContent(rawJs) {
  const start = rawJs.indexOf('[');
  const end = rawJs.lastIndexOf(']');
  if (start === -1 || end === -1) throw new Error('plugins.js không đúng định dạng var $plugins = [...]');
  const header = rawJs.slice(0, start);
  const footer = rawJs.slice(end + 1);
  const pluginsArray = JSON.parse(rawJs.slice(start, end + 1));
  return { header, footer, pluginsArray };
}

function readOriginalPluginsArray() {
  const backupPath = getBackupPath('plugins.js');
  const livePath = getPluginsJsPath();
  const srcPath = fs.existsSync(backupPath) ? backupPath : livePath;
  if (!srcPath || !fs.existsSync(srcPath)) return null;
  return parsePluginsJsContent(fs.readFileSync(srcPath, 'utf8')).pluginsArray;
}

function getTranslationStatePath(fileName) {
  return path.join(TRANSLATIONS_DIR, `${fileName}.trans.json`);
}

function getBackupPath(fileName) {
  return path.join(BACKUPS_DIR, fileName);
}

function loadSavedTranslations(fileName) {
  const p = getTranslationStatePath(fileName);
  if (!fs.existsSync(p)) return { entries: {}, appliedToGame: false, updatedAt: null };
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    return { entries: {}, appliedToGame: false, updatedAt: null };
  }
}

function saveTranslationsToDisk(fileName, stateObj) {
  const p = getTranslationStatePath(fileName);
  fs.writeFileSync(p, JSON.stringify(stateObj, null, 2), 'utf8');
}

/**
 * Read source JSON for extraction (prefers untouched backup if it exists so original text is never lost)
 */
function readOriginalGameJson(fileName) {
  const backupPath = getBackupPath(fileName);
  const targetPath = path.join(currentDataDir, fileName);
  const sourcePath = fs.existsSync(backupPath) ? backupPath : targetPath;
  const rawContent = fs.readFileSync(sourcePath, 'utf8');
  return JSON.parse(rawContent);
}

/**
 * Parse and merge saved translations for a single file (or virtual Selfplate plugin file)
 */
function loadAndIndexFile(fileName, forceReload = false) {
  const isSelfplate = Boolean(parser.SELFPLATE_VIRTUAL_FILES[fileName]);
  const targetPath = isSelfplate ? getPluginsJsPath() : path.join(currentDataDir, fileName);
  if (!targetPath || !fs.existsSync(targetPath)) return null;

  if (!forceReload && fileCache.has(fileName)) {
    return fileCache.get(fileName);
  }

  let entries = [];
  try {
    if (isSelfplate) {
      const pluginsArr = readOriginalPluginsArray();
      if (!pluginsArr) return null;
      entries = parser.processSelfplatePlugin(fileName, pluginsArr, 'extract').entries;
    } else {
      const data = readOriginalGameJson(fileName);
      entries = parser.processGameJson(fileName, data, 'extract').entries;
    }
  } catch (e) {
    return null;
  }

  const savedState = loadSavedTranslations(fileName);
  const savedMap = savedState.entries || {};

  let translatedCount = 0;
  let dialogueCount = 0;
  let choiceCount = 0;
  let otherCount = 0;
  let warningCount = 0;

  const enrichedEntries = entries.map((e, index) => {
    const saved = savedMap[e.id] || {};
    const translatedText = typeof saved.translatedText === 'string' ? saved.translatedText : '';
    const translatedSpeaker = (typeof saved.translatedSpeaker === 'string' && saved.translatedSpeaker.trim() !== '')
      ? saved.translatedSpeaker
      : (e.speaker && speakerDict[e.speaker] ? speakerDict[e.speaker] : '');

    const isTranslated = translatedText.trim() !== '';
    if (isTranslated) translatedCount++;

    if (e.type === 'dialogue') dialogueCount++;
    else if (e.type === 'choice') choiceCount++;
    else otherCount++;

    // Validate control codes if translated
    const missingCodes = [];
    if (isTranslated && Array.isArray(e.controlCodes) && e.controlCodes.length > 0) {
      for (const code of e.controlCodes) {
        if (!translatedText.toLowerCase().includes(code.toLowerCase())) {
          missingCodes.push(code);
        }
      }
      if (missingCodes.length > 0) warningCount++;
    }

    return {
      ...e,
      index: index + 1,
      translatedText,
      translatedSpeaker,
      isTranslated,
      missingCodes
    };
  });

  const totalEntries = enrichedEntries.length;
  let status = 'untranslated';
  if (totalEntries === 0) status = 'empty';
  else if (translatedCount >= totalEntries) status = 'completed';
  else if (translatedCount > 0) status = 'in_progress';

  const summary = {
    fileName,
    category: getFileCategory(fileName),
    totalEntries,
    translatedCount,
    dialogueCount,
    choiceCount,
    otherCount,
    warningCount,
    progress: totalEntries > 0 ? Math.round((translatedCount / totalEntries) * 100) : 0,
    status,
    appliedToGame: Boolean(savedState.appliedToGame),
    hasBackup: fs.existsSync(getBackupPath(isSelfplate ? 'plugins.js' : fileName)),
    updatedAt: savedState.updatedAt || null
  };

  const cached = { entries: enrichedEntries, summary };
  fileCache.set(fileName, cached);
  return cached;
}

/**
 * Scan all valid JSON files in currentDataDir + Drill_SceneSelfplate virtual files from www/js/plugins.js
 */
function buildFullIndex(forceReload = false) {
  if (forceReload) fileCache.clear();
  if (!fs.existsSync(currentDataDir)) return [];

  const selfplateFiles = getPluginsJsPath() ? Object.keys(parser.SELFPLATE_VIRTUAL_FILES) : [];

  const allFiles = [
    ...selfplateFiles,
    ...fs.readdirSync(currentDataDir).filter(f => f.endsWith('.json') && !parser.IGNORED_FILES.has(f))
  ].sort((a, b) => {
    const catA = getFileCategory(a);
    const catB = getFileCategory(b);
    const order = { Menu: 0, CommonEvents: 1, System: 2, Database: 3, Battle: 4, Map: 5 };
    if (order[catA] !== order[catB]) return order[catA] - order[catB];
    return a.localeCompare(b, undefined, { numeric: true });
  });

  const summaries = [];
  for (const f of allFiles) {
    const item = loadAndIndexFile(f, forceReload);
    if (item) summaries.push(item.summary);
  }
  return summaries;
}

/**
 * Apply translations of a file directly into currentDataDir/<fileName> (or www/js/plugins.js for Selfplate)
 */
function applyTranslationsToGameFile(fileName, options = {}) {
  const isSelfplate = Boolean(parser.SELFPLATE_VIRTUAL_FILES[fileName]);

  if (isSelfplate) {
    const pluginsPath = getPluginsJsPath();
    if (!pluginsPath || !fs.existsSync(pluginsPath)) {
      throw new Error('Không tìm thấy file www/js/plugins.js');
    }
    const backupPath = getBackupPath('plugins.js');
    if (!fs.existsSync(backupPath)) {
      fs.copyFileSync(pluginsPath, backupPath);
    }

    const origPluginsArr = readOriginalPluginsArray();
    const liveParsed = parsePluginsJsContent(fs.readFileSync(pluginsPath, 'utf8'));

    // Reset only this specific plugin's parameters from the pristine backup before applying its translations
    const targetPluginName = parser.SELFPLATE_VIRTUAL_FILES[fileName].pluginName;
    for (let i = 0; i < liveParsed.pluginsArray.length; i++) {
      if (liveParsed.pluginsArray[i]?.name === targetPluginName && origPluginsArr[i]?.name === targetPluginName) {
        liveParsed.pluginsArray[i] = JSON.parse(JSON.stringify(origPluginsArr[i]));
      }
    }

    const savedState = loadSavedTranslations(fileName);
    const savedEntries = savedState.entries || {};
    const indexed = loadAndIndexFile(fileName, false);
    const effectiveMap = {};

    if (indexed) {
      for (const e of indexed.entries) {
        const trEntry = savedEntries[e.id] || {};
        const tText = trEntry.translatedText || '';
        const tSpeaker = trEntry.translatedSpeaker || (e.speaker && speakerDict[e.speaker] ? speakerDict[e.speaker] : '');
        if (tText.trim() !== '' || (tSpeaker && tSpeaker !== e.speaker)) {
          effectiveMap[e.id] = { translatedText: tText, translatedSpeaker: tSpeaker };
        }
      }
    }

    parser.processSelfplatePlugin(fileName, liveParsed.pluginsArray, 'apply', effectiveMap);

    const outJs = `${liveParsed.header}${JSON.stringify(liveParsed.pluginsArray, null, 2)}${liveParsed.footer}`;
    fs.writeFileSync(pluginsPath, outJs, 'utf8');

    savedState.appliedToGame = true;
    savedState.appliedAt = new Date().toISOString();
    saveTranslationsToDisk(fileName, savedState);

    const refreshed = loadAndIndexFile(fileName, true);
    return refreshed ? refreshed.summary : null;
  }

  const targetPath = path.join(currentDataDir, fileName);
  if (!fs.existsSync(targetPath)) {
    throw new Error(`Không tìm thấy file ${fileName} trong ${currentDataDir}`);
  }

  // 1. Create backup of pristine file if backup doesn't exist yet
  const backupPath = getBackupPath(fileName);
  if (!fs.existsSync(backupPath)) {
    fs.copyFileSync(targetPath, backupPath);
  }

  // 2. Read original JSON from backup
  const originalData = readOriginalGameJson(fileName);

  // 3. Merge saved entry translations + global speaker dictionary
  const savedState = loadSavedTranslations(fileName);
  const savedEntries = savedState.entries || {};
  const indexed = loadAndIndexFile(fileName, false);
  const effectiveMap = {};

  if (indexed) {
    for (const e of indexed.entries) {
      const trEntry = savedEntries[e.id] || {};
      const tText = trEntry.translatedText || '';
      const tSpeaker = trEntry.translatedSpeaker || (e.speaker && speakerDict[e.speaker] ? speakerDict[e.speaker] : '');
      if (tText.trim() !== '' || (tSpeaker && tSpeaker !== e.speaker)) {
        effectiveMap[e.id] = {
          translatedText: tText,
          translatedSpeaker: tSpeaker
        };
      }
    }
  }

  // 4. Process JSON in 'apply' mode
  const { data: updatedData } = parser.processGameJson(fileName, originalData, 'apply', effectiveMap, options);

  // 5. Write updated JSON back to currentDataDir/<fileName>
  fs.writeFileSync(targetPath, JSON.stringify(updatedData), 'utf8');

  // 6. Mark as applied
  savedState.appliedToGame = true;
  savedState.appliedAt = new Date().toISOString();
  saveTranslationsToDisk(fileName, savedState);

  const refreshed = loadAndIndexFile(fileName, true);
  return refreshed ? refreshed.summary : null;
}

/**
 * Import & normalize legacy translations from a directory (such as E:\backup-data_SAO_II\www\translated)
 * Matches by original English text (Event-scoped -> File-scoped -> Global TM) so shifted command indices in verβ9
 * never cause misaligned dialogues, and automatically repairs missing \dac, \nc<...>, \i[90], \{, \}, \c[N] codes.
 */
function importLegacyDirectory(legacyDir, options = {}) {
  const { matchAllFiles = true, overwriteExisting = false } = options;
  if (!legacyDir || !fs.existsSync(legacyDir)) {
    throw new Error(`Thư mục không tồn tại: ${legacyDir}`);
  }

  const stripPrefix = (s) => (s || '')
    .replace(/^\s*(?:if\s*\([^)]+\)\s*)?(?:\\dDCOG\[[^\]]+\]\s*)?(?:\\(?:dac|dal|dar)\s*)?/i, '')
    .trim();

  const tmByFileEvent = new Map();
  const tmByFile = new Map();
  const tmGlobal = new Map();

  const allLegacyFiles = fs.readdirSync(legacyDir);
  const transMetaFiles = allLegacyFiles.filter(f => f.startsWith('trans_') && f.endsWith('.json'));
  const directGameFiles = new Set(allLegacyFiles.filter(f => f.endsWith('.json') && !f.startsWith('trans_')));

  // 1. Load from trans_*.json files (which contain exact original -> translation pairs)
  for (const tf of transMetaFiles) {
    const gameFile = tf.replace(/^trans_/, '');
    directGameFiles.add(gameFile);
    let items = [];
    try {
      items = JSON.parse(fs.readFileSync(path.join(legacyDir, tf), 'utf8'));
    } catch (e) {
      continue;
    }

    for (const it of items) {
      if (!it || !it.original || !it.translation) continue;
      if (it.type === 'name') continue;

      const cleanOrig = stripPrefix(it.original);
      let cleanTrans = stripPrefix(it.translation);
      if (!cleanOrig || !cleanTrans || cleanOrig === cleanTrans) continue;
      // Skip if translation accidentally became a raw speaker tag
      if (/^\\(?:nc|npc|n)<[^>]+>$/i.test(cleanTrans)) continue;

      cleanTrans = parser.normalizeLegacyTranslationLine(cleanOrig, cleanTrans);

      let evKey = '';
      if (Array.isArray(it.path)) {
        if (it.path[0] === 'events') evKey = 'ev_' + it.path[1];
        else if (typeof it.path[0] === 'number') evKey = 'ce_' + it.path[0];
      }

      if (evKey) tmByFileEvent.set(`${gameFile}::${evKey}::${cleanOrig}`, cleanTrans);
      tmByFile.set(`${gameFile}::${cleanOrig}`, cleanTrans);
      if (!tmGlobal.has(cleanOrig)) tmGlobal.set(cleanOrig, cleanTrans);
    }
  }

  // 2. Also scan direct translated RPG Maker JSON files in legacyDir (in case a folder doesn't have trans_*.json)
  for (const gf of directGameFiles) {
    const legacyPath = path.join(legacyDir, gf);
    const curPath = path.join(currentDataDir, gf);
    if (!fs.existsSync(legacyPath) || !fs.existsSync(curPath)) continue;
    try {
      const curEntries = parser.processGameJson(gf, readOriginalGameJson(gf), 'extract').entries;
      const legEntries = parser.processGameJson(gf, JSON.parse(fs.readFileSync(legacyPath, 'utf8')), 'extract').entries;
      // Only pair by ID if the file has the exact same entry count (no command shift)
      if (curEntries.length === legEntries.length) {
        const legById = {};
        for (const le of legEntries) legById[le.id] = le;
        for (const ce of curEntries) {
          const le = legById[ce.id];
          if (!le) continue;
          let leText = le.originalText;
          // If speaker on line 0 was translated in legacy file (e.g. "\dac Người phụ nữ"), strip line 0
          if (ce.speaker && !le.speaker) {
            const sp = leText.split('\n');
            if (sp.length > ce.originalText.split('\n').length) {
              leText = sp.slice(1).join('\n');
            }
          }
          const origLines = ce.originalText.split('\n');
          const trLines = leText.split('\n');
          if (origLines.length === trLines.length) {
            const evPrefix = ce.id.split('_p')[0].split('_c')[0];
            for (let k = 0; k < origLines.length; k++) {
              const cOrig = stripPrefix(origLines[k]);
              let cTr = stripPrefix(trLines[k]);
              if (cOrig && cTr && cOrig !== cTr) {
                cTr = parser.normalizeLegacyTranslationLine(cOrig, cTr);
                const feKey = `${gf}::${evPrefix}::${cOrig}`;
                if (!tmByFileEvent.has(feKey)) tmByFileEvent.set(feKey, cTr);
                if (!tmByFile.has(`${gf}::${cOrig}`)) tmByFile.set(`${gf}::${cOrig}`, cTr);
                if (!tmGlobal.has(cOrig)) tmGlobal.set(cOrig, cTr);
              }
            }
          }
        }
      }
    } catch (e) {}
  }

  // 3. Apply Translation Memory across currentDataDir files
  buildFullIndex(false);
  let updatedFilesCount = 0;
  let importedEntriesCount = 0;
  let directFilesEntriesCount = 0;
  let tmSharedEntriesCount = 0;

  for (const [fileName, cached] of fileCache.entries()) {
    const isDirectFile = directGameFiles.has(fileName);
    if (!isDirectFile && !matchAllFiles) continue;

    const savedState = loadSavedTranslations(fileName);
    if (!savedState.entries) savedState.entries = {};
    let fileModified = false;

    for (const e of cached.entries) {
      if (!overwriteExisting && savedState.entries[e.id]?.translatedText?.trim()) {
        continue;
      }

      const evPrefix = e.id.split('_p')[0].split('_c')[0];
      const origLines = e.originalText.split('\n');
      const transLines = [];
      let allFound = true;

      for (const ol of origLines) {
        const key = stripPrefix(ol);
        if (!key) {
          transLines.push('');
          continue;
        }
        const hit = tmByFileEvent.get(`${fileName}::${evPrefix}::${key}`)
                 || tmByFile.get(`${fileName}::${key}`)
                 || (matchAllFiles ? tmGlobal.get(key) : null);
        if (hit) {
          transLines.push(hit);
        } else {
          allFound = false;
          break;
        }
      }

      if (allFound && transLines.join('\n').trim() !== '') {
        savedState.entries[e.id] = {
          translatedText: transLines.join('\n'),
          translatedSpeaker: savedState.entries[e.id]?.translatedSpeaker || ''
        };
        fileModified = true;
        importedEntriesCount++;
        if (isDirectFile) directFilesEntriesCount++;
        else tmSharedEntriesCount++;
      }
    }

    if (fileModified) {
      savedState.updatedAt = new Date().toISOString();
      savedState.appliedToGame = false;
      saveTranslationsToDisk(fileName, savedState);
      updatedFilesCount++;
    }
  }

  buildFullIndex(true);
  return {
    legacyDir,
    legacySourceFilesCount: directGameFiles.size,
    updatedFilesCount,
    importedEntriesCount,
    directFilesEntriesCount,
    tmSharedEntriesCount
  };
}

/**
 * Helper to read JSON body from HTTP request
 */
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*'
  });
  res.end(JSON.stringify(payload));
}

// Initial index build on startup
console.log(`Đang nạp dữ liệu từ: ${currentDataDir} ...`);
const startTs = Date.now();
const initialSummaries = buildFullIndex(true);
console.log(`Đã nạp xong ${initialSummaries.length} file JSON trong ${Date.now() - startTs}ms.`);

const server = http.createServer(async (req, res) => {
  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    return res.end();
  }

  try {
    // API: Get file list & global stats
    if (pathname === '/api/files' && req.method === 'GET') {
      const force = parsedUrl.query.reload === '1';
      const files = buildFullIndex(force);
      const totalEntries = files.reduce((s, f) => s + f.totalEntries, 0);
      const totalTranslated = files.reduce((s, f) => s + f.translatedCount, 0);
      return sendJson(res, 200, {
        dataDir: currentDataDir,
        defaultDataDir: DEFAULT_DATA_DIR,
        totalFiles: files.length,
        totalEntries,
        totalTranslated,
        files
      });
    }

    // API: Change data directory
    if (pathname === '/api/set-dir' && req.method === 'POST') {
      const body = await readJsonBody(req);
      let newDir = (body.dataDir || '').trim();
      if (!newDir) newDir = DEFAULT_DATA_DIR;
      const resolved = path.resolve(path.join(__dirname, '..'), newDir);
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
        return sendJson(res, 400, { error: `Thư mục không tồn tại: ${resolved}` });
      }
      currentDataDir = resolved;
      fs.writeFileSync(CONFIG_FILE, JSON.stringify({ dataDir: currentDataDir }, null, 2), 'utf8');
      const files = buildFullIndex(true);
      return sendJson(res, 200, { dataDir: currentDataDir, filesCount: files.length, files });
    }

    // API: Upload external JSON files into workspace/uploaded and switch to it (or add to current)
    if (pathname === '/api/upload-files' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const uploadedFiles = body.files || [];
      if (!Array.isArray(uploadedFiles) || uploadedFiles.length === 0) {
        return sendJson(res, 400, { error: 'Không có file nào được tải lên' });
      }
      // Clear previous uploaded dir if user selected "replace" mode
      if (body.replaceDir) {
        for (const f of fs.readdirSync(UPLOADED_DIR)) {
          fs.unlinkSync(path.join(UPLOADED_DIR, f));
        }
      }
      for (const uf of uploadedFiles) {
        if (uf.name && uf.content) {
          const safeName = path.basename(uf.name);
          fs.writeFileSync(path.join(UPLOADED_DIR, safeName), uf.content, 'utf8');
        }
      }
      currentDataDir = UPLOADED_DIR;
      const files = buildFullIndex(true);
      return sendJson(res, 200, { dataDir: currentDataDir, filesCount: files.length, files });
    }

    // API: Get entries of a single file
    if (pathname === '/api/file' && req.method === 'GET') {
      const fileName = parsedUrl.query.name;
      if (!fileName) return sendJson(res, 400, { error: 'Thiếu tham số name' });
      const item = loadAndIndexFile(path.basename(fileName), parsedUrl.query.reload === '1');
      if (!item) return sendJson(res, 404, { error: `Không thể đọc file ${fileName}` });
      return sendJson(res, 200, {
        summary: item.summary,
        entries: item.entries
      });
    }

    // API: Global keyword search across all loaded files
    if (pathname === '/api/search' && req.method === 'GET') {
      const q = (parsedUrl.query.q || '').trim().toLowerCase();
      const scope = parsedUrl.query.scope || 'all'; // all | original | translation | speaker
      if (!q) return sendJson(res, 200, { query: '', results: [] });

      buildFullIndex(false);
      const results = [];

      for (const [fileName, cached] of fileCache.entries()) {
        let matchCount = 0;
        const sampleMatches = [];
        for (const e of cached.entries) {
          let hit = false;
          if ((scope === 'all' || scope === 'original') && e.originalText.toLowerCase().includes(q)) hit = true;
          if (!hit && (scope === 'all' || scope === 'translation') && e.translatedText && e.translatedText.toLowerCase().includes(q)) hit = true;
          if (!hit && (scope === 'all' || scope === 'speaker') && (
            (e.speaker && e.speaker.toLowerCase().includes(q)) ||
            (e.translatedSpeaker && e.translatedSpeaker.toLowerCase().includes(q))
          )) hit = true;

          if (hit) {
            matchCount++;
            if (sampleMatches.length < 3) {
              sampleMatches.push({
                id: e.id,
                index: e.index,
                speaker: e.speaker,
                originalText: e.originalText.slice(0, 120),
                translatedText: (e.translatedText || '').slice(0, 120)
              });
            }
          }
        }
        if (matchCount > 0) {
          results.push({
            fileName,
            matchCount,
            summary: cached.summary,
            sampleMatches
          });
        }
      }

      results.sort((a, b) => b.matchCount - a.matchCount);
      return sendJson(res, 200, { query: q, totalFilesMatched: results.length, results });
    }

    // API: Save translations for a file
    if (pathname === '/api/save' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const fileName = path.basename(body.fileName || '');
      if (!fileName) return sendJson(res, 400, { error: 'Thiếu fileName' });

      const updates = body.translations || {}; // { [entryId]: { translatedText, translatedSpeaker } }
      const savedState = loadSavedTranslations(fileName);
      if (!savedState.entries) savedState.entries = {};

      for (const [entryId, val] of Object.entries(updates)) {
        if (!val) continue;
        const tText = typeof val.translatedText === 'string' ? parser.repairMangledControlCodes(val.translatedText) : '';
        const tSpeaker = typeof val.translatedSpeaker === 'string' ? val.translatedSpeaker.trim() : '';
        if (tText.trim() === '' && tSpeaker === '') {
          delete savedState.entries[entryId];
        } else {
          savedState.entries[entryId] = {
            translatedText: tText,
            translatedSpeaker: tSpeaker
          };
        }
      }

      savedState.updatedAt = new Date().toISOString();
      if (body.applyToGame) {
        saveTranslationsToDisk(fileName, savedState);
        const summary = applyTranslationsToGameFile(fileName, { autoWrap: body.autoWrap !== false });
        const refreshed = loadAndIndexFile(fileName, false);
        return sendJson(res, 200, { ok: true, appliedToGame: true, summary, entries: refreshed.entries });
      } else {
        savedState.appliedToGame = false;
        saveTranslationsToDisk(fileName, savedState);
        const refreshed = loadAndIndexFile(fileName, true);
        return sendJson(res, 200, { ok: true, appliedToGame: false, summary: refreshed.summary, entries: refreshed.entries });
      }
    }

    // API: Apply translation to game JSON (single file or all translated files)
    if (pathname === '/api/apply' && req.method === 'POST') {
      const body = await readJsonBody(req);
      if (body.allTranslated) {
        buildFullIndex(false);
        const appliedFiles = [];
        for (const [fileName, cached] of fileCache.entries()) {
          if (cached.summary.translatedCount > 0) {
            applyTranslationsToGameFile(fileName, { autoWrap: body.autoWrap !== false });
            appliedFiles.push(fileName);
          }
        }
        return sendJson(res, 200, { ok: true, appliedCount: appliedFiles.length, appliedFiles });
      } else {
        const fileName = path.basename(body.fileName || '');
        if (!fileName) return sendJson(res, 400, { error: 'Thiếu fileName' });
        const summary = applyTranslationsToGameFile(fileName, { autoWrap: body.autoWrap !== false });
        return sendJson(res, 200, { ok: true, summary });
      }
    }

    // API: Restore original game JSON (or Selfplate plugin in plugins.js) from backup
    if (pathname === '/api/restore' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const fileName = path.basename(body.fileName || '');
      const isSelfplate = Boolean(parser.SELFPLATE_VIRTUAL_FILES[fileName]);

      if (isSelfplate) {
        const backupPath = getBackupPath('plugins.js');
        const pluginsPath = getPluginsJsPath();
        if (!fs.existsSync(backupPath) || !pluginsPath) {
          return sendJson(res, 400, { error: 'Chưa có bản sao lưu gốc cho plugins.js' });
        }
        const origPluginsArr = readOriginalPluginsArray();
        const liveParsed = parsePluginsJsContent(fs.readFileSync(pluginsPath, 'utf8'));
        const targetPluginName = parser.SELFPLATE_VIRTUAL_FILES[fileName].pluginName;
        for (let i = 0; i < liveParsed.pluginsArray.length; i++) {
          if (liveParsed.pluginsArray[i]?.name === targetPluginName && origPluginsArr[i]?.name === targetPluginName) {
            liveParsed.pluginsArray[i] = JSON.parse(JSON.stringify(origPluginsArr[i]));
          }
        }
        fs.writeFileSync(pluginsPath, `${liveParsed.header}${JSON.stringify(liveParsed.pluginsArray, null, 2)}${liveParsed.footer}`, 'utf8');
        const savedState = loadSavedTranslations(fileName);
        savedState.appliedToGame = false;
        saveTranslationsToDisk(fileName, savedState);
        const refreshed = loadAndIndexFile(fileName, true);
        return sendJson(res, 200, { ok: true, summary: refreshed.summary });
      }

      const backupPath = getBackupPath(fileName);
      const targetPath = path.join(currentDataDir, fileName);
      if (!fs.existsSync(backupPath)) {
        return sendJson(res, 400, { error: `Chưa có bản sao lưu gốc cho file ${fileName}` });
      }
      fs.copyFileSync(backupPath, targetPath);
      const savedState = loadSavedTranslations(fileName);
      savedState.appliedToGame = false;
      saveTranslationsToDisk(fileName, savedState);
      const refreshed = loadAndIndexFile(fileName, true);
      return sendJson(res, 200, { ok: true, summary: refreshed.summary });
    }

    // API: Export DOCX / XLSX / TXT for Google Translate & GitHub tools (supports single file & batch multi-file chunks)
    if ((pathname === '/api/export-txt' || pathname === '/api/export-doc') && req.method === 'GET') {
      const scope = parsedUrl.query.scope || 'current'; // current | batch
      const fileType = (parsedUrl.query.fileType || 'docx').toLowerCase(); // docx | xlsx | txt
      const format = parsedUrl.query.format || 'tagged'; // tagged | plain
      const protectCodes = parsedUrl.query.protectCodes !== '0';
      const onlyUntranslated = parsedUrl.query.onlyUntranslated === '1';
      const filterType = parsedUrl.query.filterType || 'all';
      const chunkSize = parseInt(parsedUrl.query.chunkSize || '2500', 10) || 2500;
      const chunkIndex = parseInt(parsedUrl.query.chunkIndex || '0', 10) || 0;

      let lines = [];
      let totalLinesCount = 0;
      let totalChunks = 1;
      let baseOutName = 'translation';

      if (scope === 'batch') {
        const summaries = buildFullIndex(false);
        const allBatchLines = [];
        for (let fIdx = 0; fIdx < summaries.length; fIdx++) {
          const fName = summaries[fIdx].fileName;
          const item = loadAndIndexFile(fName, false);
          if (!item) continue;
          const fNum = String(fIdx + 1).padStart(4, '0');
          for (let eIdx = 0; eIdx < item.entries.length; eIdx++) {
            const e = item.entries[eIdx];
            if (filterType !== 'all' && e.type !== filterType) continue;
            if (onlyUntranslated && e.translatedText && e.translatedText.trim() !== '') continue;

            let text = e.originalText.replace(/\r?\n/g, ' // ');
            if (protectCodes) {
              let tIdx = 0;
              text = text.replace(/\\(?:c|C|v|V|i|I|w|W|fn|FN|fs|FS|px|PX|py|PY|n|N|nc|NC|npc|NPC|dDMS|dDCOG)\s*(?:\\?\[[^\]]*\]|<[^>]*>)|\\(?:dac|dal|dar|DAC|DAL|DAR|fi|fb|FI|FB|\{|\}|\||\.|\!|\^|>|<|\$|\\)/g, () => `{#${tIdx++}}`);
            }
            const eNum = String(eIdx + 1).padStart(4, '0');
            allBatchLines.push(`[@${fNum}.${eNum}] ${text}`);
          }
        }
        totalLinesCount = allBatchLines.length;
        totalChunks = Math.max(1, Math.ceil(totalLinesCount / chunkSize));
        const safeChunk = Math.min(Math.max(0, chunkIndex), totalChunks - 1);
        lines = allBatchLines.slice(safeChunk * chunkSize, (safeChunk + 1) * chunkSize);
        baseOutName = `SAO_Batch_Part${safeChunk + 1}_of_${totalChunks}`;
      } else {
        const fileName = path.basename(parsedUrl.query.name || '');
        const item = loadAndIndexFile(fileName, false);
        if (!item) return sendJson(res, 404, { error: `Không tìm thấy file ${fileName}` });
        const txt = parser.exportEntriesToTxt(item.entries, {
          format,
          protectCodes,
          onlyUntranslated,
          filterType
        });
        lines = txt ? txt.split('\n') : [];
        totalLinesCount = lines.length;
        baseOutName = `${fileName.replace(/\.json$/i, '')}_${format}`;
      }

      if (parsedUrl.query.download === '1') {
        if (fileType === 'docx') {
          const docxBuf = docFormats.buildDocxFromLines(lines);
          res.writeHead(200, {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'Content-Disposition': `attachment; filename="${baseOutName}.docx"`
          });
          return res.end(docxBuf);
        } else if (fileType === 'xlsx') {
          const xlsxBuf = docFormats.buildXlsxFromLines(lines);
          res.writeHead(200, {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': `attachment; filename="${baseOutName}.xlsx"`
          });
          return res.end(xlsxBuf);
        } else {
          const txtOut = lines.join('\n');
          res.writeHead(200, {
            'Content-Type': 'text/plain; charset=utf-8',
            'Content-Disposition': `attachment; filename="${baseOutName}.txt"`
          });
          return res.end(txtOut);
        }
      }

      return sendJson(res, 200, {
        scope,
        fileType,
        format,
        protectCodes,
        totalLinesCount,
        totalChunks,
        chunkIndex,
        currentChunkLines: lines.length,
        txt: lines.slice(0, 300).join('\n') + (lines.length > 300 ? `\n\n... (Còn ${lines.length - 300} dòng nữa trong gói này - Bấm Tải xuống file .DOCX / .XLSX để lấy toàn bộ)` : '')
      });
    }

    // API: Import translated DOCX / XLSX / TXT back into single file or batch multi-files
    if ((pathname === '/api/import-txt' || pathname === '/api/import-doc') && req.method === 'POST') {
      const body = await readJsonBody(req);
      const fileName = body.fileName ? path.basename(body.fileName) : '';
      let txtContent = body.txtContent || '';

      // If user uploaded a binary .docx / .xlsx / .txt file (base64 encoded)
      if (body.fileBase64 && body.uploadedFileName) {
        const buf = Buffer.from(body.fileBase64, 'base64');
        const ext = path.extname(body.uploadedFileName).toLowerCase();
        if (ext === '.docx') {
          txtContent = docFormats.extractTextFromDocxBuffer(buf);
        } else if (ext === '.xlsx') {
          txtContent = docFormats.extractTextFromXlsxBuffer(buf);
        } else {
          txtContent = buf.toString('utf8');
        }
      }

      if (!txtContent || !txtContent.trim()) {
        return sendJson(res, 400, { error: 'Không tìm thấy nội dung văn bản trong file tải lên!' });
      }

      // Check if content uses batch multi-file tags [@0004.0001] or [+0004.0001] (Google Translate often turns @ into +)
      const batchRegex = /\[\s*[\+@#\*＠＋]?\s*(\d{1,4})\s*[\.,\-:]\s*(\d{1,5})\s*\]([\s\S]*?)(?=\[\s*[\+@#\*＠＋]?\s*\d{1,4}\s*[\.,\-:]\s*\d{1,5}\s*\]|$)/g;
      if (/\[\s*[\+@#\*＠＋]?\s*\d{1,4}\s*[\.,\-:]\s*\d{1,5}\s*\]/.test(txtContent)) {
        const summaries = buildFullIndex(false);
        const perFileUpdates = new Map(); // fileName -> Map<entryId, restoredText>
        let matchedCount = 0;

        let m;
        while ((m = batchRegex.exec(txtContent)) !== null) {
          const fIdx = parseInt(m[1], 10) - 1;
          const eIdx = parseInt(m[2], 10) - 1;
          const rawBody = m[3];
          if (fIdx < 0 || fIdx >= summaries.length) continue;
          const targetFileName = summaries[fIdx].fileName;
          const item = loadAndIndexFile(targetFileName, false);
          if (!item || eIdx < 0 || eIdx >= item.entries.length) continue;

          const entry = item.entries[eIdx];
          const singleRes = parser.importTranslationsFromTxt([entry], `[@0001] ${rawBody}`);
          const restored = singleRes.updatedMap[entry.id]?.translatedText;
          if (restored) {
            if (!perFileUpdates.has(targetFileName)) perFileUpdates.set(targetFileName, {});
            perFileUpdates.get(targetFileName)[entry.id] = restored;
            matchedCount++;
          }
        }

        for (const [fName, upMap] of perFileUpdates.entries()) {
          const savedState = loadSavedTranslations(fName);
          if (!savedState.entries) savedState.entries = {};
          for (const [id, tText] of Object.entries(upMap)) {
            savedState.entries[id] = {
              translatedText: tText,
              translatedSpeaker: savedState.entries[id]?.translatedSpeaker || ''
            };
          }
          savedState.updatedAt = new Date().toISOString();
          savedState.appliedToGame = false;
          saveTranslationsToDisk(fName, savedState);
          loadAndIndexFile(fName, true);
        }

        const refreshedActive = fileName ? loadAndIndexFile(fileName, false) : null;
        return sendJson(res, 200, {
          ok: true,
          isBatch: true,
          matchedCount,
          updatedFilesCount: perFileUpdates.size,
          summary: refreshedActive ? refreshedActive.summary : null,
          entries: refreshedActive ? refreshedActive.entries : []
        });
      }

      // Single-file import
      if (!fileName) {
        return sendJson(res, 400, { error: 'Vui lòng chọn một file JSON ở cột trái trước khi nhập bản dịch đơn lẻ!' });
      }
      const item = loadAndIndexFile(fileName, false);
      if (!item) return sendJson(res, 404, { error: `Không tìm thấy file ${fileName}` });

      const { updatedMap, matchedCount } = parser.importTranslationsFromTxt(item.entries, txtContent, {
        onlyUntranslated: Boolean(body.onlyUntranslated),
        filterType: body.filterType || 'all'
      });

      const savedState = loadSavedTranslations(fileName);
      if (!savedState.entries) savedState.entries = {};
      for (const [id, tr] of Object.entries(updatedMap)) {
        savedState.entries[id] = {
          translatedText: tr.translatedText,
          translatedSpeaker: savedState.entries[id]?.translatedSpeaker || tr.translatedSpeaker || ''
        };
      }
      savedState.updatedAt = new Date().toISOString();
      savedState.appliedToGame = false;
      saveTranslationsToDisk(fileName, savedState);

      const refreshed = loadAndIndexFile(fileName, true);
      return sendJson(res, 200, {
        ok: true,
        isBatch: false,
        matchedCount,
        updatedFilesCount: 1,
        summary: refreshed.summary,
        entries: refreshed.entries
      });
    }

    // API: Get all unique speakers across all files + speaker dictionary
    if (pathname === '/api/speakers' && req.method === 'GET') {
      buildFullIndex(false);
      const speakerCounts = {};
      for (const cached of fileCache.values()) {
        for (const e of cached.entries) {
          if (e.speaker) {
            speakerCounts[e.speaker] = (speakerCounts[e.speaker] || 0) + 1;
          }
        }
      }
      const list = Object.entries(speakerCounts)
        .sort((a, b) => b[1] - a[1])
        .map(([name, count]) => ({
          original: name,
          count,
          translated: speakerDict[name] || ''
        }));
      return sendJson(res, 200, { speakers: list, dict: speakerDict });
    }

    // API: Save global speaker dictionary
    if (pathname === '/api/speakers' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const updates = body.dict || {};
      for (const [orig, trans] of Object.entries(updates)) {
        if (typeof trans === 'string' && trans.trim() !== '') {
          speakerDict[orig] = trans.trim();
        } else {
          delete speakerDict[orig];
        }
      }
      saveSpeakerDict();
      buildFullIndex(true);
      return sendJson(res, 200, { ok: true, dict: speakerDict });
    }

    // API: Find & Replace in translations (current file or all files)
    if (pathname === '/api/replace' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const findText = body.findText || '';
      const replaceText = body.replaceText || '';
      const targetFile = body.fileName ? path.basename(body.fileName) : null;
      const caseSensitive = Boolean(body.caseSensitive);
      if (!findText) return sendJson(res, 400, { error: 'Thiếu từ khóa cần tìm' });

      const escaped = findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, caseSensitive ? 'g' : 'gi');

      const filesToProcess = targetFile ? [targetFile] : Array.from(fileCache.keys());
      let replacedEntriesCount = 0;

      for (const fName of filesToProcess) {
        const savedState = loadSavedTranslations(fName);
        if (!savedState.entries) continue;
        let fileChanged = false;
        for (const [id, tr] of Object.entries(savedState.entries)) {
          if (tr && typeof tr.translatedText === 'string' && regex.test(tr.translatedText)) {
            tr.translatedText = tr.translatedText.replace(regex, replaceText);
            replacedEntriesCount++;
            fileChanged = true;
          }
        }
        if (fileChanged) {
          savedState.updatedAt = new Date().toISOString();
          savedState.appliedToGame = false;
          saveTranslationsToDisk(fName, savedState);
          loadAndIndexFile(fName, true);
        }
      }

      return sendJson(res, 200, { ok: true, replacedEntriesCount });
    }

    // API: Import & Normalize Legacy Translated Directory (e.g. E:\backup-data_SAO_II\www\translated)
    if (pathname === '/api/import-legacy' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const legacyDir = (body.legacyDir || 'E:\\backup-data_SAO_II\\www\\translated').trim();
      const result = importLegacyDirectory(legacyDir, {
        matchAllFiles: body.matchAllFiles !== false,
        overwriteExisting: Boolean(body.overwriteExisting)
      });
      return sendJson(res, 200, { ok: true, ...result });
    }

    // Static file serving for the Web UI
    let staticFile = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const staticPath = path.join(__dirname, 'public', staticFile);
    if (fs.existsSync(staticPath) && fs.statSync(staticPath).isFile()) {
      const ext = path.extname(staticPath).toLowerCase();
      const mimeTypes = {
        '.html': 'text/html; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.js': 'application/javascript; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.svg': 'image/svg+xml'
      };
      res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'text/plain; charset=utf-8' });
      return res.end(fs.readFileSync(staticPath));
    }

    sendJson(res, 404, { error: 'Not Found' });
  } catch (err) {
    console.error('Server error:', err);
    sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
});

server.listen(PORT, () => {
  console.log(`\n=============================================================`);
  console.log(`  RPG Maker MV Dialogue Translator Tool đang chạy tại:`);
  console.log(`  👉 http://localhost:${PORT}`);
  console.log(`  📂 Thư mục dữ liệu: ${currentDataDir}`);
  console.log(`=============================================================\n`);
});
