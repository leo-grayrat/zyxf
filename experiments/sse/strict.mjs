import {createParser} from 'eventsource-parser';
const encoder=new TextEncoder();
const byteLength=s=>encoder.encode(s).byteLength;
export function createSseSplitter({ maxEventBytes = 256 * 1024, maxStreamBytes = 4 * 1024 * 1024, tolerateEOF = false } = {}) {
  let payloads = [];
  let total = 0, eventBytes = 0, lineHasText = false, previousCR = false, pendingBoundary = false;
  let failed = false;
  function rejectLimit() {
    failed = true;
    parser.reset();
    payloads = [];
    throw Object.assign(new Error('LLM 上游 SSE 响应超过大小限制'), { status: 502 });
  }
  // Bound both the entire stream and unfinished event BEFORE feeding the parser.
  // Track only framing for the budget; the library still parses all SSE fields.
  function checkBudget(text) {
    if (failed) rejectLimit();
    total += byteLength(text);
    if (total > maxStreamBytes) rejectLimit();
    let start = 0;
    const breaks = /[\r\n]/g;
    for (const match of text.matchAll(breaks)) {
      const part = text.slice(start, match.index);
      // A CR may be the first byte of CRLF, including across chunks.
      // Finish a pending blank-line boundary only after that LF (if present).
      const c = match[0];
      if (!part.length && c === '\n' && previousCR) {
        eventBytes++;
        if (eventBytes > maxEventBytes) rejectLimit();
        if (pendingBoundary) eventBytes = 0;
        previousCR = pendingBoundary = false;
        start = match.index + 1;
        continue;
      }
      if (pendingBoundary) eventBytes = 0;
      pendingBoundary = previousCR = false;
      if (part.length) { eventBytes += byteLength(part); lineHasText = true; }
      eventBytes++;
      if (eventBytes > maxEventBytes) rejectLimit();
      if (!lineHasText) {
        if (c === '\r') pendingBoundary = true;
        else eventBytes = 0;
      }
      lineHasText = false;
      previousCR = c === '\r';
      start = match.index + 1;
    }
    const tail = text.slice(start);
    if (tail.length) {
      if (pendingBoundary) eventBytes = 0;
      pendingBoundary = previousCR = false;
      eventBytes += byteLength(tail);
      lineHasText = true;
    }
    if (eventBytes > maxEventBytes) rejectLimit();
  }
  const parser = createParser({ onEvent: event => payloads.push(event.data) });
  const drain = () => {
    const result = payloads;
    payloads = [];
    return result;
  };
  return {
    push(text) {
      checkBudget(text);
      parser.feed(text);
      return drain();
    },
    end() {
      // Compatibility with upstreams which omit the final blank separator.
      if (failed) rejectLimit();
      if(tolerateEOF) parser.feed('\n\n');
      else if(previousCR) parser.feed('\n'); // complete an already received CR, not an extra blank event
      parser.reset();
      return drain();
    },
  };
}
