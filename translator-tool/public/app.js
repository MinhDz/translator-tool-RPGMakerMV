(() => {
  // Application State
  const state = {
    dataDir: '',
    files: [],
    globalSearchQuery: '',
    globalSearchResults: null, // null when inactive, or Array<{fileName, matchCount, summary, sampleMatches}>
    activeFileName: null,
    activeSummary: null,
    activeEntries: [],
    filteredEntries: [],
    dirtyMap: {}, // { [entryId]: { translatedText, translatedSpeaker } }
    currentPage: 1,
    pageSize: 100,
    showRaw: false,
    speakersList: []
  };

  // DOM Elements
  const el = {
    dataDirInput: document.getElementById('dataDirInput'),
    btnLoadDir: document.getElementById('btnLoadDir'),
    jsonFileUpload: document.getElementById('jsonFileUpload'),
    globalProgressLabel: document.getElementById('globalProgressLabel'),
    globalProgressBar: document.getElementById('globalProgressBar'),
    btnSpeakerDict: document.getElementById('btnSpeakerDict'),
    btnFindReplace: document.getElementById('btnFindReplace'),
    btnApplyAll: document.getElementById('btnApplyAll'),

    globalSearchInput: document.getElementById('globalSearchInput'),
    btnGlobalSearch: document.getElementById('btnGlobalSearch'),
    btnClearGlobalSearch: document.getElementById('btnClearGlobalSearch'),
    fileCategoryFilter: document.getElementById('fileCategoryFilter'),
    fileStatusFilter: document.getElementById('fileStatusFilter'),
    fileNameFilterInput: document.getElementById('fileNameFilterInput'),
    sidebarStatsBar: document.getElementById('sidebarStatsBar'),
    fileListContainer: document.getElementById('fileListContainer'),

    activeFileName: document.getElementById('activeFileName'),
    activeFileBadges: document.getElementById('activeFileBadges'),
    btnExportTxt: document.getElementById('btnExportTxt'),
    btnImportTxt: document.getElementById('btnImportTxt'),
    btnSaveFile: document.getElementById('btnSaveFile'),
    btnApplyFile: document.getElementById('btnApplyFile'),
    btnRestoreFile: document.getElementById('btnRestoreFile'),

    entryTypeFilter: document.getElementById('entryTypeFilter'),
    entryStateFilter: document.getElementById('entryStateFilter'),
    localSearchInput: document.getElementById('localSearchInput'),
    btnClearLocalSearch: document.getElementById('btnClearLocalSearch'),
    toggleShowRaw: document.getElementById('toggleShowRaw'),
    entryCountSummary: document.getElementById('entryCountSummary'),
    btnPrevPage: document.getElementById('btnPrevPage'),
    pageIndicator: document.getElementById('pageIndicator'),
    btnNextPage: document.getElementById('btnNextPage'),
    pageSizeSelect: document.getElementById('pageSizeSelect'),
    entriesContainer: document.getElementById('entriesContainer'),

    // TXT / DOCX / XLSX Modal
    txtModal: document.getElementById('txtModal'),
    tabBtnExport: document.getElementById('tabBtnExport'),
    tabBtnImport: document.getElementById('tabBtnImport'),
    tabExportContent: document.getElementById('tabExportContent'),
    tabImportContent: document.getElementById('tabImportContent'),
    exportScopeSelect: document.getElementById('exportScopeSelect'),
    batchChunkControlRow: document.getElementById('batchChunkControlRow'),
    singleFormatControlRow: document.getElementById('singleFormatControlRow'),
    exportChunkSizeSelect: document.getElementById('exportChunkSizeSelect'),
    exportChunkIndexSelect: document.getElementById('exportChunkIndexSelect'),
    exportFormatSelect: document.getElementById('exportFormatSelect'),
    exportTypeSelect: document.getElementById('exportTypeSelect'),
    exportProtectCodes: document.getElementById('exportProtectCodes'),
    exportOnlyUntranslated: document.getElementById('exportOnlyUntranslated'),
    btnDownloadDocx: document.getElementById('btnDownloadDocx'),
    btnDownloadXlsx: document.getElementById('btnDownloadXlsx'),
    btnCopyTxt: document.getElementById('btnCopyTxt'),
    btnDownloadTxt: document.getElementById('btnDownloadTxt'),
    exportStatsBanner: document.getElementById('exportStatsBanner'),
    exportTxtPreview: document.getElementById('exportTxtPreview'),
    importTxtFileInput: document.getElementById('importTxtFileInput'),
    uploadedDocNameBadge: document.getElementById('uploadedDocNameBadge'),
    importTypeSelect: document.getElementById('importTypeSelect'),
    importOnlyUntranslated: document.getElementById('importOnlyUntranslated'),
    importTxtTextarea: document.getElementById('importTxtTextarea'),
    btnExecuteImportTxt: document.getElementById('btnExecuteImportTxt'),

    // Speaker Modal
    speakerModal: document.getElementById('speakerModal'),
    speakerFilterInput: document.getElementById('speakerFilterInput'),
    btnSaveSpeakers: document.getElementById('btnSaveSpeakers'),
    speakerListContainer: document.getElementById('speakerListContainer'),

    // Replace Modal
    replaceModal: document.getElementById('replaceModal'),
    replaceFindInput: document.getElementById('replaceFindInput'),
    replaceWithInput: document.getElementById('replaceWithInput'),
    replaceScopeSelect: document.getElementById('replaceScopeSelect'),
    replaceCaseSensitive: document.getElementById('replaceCaseSensitive'),
    btnExecuteReplace: document.getElementById('btnExecuteReplace'),

    // Legacy Import Modal
    btnLegacyImport: document.getElementById('btnLegacyImport'),
    legacyModal: document.getElementById('legacyModal'),
    legacyDirInput: document.getElementById('legacyDirInput'),
    legacyMatchAllFiles: document.getElementById('legacyMatchAllFiles'),
    legacyOverwriteExisting: document.getElementById('legacyOverwriteExisting'),
    btnExecuteLegacyImport: document.getElementById('btnExecuteLegacyImport'),

    // Apply All Progress Modal
    applyProgressModal: document.getElementById('applyProgressModal'),
    applyProgressTitle: document.getElementById('applyProgressTitle'),
    btnCloseApplyModal: document.getElementById('btnCloseApplyModal'),
    applyCurrentFileLabel: document.getElementById('applyCurrentFileLabel'),
    applyProgressPercent: document.getElementById('applyProgressPercent'),
    applyProgressFill: document.getElementById('applyProgressFill'),
    applyProgressCounter: document.getElementById('applyProgressCounter'),
    applyProgressSentences: document.getElementById('applyProgressSentences'),
    applyProgressLog: document.getElementById('applyProgressLog'),
    btnCancelApplyAll: document.getElementById('btnCancelApplyAll'),
    btnDoneApplyAll: document.getElementById('btnDoneApplyAll'),

    toastContainer: document.getElementById('toastContainer')
  };

  function showToast(msg, type = 'info') {
    const t = document.createElement('div');
    t.className = `toast ${type}`;
    t.textContent = msg;
    el.toastContainer.appendChild(t);
    setTimeout(() => t.remove(), 3400);
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function highlightControlCodesHtml(text) {
    const escaped = escapeHtml(text);
    return escaped.replace(
      /(\\(?:c|C|v|V|i|I|w|W|fn|FN|fs|FS|px|PX|py|PY|n|N|nc|NC|npc|NPC|dDMS|dDCOG)\s*(?:\\?\[[^\]]*\]|&lt;[^&]*&gt;)|\\(?:dac|dal|dar|DAC|DAL|DAR|fi|fb|FI|FB|\{|\}|\||\.|\!|\^|&gt;|&lt;|\$|\\))/g,
      '<span class="code-highlight">$1</span>'
    );
  }

  // Fetch file list & global progress
  async function loadFilesList(reload = false) {
    try {
      const res = await fetch(`/api/files${reload ? '?reload=1' : ''}`);
      const data = await res.json();
      state.dataDir = data.dataDir;
      state.files = data.files || [];
      el.dataDirInput.value = data.dataDir || '';

      updateGlobalProgress();
      renderSidebarFileList();

      // Auto-select first file with text if no active file
      if (!state.activeFileName && state.files.length > 0) {
        const firstWithText = state.files.find(f => f.totalEntries > 0) || state.files[0];
        if (firstWithText) selectFile(firstWithText.fileName);
      }
    } catch (err) {
      showToast('Lỗi tải danh sách file: ' + err.message, 'error');
    }
  }

  function updateGlobalProgress() {
    const total = state.files.reduce((acc, f) => acc + f.totalEntries, 0);
    const trans = state.files.reduce((acc, f) => acc + f.translatedCount, 0);
    const pct = total > 0 ? Math.round((trans / total) * 100) : 0;
    el.globalProgressLabel.textContent = `${trans.toLocaleString()} / ${total.toLocaleString()} (${pct}%)`;
    el.globalProgressBar.style.width = `${pct}%`;
  }

  // Render Left Sidebar File List
  function renderSidebarFileList() {
    const catFilter = el.fileCategoryFilter.value;
    const statusFilter = el.fileStatusFilter.value;
    const nameFilter = el.fileNameFilterInput.value.trim().toLowerCase();

    let itemsToRender = [];

    if (state.globalSearchResults !== null) {
      itemsToRender = state.globalSearchResults.map(r => ({
        ...r.summary,
        matchCount: r.matchCount,
        sampleMatches: r.sampleMatches
      }));
    } else {
      itemsToRender = state.files;
    }

    const filtered = itemsToRender.filter(f => {
      if (catFilter !== 'all' && f.category !== catFilter) return false;
      if (statusFilter === 'has_text' && f.totalEntries === 0) return false;
      if (statusFilter === 'untranslated' && (f.status !== 'untranslated' || f.totalEntries === 0)) return false;
      if (statusFilter === 'in_progress' && f.status !== 'in_progress') return false;
      if (statusFilter === 'completed' && f.status !== 'completed') return false;
      if (statusFilter === 'applied' && !f.appliedToGame) return false;
      if (nameFilter && !f.fileName.toLowerCase().includes(nameFilter)) return false;
      return true;
    });

    if (state.globalSearchResults !== null) {
      el.sidebarStatsBar.textContent = `🔎 Tìm thấy "${state.globalSearchQuery}" trong ${filtered.length} file`;
    } else {
      el.sidebarStatsBar.textContent = `Hiển thị ${filtered.length} / ${state.files.length} file JSON`;
    }

    if (filtered.length === 0) {
      el.fileListContainer.innerHTML = `<div class="empty-state">Không có file nào khớp bộ lọc.</div>`;
      return;
    }

    const html = filtered.map(f => {
      const isActive = f.fileName === state.activeFileName;
      let statusBadge = `<span class="badge badge-untranslated">Chưa dịch</span>`;
      if (f.totalEntries === 0) {
        statusBadge = `<span class="badge badge-untranslated">0 câu</span>`;
      } else if (f.status === 'completed') {
        statusBadge = `<span class="badge badge-completed">Đã xong (${f.progress}%)</span>`;
      } else if (f.status === 'in_progress') {
        statusBadge = `<span class="badge badge-in-progress">Đang dịch (${f.progress}%)</span>`;
      }

      const appliedBadge = f.appliedToGame
        ? `<span class="badge badge-applied" title="Đã ghi vào file JSON trong www/data">✓ Game</span>`
        : '';

      const matchBadge = f.matchCount
        ? `<span class="badge badge-match">${f.matchCount} kết quả</span>`
        : '';

      let snippetsHtml = '';
      if (Array.isArray(f.sampleMatches) && f.sampleMatches.length > 0) {
        snippetsHtml = `<div class="file-card-snippets">` +
          f.sampleMatches.map(m =>
            `<div class="snippet-item">#${m.index} ${m.speaker ? `[${escapeHtml(m.speaker)}] ` : ''}${escapeHtml(m.originalText)}</div>`
          ).join('') +
          `</div>`;
      }

      return `
        <div class="file-card ${isActive ? 'active' : ''}" data-filename="${escapeHtml(f.fileName)}">
          <div class="file-card-top">
            <div class="file-card-name">
              <span>📄 ${escapeHtml(f.fileName)}</span>
            </div>
            <div class="file-card-badges">
              ${matchBadge}
              ${appliedBadge}
              ${statusBadge}
            </div>
          </div>
          <div class="file-card-meta">
            <span>💬 ${f.dialogueCount} thoại · 🔀 ${f.choiceCount} chọn</span>
            <span><strong>${f.translatedCount}</strong> / ${f.totalEntries}</span>
          </div>
          <div class="progress-bar-bg">
            <div class="progress-bar-fill" style="width: ${f.progress}%"></div>
          </div>
          ${snippetsHtml}
        </div>
      `;
    }).join('');

    el.fileListContainer.innerHTML = html;
  }

  // Select and load a single JSON file
  async function selectFile(fileName) {
    if (Object.keys(state.dirtyMap).length > 0 && state.activeFileName) {
      await saveCurrentFile(false, true);
    }

    state.activeFileName = fileName;
    state.dirtyMap = {};
    state.currentPage = 1;
    renderSidebarFileList();

    el.entriesContainer.innerHTML = `<div class="empty-state-large">Đang nạp dữ liệu ${escapeHtml(fileName)}...</div>`;

    try {
      const res = await fetch(`/api/file?name=${encodeURIComponent(fileName)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể tải file');

      state.activeSummary = data.summary;
      state.activeEntries = data.entries || [];

      // If global search is active, pre-fill local search with globalSearchQuery so matching lines show immediately
      if (state.globalSearchQuery) {
        el.localSearchInput.value = state.globalSearchQuery;
        el.btnClearLocalSearch.style.display = 'block';
      }

      updateActiveFileToolbar();
      applyLocalEntryFilters();
    } catch (err) {
      showToast('Lỗi mở file: ' + err.message, 'error');
    }
  }

  function updateActiveFileToolbar() {
    const s = state.activeSummary;
    if (!s) return;
    const dirtyCount = Object.keys(state.dirtyMap).length;
    el.activeFileName.textContent = s.fileName + (dirtyCount > 0 ? ` (*Chưa lưu ${dirtyCount} câu)` : '');

    el.activeFileBadges.innerHTML = `
      <span class="badge badge-untranslated">Tổng: ${s.totalEntries} mục</span>
      <span class="badge type-dialogue">💬 Thoại: ${s.dialogueCount}</span>
      <span class="badge type-choice">🔀 Lựa chọn: ${s.choiceCount}</span>
      <span class="badge type-other">⚙️ Khác: ${s.otherCount}</span>
      <span class="badge badge-completed">Đã dịch: ${s.translatedCount} (${s.progress}%)</span>
      ${s.appliedToGame ? '<span class="badge badge-applied">✓ Đã áp vào www/data</span>' : ''}
    `;

    el.btnExportTxt.disabled = false;
    el.btnImportTxt.disabled = false;
    el.btnSaveFile.disabled = false;
    el.btnApplyFile.disabled = false;
    el.btnRestoreFile.style.display = s.hasBackup ? 'inline-flex' : 'none';
  }

  function getMissingControlCodes(originalCodes, translatedText) {
    if (!translatedText || !translatedText.trim() || !Array.isArray(originalCodes) || originalCodes.length === 0) {
      return [];
    }
    const lower = translatedText.toLowerCase();
    return originalCodes.filter(c => !lower.includes(c.toLowerCase()));
  }

  function applyLocalEntryFilters() {
    const typeF = el.entryTypeFilter.value;
    const stateF = el.entryStateFilter.value;
    const query = el.localSearchInput.value.trim().toLowerCase();

    state.filteredEntries = state.activeEntries.filter(e => {
      const dirty = state.dirtyMap[e.id];
      const curText = dirty !== undefined ? dirty.translatedText : e.translatedText;
      const curSpeaker = dirty !== undefined ? dirty.translatedSpeaker : e.translatedSpeaker;
      const isTrans = Boolean(curText && curText.trim() !== '');
      const missing = getMissingControlCodes(e.controlCodes, curText);

      if (typeF !== 'all' && e.type !== typeF) return false;
      if (stateF === 'untranslated' && isTrans) return false;
      if (stateF === 'translated' && !isTrans) return false;
      if (stateF === 'warning' && missing.length === 0) return false;

      if (query) {
        const hitOrig = e.originalText.toLowerCase().includes(query);
        const hitTrans = curText && curText.toLowerCase().includes(query);
        const hitSpk = (e.speaker && e.speaker.toLowerCase().includes(query)) ||
                       (curSpeaker && curSpeaker.toLowerCase().includes(query));
        const hitCtx = e.context && e.context.toLowerCase().includes(query);
        if (!hitOrig && !hitTrans && !hitSpk && !hitCtx) return false;
      }
      return true;
    });

    const totalPages = Math.max(1, Math.ceil(state.filteredEntries.length / state.pageSize));
    if (state.currentPage > totalPages) state.currentPage = totalPages;

    renderEntriesPage();
  }

  // Render the 2-column split editor for the current page
  function renderEntriesPage() {
    const total = state.filteredEntries.length;
    const totalPages = Math.max(1, Math.ceil(total / state.pageSize));
    const startIdx = (state.currentPage - 1) * state.pageSize;
    const pageItems = state.filteredEntries.slice(startIdx, startIdx + state.pageSize);

    el.entryCountSummary.textContent = `${total} / ${state.activeEntries.length} câu`;
    el.pageIndicator.textContent = `Trang ${state.currentPage} / ${totalPages}`;
    el.btnPrevPage.disabled = state.currentPage <= 1;
    el.btnNextPage.disabled = state.currentPage >= totalPages;

    if (pageItems.length === 0) {
      el.entriesContainer.innerHTML = `<div class="empty-state-large">Không có câu thoại hoặc lựa chọn nào khớp bộ lọc hiện tại.</div>`;
      return;
    }

    const html = pageItems.map(e => {
      const dirty = state.dirtyMap[e.id];
      const curText = dirty !== undefined ? dirty.translatedText : (e.translatedText || '');
      const curSpeaker = dirty !== undefined ? dirty.translatedSpeaker : (e.translatedSpeaker || '');
      const isTrans = curText.trim() !== '';
      const missingCodes = getMissingControlCodes(e.controlCodes, curText);

      let typeBadge = `<span class="type-badge type-dialogue">💬 Hội thoại</span>`;
      if (e.type === 'choice') typeBadge = `<span class="type-badge type-choice">🔀 Câu lựa chọn</span>`;
      else if (e.type === 'other') typeBadge = `<span class="type-badge type-other">⚙️ Hệ thống/Biến</span>`;

      // Speaker & protected prefix indicators on the left
      let speakerHtml = '';
      if (e.speaker) {
        speakerHtml = `<span class="speaker-pill" title="Tên nhân vật được tách riêng tự động">👤 ${escapeHtml(e.speaker)}</span>`;
      } else if (e.type === 'dialogue') {
        speakerHtml = `<span class="prefix-pill" title="Thoại dẫn truyện hoặc thông báo không có tên nhân vật">Dẫn truyện / Không tên</span>`;
      }

      let prefixPills = '';
      if (Array.isArray(e.linePrefixes) && e.linePrefixes.some(p => /\\dac/i.test(p))) {
        prefixPills += `<span class="prefix-pill" title="Tự động giữ mã căn giữa \\dac ở đầu mỗi dòng khi áp vào game">🔒 \\dac (Căn giữa)</span>`;
      }
      if (e.choicePrefix) {
        prefixPills += `<span class="prefix-pill" title="Tự động bảo toàn điều kiện lựa chọn khi áp vào game">🔒 ${escapeHtml(e.choicePrefix.trim())}</span>`;
      }

      // Clickable inline control codes bar
      let tokensBarHtml = '';
      if (Array.isArray(e.controlCodes) && e.controlCodes.length > 0) {
        const uniqueCodes = Array.from(new Set(e.controlCodes));
        tokensBarHtml = `
          <div class="token-chips-bar">
            <span class="token-chips-label">Mã đặc biệt (Nhấn để chèn):</span>
            ${uniqueCodes.map(c => `<button type="button" class="token-chip" data-insert-code="${escapeHtml(c)}" data-target-id="${escapeHtml(e.id)}">${escapeHtml(c)}</button>`).join('')}
          </div>
        `;
      }

      const rawHtml = state.showRaw
        ? `<div class="raw-preview-box">${escapeHtml(e.rawPreview)}</div>`
        : '';

      // Right column speaker input if entry has a speaker
      const rightSpeakerHtml = e.speaker
        ? `
          <div class="speaker-translate-row">
            <span class="speaker-translate-label">👤 Tên nhân vật:</span>
            <input
              type="text"
              class="speaker-translate-input"
              data-entry-id="${escapeHtml(e.id)}"
              value="${escapeHtml(curSpeaker || e.speaker)}"
              placeholder="${escapeHtml(e.speaker)}"
            />
          </div>
        `
        : '';

      // Missing special control codes warning
      const warningHtml = missingCodes.length > 0
        ? `
          <div class="warning-bar" id="warn_${escapeHtml(e.id)}">
            <span>⚠️ Bản dịch đang thiếu mã đặc biệt so với bản gốc:</span>
            ${missingCodes.map(c => `<button type="button" class="token-chip" data-insert-code="${escapeHtml(c)}" data-target-id="${escapeHtml(e.id)}">+ Chèn ${escapeHtml(c)}</button>`).join('')}
          </div>
        `
        : `<div class="warning-bar" id="warn_${escapeHtml(e.id)}" style="display:none"></div>`;

      const rowClass = [
        'entry-row',
        isTrans ? 'translated' : '',
        missingCodes.length > 0 ? 'has-warning' : ''
      ].filter(Boolean).join(' ');

      const lineCount = Math.max(2, (e.originalText.match(/\n/g) || []).length + 1);

      return `
        <div class="${rowClass}" id="row_${escapeHtml(e.id)}">
          <!-- LEFT HALF: ORIGINAL CONTENT -->
          <div class="entry-col entry-col-left">
            <div class="entry-meta-bar">
              <div class="entry-meta-left">
                <span class="entry-index">#${String(e.index).padStart(4, '0')}</span>
                ${typeBadge}
                <span class="context-label">${escapeHtml(e.context)}</span>
              </div>
              <button type="button" class="btn btn-secondary btn-xs btn-copy-orig" data-entry-id="${escapeHtml(e.id)}" title="Chép nội dung gốc sang ô dịch">
                Chép sang dịch ➔
              </button>
            </div>
            <div class="speaker-bar">
              ${speakerHtml}
              ${prefixPills}
            </div>
            <div class="original-text-box">${highlightControlCodesHtml(e.originalText)}</div>
            ${tokensBarHtml}
            ${rawHtml}
          </div>

          <!-- RIGHT HALF: VIETNAMESE TRANSLATION -->
          <div class="entry-col entry-col-right">
            ${rightSpeakerHtml}
            <textarea
              class="translation-textarea"
              id="ta_${escapeHtml(e.id)}"
              data-entry-id="${escapeHtml(e.id)}"
              rows="${lineCount}"
              placeholder="Nhập bản dịch tiếng Việt tại đây..."
            >${escapeHtml(curText)}</textarea>
            ${warningHtml}
          </div>
        </div>
      `;
    }).join('');

    el.entriesContainer.innerHTML = html;
  }

  // Handle live edits inside the right-hand translation column
  function markEntryDirty(entryId, newText, newSpeaker) {
    const entry = state.activeEntries.find(x => x.id === entryId);
    if (!entry) return;

    const existingDirty = state.dirtyMap[entryId] || {
      translatedText: entry.translatedText || '',
      translatedSpeaker: entry.translatedSpeaker || ''
    };

    if (newText !== undefined) existingDirty.translatedText = newText;
    if (newSpeaker !== undefined) existingDirty.translatedSpeaker = newSpeaker;

    state.dirtyMap[entryId] = existingDirty;
    updateActiveFileToolbar();

    // Update row visual state & live special-code validation
    const rowEl = document.getElementById(`row_${entryId}`);
    const warnEl = document.getElementById(`warn_${entryId}`);
    if (rowEl) {
      const isTrans = existingDirty.translatedText.trim() !== '';
      rowEl.classList.toggle('translated', isTrans);
      const missing = getMissingControlCodes(entry.controlCodes, existingDirty.translatedText);
      rowEl.classList.toggle('has-warning', missing.length > 0);
      if (warnEl) {
        if (missing.length > 0) {
          warnEl.style.display = 'flex';
          warnEl.innerHTML = `
            <span>⚠️ Bản dịch đang thiếu mã đặc biệt so với bản gốc:</span>
            ${missing.map(c => `<button type="button" class="token-chip" data-insert-code="${escapeHtml(c)}" data-target-id="${escapeHtml(entryId)}">+ Chèn ${escapeHtml(c)}</button>`).join('')}
          `;
        } else {
          warnEl.style.display = 'none';
        }
      }
    }
  }

  // Save current file translations to workspace (and optionally apply to game www/data)
  async function saveCurrentFile(applyToGame = false, silent = false) {
    if (!state.activeFileName) return;

    // Collect all translations (merging existing saved + dirtyMap)
    const payloadMap = {};
    for (const e of state.activeEntries) {
      const d = state.dirtyMap[e.id];
      const tText = d !== undefined ? d.translatedText : e.translatedText;
      const tSpeaker = d !== undefined ? d.translatedSpeaker : e.translatedSpeaker;
      if ((tText && tText.trim() !== '') || (tSpeaker && tSpeaker.trim() !== '' && tSpeaker !== e.speaker)) {
        payloadMap[e.id] = {
          translatedText: tText || '',
          translatedSpeaker: tSpeaker || ''
        };
      } else if (d !== undefined) {
        payloadMap[e.id] = { translatedText: '', translatedSpeaker: '' };
      }
    }

    try {
      const res = await fetch('/api/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: state.activeFileName,
          translations: payloadMap,
          applyToGame
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Lỗi lưu bản dịch');

      state.dirtyMap = {};
      state.activeSummary = data.summary;
      state.activeEntries = data.entries;

      // Update file summary in state.files
      const idx = state.files.findIndex(f => f.fileName === state.activeFileName);
      if (idx !== -1) state.files[idx] = data.summary;

      updateGlobalProgress();
      renderSidebarFileList();
      updateActiveFileToolbar();
      applyLocalEntryFilters();

      if (!silent) {
        showToast(
          applyToGame
            ? `🚀 Đã lưu và áp bản dịch trực tiếp vào file game ${state.activeFileName}!`
            : `💾 Đã lưu bản dịch file ${state.activeFileName}!`,
          'success'
        );
      }
    } catch (err) {
      showToast('Lỗi khi lưu: ' + err.message, 'error');
    }
  }

  // Global Keyword Search across all files
  async function performGlobalSearch() {
    const q = el.globalSearchInput.value.trim();
    if (!q) {
      clearGlobalSearch();
      return;
    }
    const scope = document.querySelector('input[name="searchScope"]:checked')?.value || 'all';
    state.globalSearchQuery = q;
    el.btnClearGlobalSearch.style.display = 'inline';

    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(q)}&scope=${encodeURIComponent(scope)}`);
      const data = await res.json();
      state.globalSearchResults = data.results || [];
      renderSidebarFileList();

      if (state.activeFileName) {
        el.localSearchInput.value = q;
        el.btnClearLocalSearch.style.display = 'block';
        state.currentPage = 1;
        applyLocalEntryFilters();
      }
    } catch (err) {
      showToast('Lỗi tìm kiếm: ' + err.message, 'error');
    }
  }

  function clearGlobalSearch() {
    state.globalSearchQuery = '';
    state.globalSearchResults = null;
    el.globalSearchInput.value = '';
    el.btnClearGlobalSearch.style.display = 'none';
    renderSidebarFileList();
  }

  // Uploaded binary file state for .docx / .xlsx import
  let pendingUploadDoc = null; // { fileName, base64 }

  function buildExportQueryParams(fileType = 'docx', download = false) {
    const scope = el.exportScopeSelect ? el.exportScopeSelect.value : 'current';
    const format = el.exportFormatSelect.value;
    const filterType = el.exportTypeSelect.value;
    const protectCodes = el.exportProtectCodes.checked ? '1' : '0';
    const onlyUntranslated = el.exportOnlyUntranslated.checked ? '1' : '0';
    const chunkSize = el.exportChunkSizeSelect ? el.exportChunkSizeSelect.value : '2500';
    const chunkIndex = el.exportChunkIndexSelect ? el.exportChunkIndexSelect.value : '0';

    const params = {
      scope,
      fileType,
      name: state.activeFileName || '',
      format,
      filterType,
      protectCodes,
      onlyUntranslated,
      chunkSize,
      chunkIndex
    };
    if (download) params.download = '1';
    return new URLSearchParams(params);
  }

  // Export Preview Generator
  async function generateTxtPreview() {
    const scope = el.exportScopeSelect ? el.exportScopeSelect.value : 'current';
    if (scope === 'current' && !state.activeFileName) return;
    if (Object.keys(state.dirtyMap).length > 0 && state.activeFileName) {
      await saveCurrentFile(false, true);
    }

    if (el.batchChunkControlRow && el.singleFormatControlRow) {
      el.batchChunkControlRow.style.display = scope === 'batch' ? 'grid' : 'none';
      el.singleFormatControlRow.style.display = scope === 'batch' ? 'none' : 'grid';
    }

    const qs = buildExportQueryParams('docx', false);
    try {
      const res = await fetch(`/api/export-doc?${qs.toString()}`);
      const data = await res.json();
      el.exportTxtPreview.value = data.txt || '';

      if (scope === 'batch' && el.exportChunkIndexSelect) {
        const totalChunks = data.totalChunks || 1;
        const curIdx = parseInt(el.exportChunkIndexSelect.value || '0', 10);
        let optsHtml = '';
        for (let i = 0; i < totalChunks; i++) {
          optsHtml += `<option value="${i}" ${i === curIdx ? 'selected' : ''}>Gói #${i + 1} / ${totalChunks}</option>`;
        }
        el.exportChunkIndexSelect.innerHTML = optsHtml;
      }

      if (el.exportStatsBanner) {
        if (scope === 'batch') {
          el.exportStatsBanner.textContent = `📦 Tổng số câu khớp điều kiện toàn dự án: ${(data.totalLinesCount || 0).toLocaleString()} câu (Chia thành ${data.totalChunks || 1} gói — Gói hiện tại có ${(data.currentChunkLines || 0).toLocaleString()} câu)`;
        } else {
          el.exportStatsBanner.textContent = `📄 File ${state.activeFileName}: ${(data.totalLinesCount || 0).toLocaleString()} câu sẵn sàng xuất ra .DOCX / .XLSX / .TXT`;
        }
      }
    } catch (err) {
      showToast('Lỗi tạo bản xem trước: ' + err.message, 'error');
    }
  }

  // Event Listeners
  function bindEvents() {
    // Directory change
    el.btnLoadDir.addEventListener('click', async () => {
      const dir = el.dataDirInput.value.trim();
      try {
        const res = await fetch('/api/set-dir', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dataDir: dir })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        state.activeFileName = null;
        await loadFilesList(true);
        showToast(`Đã nạp ${data.filesCount} file từ ${data.dataDir}`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Individual JSON file upload
    el.jsonFileUpload.addEventListener('change', async (ev) => {
      const files = Array.from(ev.target.files || []);
      if (files.length === 0) return;
      const payload = [];
      for (const f of files) {
        const content = await f.text();
        payload.push({ name: f.name, content });
      }
      try {
        const res = await fetch('/api/upload-files', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ files: payload, replaceDir: true })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        state.activeFileName = null;
        await loadFilesList(true);
        showToast(`Đã nạp ${payload.length} file JSON tải lên!`, 'success');
      } catch (err) {
        showToast('Lỗi tải file: ' + err.message, 'error');
      }
    });

    // Sidebar clicks & filters
    el.fileListContainer.addEventListener('click', (ev) => {
      const card = ev.target.closest('.file-card');
      if (card && card.dataset.filename) {
        selectFile(card.dataset.filename);
      }
    });

    el.fileCategoryFilter.addEventListener('change', renderSidebarFileList);
    el.fileStatusFilter.addEventListener('change', renderSidebarFileList);
    el.fileNameFilterInput.addEventListener('input', renderSidebarFileList);

    el.btnGlobalSearch.addEventListener('click', performGlobalSearch);
    el.globalSearchInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') performGlobalSearch();
    });
    el.btnClearGlobalSearch.addEventListener('click', clearGlobalSearch);
    document.querySelectorAll('input[name="searchScope"]').forEach(r => {
      r.addEventListener('change', () => {
        if (el.globalSearchInput.value.trim()) performGlobalSearch();
      });
    });

    // Main panel filters & pagination
    el.entryTypeFilter.addEventListener('change', () => {
      state.currentPage = 1;
      applyLocalEntryFilters();
    });
    el.entryStateFilter.addEventListener('change', () => {
      state.currentPage = 1;
      applyLocalEntryFilters();
    });
    el.localSearchInput.addEventListener('input', () => {
      el.btnClearLocalSearch.style.display = el.localSearchInput.value ? 'block' : 'none';
      state.currentPage = 1;
      applyLocalEntryFilters();
    });
    el.btnClearLocalSearch.addEventListener('click', () => {
      el.localSearchInput.value = '';
      el.btnClearLocalSearch.style.display = 'none';
      state.currentPage = 1;
      applyLocalEntryFilters();
    });
    el.toggleShowRaw.addEventListener('change', () => {
      state.showRaw = el.toggleShowRaw.checked;
      renderEntriesPage();
    });

    el.btnPrevPage.addEventListener('click', () => {
      if (state.currentPage > 1) {
        state.currentPage--;
        renderEntriesPage();
        el.entriesContainer.scrollTop = 0;
      }
    });
    el.btnNextPage.addEventListener('click', () => {
      const totalPages = Math.max(1, Math.ceil(state.filteredEntries.length / state.pageSize));
      if (state.currentPage < totalPages) {
        state.currentPage++;
        renderEntriesPage();
        el.entriesContainer.scrollTop = 0;
      }
    });
    el.pageSizeSelect.addEventListener('change', () => {
      state.pageSize = parseInt(el.pageSizeSelect.value, 10) || 100;
      state.currentPage = 1;
      renderEntriesPage();
    });

    // Delegated events inside entriesContainer (typing, copying original, clicking token chips)
    el.entriesContainer.addEventListener('input', (ev) => {
      const t = ev.target;
      if (t.classList.contains('translation-textarea')) {
        markEntryDirty(t.dataset.entryId, t.value, undefined);
      } else if (t.classList.contains('speaker-translate-input')) {
        markEntryDirty(t.dataset.entryId, undefined, t.value);
      }
    });

    el.entriesContainer.addEventListener('click', (ev) => {
      const chip = ev.target.closest('.token-chip');
      if (chip && chip.dataset.insertCode && chip.dataset.targetId) {
        const entryId = chip.dataset.targetId;
        const code = chip.dataset.insertCode;
        const ta = document.getElementById(`ta_${entryId}`);
        if (ta) {
          const start = ta.selectionStart ?? ta.value.length;
          const end = ta.selectionEnd ?? ta.value.length;
          ta.value = ta.value.slice(0, start) + code + ta.value.slice(end);
          ta.focus();
          ta.selectionStart = ta.selectionEnd = start + code.length;
          markEntryDirty(entryId, ta.value, undefined);
        }
        return;
      }

      const copyBtn = ev.target.closest('.btn-copy-orig');
      if (copyBtn && copyBtn.dataset.entryId) {
        const entryId = copyBtn.dataset.entryId;
        const entry = state.activeEntries.find(x => x.id === entryId);
        const ta = document.getElementById(`ta_${entryId}`);
        if (entry && ta) {
          ta.value = entry.originalText;
          markEntryDirty(entryId, ta.value, undefined);
          ta.focus();
        }
      }
    });

    // Save / Apply / Restore buttons
    el.btnSaveFile.addEventListener('click', () => saveCurrentFile(false));
    el.btnApplyFile.addEventListener('click', () => saveCurrentFile(true));

    el.btnRestoreFile.addEventListener('click', async () => {
      if (!state.activeFileName) return;
      if (!confirm(`Bạn có chắc muốn khôi phục file gốc ${state.activeFileName} trong www/data từ bản sao lưu? (Bản dịch đang lưu trên công cụ vẫn được giữ nguyên)`)) return;
      try {
        const res = await fetch('/api/restore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fileName: state.activeFileName })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        state.activeSummary = data.summary;
        const idx = state.files.findIndex(f => f.fileName === state.activeFileName);
        if (idx !== -1) state.files[idx] = data.summary;
        renderSidebarFileList();
        updateActiveFileToolbar();
        showToast(`⏪ Đã khôi phục file gốc ${state.activeFileName} trong www/data!`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    let cancelApplyAllRequested = false;

    if (el.btnCancelApplyAll) {
      el.btnCancelApplyAll.addEventListener('click', () => {
        cancelApplyAllRequested = true;
        el.btnCancelApplyAll.disabled = true;
        el.btnCancelApplyAll.textContent = '⏳ Đang dừng...';
      });
    }

    const closeApplyModal = () => {
      if (el.applyProgressModal) el.applyProgressModal.style.display = 'none';
    };
    if (el.btnDoneApplyAll) el.btnDoneApplyAll.addEventListener('click', closeApplyModal);
    if (el.btnCloseApplyModal) el.btnCloseApplyModal.addEventListener('click', closeApplyModal);

    el.btnApplyAll.addEventListener('click', async () => {
      if (Object.keys(state.dirtyMap).length > 0 && state.activeFileName) {
        await saveCurrentFile(false, true);
      }
      const filesToApply = state.files.filter(f => f.translatedCount > 0);
      if (filesToApply.length === 0) {
        showToast('Chưa có file nào có bản dịch để áp vào game.', 'error');
        return;
      }

      // Reset & Show Progress Modal
      cancelApplyAllRequested = false;
      const totalFiles = filesToApply.length;
      let completedCount = 0;
      let appliedSentencesTotal = 0;

      el.applyProgressModal.style.display = 'flex';
      el.applyProgressTitle.textContent = '🚀 Đang áp bản dịch vào thư mục Game (www/data)';
      el.applyCurrentFileLabel.textContent = 'Bắt đầu khởi tạo...';
      el.applyProgressPercent.textContent = '0%';
      el.applyProgressFill.style.width = '0%';
      el.applyProgressCounter.textContent = `0 / ${totalFiles} file`;
      el.applyProgressSentences.textContent = 'Đã ghi 0 câu dịch';
      el.applyProgressLog.innerHTML = '';
      el.btnCancelApplyAll.style.display = 'inline-flex';
      el.btnCancelApplyAll.disabled = false;
      el.btnCancelApplyAll.textContent = '⏹ Dừng lại';
      el.btnDoneApplyAll.style.display = 'none';
      el.btnCloseApplyModal.style.display = 'none';

      const appendLog = (text, cls = 'ok') => {
        const div = document.createElement('div');
        div.className = `apply-log-item ${cls}`;
        div.textContent = text;
        el.applyProgressLog.appendChild(div);
        el.applyProgressLog.scrollTop = el.applyProgressLog.scrollHeight;
      };

      for (let i = 0; i < totalFiles; i++) {
        if (cancelApplyAllRequested) {
          appendLog(`⚠️ Đã dừng theo yêu cầu người dùng tại file ${completedCount} / ${totalFiles}.`, 'err');
          break;
        }

        const f = filesToApply[i];
        el.applyCurrentFileLabel.textContent = `📄 Đang ghi: ${f.fileName} (${f.translatedCount} câu)...`;

        try {
          const res = await fetch('/api/apply', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fileName: f.fileName })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Lỗi ghi file');

          completedCount++;
          appliedSentencesTotal += f.translatedCount;
          const pct = Math.round((completedCount / totalFiles) * 100);

          el.applyProgressFill.style.width = `${pct}%`;
          el.applyProgressPercent.textContent = `${pct}%`;
          el.applyProgressCounter.textContent = `${completedCount} / ${totalFiles} file`;
          el.applyProgressSentences.textContent = `Đã ghi ${appliedSentencesTotal.toLocaleString()} câu dịch`;

          if (data.summary) {
            const idx = state.files.findIndex(x => x.fileName === f.fileName);
            if (idx !== -1) state.files[idx] = data.summary;
          }
          appendLog(`✓ [${completedCount}/${totalFiles}] ${f.fileName} — Đã áp ${f.translatedCount} câu (${f.progress}%)`, 'ok');
        } catch (err) {
          appendLog(`✕ Lỗi tại ${f.fileName}: ${err.message}`, 'err');
        }
      }

      renderSidebarFileList();
      if (state.activeFileName) {
        const activeFound = state.files.find(x => x.fileName === state.activeFileName);
        if (activeFound) {
          state.activeSummary = activeFound;
          updateActiveFileToolbar();
        }
      }

      el.btnCancelApplyAll.style.display = 'none';
      el.btnDoneApplyAll.style.display = 'inline-flex';
      el.btnCloseApplyModal.style.display = 'inline-block';

      if (cancelApplyAllRequested) {
        el.applyProgressTitle.textContent = `⏸ Đã dừng (${completedCount} / ${totalFiles} file)`;
        el.applyCurrentFileLabel.textContent = `Đã áp được ${completedCount} file trước khi dừng.`;
      } else {
        el.applyProgressTitle.textContent = '🎉 Hoàn tất áp bản dịch vào Game!';
        el.applyCurrentFileLabel.textContent = `Đã ghi thành công ${completedCount} file (${appliedSentencesTotal.toLocaleString()} câu dịch) vào www/data!`;
        showToast(`🚀 Đã áp thành công ${completedCount} file vào thư mục game!`, 'success');
      }
    });

    // Keyboard shortcut Ctrl + S
    window.addEventListener('keydown', (ev) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
        ev.preventDefault();
        if (state.activeFileName) saveCurrentFile(false);
      }
    });

    // TXT Export & Import Modal
    el.btnExportTxt.addEventListener('click', () => {
      el.txtModal.style.display = 'flex';
      el.tabBtnExport.click();
      generateTxtPreview();
    });

    el.btnImportTxt.addEventListener('click', () => {
      el.txtModal.style.display = 'flex';
      el.tabBtnImport.click();
    });

    el.tabBtnExport.addEventListener('click', () => {
      el.tabBtnExport.classList.add('active');
      el.tabBtnImport.classList.remove('active');
      el.tabExportContent.style.display = 'flex';
      el.tabImportContent.style.display = 'none';
    });

    el.tabBtnImport.addEventListener('click', () => {
      el.tabBtnImport.classList.add('active');
      el.tabBtnExport.classList.remove('active');
      el.tabImportContent.style.display = 'flex';
      el.tabExportContent.style.display = 'none';
    });

    if (el.exportScopeSelect) {
      el.exportScopeSelect.addEventListener('change', () => {
        if (el.exportChunkIndexSelect) el.exportChunkIndexSelect.value = '0';
        generateTxtPreview();
      });
    }
    if (el.exportChunkSizeSelect) {
      el.exportChunkSizeSelect.addEventListener('change', () => {
        if (el.exportChunkIndexSelect) el.exportChunkIndexSelect.value = '0';
        generateTxtPreview();
      });
    }
    if (el.exportChunkIndexSelect) {
      el.exportChunkIndexSelect.addEventListener('change', generateTxtPreview);
    }
    el.exportFormatSelect.addEventListener('change', generateTxtPreview);
    el.exportTypeSelect.addEventListener('change', generateTxtPreview);
    el.exportProtectCodes.addEventListener('change', generateTxtPreview);
    el.exportOnlyUntranslated.addEventListener('change', generateTxtPreview);

    el.btnCopyTxt.addEventListener('click', async () => {
      if (!el.exportTxtPreview.value) await generateTxtPreview();
      await navigator.clipboard.writeText(el.exportTxtPreview.value);
      showToast('📋 Đã copy văn bản vào Clipboard!', 'success');
    });

    if (el.btnDownloadDocx) {
      el.btnDownloadDocx.addEventListener('click', () => {
        window.location.href = `/api/export-doc?${buildExportQueryParams('docx', true).toString()}`;
      });
    }

    if (el.btnDownloadXlsx) {
      el.btnDownloadXlsx.addEventListener('click', () => {
        window.location.href = `/api/export-doc?${buildExportQueryParams('xlsx', true).toString()}`;
      });
    }

    el.btnDownloadTxt.addEventListener('click', () => {
      window.location.href = `/api/export-doc?${buildExportQueryParams('txt', true).toString()}`;
    });

    el.importTxtFileInput.addEventListener('change', async (ev) => {
      const f = ev.target.files?.[0];
      if (!f) return;
      const ext = f.name.toLowerCase();
      if (ext.endsWith('.docx') || ext.endsWith('.xlsx')) {
        const buf = await f.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let binary = '';
        for (let i = 0; i < bytes.length; i++) {
          binary += String.fromCharCode(bytes[i]);
        }
        pendingUploadDoc = {
          fileName: f.name,
          base64: btoa(binary)
        };
        if (el.uploadedDocNameBadge) {
          el.uploadedDocNameBadge.style.display = 'inline-flex';
          el.uploadedDocNameBadge.textContent = `📎 Đã chọn: ${f.name} (${Math.round(f.size / 1024)} KB)`;
        }
        el.importTxtTextarea.value = `[Đã nạp file tài liệu: ${f.name}]\n👉 Hãy bấm nút "✅ Nhập & Khớp bản dịch" ở góc dưới bên phải để hệ thống trích xuất và khớp tự động toàn bộ nội dung!`;
      } else {
        pendingUploadDoc = null;
        if (el.uploadedDocNameBadge) el.uploadedDocNameBadge.style.display = 'none';
        el.importTxtTextarea.value = await f.text();
      }
    });

    el.btnExecuteImportTxt.addEventListener('click', async () => {
      const txtContent = el.importTxtTextarea.value;
      if (!pendingUploadDoc && !txtContent.trim()) {
        showToast('Vui lòng chọn file .DOCX / .XLSX / .TXT hoặc dán văn bản đã dịch!', 'error');
        return;
      }
      el.btnExecuteImportTxt.disabled = true;
      el.btnExecuteImportTxt.textContent = '⏳ Đang trích xuất & khớp bản dịch...';
      try {
        const payload = {
          fileName: state.activeFileName,
          filterType: el.importTypeSelect.value,
          onlyUntranslated: el.importOnlyUntranslated.checked
        };
        if (pendingUploadDoc) {
          payload.uploadedFileName = pendingUploadDoc.fileName;
          payload.fileBase64 = pendingUploadDoc.base64;
        } else {
          payload.txtContent = txtContent;
        }

        const res = await fetch('/api/import-doc', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);

        pendingUploadDoc = null;
        if (el.uploadedDocNameBadge) el.uploadedDocNameBadge.style.display = 'none';
        el.importTxtFileInput.value = '';
        el.importTxtTextarea.value = '';

        await loadFilesList(true);
        if (state.activeFileName) await selectFile(state.activeFileName);
        el.txtModal.style.display = 'none';

        if (data.isBatch) {
          showToast(`✅ Đã nhập & phân bổ thành công ${data.matchedCount.toLocaleString()} câu dịch vào ${data.updatedFilesCount} file JSON trong dự án!`, 'success');
        } else {
          showToast(`✅ Đã nhập & khớp thành công ${data.matchedCount.toLocaleString()} câu dịch vào ${state.activeFileName}!`, 'success');
        }
      } catch (err) {
        showToast('Lỗi nhập file: ' + err.message, 'error');
      } finally {
        el.btnExecuteImportTxt.disabled = false;
        el.btnExecuteImportTxt.textContent = '✅ Nhập & Khớp bản dịch';
      }
    });

    // Speaker Dictionary Modal
    el.btnSpeakerDict.addEventListener('click', async () => {
      el.speakerModal.style.display = 'flex';
      el.speakerListContainer.innerHTML = `<div class="empty-state">Đang tải danh sách nhân vật...</div>`;
      try {
        const res = await fetch('/api/speakers');
        const data = await res.json();
        state.speakersList = data.speakers || [];
        renderSpeakerTable();
      } catch (err) {
        showToast('Lỗi tải từ điển nhân vật: ' + err.message, 'error');
      }
    });

    el.speakerFilterInput.addEventListener('input', renderSpeakerTable);

    el.btnSaveSpeakers.addEventListener('click', async () => {
      const inputs = el.speakerListContainer.querySelectorAll('.speaker-dict-input');
      const dict = {};
      inputs.forEach(inp => {
        const orig = inp.dataset.orig;
        const val = inp.value.trim();
        if (orig && val) dict[orig] = val;
      });
      try {
        const res = await fetch('/api/speakers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dict })
        });
        if (!res.ok) throw new Error('Lỗi lưu từ điển');
        el.speakerModal.style.display = 'none';
        await loadFilesList(true);
        if (state.activeFileName) await selectFile(state.activeFileName);
        showToast('👤 Đã lưu Từ điển Tên Nhân Vật toàn game!', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Find & Replace Modal
    el.btnFindReplace.addEventListener('click', () => {
      el.replaceModal.style.display = 'flex';
    });

    // Legacy Import Modal
    if (el.btnLegacyImport) {
      el.btnLegacyImport.addEventListener('click', () => {
        el.legacyModal.style.display = 'flex';
      });
    }

    if (el.btnExecuteLegacyImport) {
      el.btnExecuteLegacyImport.addEventListener('click', async () => {
        const legacyDir = el.legacyDirInput.value.trim();
        if (!legacyDir) {
          showToast('Vui lòng nhập đường dẫn thư mục chứa bản dịch cũ!', 'error');
          return;
        }
        el.btnExecuteLegacyImport.disabled = true;
        el.btnExecuteLegacyImport.textContent = '⏳ Đang đồng bộ & chuẩn hóa...';
        try {
          const res = await fetch('/api/import-legacy', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              legacyDir,
              matchAllFiles: el.legacyMatchAllFiles.checked,
              overwriteExisting: el.legacyOverwriteExisting.checked
            })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Lỗi đồng bộ');
          el.legacyModal.style.display = 'none';
          await loadFilesList(true);
          if (state.activeFileName) await selectFile(state.activeFileName);
          showToast(
            `✅ Đã đồng bộ & chuẩn hóa ${data.importedEntriesCount.toLocaleString()} câu trên ${data.updatedFilesCount} file (từ ${data.legacySourceFilesCount} file gốc)!`,
            'success'
          );
        } catch (err) {
          showToast('Lỗi đồng bộ: ' + err.message, 'error');
        } finally {
          el.btnExecuteLegacyImport.disabled = false;
          el.btnExecuteLegacyImport.textContent = '🚀 Bắt đầu Đồng bộ & Chuẩn hóa';
        }
      });
    }

    el.btnExecuteReplace.addEventListener('click', async () => {
      const findText = el.replaceFindInput.value;
      const replaceText = el.replaceWithInput.value;
      const scope = el.replaceScopeSelect.value;
      const caseSensitive = el.replaceCaseSensitive.checked;
      if (!findText) {
        showToast('Vui lòng nhập từ cần tìm!', 'error');
        return;
      }
      if (Object.keys(state.dirtyMap).length > 0 && state.activeFileName) {
        await saveCurrentFile(false, true);
      }
      try {
        const res = await fetch('/api/replace', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            findText,
            replaceText,
            fileName: scope === 'current' ? state.activeFileName : null,
            caseSensitive
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        el.replaceModal.style.display = 'none';
        await loadFilesList(true);
        if (state.activeFileName) await selectFile(state.activeFileName);
        showToast(`⚡ Đã thay thế trong ${data.replacedEntriesCount} câu dịch!`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Close modals
    document.querySelectorAll('.modal-close').forEach(btn => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.close;
        if (target) document.getElementById(target).style.display = 'none';
      });
    });
  }

  function renderSpeakerTable() {
    const q = el.speakerFilterInput.value.trim().toLowerCase();
    const list = state.speakersList.filter(s =>
      !q || s.original.toLowerCase().includes(q) || (s.translated && s.translated.toLowerCase().includes(q))
    );
    const rows = list.map(s => `
      <tr>
        <td><strong>👤 ${escapeHtml(s.original)}</strong></td>
        <td>${s.count.toLocaleString()} câu</td>
        <td>
          <input
            type="text"
            class="search-input speaker-dict-input"
            data-orig="${escapeHtml(s.original)}"
            value="${escapeHtml(s.translated)}"
            placeholder="Giữ nguyên (${escapeHtml(s.original)}) hoặc nhập tên tiếng Việt..."
          />
        </td>
      </tr>
    `).join('');

    el.speakerListContainer.innerHTML = `
      <table class="speaker-table">
        <thead>
          <tr>
            <th>Tên nhân vật gốc</th>
            <th>Số lần xuất hiện</th>
            <th>Tên hiển thị Tiếng Việt</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  // Initialize
  bindEvents();
  loadFilesList(false);
})();
