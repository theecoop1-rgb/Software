import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

interface SourceEntry {
  relPath: string;
  lines: string[];
}

const EXCLUDED_DIRS = new Set([
  'node_modules',
  'dist',
  'dev-dist',
  '.git',
  '.aistudio',
]);

const EXCLUDED_FILES = new Set([
  '.env',
  '.env.local',
  '.env.production',
  '.env.development',
  'bun.lock',
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
]);

const ALLOWED_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.html',
  '.css',
  '.rules',
  '.md',
  '.svg',
  '.vtt',
  '.example',
]);

function toSafeAscii(input: string): string {
  return input
    .replace(/\t/g, '  ')
    .replace(/[\u2014\u2013]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/\u00B7/g, '|')
    .replace(/\u2192/g, '->')
    .replace(/[^\x20-\x7E]/g, '?');
}

function escapePdfString(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function collectSourceFiles(rootDir: string): SourceEntry[] {
  const found: string[] = [];

  function walk(dir: string) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      if (entry.isDirectory()) {
        walk(path.join(dir, entry.name));
        continue;
      }
      if (!entry.isFile()) continue;
      if (EXCLUDED_FILES.has(entry.name) || entry.name.startsWith('.env.') && entry.name !== '.env.example') {
        continue;
      }
      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_EXTENSIONS.has(ext) && entry.name !== '.env.example') continue;

      const absPath = path.join(dir, entry.name);
      const relPath = path.relative(rootDir, absPath).split(path.sep).join('/');
      if (relPath.startsWith('src/assets/')) continue;
      found.push(relPath);
    }
  }

  walk(rootDir);

  const priority = new Map<string, number>([
    ['package.json', 1],
    ['index.html', 2],
    ['server.ts', 3],
    ['firestore.rules', 4],
    ['firebase-blueprint.json', 5],
    ['vite.config.ts', 6],
    ['tsconfig.json', 7],
    ['src/main.tsx', 8],
    ['src/App.tsx', 9],
    ['src/types.ts', 10],
  ]);

  found.sort((a, b) => {
    const pa = priority.get(a) ?? 999;
    const pb = priority.get(b) ?? 999;
    if (pa !== pb) return pa - pb;
    return a.localeCompare(b);
  });

  return found.map((relPath) => {
    const content = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
    const lines = content.replace(/\r\n/g, '\n').split('\n');
    return { relPath, lines };
  });
}

interface RenderLine {
  kind: 'title' | 'subtitle' | 'heading' | 'code' | 'meta';
  text: string;
}

function wrapCodeLine(prefix: string, body: string, maxChars: number): string[] {
  const safeBody = toSafeAscii(body);
  const avail = Math.max(20, maxChars - prefix.length);
  if (safeBody.length <= avail) {
    return [prefix + safeBody];
  }
  const out: string[] = [];
  let pos = 0;
  while (pos < safeBody.length) {
    const chunk = safeBody.slice(pos, pos + avail);
    out.push((pos === 0 ? prefix : ' '.repeat(prefix.length)) + chunk);
    pos += avail;
  }
  return out;
}

