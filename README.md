# Compilers and Linux in a browser tab

Tests of two things running entirely in a sandboxed frame of a web page, with nothing on a server:

- **Go**: its own compiler and linker, built for WebAssembly, run the programs in `go-programs/`, and each is compared
  with the same program built by normal Go.
- **Linux**: [unkernel](https://github.com/pithings/unkernel) opens saved Alpine and Debian machines, and two simulated
  people work in one for a while, with regular saves and a page reload partway.

The workflow runs them in Safari on GitHub's Macs. Go and unkernel are downloaded from their own releases during the run;
nothing of theirs is kept here.

    npm ci
    ./build-go.sh && node go-suite.mjs safari fresh
    ./prepare.sh && node linux-try.mjs linux-boxes/alpine-nginx.sh alpine 512 - alpine-nginx safari
    node linux-open.mjs alpine-nginx alpine 512 safari
    node linux-soak.mjs alpine-nginx alpine 512 safari 45
