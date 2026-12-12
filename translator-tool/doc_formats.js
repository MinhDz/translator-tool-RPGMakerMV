const zlib = require('zlib');

// CRC32 Lookup Table for ZIP creation
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Create a standard ZIP Buffer from an array of { name: string, data: Buffer | string }
 * Compatible with Microsoft Word (.docx), Excel (.xlsx), and Google Translate Document Upload.
 */
function createZipBuffer(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const rawData = Buffer.isBuffer(file.data) ? file.data : Buffer.from(String(file.data), 'utf8');
    const crc = crc32(rawData);
    const compressed = zlib.deflateRawSync(rawData);

    // Local file header (30 bytes + name)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // signature
    localHeader.writeUInt16LE(20, 4);         // version needed (2.0)
    localHeader.writeUInt16LE(0x0800, 6);     // flags (UTF-8 filename)
    localHeader.writeUInt16LE(8, 8);          // compression method (8 = deflate)
    localHeader.writeUInt16LE(0, 10);         // mod time
    localHeader.writeUInt16LE(0x21, 12);      // mod date
    localHeader.writeUInt32LE(crc, 14);       // crc32
    localHeader.writeUInt32LE(compressed.length, 18); // compressed size
    localHeader.writeUInt32LE(rawData.length, 22);    // uncompressed size
    localHeader.writeUInt16LE(nameBuf.length, 26);    // filename length
    localHeader.writeUInt16LE(0, 28);                 // extra field length

    localParts.push(localHeader, nameBuf, compressed);

    // Central directory header (46 bytes + name)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // signature
    centralHeader.writeUInt16LE(20, 4);         // version made by
    centralHeader.writeUInt16LE(20, 6);         // version needed
    centralHeader.writeUInt16LE(0x0800, 8);     // flags (UTF-8)
    centralHeader.writeUInt16LE(8, 10);         // compression method (8 = deflate)
    centralHeader.writeUInt16LE(0, 12);         // mod time
    centralHeader.writeUInt16LE(0x21, 14);      // mod date
    centralHeader.writeUInt32LE(crc, 16);       // crc32
    centralHeader.writeUInt32LE(compressed.length, 20); // compressed size
    centralHeader.writeUInt32LE(rawData.length, 24);    // uncompressed size
    centralHeader.writeUInt16LE(nameBuf.length, 28);    // filename length
    centralHeader.writeUInt16LE(0, 30);                 // extra field length
    centralHeader.writeUInt16LE(0, 32);                 // comment length
    centralHeader.writeUInt16LE(0, 34);                 // disk number
    centralHeader.writeUInt16LE(0, 36);                 // internal attrs
    centralHeader.writeUInt32LE(0, 38);                 // external attrs
    centralHeader.writeUInt32LE(offset, 42);            // local header offset

    centralParts.push(centralHeader, nameBuf);
    offset += 30 + nameBuf.length + compressed.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);               // EOCD signature
  eocd.writeUInt16LE(0, 4);                        // disk number
  eocd.writeUInt16LE(0, 6);                        // disk with central dir
  eocd.writeUInt16LE(files.length, 8);             // entries on disk
  eocd.writeUInt16LE(files.length, 10);            // total entries
  eocd.writeUInt32LE(centralDirBuf.length, 12);    // central dir size
  eocd.writeUInt32LE(offset, 16);                  // central dir offset
  eocd.writeUInt16LE(0, 20);                       // comment length

  return Buffer.concat([...localParts, centralDirBuf, eocd]);
}

/**
 * Extract files from a ZIP Buffer using the Central Directory (supports Google Translate streamed ZIPs)
 * Returns Map<fileName, Buffer>
 */
function readZipBuffer(zipBuf) {
  const entries = new Map();

  // Locate End of Central Directory (EOCD) signature 0x06054b50 from the end
  let eocdOffset = -1;
  const minPos = Math.max(0, zipBuf.length - 65557);
  for (let i = zipBuf.length - 22; i >= minPos; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('File tải lên không phải định dạng ZIP / DOCX / XLSX hợp lệ.');
  }

  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  let cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);

  for (let i = 0; i < totalEntries; i++) {
    if (cdOffset + 46 > zipBuf.length || zipBuf.readUInt32LE(cdOffset) !== 0x02014b50) {
      break;
    }
    const method = zipBuf.readUInt16LE(cdOffset + 10);
    const compSize = zipBuf.readUInt32LE(cdOffset + 20);
    const nameLen = zipBuf.readUInt16LE(cdOffset + 28);
    const extraLen = zipBuf.readUInt16LE(cdOffset + 30);
    const commentLen = zipBuf.readUInt16LE(cdOffset + 32);
    const localHeaderOffset = zipBuf.readUInt32LE(cdOffset + 42);

    const fileName = zipBuf.slice(cdOffset + 46, cdOffset + 46 + nameLen).toString('utf8');
    cdOffset += 46 + nameLen + extraLen + commentLen;

    // Read local header to skip variable-length local extra field
    if (localHeaderOffset + 30 > zipBuf.length) continue;
    const localNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const compData = zipBuf.slice(dataStart, dataStart + compSize);

    if (method === 0) {
      entries.set(fileName, compData);
    } else if (method === 8) {
      entries.set(fileName, zlib.inflateRawSync(compData));
    }
  }

  return entries;
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    // Remove control chars invalid in XML 1.0 (except \t, \n, \r)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
}

