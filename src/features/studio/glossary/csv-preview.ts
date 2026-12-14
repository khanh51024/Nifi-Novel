export const CSV_MAX_BYTES = 256 * 1024
export const CSV_MAX_ROWS = 1000
export const CSV_REQUIRED_HEADERS = [
  "source_term",
  "target_term",
  "term_type",
  "aliases",
  "priority",
  "note",
] as const

export interface CsvPreviewRow {
  line: number
  cells: string[]
  malformed: boolean
}

export interface CsvPreviewResult {
  header: string[]
  headerValid: boolean
  totalDataRows: number
  tooManyRows: boolean
  previewRows: CsvPreviewRow[]
}

function readCsvRecordsForPreview(text: string): CsvPreviewRow[] {
  const records: CsvPreviewRow[] = []
  let cells: string[] = []
  let value = ""
  let state: "start" | "plain" | "quoted" | "closed" | "invalid" = "start"
  let line = 1
  let recordLine = 1
  let recordStart = 0

  for (let index = 0; index <= text.length; index++) {
    const char = text[index]
    if (state === "quoted" && char !== undefined) {
      if (char === '"' && text[index + 1] === '"') {
        value += '"'
        index++
      } else if (char === '"') {
        state = "closed"
      } else {
        value += char
        if (char === "\n") line++
      }
      continue
    }

    if (char === "\n" || char === undefined) {
      if (state === "quoted" || state === "invalid") {
        records.push({ line: recordLine, cells: [], malformed: true })
        const [, ...tail] = text.slice(recordStart, index).split("\n")
        tail.forEach((row, offset) => {
          if (row !== "") {
            records.push({
              line: recordLine + offset + 1,
              cells: row.split(","),
              malformed: true,
            })
          }
        })
      } else if (index > recordStart) {
        records.push({
          line: recordLine,
          cells: [...cells, value],
          malformed: false,
        })
      }
      cells = []
      value = ""
      state = "start"
      recordLine = ++line
      recordStart = index + 1
    } else if (state !== "invalid") {
      if (char === ",") {
        cells.push(value)
        value = ""
        state = "start"
      } else if (char === '"' && state === "start") {
        state = "quoted"
      } else if (char === '"' || state === "closed") {
        state = "invalid"
      } else {
        state = "plain"
        value += char
      }
    }
  }

  return records
}

export function parseCsvPreview(rawCsv: string): CsvPreviewResult {
  const normalized = rawCsv.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n")
  const records = readCsvRecordsForPreview(normalized)
  const headerRecord = records.shift()
  const header = headerRecord?.cells.map((cell) => cell.trim()) ?? []
  const headerValid =
    headerRecord?.line === 1 &&
    !headerRecord.malformed &&
    header.length === CSV_REQUIRED_HEADERS.length &&
    CSV_REQUIRED_HEADERS.every((col, idx) => col === header[idx])

  return {
    header,
    headerValid,
    totalDataRows: records.length,
    tooManyRows: records.length > CSV_MAX_ROWS,
    previewRows: records.slice(0, 10),
  }
}

export function createSampleCsvContent(): string {
  const rows = [
    CSV_REQUIRED_HEADERS.join(","),
    'Mana Core,Lõi Mana,item,Mana Stone|Hạch Mana,80,"Thuật ngữ mẫu: aliases ngăn bằng |"',
    'The Old Keep,Pháo đài Cổ,place,Old Keep,60,"Không bắt đầu ô bằng = + @ -"',
  ]
  return `\uFEFF${rows.join("\r\n")}\r\n`
}
