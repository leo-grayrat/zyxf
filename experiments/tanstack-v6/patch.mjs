import fs from 'node:fs';
const p='frontend/bench-core/src/query.ts',s=fs.readFileSync(p,'utf8');
const old=`      Object.defineProperties(object, {
        [fetchSignal]: { value: abortController.signal, enumerable: true },
        signal: {
          enumerable: true,
          get: () => {
            this.#abortSignalConsumed = true
            return abortController.signal
          },
        },
      })`;
const next=`      Object.defineProperty(object, fetchSignal, {
        value: abortController.signal,
        enumerable: true,
      })
      Object.defineProperty(object, 'signal', {
        enumerable: true,
        get: () => {
          this.#abortSignalConsumed = true
          return abortController.signal
        },
      })`;
if(s.split(old).length!==2)throw Error('v6 signal anchor mismatch');
fs.writeFileSync(p,s.replace(old,next));