function unescapeXml(str) {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&amp;/g, '&');
}

/**
 * Build a valid Microsoft Word (.docx) Buffer from an array of text lines
 * Each line becomes a paragraph <w:p><w:r><w:t xml:space="preserve">...</w:t></w:r></w:p>
 */
function buildDocxFromLines(lines) {
  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const wordRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
</Relationships>`;

  const paragraphsXml = lines
    .map(line => `<w:p><w:r><w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r></w:p>`)
    .join('\n');

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
${paragraphsXml}
  </w:body>
</w:document>`;

  return createZipBuffer([
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: relsXml },
    { name: 'word/_rels/document.xml.rels', data: wordRelsXml },
    { name: 'word/document.xml', data: documentXml }
  ]);
}

/**
 * Parse a translated .docx Buffer (from Google Translate / Word) back into plain text lines
 */
function extractTextFromDocxBuffer(docxBuf) {
  const zipEntries = readZipBuffer(docxBuf);
  const docXmlBuf = zipEntries.get('word/document.xml');
  if (!docXmlBuf) {
    throw new Error('File .docx không chứa word/document.xml');
  }
  const xml = docXmlBuf.toString('utf8');
  const paragraphs = [];
  const pRegex = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  let pMatch;
  while ((pMatch = pRegex.exec(xml)) !== null) {
    const pContent = pMatch[1];
    const tRegex = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;
    let tMatch;
    let lineText = '';
    while ((tMatch = tRegex.exec(pContent)) !== null) {
      lineText += unescapeXml(tMatch[1]);
    }
    if (lineText.trim() !== '') {
      paragraphs.push(lineText);
    }
  }
  return paragraphs.join('\n');
}

/**
 * Build a valid Microsoft Excel (.xlsx) Buffer from an array of text lines
 * If a line starts with [@ID], splits Column A = [@ID] and Column B = Text so Google Translate never touches Column A,
 * or keeps 1 column if plain.
 */
function buildXlsxFromLines(lines) {
  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Translations" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`;

  const rowsXml = lines.map((line, idx) => {
    const r = idx + 1;
    return `<row r="${r}"><c r="A${r}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(line)}</t></is></c></row>`;
  }).join('\n');

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
${rowsXml}
  </sheetData>
</worksheet>`;

  return createZipBuffer([
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: relsXml },
    { name: 'xl/workbook.xml', data: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', data: workbookRelsXml },
    { name: 'xl/worksheets/sheet1.xml', data: sheetXml }
  ]);
}

/**
 * Parse a translated .xlsx Buffer (from Google Translate / Excel) back into plain text lines
 * Supports both sharedStrings.xml (t="s") and inlineStr (t="inlineStr")
 */
function extractTextFromXlsxBuffer(xlsxBuf) {
  const zipEntries = readZipBuffer(xlsxBuf);

  // 1. Parse xl/sharedStrings.xml if present
  const sharedStrings = [];
  const ssBuf = zipEntries.get('xl/sharedStrings.xml');
  if (ssBuf) {
    const ssXml = ssBuf.toString('utf8');
    const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let siMatch;
    while ((siMatch = siRegex.exec(ssXml)) !== null) {
      const siContent = siMatch[1];
      const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
      let tMatch;
      let text = '';
      while ((tMatch = tRegex.exec(siContent)) !== null) {
        text += unescapeXml(tMatch[1]);
      }
      sharedStrings.push(text);
    }
  }

  // 2. Parse xl/worksheets/sheet1.xml
  const sheetBuf = zipEntries.get('xl/worksheets/sheet1.xml');
  if (!sheetBuf) {
    throw new Error('File .xlsx không chứa xl/worksheets/sheet1.xml');
  }
  const sheetXml = sheetBuf.toString('utf8');
  const lines = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rowMatch;
  while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
    const rowContent = rowMatch[1];
    const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let cellMatch;
    const rowCells = [];
    while ((cellMatch = cellRegex.exec(rowContent)) !== null) {
      const attrs = cellMatch[1];
      const cellBody = cellMatch[2];
      const typeMatch = attrs.match(/\bt="([^"]+)"/);
      const cellType = typeMatch ? typeMatch[1] : '';

      if (cellType === 's') {
        const vMatch = cellBody.match(/<v>(\d+)<\/v>/);
        if (vMatch) {
          const sIdx = parseInt(vMatch[1], 10);
          rowCells.push(sharedStrings[sIdx] || '');
        }
      } else {
        const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tMatch;
        let cellText = '';
        while ((tMatch = tRegex.exec(cellBody)) !== null) {
          cellText += unescapeXml(tMatch[1]);
        }
        if (cellText) rowCells.push(cellText);
      }
    }
    if (rowCells.length > 0) {
      lines.push(rowCells.join(' '));
    }
  }

  return lines.join('\n');
}

module.exports = {
  buildDocxFromLines,
  extractTextFromDocxBuffer,
  buildXlsxFromLines,
  extractTextFromXlsxBuffer
};
