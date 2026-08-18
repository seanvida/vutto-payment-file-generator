// Vutto Payment File Generator
// Run: npm start  (reads .env automatically)
// Open: http://localhost:3000

require('dotenv').config();
const http = require('http');
const fs = require('fs');
const path = require('path');

const routes = {
  '/api/extract': require('./api/extract'),
  '/api/logs': require('./api/logs'),
  '/api/log-submission': require('./api/log-submission'),
};

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  const p = u.pathname;

  if (routes[p]) return routes[p](req, res);

  const file = p === '/' ? '/index.html' : p;
  const fp = path.join(__dirname, 'public', path.normalize(file));
  if (!fp.startsWith(path.join(__dirname, 'public'))) {
    res.statusCode = 403;
    return res.end('Forbidden');
  }
  fs.readFile(fp, (err, data) => {
    if (err) { res.statusCode = 404; return res.end('Not found'); }
    res.setHeader('Content-Type', MIME[path.extname(fp)] || 'application/octet-stream');
    res.end(data);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Vutto Payment File Generator → http://localhost:${PORT}`));
