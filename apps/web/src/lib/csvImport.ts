// A small RFC4180-ish CSV parser for the reservations file import (step 2
// of docs/guest-lifecycle.md): quoted fields (with embedded commas, quotes
// doubled as "", and newlines), CRLF/LF, a header row. Deliberately not a
// library: this is the one CSV shape every spreadsheet export (Excel
// included, saved as .csv) produces, and pulling in a parsing dependency
// for it isn't worth it. XLSX itself (the binary format) isn't parsed here
// -- ask the hotel to export/save as CSV first.

export interface ParsedCsv {
  headers: string[]
  rows: string[][]
}

export function parseCsv(text: string): ParsedCsv {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  // Strips a leading UTF-8 BOM, which Excel's own "CSV UTF-8" export adds
  // to the first header cell otherwise.
  const input = text.replace(/^\uFEFF/, '')

  function endField() {
    row.push(field)
    field = ''
  }
  function endRow() {
    endField()
    rows.push(row)
    row = []
  }

  for (let i = 0; i < input.length; i++) {
    const char = input[i]
    if (inQuotes) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += char
      }
      continue
    }
    if (char === '"') {
      inQuotes = true
    } else if (char === ',') {
      endField()
    } else if (char === '\r') {
      // handled by the following \n (or a bare \r, treated the same as \n)
      if (input[i + 1] !== '\n') endRow()
    } else if (char === '\n') {
      endRow()
    } else {
      field += char
    }
  }
  // A trailing newline leaves nothing to flush; anything else (including a
  // file with no trailing newline at all) is the last row.
  if (field.length > 0 || row.length > 0) endRow()

  const nonEmpty = rows.filter((r) => r.some((cell) => cell.trim() !== ''))
  const [headers, ...dataRows] = nonEmpty
  return { headers: headers ?? [], rows: dataRows }
}

// A generic file import can't assume one PMS's date convention the way
// parseOperaArrivals assumes Opera's DD/MM/YY -- this tries ISO first (what
// a spreadsheet saves a real date cell as), then DD/MM/YYYY and DD/MM/YY
// (what typing a date into a text cell usually produces), and gives up to
// an empty string otherwise so the import preview can flag it instead of
// silently storing a wrong date.
export function parseFlexibleDate(raw: string): string {
  const value = raw.trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10)
  const match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(value)
  if (match) {
    const [, d, m, y] = match
    const year = y!.length === 2 ? 2000 + Number(y) : Number(y)
    const pad = (n: string) => n.padStart(2, '0')
    return `${year}-${pad(m!)}-${pad(d!)}`
  }
  return ''
}
