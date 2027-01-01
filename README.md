# Compilers, Linux and a code comparison in a browser tab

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

## A comparison while two people type

`side-by-side/` asks whether the views of [@codemirror/merge](https://github.com/codemirror/merge) freeze a browser
while two people type fast in one file, as they freeze Playwright's WebKit. Two editors in two frames of one page share
a document through Yjs and a small relay, with comments between the lines and the first person's cursor in the code. It
runs with no comparison, with one column written for this test, and with the library's two views, and ends with a table.

    npm ci --prefix side-by-side
    node side-by-side/run.mjs safari 5 20                     # rounds, seconds
    node side-by-side/run.mjs safari 4 20 unified,side input  # the browser edits the page, as for a key
    node side-by-side/run.mjs safari 3 20 unified,side keys   # the first person's typing is WebDriver's keys

`chrome`, `firefox` and `webkit` in place of `safari` use Playwright (`npm ci` here first), and `chromedriver` tries the
WebDriver way without Safari. After a freeze, Safari has to be killed, which only happens when `CI` is set.

Frozen means no answer for 20 s and nothing sent to the server either. In WebKit the same fault sometimes shows as errors
in the page instead, such as "No tile at position 671". "Edits left untrue" is something else, in any browser: the
library's way of updating a comparison after an edit sometimes goes wrong, mostly with its own diff, used in odd rounds.

In the workflow, turn on `side` for it, and turn off `go` and `linux`.