export function buildSourceCodePdf(rootDir: string): {
  pdfBuffer: Buffer;
  fileCount: number;
  pageCount: number;
} {
  const files = collectSourceFiles(rootDir);
  const allLines: RenderLine[] = [];

  allLines.push({ kind: 'title', text: 'SentinelTrace - Complete Program Source Code' });
  allLines.push({
    kind: 'meta',
    text: `Generated: ${new Date().toISOString()}   |   Files included: ${files.length}`,
  });
  allLines.push({
    kind: 'meta',
    text: 'Note: Environment secrets, lockfiles, build caches, and binary media assets are excluded.',
  });
  allLines.push({ kind: 'meta', text: '' });
  allLines.push({ kind: 'heading', text: 'Table of Contents' });

  files.forEach((f, idx) => {
    allLines.push({
      kind: 'meta',
      text: `${String(idx + 1).padStart(2, ' ')}. ${f.relPath} (${f.lines.length} lines)`,
    });
  });

  for (const file of files) {
    allLines.push({ kind: 'meta', text: '' });
    allLines.push({ kind: 'heading', text: `FILE: ${file.relPath} (${file.lines.length} lines)` });
    allLines.push({ kind: 'meta', text: '-'.repeat(92) });

    file.lines.forEach((rawLine, idx) => {
      const lineNum = String(idx + 1).padStart(4, ' ');
      const wrapped = wrapCodeLine(`${lineNum} | `, rawLine, 96);
      for (const w of wrapped) {
        allLines.push({ kind: 'code', text: w });
      }
    });
  }

  // Paginate onto US Letter (612 x 792 pt)
  const PAGE_W = 612;
  const PAGE_H = 792;
  const TOP_Y = 742;
  const BOTTOM_Y = 46;
  const pages: RenderLine[][] = [];
  let currentPage: RenderLine[] = [];
  let cursorY = TOP_Y;

  function lineStep(kind: RenderLine['kind']): number {
    if (kind === 'title') return 22;
    if (kind === 'heading') return 16;
    if (kind === 'subtitle') return 14;
    return 10.5;
  }

  for (const item of allLines) {
    const step = lineStep(item.kind);
    if (item.kind === 'heading' && cursorY - 36 < BOTTOM_Y) {
      pages.push(currentPage);
      currentPage = [];
      cursorY = TOP_Y;
    } else if (cursorY - step < BOTTOM_Y) {
      pages.push(currentPage);
      currentPage = [];
      cursorY = TOP_Y;
    }
    currentPage.push(item);
    cursorY -= step;
  }
  if (currentPage.length > 0) {
    pages.push(currentPage);
  }

  // Build PDF objects:
  // 1: Catalog, 2: Pages, 3: F1 Helvetica, 4: F2 Helvetica-Bold, 5: F3 Courier
  // For each page i: content stream obj, page obj
  const objects: Buffer[] = [];
  const addObj = (body: Buffer | string): number => {
    const buf = typeof body === 'string' ? Buffer.from(body, 'latin1') : body;
    objects.push(buf);
    return objects.length; // 1-indexed
  };

  addObj('<< /Type /Catalog /Pages 2 0 R >>'); // 1
  addObj(''); // 2 placeholder for Pages
  const f1 = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'); // 3
  const f2 = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'); // 4
  const f3 = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>'); // 5

  const pageIds: number[] = [];
  const totalPages = pages.length;

  pages.forEach((pageLines, pageIdx) => {
    const cmds: string[] = [];
    // Running header & footer
    cmds.push('BT');
    cmds.push(`/F2 8.5 Tf 0.35 0.42 0.52 rg 36 766 Td (${escapePdfString('SentinelTrace - Program Source Code')}) Tj`);
    cmds.push('ET');
    cmds.push('BT');
    cmds.push(`/F1 8.5 Tf 0.35 0.42 0.52 rg 490 766 Td (${escapePdfString(`Page ${pageIdx + 1} of ${totalPages}`)}) Tj`);
    cmds.push('ET');
    cmds.push('0.85 0.88 0.92 RG 0.6 w 36 758 m 576 758 l S');

    let y = TOP_Y;
    for (const item of pageLines) {
      const step = lineStep(item.kind);
      const safeText = escapePdfString(toSafeAscii(item.text));
      if (item.kind === 'title') {
        cmds.push(`BT /F2 15 Tf 0.06 0.09 0.16 rg 36 ${y.toFixed(1)} Td (${safeText}) Tj ET`);
      } else if (item.kind === 'heading') {
        cmds.push(`BT /F2 10.5 Tf 0.11 0.30 0.85 rg 36 ${y.toFixed(1)} Td (${safeText}) Tj ET`);
      } else if (item.kind === 'meta') {
        cmds.push(`BT /F3 8 Tf 0.28 0.34 0.42 rg 36 ${y.toFixed(1)} Td (${safeText}) Tj ET`);
      } else {
        cmds.push(`BT /F3 7.6 Tf 0.08 0.11 0.16 rg 36 ${y.toFixed(1)} Td (${safeText}) Tj ET`);
      }
      y -= step;
    }

    const rawStream = Buffer.from(cmds.join('\n'), 'latin1');
    const compressed = zlib.deflateSync(rawStream, { level: 9 });
    const streamObj = Buffer.concat([
      Buffer.from(`<< /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`, 'latin1'),
      compressed,
      Buffer.from('\nendstream', 'latin1'),
    ]);
    const contentId = addObj(streamObj);
    const pageId = addObj(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R /F3 ${f3} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  });

  objects[1] = Buffer.from(
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`,
    'latin1'
  );

  // Assemble PDF with accurate byte offsets
  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')];
  const offsets: number[] = [0];
  let bytePos = chunks[0].length;

  for (let i = 0; i < objects.length; i++) {
    offsets.push(bytePos);
    const header = Buffer.from(`${i + 1} 0 obj\n`, 'latin1');
    const footer = Buffer.from('\nendobj\n', 'latin1');
    chunks.push(header, objects[i], footer);
    bytePos += header.length + objects[i].length + footer.length;
  }

  const xrefPos = bytePos;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
  for (let i = 1; i <= objects.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  chunks.push(Buffer.from(xrefLines.join('') + trailer, 'latin1'));

  return {
    pdfBuffer: Buffer.concat(chunks),
    fileCount: files.length,
    pageCount: totalPages,
  };
}
