export function createSseSplitter() {
  let buffer = '';
  const payloadOf = (line) => {
    const trimmed = line.trim();
    return trimmed.startsWith('data:') ? trimmed.slice(5).trim() : null;
  };
  return {
    push(text) {
      buffer += text;
      const out = [];
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const payload = payloadOf(buffer.slice(0, nl));
        buffer = buffer.slice(nl + 1);
        if (payload !== null) out.push(payload);
      }
      return out;
    },
    end() {
      const payload = buffer ? payloadOf(buffer) : null;
      buffer = '';
      return payload ? [payload] : [];
    },
  };
}
