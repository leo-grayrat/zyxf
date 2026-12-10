import fs from 'node:fs';
for(const ref of ['v5','v6']){
 const path='upstream-'+ref+'/packages/query-core/src/queriesObserver.ts';
 const original=fs.readFileSync(path,'utf8');
 const start=original.lastIndexOf('  #notify(): void {');
 if(start<0)throw Error('missing notify');
 const head=original.slice(0,start),tail=original.slice(start);
 const from=`            this.#trackResult(this.#result, this.#observerMatches),
            this.#options?.combine,
            this.#observerMatches.map(
              (match) => match.defaultedQueryOptions.queryHash,
            ),`;
 const to=`            this.#options?.combine
              ? this.#trackResult(this.#result, this.#observerMatches)
              : this.#result.slice(),
            this.#options?.combine,
            this.#options?.combine
              ? this.#observerMatches.map(
                  (match) => match.defaultedQueryOptions.queryHash,
                )
              : undefined,`;
 if(!tail.includes(from))throw Error('anchor mismatch '+ref);
 fs.writeFileSync(path,head+tail.replace(from,to));
 console.log('PATCHED',ref);
}
