/** Metinden PDF. Yazı tipi dosyaya gömülür; Türkçe harfler doğru çıkar, metin seçilip aranabilir. */
const [WIDTH, HEIGHT, EDGE] = [595, 842, 64];

function readFont(bytes) {
  const view = new DataView(bytes);
  const tables = {};
  for (let i = 0; i < view.getUint16(4); i++) {
    const at = 12 + i * 16;
    tables[String.fromCharCode(...new Uint8Array(bytes, at, 4))] = view.getUint32(at + 8);
  }
  const unit = view.getUint16(tables.head + 18);
  const wide = view.getUint16(tables.hhea + 34);
  const glyphs = new Map();
  for (let i = 0; i < view.getUint16(tables.cmap + 2); i++) {
    const at = tables.cmap + view.getUint32(tables.cmap + 8 + i * 8);
    if (view.getUint16(at) !== 4) continue;
    const count = view.getUint16(at + 6) / 2;
    for (let s = 0; s < count; s++) {
      const end = view.getUint16(at + 14 + s * 2);
      const start = view.getUint16(at + 16 + (count + s) * 2);
      const delta = view.getUint16(at + 16 + (count * 2 + s) * 2);
      const place = at + 16 + (count * 3 + s) * 2;
      const range = view.getUint16(place);
      for (let code = start; code <= end && code < 0xffff; code++) {
        const glyph = range ? view.getUint16(place + range + (code - start) * 2) : code;
        if (glyph || !range) glyphs.set(code, (glyph + delta) & 0xffff);
      }
    }
  }
  return {
    glyph: (letter) => glyphs.get(letter.codePointAt(0)) ?? 0,
    width: (glyph) => (view.getUint16(tables.hmtx + Math.min(glyph, wide - 1) * 4) * 1000) / unit,
    box: [36, 38, 40, 42].map((at) => Math.round((view.getInt16(tables.head + at) * 1000) / unit)),
    rise: Math.round((view.getInt16(tables.hhea + 4) * 1000) / unit), fall: Math.round((view.getInt16(tables.hhea + 6) * 1000) / unit),
  };
}

const squeeze = async (data) => new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
const hex = (value) => value.toString(16).padStart(4, '0');

/** "# " ile başlayan satır başlıktır. */
export async function makePdf(text, title) {
  const bytes = await (await fetch('fonts/ArchivoNarrow.ttf')).arrayBuffer();
  const font = readFont(bytes);
  const used = new Map();
  const code = (line) => [...line].map((letter) => { const glyph = font.glyph(letter); used.set(glyph, letter); return hex(glyph); }).join('');
  const length = (line, size) => [...line].reduce((sum, letter) => sum + font.width(font.glyph(letter)), 0) * (size / 1000);
  const pages = [[]];
  let y = HEIGHT - EDGE;
  for (const raw of text.split('\n')) {
    const heading = raw.startsWith('# ');
    const size = heading ? 15 : 11.5, leading = size * 1.5;
    const rows = [''];
    for (const word of (heading ? raw.slice(2) : raw).split(' ')) {
      const longer = rows.at(-1) ? `${rows.at(-1)} ${word}` : word;
      if (rows.at(-1) && length(longer, size) > WIDTH - EDGE * 2) rows.push(word);
      else rows[rows.length - 1] = longer;
    }
    if (heading) y -= 6;
    // Başlık sayfanın dibinde tek başına kalmasın.
    if (heading && y < EDGE + leading * 3) { pages.push([]); y = HEIGHT - EDGE; }
    for (const row of rows) {
      if (y < EDGE) { pages.push([]); y = HEIGHT - EDGE; }
      if (row) pages.at(-1).push(`BT /F ${size} Tf ${EDGE} ${y.toFixed(1)} Td <${code(row)}> Tj ET`);
      y -= row ? leading : leading * 0.6;
    }
  }

  const parts = [], places = [];
  let at = 0;
  const encoder = new TextEncoder();
  const write = (piece) => { const data = typeof piece === 'string' ? encoder.encode(piece) : piece; parts.push(data); at += data.length; };
  const object = (id, head, stream) => {
    places[id] = at;
    write(`${id} 0 obj\n${head}\n`);
    if (stream) { write('stream\n'); write(stream); write('\nendstream\n'); }
    write('endobj\n');
  };
  const stream = async (id, data, extra = '') => { const small = await squeeze(data); object(id, `<< /Length ${small.length} /Filter /FlateDecode ${extra}>>`, small); };
  const glyphs = [...used.keys()].sort((a, b) => a - b);
  const names = glyphs.map((glyph) => { const letter = used.get(glyph); return `<${hex(glyph)}> <${Array.from({ length: letter.length }, (_, i) => hex(letter.charCodeAt(i))).join('')}>`; });
  write('%PDF-1.7\n%âãÏÓ\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R /Lang (tr) >>');
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${10 + i * 2} 0 R`).join(' ')}] >>`);
  object(3, '<< /Type /Font /Subtype /Type0 /BaseFont /BNCAAA+Bounce /Encoding /Identity-H /DescendantFonts [4 0 R] /ToUnicode 7 0 R >>');
  object(4, `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /BNCAAA+Bounce /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 5 0 R /CIDToGIDMap /Identity /W [${glyphs.map((glyph) => `${glyph} [${Math.round(font.width(glyph))}]`).join(' ')}] >>`);
  object(5, `<< /Type /FontDescriptor /FontName /BNCAAA+Bounce /Flags 4 /FontBBox [${font.box.join(' ')}] /ItalicAngle 0 /Ascent ${font.rise} /Descent ${font.fall} /CapHeight 700 /StemV 80 /FontFile2 6 0 R >>`);
  await stream(6, new Uint8Array(bytes), `/Length1 ${bytes.byteLength} `);
  const maps = [];
  for (let i = 0; i < names.length; i += 100) maps.push(`${Math.min(100, names.length - i)} beginbfchar\n${names.slice(i, i + 100).join('\n')}\nendbfchar`);
  await stream(7, `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /X def /CMapType 2 def 1 begincodespacerange <0000> <ffff> endcodespacerange\n${maps.join('\n')}\nendcmap end end`);
  const utf16 = [...`\ufeff${title}`].map((letter) => hex(letter.charCodeAt(0))).join('');
  object(8, `<< /Title <${utf16}> /Producer (Bounce) >>`);
  for (const [i, page] of pages.entries()) {
    object(10 + i * 2, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH} ${HEIGHT}] /Resources << /Font << /F 3 0 R >> >> /Contents ${11 + i * 2} 0 R >>`);
    await stream(11 + i * 2, page.join('\n'));
  }
  const start = at;
  const last = 9 + pages.length * 2;
  const rows = Array.from({ length: last }, (_, i) => (places[i + 1] === undefined ? '0000000000 65535 f \n' : `${String(places[i + 1]).padStart(10, '0')} 00000 n \n`));
  write(`xref\n0 ${last + 1}\n0000000000 65535 f \n${rows.join('')}trailer\n<< /Size ${last + 1} /Root 1 0 R /Info 8 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
