// CommonJS entry for the sync server's runtime dependencies.
// y-websocket's utils require('yjs') (CJS build), so Yjs must be loaded through require as well
// to share one instance. Static require calls here also let esbuild include these modules in the
// bundled sync-server.cjs shipped with the installer.
const Y = require('yjs');
const WebSocket = require('ws');
const wsUtils = require('y-websocket/bin/utils');

module.exports = { Y, WebSocket, wsUtils };
