/** Strict one-level frontmatter parser shared by the renderer and the catalog. */

function isEscaped(str, idx) {
  let slashes = 0;
  for (let j = idx - 1; j >= 0 && str[j] === "\\"; j--) slashes++;
  return slashes % 2 === 1;
}

function stripInlineComment(raw) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && !isEscaped(raw, i)) inDouble = !inDouble;
    else if (ch === "#" && !inSingle && !inDouble && (i === 0 || /\s/.test(raw[i - 1]))) {
      return raw.slice(0, i).trimEnd();
    }
  }
  return raw.trimEnd();
}

function parseScalar(raw, filePath, lineNo) {
  const val = raw.trim();
  if (val === "") {
    throw new Error(`${filePath}:${lineNo}: empty scalar value (nested maps/multiline lists are forbidden)`);
  }
  if (/^[>|][-+]?$/.test(val)) {
    throw new Error(`${filePath}:${lineNo}: folded/block scalars ("${val}") are forbidden`);
  }
  if (val.startsWith("{") || val.startsWith("[")) {
    throw new Error(`${filePath}:${lineNo}: nested inline flow maps/arrays are forbidden`);
  }
  if (val.startsWith('"') || val.startsWith("'")) {
    const quote = val[0];
    if (!val.endsWith(quote) || val.length < 2) {
      throw new Error(`${filePath}:${lineNo}: unterminated quoted string`);
    }
    for (let i = 1; i < val.length - 1; i++) {
      if (val[i] === quote && (quote === "'" || !isEscaped(val, i))) {
        throw new Error(`${filePath}:${lineNo}: unexpected unescaped quote inside quoted scalar`);
      }
    }
    if (quote === '"' && isEscaped(val, val.length - 1)) {
      throw new Error(`${filePath}:${lineNo}: unterminated quoted string`);
    }
    return quote === '"' ? val.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\") : val.slice(1, -1);
  }
  if (val === "true") return true;
  if (val === "false") return false;
  if (/^-?\d+(\.\d+)?$/.test(val)) return Number(val);
  return val;
}

function parseInlineArray(raw, filePath, lineNo) {
  if (!raw.endsWith("]")) {
    throw new Error(`${filePath}:${lineNo}: multiline or unterminated array`);
  }
  const inner = raw.slice(1, -1).trim();
  if (!inner) return [];
  const items = [];
  let cur = "";
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && !isEscaped(inner, i)) inDouble = !inDouble;
    if (!inSingle && !inDouble && (ch === "[" || ch === "]" || ch === "{" || ch === "}")) {
      throw new Error(`${filePath}:${lineNo}: nested inline flow maps/arrays are forbidden`);
    }
    if (ch === "," && !inSingle && !inDouble) {
      items.push(String(parseScalar(cur, filePath, lineNo)));
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) items.push(String(parseScalar(cur, filePath, lineNo)));
  return items;
}

/**
 * Strict 1-level flat frontmatter parser.
 * Rejects nested maps, indented lines, multiline lists, and folded scalars with file:line errors.
 */
export function parseFlatFrontmatter(content, filePath = "<unknown>") {
  const normalized = String(content).replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  if (lines[0] !== "---") {
    throw new Error(`${filePath}:1: missing opening --- frontmatter delimiter`);
  }
  let endIdx = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i] === "---") {
      endIdx = i;
      break;
    }
  }
  if (endIdx === -1) {
    throw new Error(`${filePath}:1: missing closing --- frontmatter delimiter`);
  }

  const data = {};
  for (let i = 1; i < endIdx; i++) {
    const lineNo = i + 1;
    const rawLine = lines[i];
    if (!rawLine.trim() || rawLine.trim().startsWith("#")) continue;
    if (/^\s/.test(rawLine)) {
      throw new Error(`${filePath}:${lineNo}: indented/nested YAML is forbidden in flat frontmatter`);
    }
    const colon = rawLine.indexOf(":");
    if (colon === -1) {
      throw new Error(`${filePath}:${lineNo}: expected "key: value"`);
    }
    const key = rawLine.slice(0, colon).trim();
    if (!/^[a-z][a-z0-9_]*$/.test(key)) {
      throw new Error(`${filePath}:${lineNo}: invalid frontmatter key "${key}"`);
    }
    if (key in data) {
      throw new Error(`${filePath}:${lineNo}: duplicate frontmatter key "${key}"`);
    }
    const valRaw = stripInlineComment(rawLine.slice(colon + 1)).trim();
    if (valRaw.startsWith("[")) {
      data[key] = parseInlineArray(valRaw, filePath, lineNo);
    } else {
      data[key] = parseScalar(valRaw, filePath, lineNo);
    }
  }

  const body = lines.slice(endIdx + 1).join("\n").replace(/^\n+/, "");
  return { data, body, lineCount: lines.length };
}
