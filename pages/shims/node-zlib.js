// node:zlib in the GitHub Pages demo: none. The services run inside the visitor's browser, so nothing is gzipped
// (services/lib/state-server.mjs sends the state as it is; packages/core-ui/src/sync.js does not gzip saves there).
export default null
